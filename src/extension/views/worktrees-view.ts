// The Worktrees view: the repository's worktrees, the ones this window has open first, with each
// one's branch, uncommitted changes, an operation in progress, and the windows that have it open.
// Clicking a worktree shows its commits in the Commits view, and expanding it lists its changed
// files. Its buttons and right-click menu open, lock, and delete worktrees. The view reads Git
// again when files change in the repository's .git folder, and when another window's file says
// what it has open changed (see open-windows.ts).
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ViewMode } from '../../protocol/messages';
import { plural } from '../../protocol/text';
import { dateSource } from '../blame/settings';
import { isOn } from '../features';
import { gitErrorText } from '../git/runner';
import type { Repository } from '../git/vscode-git';
import {
  isConflict,
  pathKey,
  statusLetter,
  type WorktreeFile,
  worktreeFiles,
} from '../git/worktrees';
import * as graphCommands from '../graph/graph-commands';
import { currentRepositoryRoot, type RevisionDeps } from '../revisions/context';
import { shownTime } from '../text/dates';
import { operationSentence } from '../text/operations';
import { detachedSentence } from '../text/refs';
import { trackingSentence } from '../text/tracking';
import type { OpenWindows } from '../worktrees/open-windows';
import * as commands from '../worktrees/worktree-commands';
import {
  loadWorktrees,
  sortWorktrees,
  type WorktreeInfo,
  worktreeDescription,
} from '../worktrees/worktree-info';
import { folderItem, ViewModeSwitch } from './file-folders';
import { arrangeFiles, type FolderNode } from './folder-rows';
import { fileRow } from './items';
import { rowTooltip } from './tooltip';

export type WorktreesNode =
  | { kind: 'worktree'; root: string; info: WorktreeInfo }
  | { kind: 'file'; root: string; info: WorktreeInfo; file: WorktreeFile };

type WorktreeFileNode = WorktreesNode & { kind: 'file' };

/** The view's rows: in a tree, the files are in folder rows. */
type WorktreesRow = WorktreesNode | FolderNode<WorktreeFileNode>;

/** Waits for a burst of changes in .git to end before reading the worktrees again. */
const CHECK_DELAY_MS = 500;

/** The files in a worktree's Git folder that change with its state: HEAD, staging, locks. */
const STATE_FILES =
  '{HEAD,index,locked,MERGE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,BISECT_LOG,rebase-merge,rebase-apply}';

export const SHOW_WORKTREE_COMMITS_COMMAND = 'lineage.worktrees.showCommits';

