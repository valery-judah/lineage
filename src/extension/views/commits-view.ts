// The Commits view: a branch's commits, its status against the upstream branch, and incoming
// commits. Expanding a commit lists its changed files. The branch is the current one, or that of
// the worktree clicked in the Worktrees view. The view lists all the branch's commits, or only
// its own: those the base branch, such as main, doesn't have, with all the files that differ.
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ViewMode } from '../../protocol/messages';
import { capitalize, joinFacts, plural } from '../../protocol/text';
import { isOn } from '../features';
import type { BranchFile } from '../git/base-branch';
import { commitDetails, listCommits } from '../git/commits';
import { tagsByCommit } from '../git/log';
import { gitErrorText } from '../git/runner';
import type { Repository } from '../git/vscode-git';
import { samePath, sameRepository } from '../git/worktrees';
import { autolinksFor } from '../remotes/issue-links';
import { showComparedFile, showComparison } from '../revisions/compare-refs';
import { firstRepositoryRoot, type RevisionDeps, windowWorktree } from '../revisions/context';
import { WORKING_TREE } from '../revisions/pick';
import { detachedLabel, detachedSentence } from '../text/refs';
import { trackingDescription, trackingSentence } from '../text/tracking';
import {
  type BaseCounts,
  type CommitsContents,
  type CommitsMode,
  type CommitsNode,
  readCommitsContents,
} from './commits-contents';
import { folderItem, ViewModeSwitch } from './file-folders';
import { arrangeFiles, type FolderNode } from './folder-rows';
import { changedFileItem, commitItem, fileRow } from './items';
import { rowTooltip } from './tooltip';

const PAGE_SIZE = 50;

/** Waits for a burst of changes to end before reading the commits again. */
const CHECK_DELAY_MS = 500;

/** The branch that the view compares with; empty for the repository's default branch. */
const BASE_BRANCH_SETTING = 'lineage.views.commits.baseBranch';

/**
 * The commits listed until the title bar's switch changes them, and where the workspace keeps the
 * change. A worktree picked in the Worktrees view has a switch of its own: it's picked to see how
 * it differs, whatever the window's own branch shows.
 */
const MODES = {
  window: { key: 'lineage.commits.mode', initial: 'all' },
  picked: { key: 'lineage.commits.pickedMode', initial: 'own' },
} as const;

export const OPEN_BRANCH_CHANGES_COMMAND = 'lineage.commits.openBranchChanges';
export const OPEN_BRANCH_FILE_COMMAND = 'lineage.commits.openBranchFile';

/** A worktree picked in the Worktrees view. */
export interface PickedWorktree {
  /** The repository's active worktree. */
  root: string;
  /** The picked worktree's folder. */
  folder: string;
}

/** What the view shows. */
interface Shown extends CommitsContents {
  /** Another worktree than this window's own, which the title bar has a button to go back to. */
  otherWorktree: boolean;
}

type ChangedFileNode = CommitsNode & { kind: 'changedFile' };
type CommitFileNode = CommitsNode & { kind: 'file' };

/** The view's rows: in a tree, the files are in folder rows. */
type CommitsRow = CommitsNode | FolderNode<ChangedFileNode> | FolderNode<CommitFileNode>;

