// The Commits view: the current branch's commits, its status against the upstream branch, and
// incoming commits. Expanding a commit lists its changed files.
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  capitalize,
  joinFacts,
  operationHeading,
  operationStep,
  plural,
} from '../../protocol/text';
import { isOn } from '../features';
import {
  type BranchStatus,
  branchStatus,
  type ChangedFile,
  type Commit,
  commitDetails,
  listCommits,
  revList,
} from '../git/commits';
import { tagsByCommit } from '../git/log';
import type { GitRunner } from '../git/runner';
import type { GitApi, Repository } from '../git/vscode-git';
import { readConflictedFiles, readOperation } from '../merge/conflict-state';
import { autolinksFor } from '../remotes/issue-links';
import { detachedLabel, detachedSentence } from '../text/refs';
import { trackingDescription, trackingSentence } from '../text/tracking';
import { changedFileItem, commitItem } from './items';
import { rowTooltip } from './tooltip';

const PAGE_SIZE = 50;

type Node =
  | { kind: 'status'; root: string; status: BranchStatus }
  /** A merge, rebase, cherry-pick, or revert in progress. */
  | { kind: 'operation'; root: string; title: string; step?: string; conflicts: number }
  | { kind: 'incoming'; root: string; count: number }
  | {
      kind: 'commit';
      root: string;
      commit: Commit;
      unpushed: boolean;
      incoming: boolean;
      tags: string[];
    }
  | {
      kind: 'file';
      root: string;
      commit: Commit;
      index: number;
      file: ChangedFile;
      /** All files of the commit, so the diff viewer can step through them. */
      files: ChangedFile[];
    }
  | { kind: 'more'; root: string };

export class CommitsView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<Node>;
  private root: string | undefined;
  private limit = PAGE_SIZE;

  constructor(
    private readonly git: GitRunner,
    private readonly gitApi: GitApi,
  ) {
    this.view = vscode.window.createTreeView('lineage.commits', {
      treeDataProvider: this,
      showCollapseAll: true,
    });
    for (const repository of gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.pickRepository();
      }),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
    );
    this.pickRepository();
  }

  refresh(): void {
    this.limit = PAGE_SIZE;
    this.changed.fire(undefined);
  }

  loadMore(): void {
    this.limit += PAGE_SIZE;
    this.changed.fire(undefined);
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.kind) {
      case 'status':
        return statusItem(node.status);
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
      case 'commit': {
        const item = commitItem(node.root, node.commit, {
          id: `${node.incoming ? 'incoming' : 'commit'}:${node.commit.sha}`,
          collapsible: true,
          highlight: node.unpushed,
          tags: node.tags,
          autolinks: autolinksFor(this.gitApi, node.root),
          ...(node.unpushed && { note: 'Not pushed yet' }),
          ...(node.incoming && { note: 'Not on this branch yet' }),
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
          `file:${node.commit.sha}:${node.index}`,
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

  async getChildren(node?: Node): Promise<Node[]> {
    const root = this.root;
    if (!root) return [];
    if (!node) return this.topLevel(root);
    if (node.kind === 'incoming') {
      const [commits, tags] = await Promise.all([
        listCommits(this.git, root, { revision: 'HEAD..@{upstream}', limit: 200 }),
        tagsByCommit(this.git, root),
      ]);
      return commits.map((commit) => ({
        kind: 'commit',
        root,
        commit,
        unpushed: false,
        incoming: true,
        tags: tags.get(commit.sha) ?? [],
      }));
    }
    if (node.kind === 'commit') {
      const details = await commitDetails(this.git, root, node.commit.sha);
      return details.files.map((file, index) => ({
        kind: 'file',
        root,
        commit: node.commit,
        index,
        file,
        files: details.files,
      }));
    }
    return [];
  }

  private async topLevel(root: string): Promise<Node[]> {
    const status = await branchStatus(this.git, root);
    this.view.description = path.basename(root);
    if (!status.head) {
      this.view.message = 'This repository has no commits yet.';
      return [];
    }
    this.view.message = undefined;

    const [commits, unpushed, tags] = await Promise.all([
      listCommits(this.git, root, { revision: 'HEAD', limit: this.limit + 1 }),
      status.upstream && status.ahead > 0
        ? revList(this.git, root, '@{upstream}..HEAD').then((shas) => new Set(shas))
        : Promise.resolve(new Set<string>()),
      tagsByCommit(this.git, root),
    ]);
    const nodes: Node[] = [];
    const operation = isOn('lineage.merge.enabled')
      ? await readOperation(this.git, root)
      : undefined;
    if (operation) {
      const conflicts = (await readConflictedFiles(this.git, root)).length;
      nodes.push({
        kind: 'operation',
        root,
        title: operationHeading(operation),
        step: operationStep(operation),
        conflicts,
      });
    }
    nodes.push({ kind: 'status', root, status });
    if (status.behind > 0) nodes.push({ kind: 'incoming', root, count: status.behind });
    for (const commit of commits.slice(0, this.limit)) {
      nodes.push({
        kind: 'commit',
        root,
        commit,
        unpushed: unpushed.has(commit.sha),
        incoming: false,
        tags: tags.get(commit.sha) ?? [],
      });
    }
    if (commits.length > this.limit) nodes.push({ kind: 'more', root });
    return nodes;
  }

  /** Shows the repository of the active editor's file, or the first open repository. */
  private pickRepository(): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repository =
      (uri?.scheme === 'file' ? this.gitApi.getRepository(uri) : null) ??
      this.gitApi.repositories[0];
    const root = repository?.rootUri.fsPath;
    if (root === this.root) return;
    this.root = root;
    this.refresh();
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

function operationItem(node: {
  root: string;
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
    arguments: [node.root],
  };
  return item;
}

function statusItem(status: BranchStatus): vscode.TreeItem {
  const label = status.branch ?? detachedLabel(status.head ?? '');
  const item = new vscode.TreeItem(label, vscode.TreeItemCollapsibleState.None);
  item.id = 'status';
  item.iconPath = new vscode.ThemeIcon(status.branch ? 'git-branch' : 'debug-disconnect');
  if (!status.branch) {
    item.tooltip = rowTooltip({ facts: [detachedSentence(status.head)] });
    return item;
  }
  const tracking = status.goneUpstream
    ? { ...status, upstream: status.goneUpstream, upstreamGone: true }
    : status;
  item.description = trackingDescription(tracking);
  item.tooltip = rowTooltip({
    title: { icon: 'git-branch', name: status.branch, after: ', the current branch' },
    facts: [trackingSentence(tracking)],
  });
  return item;
}