export class WorktreesView implements vscode.TreeDataProvider<WorktreesRow>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<WorktreesRow | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly changedInGit = new vscode.EventEmitter<void>();
  /**
   * Fires when something may have changed in any of the repository's worktrees, or on any branch,
   * also while the view is hidden.
   */
  readonly onDidChangeInGit = this.changedInGit.event;
  private readonly disposables: vscode.Disposable[] = [];
  /** The .git folders watched, by pathKey. */
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<WorktreesRow>;
  private readonly layout: ViewModeSwitch;
  private root: string | undefined;
  /** Worktrees a check read, for the redraw it starts to show. */
  private loaded: WorktreeInfo[] | undefined;
  /** What the shown worktrees say, to redraw only when it changes. */
  private shownKey: string | undefined;
  /** Set when the worktrees may have changed while the view was hidden. */
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  /**
   * Changes counted with `git status`, by the worktree's pathKey, for worktrees no window has
   * open. Kept until a file changes in the worktree's Git folder or this window gets focus.
   */
  private readonly counted = new Map<string, number>();
  /** The shown worktrees' folders, by the pathKey of their Git folder. */
  private byGitDir = new Map<string, string>();

  constructor(
    private readonly deps: RevisionDeps,
    private readonly windows: OpenWindows,
    storage: vscode.Memento,
  ) {
    this.layout = new ViewModeSwitch('lineage.worktrees.viewMode', storage, () =>
      this.changed.fire(undefined),
    );
    this.view = vscode.window.createTreeView('lineage.worktrees', {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    for (const repository of deps.gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      this.changedInGit,
      this.layout,
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.pickRepository();
        this.changedOutside();
      }),
      deps.gitApi.onDidCloseRepository(() => this.changedOutside()),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
      this.view.onDidChangeVisibility(({ visible }) => {
        if (visible && this.stale) void this.check();
      }),
      windows.onDidChange(() => this.changedOutside()),
      // Edits in a worktree no window has open change nothing in .git: count them again when
      // coming back to this window.
      vscode.window.onDidChangeWindowState(({ focused }) => {
        if (!focused) return;
        this.counted.clear();
        this.changedOutside();
      }),
    );
    this.pickRepository();
  }

  /** Reads everything again, also the changes counted before. */
  refresh(): void {
    this.counted.clear();
    this.loaded = undefined;
    this.changed.fire(undefined);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Lists each worktree's files with their folders, or shows them in a tree of folders. */
  async setViewMode(mode: ViewMode): Promise<void> {
    await this.layout.set(mode);
  }

  getTreeItem(node: WorktreesRow): vscode.TreeItem {
    if (node.kind === 'folder') return folderItem(node);
    return node.kind === 'worktree' ? worktreeItem(node) : fileItem(node, this.layout.mode);
  }

  async getChildren(node?: WorktreesRow): Promise<WorktreesRow[]> {
    const root = this.root;
    if (!root) return [];
    if (node?.kind === 'folder') return node.children;
    if (node) {
      if (node.kind !== 'worktree' || node.info.missing) return [];
      const { info } = node;
      const files = await worktreeFiles(this.deps.git, info.worktree.path);
      return arrangeFiles(
        files.map((file): WorktreeFileNode => ({ kind: 'file', root: node.root, info, file })),
        (row) => row.file.path,
        this.layout.mode,
        `folder:${pathKey(info.worktree.path)}`,
      );
    }
    let infos: WorktreeInfo[];
    try {
      infos = this.loaded ?? (await this.load(root));
    } catch (error) {
      this.view.message = `Couldn’t list the worktrees: ${gitErrorText(error)}`;
      return [];
    } finally {
      this.loaded = undefined;
    }
    if (root !== this.root) return [];
    this.shownKey = infosKey(infos);
    this.view.description =
      this.deps.gitApi.repositories.length > 1 ? path.basename(root) : undefined;
    this.view.message =
      infos.length <= 1
        ? 'No other worktrees. A worktree is another folder of the repository, with another branch checked out.'
        : undefined;
    return infos.map((info) => ({ kind: 'worktree', root, info }));
  }

  /** Opens the worktree, or goes to the window that has it open. */
  async open(node: WorktreesNode): Promise<void> {
    await commands.openWorktree(node.info.worktree.path, 'newWindow');
  }

  async openHere(node: WorktreesNode): Promise<void> {
    await commands.openWorktree(node.info.worktree.path, 'thisWindow');
  }

  async addToWorkspace(node: WorktreesNode): Promise<void> {
    await commands.openWorktree(node.info.worktree.path, 'workspace');
  }

  async openTerminal(node: WorktreesNode): Promise<void> {
    vscode.window.createTerminal({ cwd: node.info.worktree.path, name: node.info.name }).show();
  }

  async revealInOS(node: WorktreesNode): Promise<void> {
    await vscode.commands.executeCommand(
      'revealFileInOS',
      vscode.Uri.file(node.info.worktree.path),
    );
  }

  async compareWithCurrent(node: WorktreesNode): Promise<void> {
    const ref = node.info.worktree.branch;
    if (ref) await graphCommands.compareRefWithCurrent(this.deps, { root: node.root, ref });
  }

  /** Makes a worktree for a branch, picked from a list. */
  async newWorktree(): Promise<void> {
    const root = this.rootForCommand();
    if (!root) return;
    await commands.newWorktree(this.deps, root);
    this.refresh();
  }

  async newBranchWorktree(): Promise<void> {
    const root = this.rootForCommand();
    if (!root) return;
    await commands.newBranchWorktree(this.deps, root);
    this.refresh();
  }

  async switchWorktree(): Promise<void> {
    const root = this.rootForCommand();
    if (root) await commands.switchWorktree(this.deps, this.windows, root);
  }

  async delete(node: WorktreesNode): Promise<void> {
    try {
      await commands.deleteWorktree(this.deps, this.windows, node.root, node.info.worktree.path);
    } finally {
      this.refresh();
    }
  }

  async prune(node: WorktreesNode): Promise<void> {
    try {
      await commands.pruneWorktree(this.deps, node.root, node.info.worktree.path);
    } finally {
      this.refresh();
    }
  }

  async repair(node: WorktreesNode): Promise<void> {
    try {
      await commands.findMovedFolder(this.deps, node.root, node.info.worktree.path);
    } finally {
      this.refresh();
    }
  }

  async lock(node: WorktreesNode): Promise<void> {
    try {
      await commands.lockWithReason(this.deps, node.root, node.info.worktree.path);
    } finally {
      this.refresh();
    }
  }

  async unlock(node: WorktreesNode): Promise<void> {
    try {
      await commands.unlock(this.deps, node.root, node.info.worktree.path);
    } finally {
      this.refresh();
    }
  }

  /** Opens a changed file's diff, compared with the worktree's HEAD. */
  async openFileChange(node: WorktreesNode): Promise<void> {
    if (node.kind !== 'file') return;
    await commands.showWorktreeFileChange(this.deps, node.info.worktree.path, node.file);
  }

  async openFile(node: WorktreesNode): Promise<void> {
    if (node.kind !== 'file') return;
    const uri = vscode.Uri.file(path.join(node.info.worktree.path, node.file.path));
    await vscode.commands.executeCommand('vscode.open', uri);
  }

  /** The view's repository, or the active file's from the Command Palette. */
  private rootForCommand(): string | undefined {
    return this.root ?? currentRepositoryRoot(this.deps.gitApi);
  }

  private async load(root: string): Promise<WorktreeInfo[]> {
    const infos = await loadWorktrees({
      git: this.deps.git,
      root,
      here: this.windows.openHere(),
      windows: this.windows.records,
      counted: (folder) => this.counted.get(pathKey(folder)),
    });
    for (const info of infos) {
      if (info.here || info.elsewhere.length > 0 || info.changes === undefined) continue;
      this.counted.set(pathKey(info.worktree.path), info.changes);
    }
    this.byGitDir = new Map(
      infos.flatMap((info) => (info.gitDir ? [[pathKey(info.gitDir), info.worktree.path]] : [])),
    );
    const source = dateSource();
    return sortWorktrees(infos, (branch) => shownTime(branch, source));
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
    this.loaded = undefined;
    this.changed.fire(undefined);
  }

  /**
   * Watches the repository's .git folder, which its linked worktrees share: Git keeps each
   * worktree's HEAD, staging, and lock there, under worktrees/<name>, and the branches.
   */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    void this.deps.git
      .run(['rev-parse', '--git-common-dir'], { cwd: root })
      .then((output) => {
        const commonDir = path.resolve(root, output.trim());
        const key = pathKey(commonDir);
        if (!output.trim() || this.disposed || this.watched.has(key)) return;
        this.watched.add(key);
        const base = vscode.Uri.file(commonDir);
        const patterns = [
          'worktrees/*',
          `worktrees/*/${STATE_FILES}`,
          STATE_FILES,
          'packed-refs',
          'refs/heads/**',
          'refs/remotes/**',
        ];
        for (const pattern of patterns) {
          const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(base, pattern),
          );
          const changed = (uri: vscode.Uri) => this.gitFileChanged(commonDir, uri);
          this.disposables.push(
            watcher,
            watcher.onDidCreate(changed),
            watcher.onDidChange(changed),
            watcher.onDidDelete(changed),
          );
        }
      })
      .catch(() => undefined);
    this.disposables.push(repository.state.onDidChange(() => this.changedOutside()));
  }

  /** Forgets the counted changes of the worktree whose Git folder had the change. */
  private gitFileChanged(commonDir: string, uri: vscode.Uri): void {
    const parts = path.relative(commonDir, uri.fsPath).split(path.sep);
    const gitDir =
      parts[0] === 'worktrees' && parts[1]
        ? path.join(commonDir, 'worktrees', parts[1])
        : parts[0] === 'refs' || parts[0] === 'packed-refs'
          ? undefined
          : commonDir;
    const folder = gitDir && this.byGitDir.get(pathKey(gitDir));
    if (folder) this.counted.delete(pathKey(folder));
    this.changedOutside();
  }

  private changedOutside(): void {
    if (this.disposed) return;
    this.changedInGit.fire();
    if (!this.view.visible) {
      this.stale = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), CHECK_DELAY_MS);
  }

  /** Redraws when the worktrees differ from the shown ones. */
  private async check(): Promise<void> {
    this.stale = false;
    const root = this.root;
    if (!root) return;
    const infos = await this.load(root).catch(() => undefined);
    if (!infos || root !== this.root || infosKey(infos) === this.shownKey) return;
    this.loaded = infos;
    this.changed.fire(undefined);
  }
}

