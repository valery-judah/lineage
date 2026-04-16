// The conflicts page (the files Git couldn't merge, with Continue and Abort for the operation in
// progress, if any: a stash that didn't apply cleanly leaves conflicts without one) and the merge
// tool for one file (yours │ result │ theirs). The file on disk changes only when the merge tool's
// Apply is pressed.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  ConflictFileInfo,
  ConflictsViewData,
  ExtensionToWebview,
  MergeViewData,
  OperationInfo,
  SyntaxTheme,
  WebviewToExtension,
} from '../../protocol/messages';
import { operationHeading, plural, sideName } from '../../protocol/text';
import type { EngineClient } from '../engine-client';
import { type GitRunner, gitErrorText } from '../git/runner';
import type { GitApi } from '../git/vscode-git';
import { languageIdForPath } from '../languages';
import { log, showError } from '../log';
import { operationTitle } from '../text/operations';
import { loadActiveTheme, onThemeChange } from '../theme/active-theme';
import {
  onDiffSettingsChange,
  readDiffSettings,
  updateDiffSettings,
} from '../webviews/diff-settings';
import { getWebviewHtml, webviewResourceRoots } from '../webviews/html';
import { receivePageMessage } from '../webviews/page-messages';
import {
  abortOperation,
  acceptSide,
  type ConflictedFile,
  continueOperation,
  looseConflicts,
  type OperationState,
  readConflictedFiles,
  readConflictVersions,
  readOperation,
  skipCommit,
} from './conflict-state';
import {
  chunkCounts,
  isBinary,
  mergeAll,
  mergeViewChunks,
  type SyntaxCheck,
  withUnixEndings,
} from './merge-data';

export interface MergeToolDeps {
  git: GitRunner;
  gitApi: GitApi;
  engine: EngineClient;
  extensionUri: vscode.Uri;
}

/** Wait this long after the repository changes before reading the conflicts again. */
const REFRESH_DELAY_MS = 300;

/** Conflicts in files larger than this (all versions together) aren't counted on the page. */
const MAX_COUNTED_CHARS = 2_000_000;

function syntaxCheck(engine: EngineClient, languageId: string): SyntaxCheck {
  return async (text) => {
    const summary = await engine.request('parse', { languageId, text }).catch(() => null);
    return summary ? summary.hasErrors : undefined;
  };
}

/** The repository a command is about: the argument's file, the active editor's, or one with conflicts. */
function repositoryRoot(deps: MergeToolDeps, arg: unknown): string | undefined {
  const uri =
    arg instanceof vscode.Uri
      ? arg
      : arg && typeof arg === 'object' && 'resourceUri' in arg
        ? (arg as { resourceUri: vscode.Uri }).resourceUri
        : vscode.window.activeTextEditor?.document.uri;
  const fromUri = uri?.scheme === 'file' ? deps.gitApi.getRepository(uri) : null;
  if (fromUri) return fromUri.rootUri.fsPath;
  const conflicted = deps.gitApi.repositories.find(
    (repository) => (repository.state.mergeChanges?.length ?? 0) > 0,
  );
  return (conflicted ?? deps.gitApi.repositories[0])?.rootUri.fsPath;
}

/** Lineage: Show Merge Conflicts. */
export async function showConflicts(deps: MergeToolDeps, arg?: unknown): Promise<void> {
  const root = typeof arg === 'string' ? arg : repositoryRoot(deps, arg);
  if (!root) throw new Error('Open a folder with a Git repository first.');
  await ConflictsPanel.show(deps, root);
}

/** Lineage: Open in Merge Tool, for a conflicted file. */
export async function openMergeTool(deps: MergeToolDeps, arg?: unknown): Promise<void> {
  const uri =
    arg instanceof vscode.Uri
      ? arg
      : arg && typeof arg === 'object' && 'resourceUri' in arg
        ? (arg as { resourceUri: vscode.Uri }).resourceUri
        : vscode.window.activeTextEditor?.document.uri;
  const repository = uri?.scheme === 'file' ? deps.gitApi.getRepository(uri) : null;
  if (!uri || !repository) throw new Error('Open a conflicted file of a Git repository first.');
  const root = repository.rootUri.fsPath;
  const relative = path.relative(root, uri.fsPath).split(path.sep).join('/');
  const files = await readConflictedFiles(deps.git, root);
  const file = files.find((candidate) => candidate.path === relative);
  if (!file) throw new Error(`${relative} has no merge conflicts.`);
  await MergePanel.open(deps, root, file);
}

