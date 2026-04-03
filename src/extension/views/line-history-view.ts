// The Line History view: the commits that changed the lines selected in the active editor,
// following them back through older versions of the file. Clicking one opens its change at those
// lines, with Older / Newer through the same commits.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { splitLines } from '../../engine/text';
import type { LineRange } from '../../protocol/messages';
import { fileAtRevision, type LineRevision, lineHistory, tagsByCommit } from '../git/log';
import type { Repository } from '../git/vscode-git';
import { autolinksFor } from '../remotes/issue-links';
import { showLineRevisionChanges } from '../revisions/commit-changes';
import { compareWithRevision } from '../revisions/compare';
import type { RevisionDeps } from '../revisions/context';
import { revisionUri } from '../revisions/revision-documents';
import { committedLines } from './committed-lines';
import { commitItem } from './items';
import { rowTooltip } from './tooltip';
import { type TrackedFile, trackedFileOf } from './tracked-file';

/** The lines the view follows. */
interface FollowedLines {
  file: TrackedFile;
  document: vscode.TextDocument;
  /** The selected lines, as the editor numbers them. */
  selected: LineRange;
  /** The commit the history starts from: HEAD, or the commit the editor shows. */
  revision: string;
  /** The selected lines in the file at `revision`. Missing when every selected line is new. */
  range?: LineRange;
  /** Some selected lines have changes that aren't committed. */
  uncommitted: boolean;
}

/** A commit of a line or function history. */
export interface LineCommitNode {
  kind: 'commit';
  file: TrackedFile;
  history: LineRevision[];
  index: number;
  /** Tag names by commit, for the whole repository. */
  tags: Map<string, string[]>;
  /** Set when the function's name changed in this commit: its old name. */
  previousName?: string;
}

export type LineHistoryNode = LineCommitNode | { kind: 'uncommitted'; followed: FollowedLines };

/** Wait this long after the selection changes, so moving the cursor doesn't run git for each line. */
const FOLLOW_DELAY_MS = 250;

export class LineHistoryView
  implements vscode.TreeDataProvider<LineHistoryNode>, vscode.Disposable
{
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<LineHistoryNode>;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private followed: FollowedLines | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The last committed text read, so moving the cursor doesn't read it again. */
  private committed: { key: string; lines: string[] | undefined } | undefined;
  /** Increases with every follow, so a slow, outdated one doesn't replace a newer one. */
  private version = 0;

  constructor(private readonly deps: RevisionDeps) {
    this.view = vscode.window.createTreeView('lineage.lineHistory', { treeDataProvider: this });
    this.view.message = 'Select lines in a file to see the commits that changed them.';
    for (const repository of deps.gitApi.repositories) this.watch(repository);
    const later = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.follow({}), FOLLOW_DELAY_MS);
    };
    this.disposables.push(
      this.view,
      this.changed,
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        later();
      }),
      vscode.window.onDidChangeActiveTextEditor(later),
      vscode.window.onDidChangeTextEditorSelection((event) => {
        if (event.textEditor === vscode.window.activeTextEditor) later();
      }),
      // Edits change which lines are uncommitted, even where the cursor stays.
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === vscode.window.activeTextEditor?.document) later();
      }),
      // Only a shown view follows the selection; it catches up when it's shown again.
      this.view.onDidChangeVisibility(() => later()),
    );
    void this.follow({});
  }

  refresh(): void {
    this.changed.fire(undefined);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Shows the view and follows the active editor's selection now. */
  async show(): Promise<void> {
    await vscode.commands.executeCommand('lineage.lineHistory.focus');
    await this.follow({ force: true });
  }

  getTreeItem(node: LineHistoryNode): vscode.TreeItem {
    if (node.kind === 'uncommitted') {
      const item = new vscode.TreeItem('Uncommitted changes');
      item.id = 'lineHistory:uncommitted';
      item.tooltip = rowTooltip({
        title: { icon: 'circle-outline', name: 'Uncommitted changes' },
        facts: ['Click to compare the file in the working tree with HEAD.'],
      });
      item.iconPath = new vscode.ThemeIcon('circle-outline');
      item.command = {
        command: 'lineage.lineHistory.openChanges',
        title: 'Open Changes',
        arguments: [node],
      };
      return item;
    }
    return revisionItem(this.deps, node, 'lineHistory');
  }

  async getChildren(node?: LineHistoryNode): Promise<LineHistoryNode[]> {
    const followed = this.followed;
    if (node || !followed) return [];
    const { file, range } = followed;
    const [history, tags] = await Promise.all([
      range
        ? lineHistory(
            this.deps.git,
            file.root,
            file.shownPath ?? file.workingPath,
            range,
            followed.revision,
          ).catch(
            // The file isn't in HEAD yet.
            (): LineRevision[] => [],
          )
        : Promise.resolve([]),
      tagsByCommit(this.deps.git, file.root),
    ]);
    const nodes: LineHistoryNode[] = history.map((_, index) => ({
      kind: 'commit',
      file,
      history,
      index,
      tags,
    }));
    if (followed.uncommitted) nodes.unshift({ kind: 'uncommitted', followed });
    this.view.message = nodes.length === 0 ? 'No commits changed these lines.' : undefined;
    return nodes;
  }

  /** Opens what the commit changed at the followed lines, or the uncommitted changes. */
  async openChanges(node: LineHistoryNode): Promise<void> {
    if (node.kind === 'commit') {
      await showLineRevisionChanges(this.deps, node.file, node.history, node.index);
      return;
    }
    // The selection may have moved inside the same lines since the item was made.
    const { file, document, selected, range } = this.followed ?? node.followed;
    await compareWithRevision(
      this.deps,
      {
        root: file.root,
        workingPath: file.workingPath,
        workingUri: document.uri,
        document,
      },
      'HEAD',
      file.workingPath,
      { kind: 'head' },
      undefined,
      { ...(range && { before: range }), after: selected },
    );
  }

  /**
   * Opens the file as it was at the commit, with the followed lines selected; the view then
   * follows them from that commit back.
   */
  async openFile(node: LineHistoryNode): Promise<void> {
    if (node.kind === 'commit') await openFileWithLines(node);
  }

  /**
   * Follows the active editor's selection; keeps the last one when the editor isn't a file (such
   * as the diff viewer). `force` follows even when the view is hidden; `refresh` reads the
   * history again even when the lines are the same.
   */
  private async follow(options: { force?: boolean; refresh?: boolean }): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const file = editor && trackedFileOf(editor.document, this.deps.gitApi);
    if ((!options.force && !this.view.visible) || !editor || !file) {
      // A hidden view reads its history when it's shown.
      if (options.refresh) this.refresh();
      return;
    }
    const version = ++this.version;
    if (file === 'outside') {
      this.followed = undefined;
      this.view.description = undefined;
      this.view.message = 'This file is not in a Git repository.';
      this.refresh();
      return;
    }

    const selected = selectedLines(editor.selection);
    const next = file.shownSha
      ? {
          file,
          document: editor.document,
          selected,
          revision: file.shownSha,
          range: selected,
          uncommitted: false,
        }
      : await this.followWorkingCopy(file, editor.document, selected);
    if (version !== this.version) return;

    const same = this.followed && sameLines(this.followed, next);
    this.followed = next;
    this.view.description = `${path.posix.basename(file.workingPath)}:${lineLabel(selected)}`;
    if (!same || options.refresh) this.refresh();
  }

  /** The working copy's selected lines, and the lines of HEAD's version that they are. */
  private async followWorkingCopy(
    file: TrackedFile,
    document: vscode.TextDocument,
    selected: LineRange,
  ): Promise<FollowedLines> {
    const repository = this.deps.gitApi.getRepository(document.uri);
    const key = `${file.root}\n${file.workingPath}\n${repository?.state.HEAD?.commit ?? ''}`;
    if (this.committed?.key !== key) {
      const text = await fileAtRevision(this.deps.git, file.root, 'HEAD', file.workingPath);
      this.committed = { key, lines: text === undefined ? undefined : splitLines(text).lines };
    }
    const committed = this.committed.lines;
    // A file that isn't committed yet has no history.
    const mapped = committed
      ? committedLines(committed, splitLines(document.getText()).lines, selected)
      : { uncommitted: true };
    return { file, document, selected, revision: 'HEAD', ...mapped };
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
        if (this.followed?.file.root !== root) return;
        // Lines committed now have history of their own.
        this.committed = undefined;
        void this.follow({ refresh: true });
      }),
    );
  }
}