function infosKey(infos: readonly WorktreeInfo[]): string {
  return JSON.stringify(infos);
}

function worktreeItem(node: WorktreesNode & { kind: 'worktree' }): vscode.TreeItem {
  const { root, info } = node;
  const expandable = !info.missing && info.changes !== 0;
  const item = new vscode.TreeItem(
    info.name,
    expandable ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
  );
  item.id = `worktree:${pathKey(info.worktree.path)}`;
  item.iconPath = new vscode.ThemeIcon(
    commands.worktreeIcon(info),
    info.missing ? new vscode.ThemeColor('list.warningForeground') : undefined,
  );
  item.description = worktreeDescription(info);
  // With the Commits view off, a click expands the worktree.
  const showsCommits = !info.missing && isOn('lineage.views.commits.enabled');
  item.tooltip = worktreeTooltip(root, info, showsCommits);
  if (showsCommits) {
    item.command = {
      command: SHOW_WORKTREE_COMMITS_COMMAND,
      title: 'Show Commits',
      arguments: [node],
    };
  }
  // Menus pick their items by these words: worktree:main:here:missing:locked:branch.
  item.contextValue = [
    'worktree',
    info.worktree.main && 'main',
    info.here && 'here',
    info.missing && 'missing',
    info.worktree.locked !== undefined && 'locked',
    info.worktree.branch && 'branch',
  ]
    .filter(Boolean)
    .join(':');
  return item;
}

