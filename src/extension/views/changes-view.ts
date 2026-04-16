// The Changes view at the top of the Lineage sidebar, arranged as VS Code's Source Control view: a
// message box, the commit button with its menu, and the files with staged and unstaged changes in
// two groups. A partly staged file is in both. The files are a list or, as VS Code's View as Tree
// shows them, a tree of folders. Clicking a file opens its staged or unstaged diff; the buttons and
// menus of a row act on its files, or on all selected ones. It's a webview, since a tree view
// can't have a message box in it (src/webview/changes-list). CommitBox does the commits.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  ChangesAction,
  ChangesListData,
  CommitScope,
  ExtensionToWebview,
  ListedFilesRef,
  ViewMode,
  WebviewToExtension,
} from '../../protocol/messages';
import { listedFileId } from '../../protocol/text';
import { isOn } from '../features';
import { gitErrorText } from '../git/runner';
import type { Repository } from '../git/vscode-git';
import { log, logDebug, logFailure, showFailure } from '../log';
import { showConflicts } from '../merge/merge-tool';
import type { RevisionDeps } from '../revisions/context';
import { type ChangedFile, changedFiles, discardQuestion } from '../staging/changed-files';
import {
  discardFiles,
  showStagedChanges,
  showUnstagedChanges,
  stageFiles,
  unstageFiles,
} from '../staging/staging';
import { FileIconTheme } from '../theme/file-icons';
import { getWebviewHtml, webviewResourceRoots } from '../webviews/html';
import { receivePageMessage } from '../webviews/page-messages';
import { CommitBox, type CommitTarget, isTrackedOnly, type ShownChanges } from './commit-box';
import { ViewModeSwitch } from './file-folders';

export const CHANGES_VIEW_ID = 'lineage.changes';

/** The switch of the message box and the commit button. */
const COMMIT_BOX_SETTING = 'lineage.commitBox.enabled';

/** What the commit button's menu passes to its commands, from the page's data-vscode-context. */
export interface CommitMenuRef extends ListedFilesRef {
  /** What the commit button commits. */
  scope: CommitScope;
}

