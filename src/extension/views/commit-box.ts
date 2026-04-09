// Committing from the Changes view: its message box and commit button, and the commit commands of
// the Command Palette and the view's menus. It commits the staged files, every change, or files
// picked in the view, and amends or undoes the last commit. The commands use the box's message
// while the box shows, and ask for one otherwise.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CommitDraft } from '../../protocol/messages';
import { plural, shortSha } from '../../protocol/text';
import { isOn } from '../features';
import {
  type CommitOptions,
  type CommitResult,
  commitOnly,
  commitStaged,
  commitStagedAnd,
  type LastCommit,
  lastCommit,
  preparedMessage,
  remoteBranchWith,
  undoLastCommit,
} from '../git/commit';
import { GitError, gitErrorText } from '../git/runner';
import type { Repository } from '../git/vscode-git';
import { showError } from '../log';
import { showConflicts } from '../merge/merge-tool';
import type { RevisionDeps } from '../revisions/context';
import type { ChangedFile } from '../staging/changed-files';
import { fileCount, pickedFiles, saveQuestion, unstagedToCommit } from '../staging/commit-scope';
import { detachedSentence } from '../text/refs';

/** What the Changes view lists. */
export interface ShownChanges {
  repository: Repository;
  root: string;
  staged: ChangedFile[];
  unstaged: ChangedFile[];
}

/** The view the box is in. */
export interface CommitBoxHost {
  /** What's listed now; undefined without a repository. */
  shown(): ShownChanges | undefined;
  /** The box is in sight, so that its message counts. */
  boxVisible(): boolean;
  /** Shows what there is to commit again; with `draft`, also what's in the box. */
  update(options?: { draft: boolean }): Promise<void>;
}

/** Drafts by repository folder, kept in the workspace's storage until they're committed. */
const DRAFTS_KEY = 'lineage.commitDrafts';
const SAVE_DELAY_MS = 500;

const NO_DRAFT: CommitDraft = { message: '', amend: false };

interface StoredDraft extends CommitDraft {
  /** The commit Amend was checked for. When it isn't the last one anymore, Amend goes off. */
  amends?: { sha: string; message: string };
}

/** What to commit: the staged files, every change, nothing but the message, or picked files. */
export type CommitTarget =
  | { scope: 'staged' | 'all' | 'message' }
  | { scope: 'files'; files: ChangedFile[] };