export class CommitsView implements vscode.TreeDataProvider<CommitsRow>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<CommitsRow | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly pickedChanged = new vscode.EventEmitter<{
    root: string;
    folder: string | undefined;
  }>();
  /** Fires when a worktree is picked, or without a `folder` when the view is back to `root`. */
  readonly onDidPickWorktree = this.pickedChanged.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<CommitsRow>;
  private readonly layout: ViewModeSwitch;
  /** What the view shows while no worktree is picked, and where commands on commits work. */
  private root: string | undefined;
  /** The folder of the worktree picked in the Worktrees view. */
  private picked: string | undefined;
  private limit = PAGE_SIZE;
  /** Contents a check read, for the redraw it starts to show. */
  private loaded: Shown | undefined;
  private shown: Shown | undefined;
  /** Increases with every read for the view, so a slow, outdated one is dropped. */
  private version = 0;
  /** Set when the contents may have changed while the view was hidden. */
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private readonly deps: RevisionDeps,
    private readonly state: vscode.Memento,
  ) {
    const { gitApi } = deps;
    this.layout = new ViewModeSwitch('lineage.commits.viewMode', state, () => this.redraw());
    this.view = vscode.window.createTreeView('lineage.commits', {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    for (const repository of gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      this.pickedChanged,
      gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        void this.pickRepository();
      }),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => void this.pickRepository()),
      this.view.onDidChangeVisibility(({ visible }) => {
        if (visible && this.stale) void this.check();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(BASE_BRANCH_SETTING)) this.refresh();
      }),
    );
    void this.pickRepository();
  }

  refresh(): void {
    this.limit = PAGE_SIZE;
    this.redraw();
  }

  loadMore(): void {
    this.limit += PAGE_SIZE;
    this.redraw();
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Shows the commits of a worktree, and opens the view when it's collapsed. */
  async showWorktree({ root, folder }: PickedWorktree): Promise<void> {
    this.picked = folder;
    const own = await windowWorktree(this.deps, root);
    // Another worktree was picked meanwhile.
    if (this.picked !== folder) return;
    this.root = own;
    this.pick(folder);
    if (!this.view.visible) await vscode.commands.executeCommand('lineage.commits.focus');
  }

  /** Goes back from another worktree to this window's own. */
  async showThisWindow(): Promise<void> {
    const root = this.activeRoot() ?? this.root;
    if (!root) return;
    this.root = await windowWorktree(this.deps, root);
    this.pick(undefined);
  }

  private pick(folder: string | undefined): void {
    this.picked = folder;
    if (this.root) this.pickedChanged.fire({ root: this.root, folder });
    this.refresh();
  }

  /** The title bar's switch: the branch's own commits, or all of them. */
  async setMode(mode: CommitsMode): Promise<void> {
    await this.state.update(MODES[this.picked ? 'picked' : 'window'].key, mode);
    this.refresh();
  }

  /** Lists the files with their folders, or shows them in a tree of folders. */
  async setViewMode(mode: ViewMode): Promise<void> {
    await this.layout.set(mode);
  }

  /** Opens every file that differs from the base branch on one page. */
  async openChanges(node: CommitsNode): Promise<void> {
    if (node.kind !== 'changes') return;
    const { files, from } = node.since;
    await showComparison(this.deps, node.folder, from, WORKING_TREE, {
      title: changesSince(node.base),
      baseBranch: node.base,
      untracked: files.filter((file) => file.status === 'U'),
    });
  }

  /** Opens one of those files in the diff viewer, which steps through the others. */
  async openChangedFile(node: CommitsNode): Promise<void> {
    if (node.kind !== 'changedFile') return;
    const { files, from } = node.since;
    await showComparedFile(this.deps, node.folder, from, WORKING_TREE, {
      title: changesSince(node.base),
      files,
      index: node.index,
    });
  }

  async openFile(node: CommitsNode): Promise<void> {
    const file = node.kind === 'changedFile' && node.since.files[node.index];
    if (!file) return;
    const uri = vscode.Uri.file(path.join(node.folder, file.path));
    await vscode.commands.executeCommand('vscode.open', uri);
  }

  getTreeItem(node: CommitsRow): vscode.TreeItem {
    const withFolder = this.layout.mode === 'list';
    switch (node.kind) {
      case 'folder':
        return folderItem(node);
      case 'status':
        return statusItem(node);
      case 'operation':
        return operationItem(node);
      case 'incoming': {
        const item = new vscode.TreeItem('Incoming', vscode.TreeItemCollapsibleState.Collapsed);
        item.id = 'incoming';
        item.description = plural(node.count, 'commit');
        item.iconPath = new vscode.ThemeIcon(
          'arrow-circle-down',
          new vscode.ThemeColor('charts.blue'),
        );
        item.tooltip = rowTooltip({
          title: { icon: 'arrow-circle-down', name: 'Incoming' },
          lines: ['Commits on the upstream branch that this branch doesn’t have yet'],
        });
        return item;
      }
      case 'changes':
        return changesItem(node);
      case 'changedFile':
        return branchFileItem(node, node.since.files[node.index] as BranchFile, withFolder);
      case 'newOnBase': {
        const { name } = node.base;
        const item = new vscode.TreeItem(
          `New on ${name}`,
          vscode.TreeItemCollapsibleState.Collapsed,
        );
        item.id = 'newOnBase';
        item.description = plural(node.count, 'commit');
        item.iconPath = new vscode.ThemeIcon('arrow-circle-down');
        item.tooltip = rowTooltip({
          title: { icon: 'arrow-circle-down', name: `New on ${name}` },
          lines: [`Commits on ${name} that this branch doesn’t have yet`],
        });
        return item;
      }
      case 'commit': {
        const item = commitItem(node.root, node.commit, {
          id: `${node.list}:${node.commit.sha}`,
          collapsible: true,
          highlight: node.unpushed,
          tags: node.tags,
          autolinks: autolinksFor(this.deps.gitApi, node.root),
          ...(node.unpushed && { note: 'Not pushed yet' }),
          ...(node.list !== 'branch' && { note: 'Not on this branch yet' }),
        });
        item.contextValue = 'commit';
        return item;
      }
      case 'file':
        return changedFileItem(
          {
            root: node.root,
            sha: node.commit.sha,
            parents: node.commit.parents,
            file: node.file,
            files: node.files,
          },
          `file:${node.list}:${node.commit.sha}:${node.index}`,
          withFolder,
        );
      case 'more': {
        const item = new vscode.TreeItem(
          'Load more commits…',
          vscode.TreeItemCollapsibleState.None,
        );
        item.id = 'more';
        item.iconPath = new vscode.ThemeIcon('ellipsis');
        item.command = { command: 'lineage.commits.loadMore', title: 'Load more commits' };
        return item;
      }
    }
  }

  async getChildren(node?: CommitsRow): Promise<CommitsRow[]> {
    if (!node) return this.topLevel();
    const { mode } = this.layout;
    switch (node.kind) {
      case 'folder':
        return node.children;
      case 'incoming':
        return this.missingCommits(node, 'HEAD..@{upstream}');
      case 'newOnBase':
        return this.missingCommits(node, `HEAD..${node.base.ref}`);
      case 'changes': {
        const { since } = node;
        return arrangeFiles(
          since.files.map(
            (_, index): ChangedFileNode => ({
              kind: 'changedFile',
              folder: node.folder,
              base: node.base,
              since,
              index,
            }),
          ),
          (row) => since.files[row.index]?.path ?? '',
          mode,
          'folder:changes',
        );
      }
      case 'commit': {
        const { commit } = node;
        const details = await commitDetails(this.deps.git, node.root, commit.sha);
        return arrangeFiles(
          details.files.map(
            (file, index): CommitFileNode => ({
              kind: 'file',
              root: node.root,
              commit,
              list: node.list,
              index,
              file,
              files: details.files,
            }),
          ),
          (row) => row.file.path,
          mode,
          `folder:${node.list}:${commit.sha}`,
        );
      }
      default:
        return [];
    }
  }

  /** The commits in `range`, for a group of commits that the branch doesn't have. */
  private async missingCommits(
    node: CommitsNode & { kind: 'incoming' | 'newOnBase' },
    range: string,
  ): Promise<CommitsNode[]> {
    const [commits, tags] = await Promise.all([
      listCommits(this.deps.git, node.folder, { revision: range, limit: 200 }),
      tagsByCommit(this.deps.git, node.root),
    ]);
    return commits.map((commit) => ({
      kind: 'commit',
      root: node.root,
      commit,
      unpushed: false,
      list: node.kind,
      tags: tags.get(commit.sha) ?? [],
    }));
  }

  private async topLevel(): Promise<CommitsNode[]> {
    this.leaveDeleted();
    const root = this.root;
    if (!root) return [];
    const version = ++this.version;
    const { loaded } = this;
    this.loaded = undefined;
    const contents = loaded ?? (await this.load(root, this.picked));
    // Something else is to be shown by now.
    if (version !== this.version) return contents.nodes;
    this.shown = contents;
    this.view.description = contents.description;
    this.view.message = contents.message;
    setContext('lineage.commits.mode', contents.mode);
    setContext('lineage.commits.otherWorktree', contents.otherWorktree);
    return contents.nodes;
  }

  /** Goes back to this window's worktree when the one shown was deleted. */
  private leaveDeleted(): void {
    const { root, picked } = this;
    if (!root || existsSync(picked ?? root)) return;
    if (!picked) this.root = firstRepositoryRoot(this.deps.gitApi);
    this.picked = undefined;
    this.loaded = undefined;
    if (this.root) this.pickedChanged.fire({ root: this.root, folder: undefined });
  }

  private async load(root: string, picked: string | undefined): Promise<Shown> {
    const folder = picked ?? root;
    const otherWorktree = !samePath(folder, await windowWorktree(this.deps, root));
    const { key, initial } = MODES[picked ? 'picked' : 'window'];
    try {
      const contents = await readCommitsContents(this.deps.git, {
        root,
        folder,
        otherWorktree,
        mode: this.state.get<CommitsMode>(key, initial),
        baseBranch: baseBranchSetting(root),
        limit: this.limit,
        operations: isOn('lineage.merge.enabled'),
      });
      return { ...contents, otherWorktree };
    } catch (error) {
      const message = `Couldn’t read the commits: ${gitErrorText(error)}`;
      return { nodes: [], description: path.basename(folder), message, otherWorktree };
    }
  }

  private redraw(): void {
    this.version++;
    this.loaded = undefined;
    this.changed.fire(undefined);
  }

  /**
   * Something changed in the repository, in any of its worktrees. Reads again what `watch` doesn't
   * tell about: another worktree's commits, the files that differ, and the base branch.
   */
  changedOutside(): void {
    if (this.disposed || (!this.picked && this.shown?.mode !== 'own')) return;
    if (!this.view.visible) {
      this.stale = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), CHECK_DELAY_MS);
  }

  /** Redraws when the contents differ from the shown ones. */
  private async check(): Promise<void> {
    this.stale = false;
    const { root, picked, version } = this;
    if (!root) return;
    if (!existsSync(picked ?? root)) {
      this.redraw();
      return;
    }
    const contents = await this.load(root, picked);
    if (version !== this.version) return;
    if (JSON.stringify(contents) === JSON.stringify(this.shown)) return;
    this.loaded = contents;
    this.changed.fire(undefined);
  }

  /** The repository of the active editor's file, when it's in one. */
  private activeRoot(): string | undefined {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repository = uri?.scheme === 'file' ? this.deps.gitApi.getRepository(uri) : null;
    return repository?.rootUri.fsPath;
  }

  /**
   * Shows the repository of the active editor's file. Stays on it while no file is active, such as
   * on a commit's page.
   */
  private async pickRepository(): Promise<void> {
    const { git, gitApi } = this.deps;
    const active = this.activeRoot();
    const { picked } = this;
    if (picked) {
      // It stays for the repository's other files too.
      if (!active || (await sameRepository(git, active, picked))) return;
      // Another file or worktree was picked meanwhile.
      if (this.picked !== picked || this.activeRoot() !== active) return;
    }
    const root = active ?? this.root ?? firstRepositoryRoot(gitApi);
    if (root === this.root) return;
    this.root = root;
    if (picked) this.pick(undefined);
    else this.refresh();
  }

  /** Refreshes when the repository's HEAD, branch, or upstream changes. */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    let last = stateKey(repository);
    this.disposables.push(
      repository.state.onDidChange(() => {
        const key = stateKey(repository);
        if (key === last) return;
        last = key;
        if (root === this.root) this.refresh();
      }),
    );
  }
}