/** The operation without its sides, which the pages get on their own. */
function operationInfo(operation: OperationState): OperationInfo {
  return {
    kind: operation.kind,
    current: operation.current,
    other: operation.other,
    ...(operation.progress && { progress: operation.progress }),
  };
}

/** Reads the operation and the conflicted files, with conflict counts. */
async function readConflicts(deps: MergeToolDeps, root: string): Promise<ConflictsViewData> {
  const [operation, files] = await Promise.all([
    readOperation(deps.git, root),
    readConflictedFiles(deps.git, root),
  ]);
  const infos = await Promise.all(
    files.map(async (file): Promise<ConflictFileInfo> => {
      const info: ConflictFileInfo = { path: file.path, ours: file.ours, theirs: file.theirs };
      if (file.ours === 'deleted' || file.theirs === 'deleted') return info;
      const raw = await readConflictVersions(deps.git, root, file.path);
      const size = raw.base.length + raw.ours.length + raw.theirs.length;
      if (isBinary(raw) || size > MAX_COUNTED_CHARS) return info;
      const { versions } = withUnixEndings(raw);
      const languageId = languageIdForPath(file.path);
      const chunks = await mergeViewChunks(
        versions,
        languageId,
        syntaxCheck(deps.engine, languageId),
      );
      return { ...info, ...chunkCounts(chunks) };
    }),
  );
  return {
    repository: path.basename(root),
    files: infos,
    ...(operation
      ? { operation: operationInfo(operation), ours: operation.ours, theirs: operation.theirs }
      : files.length > 0 && (await looseConflicts(deps.git, root, files))),
  };
}

/** Writes the text to the file, through its editor when it's open (so Undo works there). */
async function writeFile(root: string, relative: string, text: string): Promise<void> {
  const uri = vscode.Uri.file(path.join(root, relative));
  const document = vscode.workspace.textDocuments.find(
    (candidate) => candidate.uri.toString() === uri.toString(),
  );
  if (!document) {
    await vscode.workspace.fs.writeFile(uri, Buffer.from(text, 'utf8'));
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  const end = document.lineAt(document.lineCount - 1).range.end;
  edit.replace(uri, new vscode.Range(new vscode.Position(0, 0), end), text);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error(`Couldn’t change ${relative}.`);
  await document.save();
}

/** A webview panel with the theme, and messages from it. */
abstract class Page {
  protected readonly panel: vscode.WebviewPanel;
  protected readonly disposables: vscode.Disposable[] = [];
  private theme: Promise<SyntaxTheme | null> = loadActiveTheme(log);

  constructor(
    protected readonly deps: MergeToolDeps,
    viewType: string,
    title: string,
    view: 'conflicts' | 'merge',
  ) {
    this.panel = vscode.window.createWebviewPanel(viewType, title, vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: webviewResourceRoots(deps.extensionUri),
    });
    this.panel.webview.html = getWebviewHtml(this.panel.webview, deps.extensionUri, view);
    this.disposables.push(
      this.panel.webview.onDidReceiveMessage((message: WebviewToExtension) => {
        if (receivePageMessage(view === 'merge' ? 'Merge tool' : 'Conflicts', message)) return;
        void this.receive(message).catch((error: unknown) => {
          showError(gitErrorText(error), error);
        });
      }),
      onThemeChange(() => {
        this.theme = loadActiveTheme(log);
        void this.postTheme();
      }),
    );
    this.panel.onDidDispose(() => {
      for (const disposable of this.disposables) disposable.dispose();
      this.disposed();
    });
  }

  protected abstract receive(message: WebviewToExtension): Promise<void>;
  protected abstract disposed(): void;

  protected async postTheme(): Promise<void> {
    await this.post({ type: 'theme', theme: await this.theme });
  }

  protected async post(message: ExtensionToWebview): Promise<void> {
    await this.panel.webview.postMessage(message);
  }
}

