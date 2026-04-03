// The Function History view: the commits that changed the function, method, or class at the
// cursor, following it back through older versions of the file when it moves or its name changes.
// Clicking one opens its change at the function, with Older / Newer through the same commits.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { OutlineItem } from '../../engine/api';
import { splitLines } from '../../engine/text';
import type { LineRange } from '../../protocol/messages';
import { fileAtRevision, fileHistory, tagsByCommit } from '../git/log';
import type { Repository } from '../git/vscode-git';
import { showLineRevisionChanges } from '../revisions/commit-changes';
import { compareWithRevision } from '../revisions/compare';
import type { RevisionDeps } from '../revisions/context';
import {
  cachedVersions,
  definitionAt,
  definitionLabel,
  type FileVersion,
  type FunctionHistorySource,
  type FunctionRevision,
  functionHistory,
  type NamedDefinition,
  namedDefinitions,
  olderDefinition,
  sameText,
} from './function-history';
import { type LineCommitNode, openFileWithLines, revisionItem } from './line-history-view';
import { rowTooltip } from './tooltip';
import { type TrackedFile, trackedFileOf } from './tracked-file';

/** The function the view follows. */
interface FollowedFunction {
  file: TrackedFile;
  document: vscode.TextDocument;
  /** The definition at the cursor, in the editor's text. */
  definition: NamedDefinition;
  /** The commit the history starts from: HEAD's, or the one the editor shows. */
  revision: string;
  /** The file's path in `revision`. */
  path: string;
  /** Its names in `revision`. Missing when it isn't there yet. */
  names?: string[];
  /** Its lines in `revision`, for comparing the working copy with HEAD. */
  committedLines?: LineRange;
  /** The working copy has changes to it that aren't committed. */
  uncommitted: boolean;
}

export type FunctionHistoryNode =
  | LineCommitNode
  | { kind: 'uncommitted'; followed: FollowedFunction };

/** Wait this long after the cursor moves, so moving through a file doesn't parse it each time. */
const FOLLOW_DELAY_MS = 300;

const NO_FUNCTION =
  'Put the cursor in a function, method, or class to see the commits that changed it.';

