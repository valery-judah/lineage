// The Stashes view: the repository's stashes, newest first. Expanding a stash lists its files.
// Its inline buttons apply and pop a stash, and its right-click menu also drops it or makes a
// branch from it; the title bar stashes the current changes.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ViewMode } from '../../protocol/messages';
import { joinFacts, shortSha } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import { isOn } from '../features';
import { gitErrorText } from '../git/runner';
import {
  type ApplyResult,
  applyStash,
  branchExists,
  branchFromStash,
  dropStash,
  listStashes,
  PartlyDoneError,
  type PushResult,
  pathList,
  pushStash,
  type Stash,
  type StashFile,
  type StashScope,
  stashFiles,
  stashShas,
} from '../git/stashes';
import { isSupportedGitVersion, parseGitVersion } from '../git/version';
import type { Repository } from '../git/vscode-git';
import { validBranchName } from '../graph/graph-commands';
import { showConflicts } from '../merge/merge-tool';
import type { RevisionDeps } from '../revisions/context';
import { openStashFile, showStashDetails, stashName } from '../revisions/stash-changes';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';
import { detachedDescription } from '../text/refs';
import { folderItem, ViewModeSwitch } from './file-folders';
import { arrangeFiles, type FolderNode } from './folder-rows';
import { listedFileItem } from './items';
import { rowTooltip } from './tooltip';

export type StashesNode =
  | { kind: 'stash'; root: string; stash: Stash }
  | {
      kind: 'file';
      root: string;
      stash: Stash;
      file: StashFile;
      /** All files of the stash, so the diff viewer can step through them. */
      files: StashFile[];
    };

type StashFileNode = StashesNode & { kind: 'file' };

/** The view's rows: in a tree, the files are in folder rows. */
type StashesRow = StashesNode | FolderNode<StashFileNode>;

export const OPEN_STASH_COMMAND = 'lineage.stashes.open';
export const OPEN_STASH_FILE_COMMAND = 'lineage.stashes.openFile';

/** Waits for the Git extension's status updates to settle before reading the list again. */
const CHECK_DELAY_MS = 500;

/** `git stash push --staged` came in Git 2.35. */
const STAGED_STASH_GIT = { major: 2, minor: 35, patch: 0 };

const NOTHING_TO_STASH: Record<StashScope, string> = {
  tracked: 'There are no changes to tracked files to stash.',
  untracked: 'There are no changes to stash.',
  staged: 'There are no staged changes to stash.',
};