function stateKey(repository: Repository): string {
  const head = repository.state.HEAD;
  const conflicts = repository.state.mergeChanges?.length ?? 0;
  return `${head?.name}|${head?.commit}|${head?.upstream?.name}|${head?.ahead}|${head?.behind}|${conflicts}`;
}

/** The branch that the settings name for the repository; empty when they leave it to Lineage. */
function baseBranchSetting(root: string): string {
  const config = vscode.workspace.getConfiguration(undefined, vscode.Uri.file(root));
  const value = config.get<unknown>(BASE_BRANCH_SETTING);
  return typeof value === 'string' ? value.trim() : '';
}

const contexts = new Map<string, unknown>();

/** Sets a key that the view's buttons in package.json check. */
function setContext(key: string, value: unknown): void {
  if (contexts.has(key) && contexts.get(key) === value) return;
  contexts.set(key, value);
  void vscode.commands.executeCommand('setContext', key, value);
}

/** What the row, the page it opens, and the diff viewer's list of files are called. */
function changesSince(base: string): string {
  return `Changes since ${base}`;
}

function changesItem(node: CommitsNode & { kind: 'changes' }): vscode.TreeItem {
  const { base, since } = node;
  const label = changesSince(base);
  const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.Collapsed);
  // The same for every worktree, so the files stay listed when another worktree is picked.
  item.id = 'changes';
  const uncommitted = since.files.filter((file) => file.state).length;
  item.description = joinFacts(
    plural(since.files.length, 'file'),
    uncommitted > 0 && `${uncommitted} uncommitted`,
  );
  item.iconPath = new vscode.ThemeIcon('diff-multiple');
  item.tooltip = rowTooltip({
    title: { icon: 'diff-multiple', name: label },
    lines: [`Files that differ from where the branch left ${base}, also the uncommitted ones`],
    facts: ['Click to see all the changes on one page.'],
  });
  item.command = {
    command: OPEN_BRANCH_CHANGES_COMMAND,
    title: 'Open All Changes',
    arguments: [node],
  };
  return item;
}