export class CommitBox implements vscode.Disposable {
  private readonly drafts: Map<string, StoredDraft>;
  /** Git's prepared message last put in the box, by repository, so that clearing it stays clear. */
  private readonly prepared = new Map<string, string>();
  /** The last commit by repository, read again when HEAD moves. */
  private readonly last = new Map<string, { head: string | undefined; commit?: LastCommit }>();
  private running = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly deps: RevisionDeps,
    private readonly host: CommitBoxHost,
    private readonly storage: vscode.Memento,
  ) {
    this.drafts = new Map(Object.entries(storage.get<Record<string, StoredDraft>>(DRAFTS_KEY, {})));
  }

  dispose(): void {
    if (this.saveTimer) this.saveDrafts();
  }

  /** What's in the box for a repository. */
  draftFor(root: string): CommitDraft {
    const { message, amend } = this.draft(root);
    return { message, amend };
  }

  /** The last commit and whether a commit is being made, for the page. */
  state(root: string): { lastCommit?: LastCommit; running: boolean } {
    const commit = this.last.get(root)?.commit;
    return { ...(commit && { lastCommit: commit }), running: this.running };
  }

  /**
   * Catches up with changes made to the repository: a new HEAD, and a message Git prepared.
   * Returns true when that changed what's in the box.
   */
  async follow({ root, repository }: ShownChanges): Promise<boolean> {
    const moved = await this.followHead(root, repository.state.HEAD?.commit);
    const prepared = await this.offerPrepared(root);
    return moved || prepared;
  }

  /**
   * Commits `target` with the box's message while the box shows, or with the message `boxed`.
   * Returns false when nothing was committed, such as when the user gave up.
   */
  async commit(target: CommitTarget, boxed?: CommitDraft): Promise<boolean> {
    if (this.running) {
      void vscode.window.showInformationMessage(
        'A commit is being made. Try again when it’s done.',
      );
      return false;
    }
    let shown = this.requireShown();
    const { root, repository } = shown;
    if (boxed) this.setDraft(root, boxed);
    // Only what's in sight counts: not a message or a checked Amend in a view that's closed.
    const draft = boxed ?? (this.host.boxVisible() ? this.draft(root) : NO_DRAFT);
    const conflicts = repository.state.mergeChanges?.length ?? 0;
    if (conflicts > 0) {
      const show = 'Show Conflicts';
      const choice = await vscode.window.showWarningMessage(
        `${plural(conflicts, 'file has', 'files have')} unresolved conflicts. Resolve them before committing.`,
        ...(isOn('lineage.merge.enabled') ? [show] : []),
      );
      if (choice === show) await showConflicts(this.deps, root);
      return false;
    }

    const saved = await this.saveFiles(target, shown);
    if (saved === 'cancel') return false;
    if (saved === 'saved') {
      await repository.status();
      shown = this.requireShown();
      if (shown.root !== root) return false;
    }
    const files = targetFiles(target, shown);
    if (files.length === 0 && !draft.amend) {
      void vscode.window.showInformationMessage(
        target.scope === 'staged'
          ? 'There are no staged changes to commit.'
          : 'There are no changes to commit.',
      );
      return false;
    }
    if (draft.amend && !(await this.confirmAmend(root))) return false;
    const message = draft.message.trim()
      ? draft.message
      : await this.askMessage(repository, root, fileCount(files), draft.amend);
    if (!message?.trim()) return false;

    const config = vscode.workspace.getConfiguration('git', repository.rootUri);
    const options: CommitOptions = {
      message,
      amend: draft.amend,
      signOff: config.get('alwaysSignOff', false),
      sign: config.get('enableCommitSigning', false),
    };
    const result = await this.whileRunning(() =>
      this.make(root, target, files, options).catch((error: unknown) =>
        failed(draft.amend ? 'Couldn’t amend the commit' : 'Couldn’t commit', error),
      ),
    );
    if (draft !== NO_DRAFT) this.setDraft(root, NO_DRAFT);
    if (result.indexError) {
      showError(
        `Made the commit ${shortSha(result.sha)}, but couldn’t update what’s staged: ${gitErrorText(result.indexError)}`,
        result.indexError,
      );
    } else {
      const [subject = ''] = message.trim().split('\n');
      vscode.window.setStatusBarMessage(
        `${draft.amend ? 'Amended' : 'Committed'} ${shortSha(result.sha)}: ${subject}`,
        4000,
      );
    }
    await this.reread(repository, root);
    return true;
  }

  /**
   * Undoes the last commit: its changes are staged, and its message goes back in the box, unless
   * something is written there. Asks first when the commit is pushed or is a merge.
   */
  async undo(): Promise<void> {
    const shown = this.requireShown();
    const { root, repository } = shown;
    const commit = await lastCommit(this.deps.git, root);
    if (!commit) {
      void vscode.window.showInformationMessage('There’s no commit to undo.');
      return;
    }
    const hash = shortSha(commit.sha);
    const remote = await remoteBranchWith(this.deps.git, root, commit.sha);
    const merge = commit.parents.length > 1;
    if (remote || merge) {
      const undo = 'Undo Commit';
      const choice = await vscode.window.showWarningMessage(
        `Undo the ${merge ? 'merge commit' : 'commit'} ${hash}${remote ? `, which is already on ${remote}` : ''}?`,
        {
          modal: true,
          detail: [
            merge
              ? 'The branch goes back to before the merge, and the merged changes are staged.'
              : 'The branch goes back one commit, and the commit’s changes are staged.',
            remote && `${remote} keeps the commit, so the next push needs a force push.`,
          ]
            .filter(Boolean)
            .join(' '),
        },
        undo,
      );
      if (choice !== undo) return;
    }
    await this.whileRunning(() =>
      undoLastCommit(this.deps.git, root).catch((error: unknown) =>
        failed(`Couldn’t undo the commit ${hash}`, error),
      ),
    );
    const draft = this.draft(root);
    // With Amend checked, the box has this commit's message already.
    this.setDraft(root, {
      message: draft.message.trim() ? draft.message : commit.message,
      amend: false,
    });
    vscode.window.setStatusBarMessage(`Undid the commit ${hash}; its changes are staged`, 4000);
    await this.reread(repository, root);
  }

  /**
   * Keeps what's written in the box. Checking Amend with an empty box fills in the last commit's
   * message, and unchecking it takes that message out again when it wasn't edited.
   */
  async changeDraft(root: string, draft: CommitDraft): Promise<void> {
    const before = this.draft(root);
    this.setDraft(root, draft);
    if (before.amend === draft.amend) return;
    const commit = await this.readLast(root);
    const last = commit?.message ?? '';
    const now = this.draft(root);
    if (now.amend && commit) {
      this.drafts.set(root, { ...now, amends: { sha: commit.sha, message: last } });
    }
    const written = now.message.trim();
    const message =
      now.amend && !written ? last : !now.amend && written === last ? '' : now.message;
    this.setDraft(root, { ...now, message });
    await this.host.update({ draft: true });
  }

  /** Amend Last Commit and Cancel Amend in the commit button's menu. */
  async setAmend(amend: boolean): Promise<void> {
    const { root } = this.requireShown();
    await this.changeDraft(root, { message: this.draft(root).message, amend });
  }

  private make(
    root: string,
    target: CommitTarget,
    files: readonly ChangedFile[],
    options: CommitOptions,
  ): Promise<CommitResult> {
    const { git } = this.deps;
    switch (target.scope) {
      case 'staged':
        return commitStaged(git, root, options);
      case 'message':
        return commitOnly(git, root, [], options);
      case 'files':
        return commitOnly(git, root, pickedFiles(files), options);
      case 'all': {
        const unstaged = pickedFiles(files.filter((file) => file.kind === 'unstaged'));
        const paths = unstaged.flatMap((file) =>
          file.previousPath ? [file.path, file.previousPath] : [file.path],
        );
        return commitStagedAnd(git, root, paths, options);
      }
    }
  }

  /**
   * Offers to save the files to commit that have unsaved edits: Git commits what's on disk. Staged
   * versions go in as they are, so those files aren't asked about.
   */
  private async saveFiles(
    target: CommitTarget,
    { root, repository }: ShownChanges,
  ): Promise<'cancel' | 'saved' | 'nothing'> {
    if (target.scope !== 'all' && target.scope !== 'files') return 'nothing';
    const config = vscode.workspace.getConfiguration('git', repository.rootUri);
    if (config.get('promptToSaveFilesBeforeCommit') === 'never') return 'nothing';
    const picked =
      target.scope === 'files' &&
      new Set(
        target.files
          .filter((file) => file.kind === 'unstaged')
          .map((file) => path.join(root, file.path)),
      );
    const documents = vscode.workspace.textDocuments.filter(
      ({ isDirty, uri }) =>
        isDirty &&
        uri.scheme === 'file' &&
        (picked
          ? picked.has(uri.fsPath)
          : this.deps.gitApi.getRepository(uri)?.rootUri.fsPath === root),
    );
    if (documents.length === 0) return 'nothing';
    const name = (uri: vscode.Uri) => path.relative(root, uri.fsPath).split(path.sep).join('/');
    const save = 'Save and Commit';
    const without = 'Commit Without Saving';
    const { message, detail } = saveQuestion(documents.map(({ uri }) => name(uri)));
    const choice = await vscode.window.showWarningMessage(
      message,
      { modal: true, detail },
      save,
      without,
    );
    if (choice === without) return 'nothing';
    if (choice !== save) return 'cancel';
    for (const document of documents) {
      if (!(await document.save())) throw new Error(`Couldn’t save ${name(document.uri)}.`);
    }
    return 'saved';
  }

  /** Asks before changing a commit that others may have. */
  private async confirmAmend(root: string): Promise<boolean> {
    const last = await lastCommit(this.deps.git, root);
    if (!last) throw new Error('There’s no commit to amend.');
    const meant = this.drafts.get(root)?.amends;
    if (meant && meant.sha !== last.sha) {
      throw new Error('There’s a newer commit since you checked Amend. Check it again.');
    }
    const remote = await remoteBranchWith(this.deps.git, root, last.sha);
    if (!remote) return true;
    const amend = 'Amend Commit';
    const choice = await vscode.window.showWarningMessage(
      `Amend the commit ${shortSha(last.sha)}, which is already on ${remote}?`,
      {
        modal: true,
        detail: `Amending makes a new commit in its place. ${remote} keeps the old one, so the next push needs a force push.`,
      },
      amend,
    );
    return choice === amend;
  }

  /** The message for a commit made without one in the box; undefined when the user gives up. */
  private async askMessage(
    repository: Repository,
    root: string,
    files: number,
    amend: boolean,
  ): Promise<string | undefined> {
    // As VS Code does: amending without a message keeps the commit's own.
    if (amend) return (await lastCommit(this.deps.git, root))?.message;
    const { HEAD } = repository.state;
    return vscode.window.showInputBox({
      title: `Commit ${plural(files, 'File')}`,
      placeHolder: 'Message',
      prompt: HEAD?.name
        ? `The commit goes on the branch ${HEAD.name}.`
        : detachedSentence(HEAD?.commit),
      value: (await preparedMessage(this.deps.git, root))?.split('\n')[0] ?? '',
      ignoreFocusOut: true,
    });
  }

  /** Runs a command that changes commits, with the buttons off and a progress bar. */
  private async whileRunning<T>(command: () => Promise<T>): Promise<T> {
    this.running = true;
    void this.host.update();
    try {
      return await vscode.window.withProgress({ location: { viewId: 'lineage.changes' } }, command);
    } finally {
      this.running = false;
      void this.host.update();
    }
  }

  /** Shows the repository as it is after a commit. */
  private async reread(repository: Repository, root: string): Promise<void> {
    await repository.status();
    this.last.delete(root);
    await this.host.update({ draft: true });
  }

  /**
   * Reads the last commit again when HEAD moved. Amend then goes off: it was checked for another
   * commit, such as before switching branches. Returns true when that changed the draft.
   */
  private async followHead(root: string, head: string | undefined): Promise<boolean> {
    const known = this.last.get(root);
    if (known && known.head === head) return false;
    const commit = await lastCommit(this.deps.git, root).catch(() => undefined);
    this.last.set(root, { head, ...(commit && { commit }) });
    const draft = this.draft(root);
    if (!draft.amends || draft.amends.sha === commit?.sha) return false;
    const untouched = draft.message.trim() === draft.amends.message;
    this.setDraft(root, { message: untouched ? '' : draft.message, amend: false });
    return true;
  }

  private async readLast(root: string): Promise<LastCommit | undefined> {
    return this.last.get(root)?.commit ?? (await lastCommit(this.deps.git, root));
  }

  /**
   * Puts the message Git prepared for a merge, squash, or cherry-pick in an empty box, once, and
   * takes it out when that's over. Returns true when that changed the draft.
   */
  private async offerPrepared(root: string): Promise<boolean> {
    const message = await preparedMessage(this.deps.git, root).catch(() => undefined);
    const offered = this.prepared.get(root);
    if (message === offered) return false;
    if (message) this.prepared.set(root, message);
    else this.prepared.delete(root);
    const draft = this.draft(root);
    const empty = !draft.message.trim() || draft.message.trim() === offered;
    if (!empty || draft.amend || (!message && !draft.message.trim())) return false;
    this.setDraft(root, { ...draft, message: message ?? '' });
    return true;
  }

  private draft(root: string): StoredDraft {
    return this.drafts.get(root) ?? NO_DRAFT;
  }

  private setDraft(root: string, draft: CommitDraft): void {
    const amends = draft.amend ? this.drafts.get(root)?.amends : undefined;
    const { message, amend } = draft;
    if (message || amend) this.drafts.set(root, { message, amend, ...(amends && { amends }) });
    else this.drafts.delete(root);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveDrafts(), SAVE_DELAY_MS);
  }

  private saveDrafts(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    void this.storage.update(DRAFTS_KEY, Object.fromEntries(this.drafts));
  }

  private requireShown(): ShownChanges {
    const shown = this.host.shown();
    if (!shown) throw new Error('Open a folder with a Git repository first.');
    return shown;
  }
}

/** The listed files a target takes. */
function targetFiles(target: CommitTarget, shown: ShownChanges): ChangedFile[] {
  switch (target.scope) {
    case 'staged':
      return shown.staged;
    case 'all':
      return [
        ...shown.staged,
        ...unstagedToCommit(shown.unstaged, isTrackedOnly(shown.repository)),
      ];
    case 'files':
      return target.files;
    case 'message':
      return [];
  }
}

/** VS Code's setting for what its own Commit takes when nothing is staged. */
export function isTrackedOnly(repository: Repository): boolean {
  const config = vscode.workspace.getConfiguration('git', repository.rootUri);
  return config.get('smartCommitChanges') === 'tracked';
}

/** Says what failed before Git's error. Lineage's own errors are sentences already. */
function failed(what: string, error: unknown): never {
  if (!(error instanceof GitError)) throw error;
  throw new Error(`${what}: ${gitErrorText(error)}`, { cause: error });
}