export class StashesView implements vscode.TreeDataProvider<StashesRow>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<StashesRow | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<StashesRow>;
  private readonly layout: ViewModeSwitch;
  private root: string | undefined;
  /** The SHAs of the listed stashes, to redraw only when the list changes. */
  private shownKey: string | undefined;
  /** Set when the list may have changed while the view was hidden. */
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stagedSupported: Promise<boolean> | undefined;
  /** The stash command running now, so that a second click waits for the first. */
  private running: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly deps: RevisionDeps,
    storage: vscode.Memento,
  ) {
    this.layout = new ViewModeSwitch('lineage.stashes.viewMode', storage, () => this.refresh());
    this.view = vscode.window.createTreeView('lineage.stashes', {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    for (const repository of deps.gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      this.layout,
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.pickRepository();
      }),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
      this.view.onDidChangeVisibility(({ visible }) => {
        if (visible && this.stale) void this.check();
      }),
    );
    this.pickRepository();
  }

  refresh(): void {
    this.changed.fire(undefined);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Lists each stash's files with their folders, or shows them in a tree of folders. */
  async setViewMode(mode: ViewMode): Promise<void> {
    await this.layout.set(mode);
  }

  getTreeItem(node: StashesRow): vscode.TreeItem {
    if (node.kind === 'folder') return folderItem(node);
    return node.kind === 'stash' ? stashItem(node) : stashFileItem(node, this.layout.mode);
  }

  async getChildren(node?: StashesRow): Promise<StashesRow[]> {
    const root = this.root;
    if (!root) return [];
    if (node?.kind === 'folder') return node.children;
    if (node?.kind === 'stash') {
      const { stash } = node;
      const files = await stashFiles(this.deps.git, root, stash);
      return arrangeFiles(
        files.map((file): StashFileNode => ({ kind: 'file', root, stash, file, files })),
        (row) => row.file.path,
        this.layout.mode,
        `stash:${stash.sha}`,
      );
    }
    if (node) return [];
    const stashes = await listStashes(this.deps.git, root);
    if (root !== this.root) return [];
    this.shownKey = stashes.map((stash) => stash.sha).join(' ');
    this.view.description =
      this.deps.gitApi.repositories.length > 1 ? path.basename(root) : undefined;
    this.view.message = stashes.length === 0 ? 'No stashes.' : undefined;
    return stashes.map((stash) => ({ kind: 'stash', root, stash }));
  }

  /** The stash's page: its message and every file it changed. */
  async open(node: StashesNode): Promise<void> {
    await showStashDetails(this.deps, node.root, node.stash);
  }

  /** One file's change in the diff viewer, which can step through the stash's other files. */
  async openFile(node: StashesNode): Promise<void> {
    if (node.kind !== 'file') return;
    await openStashFile(this.deps, node.root, node.stash, node.files)(node.file);
  }

  /** Applies the stash to the working tree; `pop` also drops it when there are no conflicts. */
  async apply(node: StashesNode, pop: boolean): Promise<void> {
    const { root, stash } = node;
    const result = await this.run(`Couldn’t ${pop ? 'pop' : 'apply'} the stash`, () =>
      applyStash(this.deps.git, root, stash, pop),
    );
    if (result.conflicts.length === 0) {
      vscode.window.setStatusBarMessage(
        `${pop ? 'Popped' : 'Applied'} the stash “${stash.message}”`,
        4000,
      );
      return;
    }
    await this.warnOfConflicts(
      root,
      `${pop ? 'Popping' : 'Applying'} the stash left conflicts in ${pathList(result.conflicts)}.`,
      result,
      pop,
    );
  }

  async drop(node: StashesNode): Promise<void> {
    const { root, stash } = node;
    const drop = 'Drop Stash';
    const choice = await vscode.window.showWarningMessage(
      `Drop the stash “${stash.message}”?`,
      { modal: true, detail: 'Its changes are deleted. Apply it first to keep them.' },
      drop,
    );
    if (choice !== drop) return;
    await this.run('Couldn’t drop the stash', () => dropStash(this.deps.git, root, stash.sha));
  }

  /**
   * Makes a branch at the commit the stash was made on, switches to it, and applies and drops
   * the stash there. There the stash applies without conflicts, unless staged changes that
   * moved to the branch with you touch the same lines.
   */
  async branch(node: StashesNode): Promise<void> {
    const { root, stash } = node;
    const valid = validBranchName(this.deps, root);
    const input = await vscode.window.showInputBox({
      title: `New Branch from Stash “${stash.message}”`,
      prompt: `The branch starts at ${shortSha(stash.base)}, the commit the stash was made on. It’s checked out, and the stash is applied there and dropped.`,
      validateInput: async (value) =>
        (await valid(value)) ??
        ((await branchExists(this.deps.git, root, value.trim()))
          ? `The branch ${value.trim()} already exists.`
          : undefined),
    });
    const name = input?.trim();
    if (!name) return;
    const result = await this.run('Couldn’t make a branch from the stash', () =>
      branchFromStash(this.deps.git, root, stash, name),
    );
    if (result.conflicts.length === 0) {
      vscode.window.setStatusBarMessage(
        `Made the branch ${name} from the stash “${stash.message}”`,
        4000,
      );
      return;
    }
    await this.warnOfConflicts(
      root,
      `Made the branch ${name}, but applying the stash there left conflicts in ${pathList(result.conflicts)}.`,
      result,
      true,
    );
  }

  /**
   * Runs a stash command after the one running now, then reads the list again. An error that
   * says Git did part of the command is shown as it is; others start with `failed`.
   */
  private async run<T>(failed: string, command: () => Promise<T>): Promise<T> {
    const running = this.running.then(command);
    this.running = running.catch(() => undefined);
    try {
      return await running;
    } catch (error) {
      if (error instanceof PartlyDoneError) throw error;
      throw new Error(`${failed}: ${gitErrorText(error)}`, { cause: error });
    } finally {
      this.refresh();
    }
  }

  /**
   * Names the files a stash left with conflicts and offers the conflicts page. Git keeps a stash
   * that left conflicts (`kept`); it can be dropped once they're resolved, unless Git left out
   * its untracked files.
   */
  private async warnOfConflicts(
    root: string,
    text: string,
    { untrackedLeft }: ApplyResult,
    kept: boolean,
  ): Promise<void> {
    const one = untrackedLeft.length === 1;
    const after =
      untrackedLeft.length > 0
        ? ` Git didn’t put back its untracked ${one ? 'file' : 'files'} ${pathList(untrackedLeft)}, so keep the stash: it still has ${one ? 'it' : 'them'}.`
        : kept
          ? ' The stash is kept; drop it once they’re resolved.'
          : '';
    const show = 'Show Conflicts';
    const choice = await vscode.window.showWarningMessage(
      `${text}${after}`,
      ...(isOn('lineage.merge.enabled') ? [show] : []),
    );
    if (choice === show) await showConflicts(this.deps, root);
  }

  /** Puts the changes away in a new stash: asks what to stash, then for a message. */
  async stashChanges(): Promise<void> {
    const root = this.root;
    if (!root) throw new Error('Open a folder with a Git repository first.');
    const scopes: (vscode.QuickPickItem & { scope: StashScope })[] = [
      {
        label: 'Tracked Files',
        detail: 'Changes to files Git tracks. Untracked files stay.',
        scope: 'tracked',
      },
      {
        label: 'Tracked and Untracked Files',
        detail: 'Also files Git doesn’t track yet. Ignored files stay.',
        scope: 'untracked',
      },
    ];
    if (await this.supportsStagedStash(root)) {
      scopes.push({
        label: 'Staged Changes',
        detail: 'Only what’s staged. Unstaged changes stay.',
        scope: 'staged',
      });
    }
    const picked = await vscode.window.showQuickPick(scopes, {
      title: 'Stash Changes',
      placeHolder: 'What to stash',
    });
    if (!picked) return;
    const message = await vscode.window.showInputBox({
      title: `Stash Changes: ${picked.label}`,
      prompt: 'A message for the stash. Leave it empty for Git’s own: the branch and last commit.',
    });
    if (message === undefined) return;
    const result: PushResult = await this.run('Couldn’t stash the changes', () =>
      pushStash(this.deps.git, root, message.trim(), picked.scope),
    );
    if (!result.stashed) {
      void vscode.window.showInformationMessage(NOTHING_TO_STASH[picked.scope]);
    } else if (result.changesLeft) {
      void vscode.window.showWarningMessage(
        `Git made the stash with all the changes, but couldn’t take some of them out of the working tree: ${result.changesLeft}`,
      );
    }
  }

  private supportsStagedStash(root: string): Promise<boolean> {
    this.stagedSupported ??= this.deps.git
      .run(['--version'], { cwd: root })
      .then((output) => {
        const version = parseGitVersion(output);
        return version !== undefined && isSupportedGitVersion(version, STAGED_STASH_GIT);
      })
      .catch(() => false);
    return this.stagedSupported;
  }

  /** Shows the repository of the active editor's file, or the first open repository. */
  private pickRepository(): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repository =
      (uri?.scheme === 'file' ? this.deps.gitApi.getRepository(uri) : null) ??
      (this.root ? null : this.deps.gitApi.repositories[0]);
    const root = repository?.rootUri.fsPath;
    if (!root || root === this.root) return;
    this.root = root;
    this.shownKey = undefined;
    this.refresh();
  }

  /**
   * Reads the list again after the Git extension sees a change in the repository, such as
   * `git stash` run in a terminal. The stash list isn't part of the extension's state.
   */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    this.disposables.push(
      repository.state.onDidChange(() => {
        if (root !== this.root) return;
        if (!this.view.visible) {
          this.stale = true;
          return;
        }
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.check(), CHECK_DELAY_MS);
      }),
    );
  }

  /** Redraws when the stash list differs from the listed one. */
  private async check(): Promise<void> {
    this.stale = false;
    const root = this.root;
    if (!root) return;
    const key = await stashShas(this.deps.git, root)
      .then((shas) => shas.join(' '))
      .catch(() => undefined);
    if (root === this.root && key !== this.shownKey) this.refresh();
  }
}