function branchFileItem(node: CommitsNode, file: BranchFile, withFolder: boolean): vscode.TreeItem {
  const item = fileRow(file, {
    id: `change:${file.path}`,
    status: file.state === 'conflict' ? '!' : file.status,
    counts: { added: file.added, deleted: file.deleted },
    state: file.state,
    withFolder,
    command: { command: OPEN_BRANCH_FILE_COMMAND, title: 'Open Changes', arguments: [node] },
  });
  item.contextValue = file.status === 'D' ? 'deletedBranchFile' : 'branchFile';
  return item;
}

function operationItem(node: {
  folder: string;
  title: string;
  step?: string | undefined;
  conflicts: number;
}): vscode.TreeItem {
  const item = new vscode.TreeItem(node.title, vscode.TreeItemCollapsibleState.None);
  item.id = 'operation';
  const resolved = node.conflicts === 0;
  item.description = joinFacts(
    node.step,
    resolved ? 'conflicts resolved' : plural(node.conflicts, 'conflicted file'),
  );
  item.iconPath = new vscode.ThemeIcon(
    'git-merge',
    new vscode.ThemeColor(resolved ? 'charts.green' : 'charts.orange'),
  );
  item.tooltip = rowTooltip({
    title: { icon: 'git-merge', name: node.title },
    lines: [node.step && capitalize(node.step)],
    facts: [
      resolved
        ? 'Every conflict is resolved. Click to continue or abort.'
        : 'Click to see the conflicted files, merge them, or abort.',
    ],
  });
  item.command = {
    command: 'lineage.showConflicts',
    title: 'Show Merge Conflicts',
    arguments: [node.folder],
  };
  return item;
}