export class ChangesView implements vscode.WebviewViewProvider, vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly box: CommitBox;
  private readonly icons = new FileIconTheme(log);
  private readonly layout: ViewModeSwitch;
  private readonly iconsLoaded: Promise<void>;
  private view: vscode.WebviewView | undefined;
  private repository: Repository | undefined;
  /** The repository whose draft the page shows. */
  private sentRoot: string | undefined;
  /** The page's message box is out of date. */
  private draftDue = false;
  /** Increases with every update, so a slow, outdated one can't replace a newer one. */
  private version = 0;
  /** The error the page shows, as the output channel has it; undefined while the files show. */
  private failure: string | undefined;

  constructor(
    private readonly deps: RevisionDeps,
    storage: vscode.Memento,
  ) {
    const { gitApi } = deps;
    this.box = new CommitBox(
      deps,
      {
        shown: () => this.shown(),
        boxVisible: () => this.view?.visible === true && isOn(COMMIT_BOX_SETTING),
        update: (options) => this.update(options),
      },
      storage,
    );
    for (const repository of gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.box,
      this.icons,
      this.icons.onDidChange(() => {
        this.allowIcons();
        void this.update();
      }),
      gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.pickRepository();
        // With several repositories, the view's title names the one it shows.
        void this.update();
      }),
      gitApi.onDidCloseRepository((repository) => {
        if (repository.rootUri.fsPath === this.repository?.rootUri.fsPath) {
          this.repository = undefined;
          this.pickRepository();
        }
        void this.update();
      }),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('git.smartCommitChanges') ||
          event.affectsConfiguration(COMMIT_BOX_SETTING)
        ) {
          void this.update();
        }
      }),
    );
    const stateChanged = gitApi.onDidChangeState?.(() => void this.update());
    if (stateChanged) this.disposables.push(stateChanged);
    this.layout = new ViewModeSwitch('lineage.changes.viewMode', storage, () => void this.update());
    this.disposables.push(this.layout);
    this.pickRepository();
    // Without the icons, the files still show.
    this.iconsLoaded = this.icons.load().catch((error: unknown) => {
      logFailure('Couldn’t read the file icon theme.', error);
    });
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  async resolveWebviewView(view: vscode.WebviewView): Promise<void> {
    const start = Date.now();
    logDebug(`Changes view: opening; it’s ${visibility(view)}.`);
    // Allowing the icon theme's folder later would load the page again.
    await this.iconsLoaded;
    this.view = view;
    this.allowIcons();
    view.webview.html = getWebviewHtml(view.webview, this.deps.extensionUri, 'changesList');
    logDebug(
      `Changes view: the page is loading, ${Date.now() - start} ms later; it’s ${visibility(view)}.`,
    );
    view.webview.onDidReceiveMessage((message: WebviewToExtension) => {
      void this.receive(message).catch(showFailure);
    });
    view.onDidChangeVisibility(() => {
      logDebug(`Changes view: ${visibility(view)}.`);
      // The page missed the messages sent while it was hidden.
      this.draftDue = true;
      void this.update();
    });
    view.onDidDispose(() => {
      logDebug('Changes view: closed.');
      if (this.view === view) this.view = undefined;
    });
  }

  /** Reads the status again. */
  async refresh(): Promise<void> {
    await this.repository?.status();
    await this.update();
  }

  /** Does what a row's button or menu says with its files. */
  async act(action: ChangesAction, ref: ListedFilesRef | undefined): Promise<void> {
    if (!ref) return;
    const files = this.listed(ref);
    switch (action) {
      case 'open':
        return this.open(ref.root, files[0]);
      case 'openFile':
        return this.openFile(ref.root, files[0]);
      case 'stage':
        return this.stage(ref.root, ofKind(files, 'unstaged'));
      case 'unstage':
        return this.unstage(ref.root, ofKind(files, 'staged'));
      case 'discard':
        return this.discard(ref.root, ofKind(files, 'unstaged'));
    }
  }

  /** Commits the staged files, or every change. */
  async commit(scope: 'staged' | 'all' | 'message'): Promise<void> {
    await this.box.commit({ scope });
  }

  /** Commits only these files: staged versions of staged ones, the files on disk of unstaged ones. */
  async commitFiles(ref: ListedFilesRef | undefined): Promise<void> {
    if (ref) await this.box.commit({ scope: 'files', files: this.listed(ref) });
  }

  /**
   * Commits what the commit button commits, then pushes or syncs with the command of VS Code's Git
   * extension. It publishes a new branch, asks what needs asking, and shows Git's errors.
   */
  async commitAnd(command: 'git.push' | 'git.sync', ref: CommitMenuRef | undefined): Promise<void> {
    const repository = this.repository;
    if (!ref || !repository || !(await this.box.commit(this.target(ref)))) return;
    await vscode.commands.executeCommand(command, repository.rootUri);
  }

  /** Turns Amend on or off: it changes what the commit button does. */
  async setAmend(amend: boolean): Promise<void> {
    await this.box.setAmend(amend);
  }

  async undoCommit(): Promise<void> {
    await this.box.undo();
  }

  /** Lists the files with their folders, or shows them in a tree of folders. */
  async setViewMode(mode: ViewMode): Promise<void> {
    await this.layout.set(mode);
  }

  private async receive(message: WebviewToExtension): Promise<void> {
    if (receivePageMessage('Changes view', message)) return;
    switch (message.type) {
      case 'ready':
        logDebug('Changes view: the page is ready for the files.');
        this.draftDue = true;
        return this.update();
      case 'changesAction':
        return this.act(message.action, message);
      case 'commitDraft':
        return this.box.changeDraft(message.root, message.draft);
      case 'commit':
        // The view switched to another repository in the meantime: its button said something else.
        if (this.shown()?.root !== message.root) return;
        await this.box.commit(this.target(message), message.draft);
        return;
      case 'openConflicts': {
        const root = this.shown()?.root;
        if (root) await showConflicts(this.deps, root);
        return;
      }
      case 'openFolder':
        await vscode.commands.executeCommand('vscode.openFolder');
    }
  }

  private target(ref: CommitMenuRef): CommitTarget {
    const { scope } = ref;
    return scope === 'selected' ? { scope: 'files', files: this.listed(ref) } : { scope };
  }

  /** The files a message or a menu names, as they're listed now. */
  private listed(ref: ListedFilesRef): ChangedFile[] {
    const shown = this.shown();
    if (shown?.root !== ref.root) return [];
    const ids = new Set(ref.files);
    return [...shown.staged, ...shown.unstaged].filter((file) => ids.has(listedFileId(file)));
  }

  /** What's listed now; undefined without a repository. */
  private shown(): ShownChanges | undefined {
    const repository = this.repository;
    if (!repository) return undefined;
    const root = repository.rootUri.fsPath;
    return {
      repository,
      root,
      staged: changedFiles(repository.state, root, 'staged'),
      unstaged: changedFiles(repository.state, root, 'unstaged'),
    };
  }

  /** Opens a file's staged or unstaged diff. */
  private async open(root: string, file: ChangedFile | undefined): Promise<void> {
    if (!file) return;
    const uri = vscode.Uri.file(path.join(root, file.path));
    if (file.kind === 'staged') await showStagedChanges(this.deps, uri);
    else await showUnstagedChanges(this.deps, uri);
  }

  /** Opens the file in the editor. */
  private async openFile(root: string, file: ChangedFile | undefined): Promise<void> {
    if (!file) return;
    if (file.status === 'D') {
      void vscode.window.showInformationMessage(`${file.path} is deleted.`);
      return;
    }
    await vscode.commands.executeCommand(
      'vscode.open',
      vscode.Uri.file(path.join(root, file.path)),
    );
  }

  private async stage(root: string, files: readonly ChangedFile[]): Promise<void> {
    await stageFiles(
      this.deps,
      root,
      files.map((file) => file.path),
    );
    await this.refresh();
  }

  /** A renamed file's old path is unstaged too. */
  private async unstage(root: string, files: readonly ChangedFile[]): Promise<void> {
    await unstageFiles(
      this.deps,
      root,
      files.flatMap((file) => (file.previousPath ? [file.path, file.previousPath] : [file.path])),
    );
    await this.refresh();
  }

  /** Discards the changes of unstaged files, after asking. */
  private async discard(root: string, files: readonly ChangedFile[]): Promise<void> {
    if (files.length === 0) return;
    const question = discardQuestion(files);
    const choice = await vscode.window.showWarningMessage(
      question.message,
      { modal: true, detail: question.detail },
      question.button,
    );
    if (choice !== question.button) return;
    await discardFiles(
      this.deps,
      root,
      files.filter((file) => file.status !== 'U').map((file) => file.path),
      files.filter((file) => file.status === 'U').map((file) => file.path),
    );
    await this.refresh();
  }

  /**
   * Sends what's listed; also the draft, when the page's message box is out of date. When that
   * fails, the page shows the error in place of the files.
   */
  private async update(options?: { draft: boolean }): Promise<void> {
    if (options?.draft) this.draftDue = true;
    const version = ++this.version;
    try {
      await this.send(version);
      this.failure = undefined;
    } catch (error) {
      // A newer update shows what's true now.
      if (version === this.version) await this.fail(error);
    }
  }

  private async send(version: number): Promise<void> {
    if (!this.view?.visible) {
      logDebug(`Changes view: not updated, since it’s ${this.view ? 'hidden' : 'not open'}.`);
      return;
    }
    const shown = this.shown();
    if (!shown) {
      this.sentRoot = undefined;
      // Until VS Code has looked for repositories, there may be one.
      if (this.deps.gitApi.state === 'uninitialized') {
        logDebug('Changes view: waiting for Git to find the repositories.');
        return;
      }
      const delivered = await this.post({ type: 'showNoRepository' });
      logDebug(`Changes view: sent "no repository", ${deliveredText(delivered)}.`);
      return;
    }
    if (await this.box.follow(shown)) this.draftDue = true;
    // A newer update sends everything.
    if (version !== this.version || !this.view) return;
    const { root } = shown;
    const withDraft = this.draftDue || this.sentRoot !== root;
    this.draftDue = false;
    this.sentRoot = root;
    this.view.description =
      this.deps.gitApi.repositories.length > 1 ? path.basename(root) : undefined;
    const delivered = await this.post({
      type: 'showChangesList',
      data: this.listData(shown, this.view.webview),
      ...(withDraft && { draft: this.box.draftFor(root) }),
    });
    logDebug(
      `Changes view: sent ${shown.staged.length} staged and ${shown.unstaged.length} unstaged files${withDraft ? ' with the message' : ''}, ${deliveredText(delivered)}.`,
    );
  }

  /** Shows the error in the page, and writes it to the output channel once while it lasts. */
  private async fail(error: unknown): Promise<void> {
    const message = gitErrorText(error);
    if (message !== this.failure) logFailure('Couldn’t list the changes.', error);
    this.failure = message;
    // The draft may not have reached the page.
    this.draftDue = true;
    // The page may be gone.
    await this.post({ type: 'showChangesError', message }).catch(() => undefined);
  }

  private listData(shown: ShownChanges, webview: vscode.Webview): ChangesListData {
    const { root, repository } = shown;
    const { HEAD, mergeChanges, remotes } = repository.state;
    const { lastCommit, running } = this.box.state(root);
    const files = [...shown.staged, ...shown.unstaged];
    const viewMode = this.layout.mode;
    const paths = files.map((file) => file.path);
    const { byPath, byFolder, icons } = this.icons.iconsFor(
      paths,
      webview,
      viewMode === 'tree' ? foldersOf(paths) : [],
    );
    return {
      root,
      files: files.map((file) => {
        const icon = byPath.get(file.path);
        return { ...file, ...(icon !== undefined && { icon }) };
      }),
      icons,
      folderIcons: byFolder,
      viewMode,
      commitBox: isOn(COMMIT_BOX_SETTING),
      ...(HEAD?.name && { branch: HEAD.name }),
      trackedOnly: isTrackedOnly(repository),
      conflicts: mergeChanges?.length ?? 0,
      remote: remotes.length > 0,
      ...(lastCommit && {
        lastCommit: { sha: lastCommit.sha, subject: lastCommit.message.split('\n')[0] ?? '' },
      }),
      running,
    };
  }

  /** Lets the page load the icon theme's files. VS Code loads the page again when this changes. */
  private allowIcons(): void {
    if (!this.view) return;
    this.view.webview.options = {
      enableScripts: true,
      localResourceRoots: [...webviewResourceRoots(this.deps.extensionUri), ...this.icons.roots],
    };
  }

  /** Shows the repository of the active editor's file, or the first open repository. */
  private pickRepository(): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repository =
      (uri?.scheme === 'file' ? this.deps.gitApi.getRepository(uri) : null) ??
      this.repository ??
      this.deps.gitApi.repositories[0];
    // The Git extension gives out a new object for a repository each time: compare folders.
    if (repository?.rootUri.fsPath === this.repository?.rootUri.fsPath) return;
    this.repository = repository;
    void this.update();
  }

  /** Updates the view when the shown repository changes: its files, or a commit made elsewhere. */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    this.disposables.push(
      repository.state.onDidChange(() => {
        if (root === this.repository?.rootUri.fsPath) void this.update();
      }),
    );
  }

  /** False when the page didn't get the message. */
  private async post(message: ExtensionToWebview): Promise<boolean> {
    return (await this.view?.webview.postMessage(message)) ?? false;
  }
}

function visibility(view: vscode.WebviewView): string {
  return view.visible ? 'visible' : 'hidden';
}

function deliveredText(delivered: boolean): string {
  return delivered ? 'delivered' : 'not delivered';
}

function ofKind(files: readonly ChangedFile[], kind: ChangedFile['kind']): ChangedFile[] {
  return files.filter((file) => file.kind === kind);
}

/** Every folder the files are in, with the folders around them: "src" and "src/views". */
function foldersOf(paths: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const path of paths) {
    for (let slash = path.indexOf('/'); slash > 0; slash = path.indexOf('/', slash + 1)) {
      folders.add(path.slice(0, slash));
    }
  }
  return [...folders];
}
