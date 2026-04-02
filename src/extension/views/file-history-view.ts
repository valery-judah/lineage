// The File History view: the commits that changed the active editor's file, following renames.
// Clicking one opens its change to the file in the diff viewer, with Older / Newer.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { type FileRevision, fileHistory, tagsByCommit } from '../git/log';
import type { Repository } from '../git/vscode-git';
import { autolinksFor } from '../remotes/issue-links';
import { showRevisionChanges } from '../revisions/commit-changes';
import type { RevisionDeps } from '../revisions/context';
import { parseRevisionUri, revisionUri } from '../revisions/revision-documents';
import { commitItem } from './items';

interface TrackedFile {
  root: string;
  workingPath: string;
  languageId: string;
  /** The commit shown, when the editor shows the file at a commit. */
  shownSha?: string;
}

export interface FileHistoryNode {
  file: TrackedFile;
  history: FileRevision[];
  index: number;
  /** Tag names by commit, for the whole repository. */
  tags: Map<string, string[]>;
}

/** Wait this long after switching editors, so flipping through tabs doesn't run git for each. */
const FOLLOW_DELAY_MS = 150;

export class FileHistoryView
  implements vscode.TreeDataProvider<FileHistoryNode>, vscode.Disposable
{
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<FileHistoryNode>;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private file: TrackedFile | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: RevisionDeps) {
    this.view = vscode.window.createTreeView('lineage.fileHistory', { treeDataProvider: this });
    for (const repository of deps.gitApi.repositories) this.watch(repository);
    this.disposables.push(
      this.view,
      this.changed,
      // VS Code's Git extension finds repositories after startup: look at the active file again.
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.follow();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.follow(), FOLLOW_DELAY_MS);
      }),
    );
    this.follow();
  }

  refresh(): void {
    this.changed.fire(undefined);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  getTreeItem(node: FileHistoryNode): vscode.TreeItem {
    const revision = node.history[node.index] as FileRevision;
    const shown = revision.sha === node.file.shownSha;
    const renamed = revision.status === 'R' && revision.previousPath !== revision.path;
    const item = commitItem(node.file.root, revision, {
      id: `history:${revision.sha}`,
      collapsible: false,
      tags: node.tags.get(revision.sha) ?? [],
      autolinks: autolinksFor(this.deps.gitApi, node.file.root),
      ...(renamed && { note: `Renamed from ${revision.previousPath}` }),
    });
    if (shown) {
      item.iconPath = new vscode.ThemeIcon('eye');
      item.description = `${item.description as string} · shown`;
    } else if (revision.status === 'A') {
      item.iconPath = new vscode.ThemeIcon('diff-added');
    } else if (renamed) {
      item.iconPath = new vscode.ThemeIcon('diff-renamed');
    }
    item.contextValue = 'fileRevision';
    item.command = {
      command: 'lineage.fileHistory.openChanges',
      title: 'Open Changes',
      arguments: [node],
    };
    return item;
  }

  async getChildren(node?: FileHistoryNode): Promise<FileHistoryNode[]> {
    const file = this.file;
    if (node || !file) return [];
    const [history, tags] = await Promise.all([
      fileHistory(this.deps.git, file.root, file.workingPath),
      tagsByCommit(this.deps.git, file.root),
    ]);
    this.view.message =
      history.length === 0 ? `${file.workingPath} has no commits yet.` : undefined;
    return history.map((_, index) => ({ file, history, index, tags }));
  }

  /** Opens what the commit changed in the file, with Older / Newer. */
  async openChanges(node: FileHistoryNode): Promise<void> {
    await showRevisionChanges(this.deps, node.file, node.history, node.index);
  }

  /** Opens the file as it was at the commit. */
  async openFile(node: FileHistoryNode): Promise<void> {
    const revision = node.history[node.index];
    if (!revision) return;
    const uri = revisionUri({
      root: node.file.root,
      sha: revision.sha,
      path: revision.path,
      workingPath: node.file.workingPath,
    });
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), {
      preview: true,
    });
  }

  /** Tracks the active editor's file; keeps the last one when the editor isn't a file (such as the diff viewer). */
  private follow(): void {
    const document = vscode.window.activeTextEditor?.document;
    if (!document) return;
    let next: TrackedFile | undefined;
    const revision = parseRevisionUri(document.uri);
    if (revision) {
      next = {
        root: revision.root,
        workingPath: revision.workingPath,
        languageId: document.languageId,
        shownSha: revision.sha,
      };
    } else if (document.uri.scheme === 'file') {
      const repository = this.deps.gitApi.getRepository(document.uri);
      if (repository) {
        const root = repository.rootUri.fsPath;
        next = {
          root,
          workingPath: path.relative(root, document.uri.fsPath).split(path.sep).join('/'),
          languageId: document.languageId,
        };
      } else {
        this.file = undefined;
        this.view.description = undefined;
        this.view.message = 'This file is not in a Git repository.';
        this.refresh();
        return;
      }
    }
    if (!next) return;
    const same =
      this.file?.root === next.root &&
      this.file.workingPath === next.workingPath &&
      this.file.shownSha === next.shownSha;
    if (same) return;
    this.file = next;
    this.view.description = path.posix.basename(next.workingPath);
    this.refresh();
  }

  /** New commits change the history: refresh when HEAD moves. */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    let head = repository.state.HEAD?.commit;
    this.disposables.push(
      repository.state.onDidChange(() => {
        const next = repository.state.HEAD?.commit;
        if (next === head) return;
        head = next;
        if (this.file?.root === root) this.refresh();
      }),
    );
  }
}