function statusItem(node: CommitsNode & { kind: 'status' }): vscode.TreeItem {
  const { status, worktree, since } = node;
  const label = status.branch ?? detachedLabel(status.head ?? '');
  const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
  item.id = 'status';
  item.iconPath = new vscode.ThemeIcon(status.branch ? 'git-branch' : 'debug-disconnect');
  if (!status.branch) {
    item.tooltip = rowTooltip({
      facts: [detachedSentence(status.head), since && sinceSentence(since)],
    });
    return item;
  }
  const tracking = status.goneUpstream
    ? { ...status, upstream: status.goneUpstream, upstreamGone: true }
    : status;
  item.description = trackingDescription(tracking);
  item.tooltip = rowTooltip({
    title: {
      icon: 'git-branch',
      name: status.branch,
      after: worktree ? `, checked out in ${worktree}` : ', the current branch',
    },
    facts: [trackingSentence(tracking), since && sinceSentence(since)],
  });
  return item;
}

/** "3 commits that main doesn’t have. main has 2 commits that this branch doesn’t." */
function sinceSentence({ base, ahead, behind }: BaseCounts): string {
  const own = `${ahead === 0 ? 'No commits' : plural(ahead, 'commit')} that ${base} doesn’t have.`;
  return behind === 0
    ? own
    : `${own} ${base} has ${plural(behind, 'commit')} that this branch doesn’t.`;
}
