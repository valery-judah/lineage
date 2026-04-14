// The Branches view: the local branches, the current one first and the others by their last
// commit, newest first, with how far each is from its upstream branch. Expanding a branch lists
// its commits, as the Commits view lists the current branch's. Its buttons and right-click menu
// check out, merge, rebase, compare, and make, rename, or delete branches.
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { ViewMode } from '../../protocol/messages';
import { joinFacts, plural } from '../../protocol/text';
import { dateSource } from '../blame/settings';
import {
  type Branch,
  branchExists,
  type DeletedBranch,
  deleteBranch,
  parseBranches,
  readBranchRecords,
  renameBranch,
  restoreBranch,
  sortBranches,
  unmergedCommits,
} from '../git/branches';
import { type ChangedFile, type Commit, commitDetails, listCommits, revList } from '../git/commits';
import { tagsByCommit } from '../git/log';
import { gitErrorText } from '../git/runner';
import type { Repository } from '../git/vscode-git';
import * as graphCommands from '../graph/graph-commands';
import { autolinksFor } from '../remotes/issue-links';
import { showComparison } from '../revisions/compare-refs';
import type { RevisionDeps } from '../revisions/context';
import { WORKING_TREE } from '../revisions/pick';
import { relativeTime, shownTime } from '../text/dates';
import { trackingDescription, trackingSentence } from '../text/tracking';
import { newWorktree } from '../worktrees/worktree-commands';
import { folderItem, ViewModeSwitch } from './file-folders';
import { arrangeFiles, type FolderNode } from './folder-rows';
import { changedFileItem, commitItem } from './items';
import { rowTooltip } from './tooltip';

type BranchNode = { kind: 'branch'; root: string; branch: Branch };

export type BranchesNode =
  | BranchNode
  /** The commits on the branch's upstream that the branch doesn't have. */
  | { kind: 'incoming'; root: string; branch: Branch }
  | {
      kind: 'commit';
      root: string;
      branch: Branch;
      commit: Commit;
      unpushed: boolean;
      incoming: boolean;
      tags: string[];
    }
  | {
      kind: 'file';
      root: string;
      branch: Branch;
      commit: Commit;
      index: number;
      file: ChangedFile;
      /** All files of the commit, so the diff viewer can step through them. */
      files: ChangedFile[];
    }
  | { kind: 'more'; root: string; branch: Branch };

type BranchFileNode = BranchesNode & { kind: 'file' };

/** The view's rows: in a tree, a commit's files are in folder rows. */
type BranchesRow = BranchesNode | FolderNode<BranchFileNode>;

const PAGE_SIZE = 50;

/** Waits for the Git extension's status updates to settle before reading the branches again. */
const CHECK_DELAY_MS = 500;