/** The conflicts page of one repository. */
export class ConflictsPanel extends Page {
  private static readonly panels = new Map<string, ConflictsPanel>();
  private data: ConflictsViewData | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with every read, so a slow, outdated read can't replace a newer one. */
  private version = 0;

  static async show(deps: MergeToolDeps, root: string): Promise<void> {
    let panel = ConflictsPanel.panels.get(root);
    if (!panel) {
      panel = new ConflictsPanel(deps, root);
      ConflictsPanel.panels.set(root, panel);
    }
    panel.panel.reveal();
    await panel.refresh();
  }

  /** Reads the conflicts again on every open conflicts page of the repository. */
  static async refreshAll(root: string): Promise<void> {
    await ConflictsPanel.panels.get(root)?.refresh();
  }

  private constructor(
    deps: MergeToolDeps,
    private readonly root: string,
  ) {
    super(deps, 'lineage.conflicts', `Conflicts: ${path.basename(root)}`, 'conflicts');
    const repository = deps.gitApi.repositories.find(
      (candidate) => candidate.rootUri.fsPath === root,
    );
    if (repository) {
      this.disposables.push(
        repository.state.onDidChange(() => {
          clearTimeout(this.timer);
          this.timer = setTimeout(() => void this.refresh(), REFRESH_DELAY_MS);
        }),
      );
    }
  }

  protected disposed(): void {
    clearTimeout(this.timer);
    ConflictsPanel.panels.delete(this.root);
  }

  async refresh(): Promise<void> {
    const version = ++this.version;
    const data = await readConflicts(this.deps, this.root);
    if (version !== this.version) return;
    if (JSON.stringify(data) === JSON.stringify(this.data)) return;
    this.data = data;
    await this.post({ type: 'showConflicts', data });
  }

  protected async receive(message: WebviewToExtension): Promise<void> {
    const { git } = this.deps;
    if (message.type === 'ready') {
      await this.postTheme();
      if (this.data) await this.post({ type: 'showConflicts', data: this.data });
    } else if (message.type === 'openConflict') {
      const file = await this.file(message.path);
      if (file) await MergePanel.open(this.deps, this.root, file);
    } else if (message.type === 'acceptSide') {
      const file = await this.file(message.path);
      if (file) {
        await acceptSide(git, this.root, file, message.side);
        MergePanel.closeFile(this.root, file.path);
      }
      await this.refresh();
    } else if (message.type === 'resolveSimple') {
      await this.resolveSimple();
    } else if (message.type === 'continueOperation') {
      await this.continue();
    } else if (message.type === 'abortOperation') {
      await this.abort();
    } else if (message.type === 'skipCommit') {
      await this.skip();
    }
  }

  private async file(relative: string): Promise<ConflictedFile | undefined> {
    const files = await readConflictedFiles(this.deps.git, this.root);
    const file = files.find((candidate) => candidate.path === relative);
    if (!file) {
      void vscode.window.showInformationMessage(`${relative} has no conflicts anymore.`);
      await this.refresh();
    }
    return file;
  }

  /** Merges every file whose conflicts Lineage can all merge, and marks it resolved. */
  private async resolveSimple(): Promise<void> {
    const { git, engine } = this.deps;
    const files = await readConflictedFiles(git, this.root);
    const resolved: string[] = [];
    for (const file of files) {
      if (file.ours === 'deleted' || file.theirs === 'deleted') continue;
      const raw = await readConflictVersions(git, this.root, file.path);
      if (isBinary(raw)) continue;
      const { versions, crlf } = withUnixEndings(raw);
      const languageId = languageIdForPath(file.path);
      const chunks = await mergeViewChunks(versions, languageId, syntaxCheck(engine, languageId));
      const merged = mergeAll(versions, chunks);
      if (merged === undefined) continue;
      await writeFile(this.root, file.path, crlf ? merged.replace(/\n/g, '\r\n') : merged);
      await git.run(['add', '--', file.path], { cwd: this.root });
      MergePanel.closeFile(this.root, file.path);
      resolved.push(file.path);
    }
    await this.refresh();
    void vscode.window.showInformationMessage(
      resolved.length === 0
        ? 'Every conflicted file has a conflict that needs you.'
        : `Merged and marked resolved: ${resolved.join(', ')}.`,
    );
  }