function worktreeTooltip(
  root: string,
  info: WorktreeInfo,
  showsCommits: boolean,
): vscode.MarkdownString {
  const { worktree, branch } = info;
  const lines: string[] = [];
  if (info.missing) {
    lines.push(
      'Git can’t find this folder. If it was moved, Repair… tells Git where it is. If it’s on a drive that isn’t connected, Lock… keeps it in Git’s list.',
    );
  } else {
    lines.push(
      worktree.branch
        ? `Branch ${worktree.branch}. ${branch ? trackingSentence(branch) : ''}`.trim()
        : worktree.sha
          ? detachedSentence(worktree.sha)
          : 'No commits yet.',
    );
    if (info.changes !== undefined) {
      lines.push(
        info.changes === 0
          ? 'No uncommitted changes.'
          : `${plural(info.changes, 'file')} with uncommitted changes.`,
      );
    }
    if (info.operation) lines.push(operationSentence(info.operation));
  }
  if (worktree.locked !== undefined) {
    lines.push(worktree.locked ? `Locked: ${worktree.locked}` : 'Locked.');
  }
  if (info.here) lines.push('Open in this window.');
  for (const window of info.elsewhere) {
    const name = window.name ? `the VS Code window “${window.name}”` : 'another VS Code window';
    const unsaved = window.unsaved > 0 ? `, with ${plural(window.unsaved, 'unsaved file')}` : '';
    lines.push(`Open in ${name}${unsaved}.`);
  }
  if (showsCommits) lines.push('Click to show its commits in the Commits view.');
  return rowTooltip({
    title: {
      icon: commands.worktreeIcon(info),
      name: info.name,
      after: worktree.main ? ', the main worktree' : undefined,
    },
    lines: [worktree.path],
    commit: branch,
    root,
    message: branch?.summary,
    facts: lines,
  });
}

function fileItem(node: WorktreeFileNode, mode: ViewMode): vscode.TreeItem {
  const { file } = node;
  const conflict = isConflict(file.xy);
  const item = fileRow(file, {
    id: `file:${pathKey(node.info.worktree.path)}:${file.path}`,
    status: statusLetter(file.xy),
    state: conflict ? 'conflict' : stagedText(file) || undefined,
    withFolder: mode === 'list',
    command: {
      command: 'lineage.worktrees.openFileChange',
      title: 'Open Changes',
      arguments: [node],
    },
  });
  item.contextValue = 'worktreeFile';
  return item;
}

/** "staged" or "partly staged", from Git's two status letters. */
function stagedText(file: WorktreeFile): string {
  const [staged = ' ', unstaged = ' '] = file.xy;
  if (staged === ' ' || staged === '?') return '';
  return unstaged === ' ' ? 'staged' : 'partly staged';
}
