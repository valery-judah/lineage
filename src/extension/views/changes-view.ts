// The Changes view: the files with staged and unstaged changes, in two groups, as in PyCharm's
// Commit window with its staging area on. A partly staged file is in both. Clicking a file opens
// its staged or unstaged diff; + and − stage or unstage a file or a whole group, and ↶ discards
// the unstaged changes of a file or of the Unstaged group.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { StagingKind } from '../../protocol/messages';
import { plural } from '../../protocol/text';
import type { Repository } from '../git/vscode-git';
import type { RevisionDeps } from '../revisions/context';
import { type ChangedFile, changedFiles, discardQuestion } from '../staging/changed-files';
import {
  discardFiles,
  showStagedChanges,
  showUnstagedChanges,
  stageFiles,
  unstageFiles,
} from '../staging/staging';
import { fileRow } from './items';
import { rowTooltip } from './tooltip';

export type ChangesNode =
  | { kind: 'group'; root: string; group: StagingKind; files: ChangedFile[] }
  | { kind: 'file'; root: string; file: ChangedFile };

export const OPEN_CHANGED_FILE_COMMAND = 'lineage.changes.open';

const GROUP_NAMES: Record<StagingKind, string> = { staged: 'Staged', unstaged: 'Unstaged' };

export class ChangesView implements vscode.TreeDataProvider<ChangesNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private readonly view: vscode.TreeView<ChangesNode>;
  private repository: Repository | undefined;
  /** The lists last shown, so a status change that leaves them the same doesn't redraw. */
  private shownKey = '';

  constructor(private readonly deps: RevisionDeps) {
    this.view = vscode.window.createTreeView('lineage.changes', { treeDataProvider: this });
    for (const repository of deps.gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.pickRepository();
      }),
      // Follow the repository of the file being edited.
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
    );
    this.pickRepository();
  }

  /** Reads the status again; the view follows when VS Code's Git extension reports it. */
  async refresh(): Promise<void> {
    await this.repository?.status();
    this.redraw();
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Opens a file's staged or unstaged diff. */
  async open(node: ChangesNode): Promise<void> {
    if (node.kind !== 'file') return;
    const uri = changedFileUri(node);
    if (node.file.kind === 'staged') await showStagedChanges(this.deps, uri);
    else await showUnstagedChanges(this.deps, uri);
  }

  /** Opens the file in the editor. */
  async openFile(node: ChangesNode): Promise<void> {
    if (node.kind !== 'file') return;
    if (node.file.status === 'D') {
      void vscode.window.showInformationMessage(`${node.file.path} is deleted.`);
      return;
    }
    await vscode.commands.executeCommand('vscode.open', changedFileUri(node));
  }

  /** Stages a file, or every file of the Unstaged group. */
  async stage(node: ChangesNode): Promise<void> {
    await stageFiles(
      this.deps,
      node.root,
      nodeFiles(node).map((file) => file.path),
    );
    await this.refresh();
  }

  /** Discards the unstaged changes of a file, or of every file of the Unstaged group, after asking. */
  async discard(node: ChangesNode): Promise<void> {
    const files = nodeFiles(node);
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
      node.root,
      files.filter((file) => file.status !== 'U').map((file) => file.path),
      files.filter((file) => file.status === 'U').map((file) => file.path),
    );
    await this.refresh();
  }

  /** Unstages a file, or every file of the Staged group. A renamed file's old path goes too. */
  async unstage(node: ChangesNode): Promise<void> {
    const paths = nodeFiles(node).flatMap((file) =>
      file.previousPath ? [file.path, file.previousPath] : [file.path],
    );
    await unstageFiles(this.deps, node.root, paths);
    await this.refresh();
  }

  getTreeItem(node: ChangesNode): vscode.TreeItem {
    return node.kind === 'group' ? groupItem(node) : fileItem(node);
  }

  getChildren(node?: ChangesNode): ChangesNode[] {
    const repository = this.repository;
    if (!repository) return [];
    const root = repository.rootUri.fsPath;
    if (node?.kind === 'group') return node.files.map((file) => ({ kind: 'file', root, file }));
    if (node) return [];
    const staged = changedFiles(repository.state, root, 'staged');
    const unstaged = changedFiles(repository.state, root, 'unstaged');
    this.shownKey = listKey(staged, unstaged);
    this.view.description =
      this.deps.gitApi.repositories.length > 1 ? path.basename(root) : undefined;
    this.view.message =
      staged.length + unstaged.length === 0 ? 'No staged or unstaged changes.' : undefined;
    if (!this.view.message) {
      return [
        { kind: 'group', root, group: 'staged', files: staged },
        { kind: 'group', root, group: 'unstaged', files: unstaged },
      ];
    }
    return [];
  }

  private redraw(): void {
    this.changed.fire(undefined);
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
    this.redraw();
  }

  /** Redraws when the shown repository's staged or unstaged files change. */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    this.disposables.push(
      repository.state.onDidChange(() => {
        if (root !== this.repository?.rootUri.fsPath) return;
        const key = listKey(
          changedFiles(repository.state, root, 'staged'),
          changedFiles(repository.state, root, 'unstaged'),
        );
        if (key !== this.shownKey) this.redraw();
      }),
    );
  }
}

/** The working tree file a file node shows. */
export function changedFileUri(node: ChangesNode & { kind: 'file' }): vscode.Uri {
  return vscode.Uri.file(path.join(node.root, node.file.path));
}

function nodeFiles(node: ChangesNode): ChangedFile[] {
  return node.kind === 'group' ? node.files : [node.file];
}

function listKey(staged: readonly ChangedFile[], unstaged: readonly ChangedFile[]): string {
  return [...staged, ...unstaged]
    .map((file) => `${file.kind}:${file.status}:${file.previousPath ?? ''}:${file.path}`)
    .join('\n');
}

function groupItem(node: ChangesNode & { kind: 'group' }): vscode.TreeItem {
  const count = node.files.length;
  const item = new vscode.TreeItem(
    GROUP_NAMES[node.group],
    count > 0 ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.None,
  );
  // VS Code keeps an item's collapsed state by id: a group that was empty would stay collapsed
  // when files come in, so an empty group has an id of its own.
  item.id = `group:${node.group}${count > 0 ? '' : ':empty'}`;
  item.description = count > 0 ? plural(count, 'file') : '';
  item.tooltip = rowTooltip({
    title: { name: GROUP_NAMES[node.group] },
    lines: [
      node.group === 'staged'
        ? 'Changes in the index: what the next commit takes'
        : 'Changes in the working tree that aren’t staged',
    ],
  });
  // Only a group with files gets the Stage All or Unstage All button.
  if (count > 0) item.contextValue = `${node.group}Group`;
  return item;
}

function fileItem(node: ChangesNode & { kind: 'file' }): vscode.TreeItem {
  const { file } = node;
  const item = fileRow(file, {
    id: `${file.kind}:${file.path}`,
    status: file.status,
    tooltipState: file.kind,
    command: {
      command: OPEN_CHANGED_FILE_COMMAND,
      title: file.kind === 'staged' ? 'Open Staged Changes' : 'Open Unstaged Changes',
      arguments: [node],
    },
  });
  item.contextValue = `${file.kind}File`;
  return item;
}