  private async continue(): Promise<void> {
    const operation = await readOperation(this.deps.git, this.root);
    if (!operation) {
      await this.refresh();
      return;
    }
    const remaining = await readConflictedFiles(this.deps.git, this.root);
    if (remaining.length > 0) {
      void vscode.window.showWarningMessage(
        `Resolve the conflicts in ${remaining.length === 1 ? remaining[0]?.path : `${remaining.length} files`} first.`,
      );
      return;
    }
    try {
      await continueOperation(this.deps.git, this.root, operation.kind);
    } catch (error) {
      showError(`Couldn’t continue the ${operation.kind}: ${gitErrorText(error)}`, error);
    }
    await this.refresh();
    const next = await readOperation(this.deps.git, this.root);
    if (!next) {
      void vscode.window.showInformationMessage(`The ${operation.kind} is finished.`);
    }
  }

  private async skip(): Promise<void> {
    const operation = await readOperation(this.deps.git, this.root);
    if (operation?.kind !== 'rebase' && operation?.kind !== 'cherry-pick') {
      await this.refresh();
      return;
    }
    const choice = await vscode.window.showWarningMessage(
      `Skip ${sideName(operation.theirs)}?`,
      {
        modal: true,
        detail: `${operation.theirs.detail}. Its changes are left out, along with the conflicts you resolved in it, and the ${operation.kind} goes on with the next commit.`,
      },
      'Skip Commit',
    );
    if (!choice) return;
    try {
      await skipCommit(this.deps.git, this.root, operation.kind);
    } catch (error) {
      showError(`Couldn’t skip the commit: ${gitErrorText(error)}`, error);
    }
    MergePanel.closeRepository(this.root);
    await this.refresh();
  }

  private async abort(): Promise<void> {
    const operation = await readOperation(this.deps.git, this.root);
    if (!operation) {
      await this.refresh();
      return;
    }
    const name = operation.kind;
    const choice = await vscode.window.showWarningMessage(
      `Abort the ${name}?`,
      {
        modal: true,
        detail: `${operationHeading(operation)}. Aborting puts the branch back as it was before the ${name} started; the conflicts you resolved are lost.`,
      },
      `Abort ${operationTitle(operation.kind)}`,
    );
    if (!choice) return;
    await abortOperation(this.deps.git, this.root, operation.kind);
    MergePanel.closeRepository(this.root);
    await this.refresh();
  }
}

/** The merge tool for one conflicted file. */
export class MergePanel extends Page {
  private static readonly panels = new Map<string, MergePanel>();
  private data: MergeViewData | undefined;
  private crlf = false;

  static async open(deps: MergeToolDeps, root: string, file: ConflictedFile): Promise<void> {
    if (file.ours === 'deleted' || file.theirs === 'deleted') {
      throw new Error(
        `${file.path} was deleted on one side. Use Accept Yours or Accept Theirs on the conflicts page.`,
      );
    }
    const key = path.join(root, file.path);
    const existing = MergePanel.panels.get(key);
    if (existing) {
      existing.panel.reveal();
      return;
    }
    const raw = await readConflictVersions(deps.git, root, file.path);
    if (isBinary(raw)) {
      throw new Error(`${file.path} is a binary file. Use Accept Yours or Accept Theirs.`);
    }
    const operation = await readOperation(deps.git, root);
    const sides = operation ?? (await looseConflicts(deps.git, root, [file]));
    const { versions, crlf } = withUnixEndings(raw);
    const languageId = languageIdForPath(file.path);
    const chunks = await mergeViewChunks(
      versions,
      languageId,
      syntaxCheck(deps.engine, languageId),
    );
    const config = vscode.workspace.getConfiguration('lineage.merge');
    const panel = new MergePanel(deps, root, file);
    panel.crlf = crlf;
    panel.data = {
      path: file.path,
      languageId,
      ...(operation
        ? { operation: operationInfo(operation) }
        : 'applied' in sides && { applied: sides.applied }),
      ours: sides.ours,
      theirs: sides.theirs,
      base: versions.base,
      oursText: versions.ours,
      theirsText: versions.theirs,
      chunks,
      applyNonConflicting: config.get('applyNonConflicting', true),
      resolveImports: config.get('resolveImports', true),
    };
    MergePanel.panels.set(key, panel);
  }