function stashItem(node: StashesNode & { kind: 'stash' }): vscode.TreeItem {
  const { stash } = node;
  const item = new vscode.TreeItem(
    stash.message || '(no message)',
    vscode.TreeItemCollapsibleState.Collapsed,
  );
  const locale = vscode.env.language;
  const time = shownTime(stash, dateSource());
  item.id = `stash:${stash.sha}`;
  const madeOn = stash.branch ?? (stash.detached ? detachedDescription(stash.base) : undefined);
  const ago = relativeTime(time, Date.now(), locale);
  item.description = joinFacts(madeOn, ago);
  item.iconPath = new vscode.ThemeIcon('git-stash');

  item.tooltip = rowTooltip({
    title: {
      icon: 'git-stash',
      name: stashName(stash),
      after: ` · ${joinFacts(madeOn, `${ago} (${absoluteDate(time, locale, dateFormat())})`)}`,
    },
    message: stash.message,
    facts: [`Made on top of ${shortSha(stash.base)}.`, stash.untracked && 'With untracked files.'],
  });

  item.contextValue = 'stash';
  item.command = { command: OPEN_STASH_COMMAND, title: 'Show Stash', arguments: [node] };
  return item;
}

function stashFileItem(node: StashFileNode, mode: ViewMode): vscode.TreeItem {
  const { stash, file } = node;
  const item = listedFileItem(
    file,
    file.untracked ? 'U' : file.status,
    `stash:${stash.sha}:${file.untracked ? 'untracked' : 'tracked'}:${file.path}`,
    { command: OPEN_STASH_FILE_COMMAND, title: 'Open Changes', arguments: [node] },
    mode === 'list',
  );
  item.contextValue = 'stashFile';
  return item;
}