export class BranchesView implements vscode.TreeDataProvider<BranchesRow>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<BranchesRow | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<BranchesRow>;
  private readonly layout: ViewModeSwitch;
  private root: string | undefined;
  /** What Git listed for the shown branches, to redraw only when it changes. */
  private shownKey: string | undefined;
  /** Set when the branches may have changed while the view was hidden. */
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  /** How many commits each branch lists, by branch name, after Load more. */
  private readonly limits = new Map<string, number>();

  constructor(
    private readonly deps: RevisionDeps,
    storage: vscode.Memento,
  ) {
    this.layout = new ViewModeSwitch('lineage.branches.viewMode', storage, () => this.refresh());
    this.view = vscode.window.createTreeView('lineage.branches', {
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
    this.disposed = true;
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Lists each commit's files with their folders, or shows them in a tree of folders. */
  async setViewMode(mode: ViewMode): Promise<void> {
    await this.layout.set(mode);
  }

  getTreeItem(node: BranchesRow): vscode.TreeItem {
    switch (node.kind) {
      case 'folder':
        return folderItem(node);
      case 'branch':
        return branchItem(node.root, node.branch);
      case 'incoming': {
        const { branch } = node;
        const item = new vscode.TreeItem('Incoming', vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `incoming:${branch.name}`;
        item.description = plural(branch.behind, 'commit');
        item.iconPath = new vscode.ThemeIcon(
          'arrow-circle-down',
          new vscode.ThemeColor('charts.blue'),
        );
        item.tooltip = rowTooltip({
          title: { icon: 'arrow-circle-down', name: 'Incoming' },
          lines: [`Commits on ${branch.upstream} that ${branch.name} doesn’t have yet`],
        });
        return item;
      }
      case 'commit': {
        const item = commitItem(node.root, node.commit, {
          id: `${node.incoming ? 'incoming' : 'commit'}:${node.branch.name}:${node.commit.sha}`,
          collapsible: true,
          highlight: node.unpushed,
          tags: node.tags,
          autolinks: autolinksFor(this.deps.gitApi, node.root),
          ...(node.unpushed && { note: 'Not pushed yet' }),
          ...(node.incoming && { note: `Not on ${node.branch.name} yet` }),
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
          `file:${node.branch.name}:${node.commit.sha}:${node.index}`,
          this.layout.mode === 'list',
        );
      case 'more': {
        const item = new vscode.TreeItem(
          'Load more commits…',
          vscode.TreeItemCollapsibleState.None,
        );
        item.id = `more:${node.branch.name}`;
        item.iconPath = new vscode.ThemeIcon('ellipsis');
        item.command = {
          command: 'lineage.branches.loadMore',
          title: 'Load more commits',
          arguments: [node],
        };
        return item;
      }
    }
  }

  async getChildren(node?: BranchesRow): Promise<BranchesRow[]> {
    const root = this.root;
    if (!root) return [];
    if (!node) return this.topLevel(root);
    switch (node.kind) {
      case 'folder':
        return node.children;
      case 'branch':
        return this.branchCommits(node);
      case 'incoming': {
        const { branch } = node;
        if (!branch.upstreamRef) return [];
        const [commits, tags] = await Promise.all([
          listCommits(this.deps.git, node.root, {
            revision: `refs/heads/${branch.name}..${branch.upstreamRef}`,
            limit: 200,
          }),
          tagsByCommit(this.deps.git, node.root),
        ]);
        return commits.map((commit) => ({
          kind: 'commit',
          root: node.root,
          branch,
          commit,
          unpushed: false,
          incoming: true,
          tags: tags.get(commit.sha) ?? [],
        }));
      }
      case 'commit': {
        const { branch, commit } = node;
        const details = await commitDetails(this.deps.git, node.root, commit.sha);
        return arrangeFiles(
          details.files.map(
            (file, index): BranchFileNode => ({
              kind: 'file',
              root: node.root,
              branch,
              commit,
              index,
              file,
              files: details.files,
            }),
          ),
          (row) => row.file.path,
          this.layout.mode,
          `folder:${node.incoming ? 'incoming' : 'commit'}:${branch.name}:${commit.sha}`,
        );
      }
      default:
        return [];
    }
  }

  private async topLevel(root: string): Promise<BranchesNode[]> {
    const records = await readBranchRecords(this.deps.git, root);
    if (root !== this.root) return [];
    this.shownKey = records;
    const source = dateSource();
    const branches = sortBranches(parseBranches(records), (branch) => shownTime(branch, source));
    this.view.description =
      this.deps.gitApi.repositories.length > 1 ? path.basename(root) : undefined;
    this.view.message = branches.length === 0 ? 'No branches yet.' : undefined;
    return branches.map((branch) => ({ kind: 'branch', root, branch }));
  }

  /** The branch's commits, newest first, after its incoming commits. */
  private async branchCommits({ root, branch }: BranchNode): Promise<BranchesNode[]> {
    const limit = this.limits.get(branch.name) ?? PAGE_SIZE;
    const ref = `refs/heads/${branch.name}`;
    const upstream = branch.upstreamGone ? undefined : branch.upstreamRef;
    const [commits, unpushed, tags] = await Promise.all([
      listCommits(this.deps.git, root, { revision: ref, limit: limit + 1 }),
      upstream && branch.ahead > 0
        ? revList(this.deps.git, root, `${upstream}..${ref}`).then((shas) => new Set(shas))
        : Promise.resolve(new Set<string>()),
      tagsByCommit(this.deps.git, root),
    ]);
    const nodes: BranchesNode[] = [];
    if (upstream && branch.behind > 0) nodes.push({ kind: 'incoming', root, branch });
    for (const commit of commits.slice(0, limit)) {
      nodes.push({
        kind: 'commit',
        root,
        branch,
        commit,
        unpushed: unpushed.has(commit.sha),
        incoming: false,
        tags: tags.get(commit.sha) ?? [],
      });
    }
    if (commits.length > limit) nodes.push({ kind: 'more', root, branch });
    return nodes;
  }

  loadMore(node: BranchesNode): void {
    const { name } = node.branch;
    this.limits.set(name, (this.limits.get(name) ?? PAGE_SIZE) + PAGE_SIZE);
    this.refresh();
  }

  /**
   * Checks out the branch. Git checks out a branch in one worktree at a time, so for a branch
   * checked out in another worktree, offers to open that worktree instead.
   */
  async checkOut(node: BranchesNode): Promise<void> {
    const { root, branch } = node;
    if (branch.current) return;
    if (branch.worktree) {
      await offerWorktree(branch.name, branch.worktree);
      return;
    }
    await graphCommands.switchToRef(this.deps, { root, ref: branch.name, refKind: 'branch' });
    this.refresh();
  }

  /** Makes a branch at the branch, or at HEAD from the view's title bar, and checks it out. */
  async newBranch(node?: BranchesNode): Promise<void> {
    const root = node?.root ?? this.root;
    if (!root) throw new Error('Open a folder with a Git repository first.');
    const ref = node?.branch.name ?? (await currentBranchName(this.deps, root)) ?? 'HEAD';
    await graphCommands.createBranchAt(this.deps, { root, ref });
    this.refresh();
  }

  /** Checks the branch out in a new worktree, in a folder of its own, and opens it. */
  async openInNewWorktree(node: BranchesNode): Promise<void> {
    try {
      await newWorktree(this.deps, node.root, node.branch.name);
    } finally {
      this.refresh();
    }
  }

  async merge(node: BranchesNode): Promise<void> {
    await graphCommands.mergeRefIntoCurrent(this.deps, { root: node.root, ref: node.branch.name });
    this.refresh();
  }

  async rebase(node: BranchesNode): Promise<void> {
    await graphCommands.rebaseCurrentOntoRef(this.deps, { root: node.root, ref: node.branch.name });
    this.refresh();
  }

  async compareWithCurrent(node: BranchesNode): Promise<void> {
    await graphCommands.compareRefWithCurrent(this.deps, {
      root: node.root,
      ref: node.branch.name,
    });
  }

  async compareWithWorkingTree(node: BranchesNode): Promise<void> {
    await showComparison(this.deps, node.root, node.branch.name, WORKING_TREE);
  }

  async showInGraph(node: BranchesNode): Promise<void> {
    await vscode.commands.executeCommand('lineage.graph.showCommit', {
      root: node.root,
      sha: node.branch.sha,
    });
  }

  async rename(node: BranchesNode): Promise<void> {
    const { root, branch } = node;
    const valid = graphCommands.validBranchName(this.deps, root);
    const input = await vscode.window.showInputBox({
      title: `Rename Branch ${branch.name}`,
      value: branch.name,
      validateInput: async (value) => {
        const name = value.trim();
        if (name === branch.name) return undefined;
        // A name that differs only in case is the same branch where file names ignore case.
        const sameName = name.toLowerCase() === branch.name.toLowerCase();
        return (
          (await valid(value)) ??
          (!sameName && (await branchExists(this.deps.git, root, name))
            ? `The branch ${name} already exists.`
            : undefined)
        );
      },
    });
    const name = input?.trim();
    if (!name || name === branch.name) return;
    try {
      await renameBranch(this.deps.git, root, branch.name, name);
    } catch (error) {
      throw new Error(`Couldn’t rename the branch ${branch.name}: ${gitErrorText(error)}`, {
        cause: error,
      });
    } finally {
      this.refresh();
    }
    vscode.window.setStatusBarMessage(`Renamed ${branch.name} to ${name}`, 4000);
  }

  /**
   * Deletes the branch, asking first when it has commits that `git branch -d` would refuse to
   * lose. The message afterwards can bring the branch back, with its upstream.
   */
  async delete(node: BranchesNode): Promise<void> {
    const { root, branch } = node;
    if (branch.current) {
      void vscode.window.showInformationMessage(
        `Check out another branch before deleting ${branch.name}.`,
      );
      return;
    }
    if (branch.worktree) {
      void vscode.window.showInformationMessage(
        `The branch ${branch.name} is checked out in the worktree at ${branch.worktree}. Check out another branch there, or remove the worktree, before deleting it.`,
      );
      return;
    }
    const { count, upstream } = await unmergedCommits(this.deps.git, root, branch);
    let force = false;
    if (count > 0) {
      const into = upstream ?? (await currentBranchName(this.deps, root)) ?? 'HEAD';
      const remove = 'Delete';
      const choice = await vscode.window.showWarningMessage(
        `The branch ${branch.name} has ${count === 1 ? 'a commit' : `${count} commits`} that ${into} doesn’t have. Delete it anyway?`,
        {
          modal: true,
          detail: 'Restore, in the message that follows, brings the branch back.',
        },
        remove,
      );
      if (choice !== remove) return;
      force = true;
    }
    let deleted: DeletedBranch;
    try {
      deleted = await deleteBranch(this.deps.git, root, branch.name, force);
    } catch (error) {
      throw new Error(`Couldn’t delete the branch ${branch.name}: ${gitErrorText(error)}`, {
        cause: error,
      });
    } finally {
      this.refresh();
    }
    const restore = 'Restore';
    const choice = await vscode.window.showInformationMessage(
      `Deleted the branch ${branch.name}.`,
      restore,
    );
    if (choice !== restore) return;
    try {
      await restoreBranch(this.deps.git, root, deleted);
    } catch (error) {
      throw new Error(`Couldn’t restore the branch ${branch.name}: ${gitErrorText(error)}`, {
        cause: error,
      });
    } finally {
      this.refresh();
    }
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
    this.limits.clear();
    this.refresh();
  }

  /**
   * Reads the branches again after a change in the repository, such as a commit, a fetch, or a
   * branch made in a terminal. The Git extension reads the status again for changes at the top of
   * the .git folder; Git writes branches below it, in refs/heads, so those are watched here.
   */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    this.disposables.push(repository.state.onDidChange(() => this.changedOutside(root)));
    void this.watchRefs(root);
  }

  private async watchRefs(root: string): Promise<void> {
    // Linked worktrees share the branches of the main one, in its .git folder.
    const output = await this.deps.git
      .run(['rev-parse', '--git-common-dir'], { cwd: root })
      .catch(() => undefined);
    if (!output?.trim() || this.disposed) return;
    const gitDir = vscode.Uri.file(path.resolve(root, output.trim()));
    for (const pattern of ['packed-refs', 'refs/heads/**', 'refs/remotes/**']) {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(gitDir, pattern),
      );
      const changed = () => this.changedOutside(root);
      this.disposables.push(
        watcher,
        watcher.onDidCreate(changed),
        watcher.onDidChange(changed),
        watcher.onDidDelete(changed),
      );
    }
  }

  private changedOutside(root: string): void {
    if (root !== this.root) return;
    if (!this.view.visible) {
      this.stale = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), CHECK_DELAY_MS);
  }

  /** Redraws when the branches differ from the listed ones. */
  private async check(): Promise<void> {
    this.stale = false;
    const root = this.root;
    if (!root) return;
    const key = await readBranchRecords(this.deps.git, root).catch(() => undefined);
    if (root === this.root && key !== this.shownKey) this.refresh();
  }
}

async function currentBranchName(deps: RevisionDeps, root: string): Promise<string | undefined> {
  const name = await deps.git
    .run(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root })
    .catch(() => '');
  return name.trim() || undefined;
}

async function offerWorktree(name: string, worktree: string): Promise<void> {
  if (!existsSync(worktree)) {
    void vscode.window.showInformationMessage(
      `Git lists the branch ${name} as checked out in a worktree at ${worktree}, which is gone. “git worktree prune” removes the worktree from Git’s list.`,
    );
    return;
  }
  const open = 'Open Worktree';
  const choice = await vscode.window.showInformationMessage(
    `The branch ${name} is checked out in the worktree at ${worktree}. Git checks out a branch in one worktree at a time.`,
    open,
  );
  if (choice === open) {
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(worktree), {
      forceNewWindow: true,
    });
  }
}

function branchItem(root: string, branch: Branch): vscode.TreeItem {
  const item = new vscode.TreeItem(branch.name, vscode.TreeItemCollapsibleState.Collapsed);
  const locale = vscode.env.language;
  const time = shownTime(branch, dateSource());
  item.id = `branch:${branch.name}`;
  item.iconPath = new vscode.ThemeIcon(branch.current ? 'check' : 'git-branch');
  item.description = joinFacts(
    trackingDescription(branch),
    branch.worktree && `in ${path.basename(branch.worktree)}`,
    relativeTime(time, Date.now(), locale),
  );

  item.tooltip = rowTooltip({
    title: {
      icon: branch.current ? 'check' : 'git-branch',
      name: branch.name,
      after: branch.current ? ', the current branch' : undefined,
    },
    commit: branch,
    root,
    message: branch.summary,
    facts: [
      trackingSentence(branch),
      branch.worktree && {
        icon: 'folder',
        text: `Checked out in ${path.basename(branch.worktree)}`,
      },
    ],
  });

  item.contextValue = branch.current
    ? 'currentBranch'
    : branch.worktree
      ? 'worktreeBranch'
      : 'branch';
  return item;
}