  /** Closes the merge tool of a file resolved another way. */
  static closeFile(root: string, relative: string): void {
    MergePanel.panels.get(path.join(root, relative))?.panel.dispose();
  }

  /** Closes every merge tool of the repository, such as after an abort. */
  static closeRepository(root: string): void {
    for (const panel of [...MergePanel.panels.values()]) {
      if (panel.root === root) panel.panel.dispose();
    }
  }

  private constructor(
    deps: MergeToolDeps,
    private readonly root: string,
    private readonly file: ConflictedFile,
  ) {
    super(deps, 'lineage.merge', `Merge: ${path.posix.basename(file.path)}`, 'merge');
    // Align changes is the diff viewer's setting, so a change in either applies to both.
    this.disposables.push(
      onDiffSettingsChange(
        () => void this.post({ type: 'settings', settings: readDiffSettings() }),
      ),
    );
  }

  protected disposed(): void {
    MergePanel.panels.delete(path.join(this.root, this.file.path));
  }

  protected async receive(message: WebviewToExtension): Promise<void> {
    if (message.type === 'ready') {
      await this.postTheme();
      await this.post({ type: 'settings', settings: readDiffSettings() });
      if (this.data) await this.post({ type: 'showMerge', data: this.data });
    } else if (message.type === 'changeSettings') {
      await updateDiffSettings(message.settings);
    } else if (message.type === 'applyMerge') {
      await this.apply(message.text, message.conflicts, message.changes);
    } else if (message.type === 'acceptSide') {
      await this.acceptWholeSide(message.side);
    } else if (message.type === 'closeMerge') {
      this.panel.dispose();
    }
  }

  private async stillConflicted(): Promise<boolean> {
    const files = await readConflictedFiles(this.deps.git, this.root);
    if (files.some((candidate) => candidate.path === this.file.path)) return true;
    const choice = await vscode.window.showWarningMessage(
      `${this.file.path} isn’t conflicted anymore.`,
      {
        modal: true,
        detail:
          'It was resolved somewhere else after the merge tool opened. Replace it with this result anyway?',
      },
      'Replace',
    );
    return choice === 'Replace';
  }

  private async apply(text: string, conflicts: number, changes: number): Promise<void> {
    if (conflicts > 0 || changes > 0) {
      const open = [
        conflicts > 0 && plural(conflicts, 'conflict'),
        changes > 0 && plural(changes, 'change'),
      ]
        .filter(Boolean)
        .join(' and ');
      const choice = await vscode.window.showWarningMessage(
        `${open} ${conflicts + changes === 1 ? 'isn’t' : 'aren’t'} handled yet.`,
        {
          modal: true,
          detail:
            'Where a block isn’t handled, the result keeps the text of the common ancestor, without either side’s change. Save the result and mark the file resolved?',
        },
        'Save and Mark Resolved',
      );
      if (!choice) return;
    }
    if (!(await this.stillConflicted())) return;
    await writeFile(this.root, this.file.path, this.crlf ? text.replace(/\n/g, '\r\n') : text);
    await this.deps.git.run(['add', '--', this.file.path], { cwd: this.root });
    this.panel.dispose();
    await ConflictsPanel.refreshAll(this.root);
  }

  private async acceptWholeSide(side: 'ours' | 'theirs'): Promise<void> {
    if (!(await this.stillConflicted())) return;
    await acceptSide(this.deps.git, this.root, this.file, side);
    this.panel.dispose();
    await ConflictsPanel.refreshAll(this.root);
  }
}