export class FunctionHistoryView
  implements vscode.TreeDataProvider<FunctionHistoryNode>, vscode.Disposable
{
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<FunctionHistoryNode>;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private followed: FollowedFunction | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The editor's last outline, so moving the cursor doesn't parse the file again. */
  private outline: { uri: string; version: number; definitions: NamedDefinition[] } | undefined;
  /** HEAD's version of the file, so moving the cursor doesn't read it again. */
  private committed: { key: string; version: Promise<FileVersion | undefined> } | undefined;
  /** The last history read, so showing the view again doesn't read it again. */
  private last: { key: string; history: FunctionRevision[] } | undefined;
  /** Increases with every follow, so a slow, outdated one doesn't replace a newer one. */
  private version = 0;

  constructor(private readonly deps: RevisionDeps) {
    this.view = vscode.window.createTreeView('lineage.functionHistory', {
      treeDataProvider: this,
    });
    this.view.message = NO_FUNCTION;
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
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === vscode.window.activeTextEditor?.document) later();
      }),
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

  /** Shows the view and follows the function at the cursor now. */
  async show(): Promise<void> {
    await vscode.commands.executeCommand('lineage.functionHistory.focus');
    await this.follow({ force: true });
  }

  getTreeItem(node: FunctionHistoryNode): vscode.TreeItem {
    if (node.kind === 'commit') return revisionItem(this.deps, node, 'functionHistory');
    const item = new vscode.TreeItem('Uncommitted changes');
    item.id = 'functionHistory:uncommitted';
    item.tooltip = rowTooltip({
      title: { icon: 'circle-outline', name: 'Uncommitted changes' },
      facts: ['Click to compare the file in the working tree with HEAD.'],
    });
    item.iconPath = new vscode.ThemeIcon('circle-outline');
    item.command = {
      command: 'lineage.functionHistory.openChanges',
      title: 'Open Changes',
      arguments: [node],
    };
    return item;
  }

  async getChildren(node?: FunctionHistoryNode): Promise<FunctionHistoryNode[]> {
    const followed = this.followed;
    if (node || !followed) return [];
    const version = this.version;
    const { file, names } = followed;
    const [history, tags] = await Promise.all([
      names ? this.history(followed, names, () => version !== this.version) : [],
      tagsByCommit(this.deps.git, file.root),
    ]);
    if (version !== this.version) return [];
    const nodes: FunctionHistoryNode[] = history.map((revision, index) => ({
      kind: 'commit',
      file,
      history,
      index,
      tags,
      ...(revision.previousNames && { previousName: definitionLabel(revision.previousNames) }),
    }));
    if (followed.uncommitted) nodes.unshift({ kind: 'uncommitted', followed });
    this.view.message =
      nodes.length === 0
        ? `No commits changed ${definitionLabel(followed.definition.names)}.`
        : undefined;
    return nodes;
  }

  /** Opens what the commit changed in the function, or the uncommitted changes. */
  async openChanges(node: FunctionHistoryNode): Promise<void> {
    if (node.kind === 'commit') {
      await showLineRevisionChanges(this.deps, node.file, node.history, node.index, 'function');
      return;
    }
    // The function may have moved or grown since the item was made.
    const { file, document, definition, committedLines } = this.followed ?? node.followed;
    await compareWithRevision(
      this.deps,
      { root: file.root, workingPath: file.workingPath, workingUri: document.uri, document },
      'HEAD',
      file.workingPath,
      { kind: 'head' },
      undefined,
      { ...(committedLines && { before: committedLines }), after: definition.lines },
    );
  }

  /** Opens the file as it was at the commit, with the function selected. */
  async openFile(node: FunctionHistoryNode): Promise<void> {
    if (node.kind === 'commit') await openFileWithLines(node);
  }

  /** The commits that changed the function, read once per function and commit. */
  private async history(
    followed: FollowedFunction,
    names: string[],
    cancelled: () => boolean,
  ): Promise<FunctionRevision[]> {
    const { file } = followed;
    const key = [file.root, followed.path, followed.revision, definitionLabel(names)].join('\n');
    if (this.last?.key === key) return this.last.history;
    const revisions = await fileHistory(this.deps.git, file.root, followed.path, followed.revision);
    const history = await vscode.window.withProgress(
      { location: { viewId: 'lineage.functionHistory' } },
      () =>
        functionHistory(this.source(file), revisions, names, {
          cancelled,
          onProgress: (read) => {
            this.view.message = `Reading commit ${read + 1} of ${revisions.length}…`;
          },
        }),
    );
    if (!cancelled()) this.last = { key, history };
    return history;
  }

  /** Versions of the file in the repository, and the structure diff of two of them. */
  private source(file: TrackedFile): FunctionHistorySource {
    const { git, engine } = this.deps;
    return {
      version: cachedVersions(
        (sha, filePath) => fileAtRevision(git, file.root, sha, filePath),
        (text) => engine.request('outline', { languageId: file.languageId, text }),
      ),
      diff: (before, after) =>
        engine.request('diff', {
          languageId: file.languageId,
          before: before.text,
          after: after.text,
        }),
    };
  }

  /**
   * Follows the function at the active editor's cursor; keeps the last one when the editor isn't
   * a file (such as the diff viewer). `force` follows even when the view is hidden; `refresh` reads
   * the history again even when the function is the same.
   */
  private async follow(options: { force?: boolean; refresh?: boolean }): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const file = editor && trackedFileOf(editor.document, this.deps.gitApi);
    if ((!options.force && !this.view.visible) || !editor || !file) {
      if (options.refresh) this.refresh();
      return;
    }
    const version = ++this.version;
    if (file === 'outside') {
      this.clear('This file is not in a Git repository.');
      return;
    }
    const definitions = await this.definitionsOf(editor.document);
    if (version !== this.version) return;
    if (!definitions) {
      this.clear('Function history works for TypeScript, JavaScript, Python, and Scala.');
      return;
    }
    const definition = definitionAt(definitions, editor.selection.active.line);
    if (!definition) {
      this.clear(NO_FUNCTION);
      return;
    }

    const text = editor.document.getText();
    const current: FileVersion = { text, lines: splitLines(text).lines, definitions };
    const next = file.shownSha
      ? {
          file,
          document: editor.document,
          definition,
          revision: file.shownSha,
          path: file.shownPath ?? file.workingPath,
          names: definition.names,
          uncommitted: false,
        }
      : await this.followWorkingCopy(file, editor.document, current, definition);
    if (version !== this.version) return;

    const same =
      this.followed &&
      this.followed.file.root === next.file.root &&
      this.followed.path === next.path &&
      this.followed.revision === next.revision &&
      definitionLabel(this.followed.names ?? []) === definitionLabel(next.names ?? []) &&
      this.followed.uncommitted === next.uncommitted;
    this.followed = next;
    this.view.description = `${definitionLabel(definition.names)} · ${path.posix.basename(file.workingPath)}`;
    if (options.refresh) this.last = undefined;
    if (!same || options.refresh) this.refresh();
  }

  private clear(message: string): void {
    this.followed = undefined;
    this.view.description = undefined;
    this.view.message = message;
    this.refresh();
  }

  /** The editor's definitions; undefined for languages the engine can't parse. */
  private async definitionsOf(
    document: vscode.TextDocument,
  ): Promise<NamedDefinition[] | undefined> {
    const uri = document.uri.toString();
    if (this.outline?.uri === uri && this.outline.version === document.version) {
      return this.outline.definitions;
    }
    let items: OutlineItem[] | null;
    try {
      items = await this.deps.engine.request('outline', {
        languageId: document.languageId,
        text: document.getText(),
      });
    } catch {
      items = null;
    }
    if (!items) return undefined;
    const definitions = namedDefinitions(items);
    this.outline = { uri, version: document.version, definitions };
    return definitions;
  }

  /** The function in HEAD that the working copy's function is, and whether it changed since. */
  private async followWorkingCopy(
    file: TrackedFile,
    document: vscode.TextDocument,
    current: FileVersion,
    definition: NamedDefinition,
  ): Promise<FollowedFunction> {
    const head = this.deps.gitApi.getRepository(document.uri)?.state.HEAD?.commit;
    const base = { file, document, definition, revision: head ?? 'HEAD', path: file.workingPath };
    const source = this.source(file);
    const key = `${file.root}\n${file.workingPath}\n${head ?? ''}`;
    if (this.committed?.key !== key) {
      this.committed = {
        key,
        version: head ? source.version(head, file.workingPath) : Promise.resolve(undefined),
      };
    }
    const committed = await this.committed.version;
    // A file that isn't committed yet has no history.
    const old = committed && (await olderDefinition(source, committed, current, definition));
    if (!committed || !old) return { ...base, uncommitted: true };
    return {
      ...base,
      names: old.names,
      committedLines: old.lines,
      uncommitted: !sameText(committed, old, current, definition),
    };
  }

  /** New commits change the history: read it again when HEAD moves. */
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
        if (this.followed?.file.root === root) void this.follow({ refresh: true });
      }),
    );
  }
}