/** The lines a selection covers. A selection that ends at the start of a line leaves that line out. */
export function selectedLines(selection: vscode.Selection): LineRange {
  const { start, end } = selection;
  const last = end.line > start.line && end.character === 0 ? end.line - 1 : end.line;
  return { start: start.line, end: last + 1 };
}

/** "12" or "12–20", numbered from 1. */
function lineLabel(range: LineRange): string {
  return range.end - range.start <= 1 ? `${range.start + 1}` : `${range.start + 1}–${range.end}`;
}

/** The same history: the same file, commit, and lines. */
function sameLines(a: FollowedLines, b: FollowedLines): boolean {
  return (
    a.file.root === b.file.root &&
    a.file.workingPath === b.file.workingPath &&
    a.revision === b.revision &&
    a.range?.start === b.range?.start &&
    a.range?.end === b.range?.end &&
    a.uncommitted === b.uncommitted
  );
}

/** The tree item of a commit in the Line History or Function History view. */
export function revisionItem(
  deps: RevisionDeps,
  node: LineCommitNode,
  view: 'lineHistory' | 'functionHistory',
): vscode.TreeItem {
  const revision = node.history[node.index] as LineRevision;
  const renamed = revision.status === 'R' && revision.previousPath !== revision.path;
  const note = node.previousName
    ? `Renamed from ${node.previousName}`
    : renamed
      ? `Renamed from ${revision.previousPath}`
      : undefined;
  const item = commitItem(node.file.root, revision, {
    id: `${view}:${revision.sha}`,
    collapsible: false,
    tags: node.tags.get(revision.sha) ?? [],
    autolinks: autolinksFor(deps.gitApi, node.file.root),
    ...(note && { note }),
  });
  const added = revision.lines ? revision.lines.before.end === revision.lines.before.start : false;
  if (revision.sha === node.file.shownSha) {
    item.iconPath = new vscode.ThemeIcon('eye');
    item.description = `${item.description as string} · shown`;
  } else if (revision.status === 'A' || (view === 'functionHistory' && added)) {
    item.iconPath = new vscode.ThemeIcon('diff-added');
  } else if (renamed || node.previousName) {
    item.iconPath = new vscode.ThemeIcon('diff-renamed');
  }
  item.contextValue = 'lineRevision';
  item.command = {
    command: `lineage.${view}.openChanges`,
    title: 'Open Changes',
    arguments: [node],
  };
  return item;
}

/** Opens the file as it was at the commit, with the followed lines selected. */
export async function openFileWithLines(node: LineCommitNode): Promise<void> {
  const revision = node.history[node.index];
  if (!revision) return;
  const uri = revisionUri({
    root: node.file.root,
    sha: revision.sha,
    path: revision.path,
    workingPath: node.file.workingPath,
  });
  const lines = revision.lines?.after;
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), {
    preview: true,
    ...(lines &&
      lines.end > lines.start && {
        selection: new vscode.Range(lines.start, 0, lines.end, 0),
      }),
  });
}
