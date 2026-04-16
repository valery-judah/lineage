// The changes page: every changed file of a commit, or of a comparison between two versions, on
// one scrolling page. File diffs are computed one by one and sent as they're ready.
import * as vscode from 'vscode';
import type {
  ChangesViewData,
  CommitFile,
  CommitInfo,
  DiffInput,
  ExtensionToWebview,
  FileDiffState,
  MergeView,
  StagedCount,
  SyntaxTheme,
  WebviewToExtension,
} from '../../protocol/messages';
import { changesTitle, shortSha } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import { registerCodePanel } from '../code/code-commands';
import type { CodeDiff } from '../code/code-documents';
import { CodeFeatures } from '../code/code-features';
import type { CommitDetails } from '../git/commits';
import { gitErrorText } from '../git/runner';
import { languageIdForPath } from '../languages';
import { log, showError } from '../log';
import type { Autolink } from '../remotes/autolinks';
import { messageLinks } from '../remotes/issue-links';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';
import { separateCommitNote } from '../text/people';
import { loadActiveTheme, onThemeChange } from '../theme/active-theme';
import { computeDiff, type DiffPanelDeps } from './diff-panel';
import {
  onDiffSettingsChange,
  readDiffSettings,
  sameEngineOptions,
  updateDiffSettings,
} from './diff-settings';
import { getWebviewHtml, webviewResourceRoots } from './html';
import { receivePageMessage } from './page-messages';
import { onPaneSizesChange, readPaneSizes, savePaneSizes } from './pane-sizes';

/** Files larger than this (both versions together) aren't compared on the page. */
const MAX_PAGE_FILE_CHARS = 5_000_000;

export interface ChangesSource {
  /** The tab's title; by default, what the page compares. */
  title?: string;
  /** The repository's folder (a worktree's folder, for a worktree's changes). */
  root: string;
  data: ChangesViewData;
  /** The file's two versions; undefined when the file doesn't exist in that version. */
  readFile(file: CommitFile): Promise<{ before: string | undefined; after: string | undefined }>;
  /** Opens one file's change in the diff viewer. */
  openFile(index: number): Promise<void>;
  /** Opens the commit on its hosting service (commit pages only). */
  openOnRemote?(): Promise<void>;
  /** Opens a commit of the page's commit lists on its own page (comparisons only). */
  openCommit?(sha: string): Promise<void>;
  /** Shows the merge compared with another parent, or only its resolved files (merges only). */
  changeMergeView?(view: MergeView): Promise<void>;
  /**
   * Comparisons with the working tree: reads the staged counts again (for `data.staged`) when
   * `onDidChange` fires, such as after staging.
   */
  staged?: { read(): Promise<(StagedCount | null)[]>; onDidChange: vscode.Event<unknown> };
}

/** Wait this long after the repository changes before reading the staged counts again. */
const STAGED_DELAY_MS = 300;

type PanelKind = 'commit' | 'comparison';

/**
 * Two panels: one reused for every commit, one for every comparison. A commit opened from a
 * comparison's commit lists gets its own tab, so the comparison stays open.
 */
export class ChangesPanel {
  private static readonly panels = new Map<PanelKind, ChangesPanel>();

  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];
  private source: ChangesSource | undefined;
  /** Each file's two versions, once read; kept to compare again when a setting changes. */
  private inputs: (DiffInput | undefined)[] = [];
  private diffs: FileDiffState[] = [];
  private settings = readDiffSettings();
  private theme: Promise<SyntaxTheme | null> = loadActiveTheme(log);
  /** Increases with every new page or recomputation, so outdated results are dropped. */
  private version = 0;
  /** Follows the repository for the staged counts of the page shown. */
  private stagedWatch: vscode.Disposable | undefined;
  private stagedTimer: ReturnType<typeof setTimeout> | undefined;
  /** Hover, Go to Definition, and the other language features of the code shown. */
  private readonly code: CodeFeatures;

  static show(deps: DiffPanelDeps, source: ChangesSource): void {
    const kind: PanelKind = source.data.commit ? 'commit' : 'comparison';
    let current = ChangesPanel.panels.get(kind);
    if (!current) {
      current = new ChangesPanel(deps, kind);
      ChangesPanel.panels.set(kind, current);
    }
    current.source = source;
    current.inputs = [];
    current.diffs = source.data.files.map(() => ({ status: 'loading' }));
    current.panel.title = source.title ?? changesTitle(source.data);
    current.panel.reveal();
    current.watchStaged(source);
    current.postPage();
    void current.computeAll();
  }

  /** Keeps the page's staged counts current while it's shown. */
  private watchStaged(source: ChangesSource): void {
    this.stagedWatch?.dispose();
    clearTimeout(this.stagedTimer);
    const staged = source.staged;
    this.stagedWatch = staged?.onDidChange(() => {
      clearTimeout(this.stagedTimer);
      this.stagedTimer = setTimeout(async () => {
        const counts = await staged.read();
        if (this.source !== source) return;
        if (JSON.stringify(counts) === JSON.stringify(source.data.staged)) return;
        source.data.staged = counts;
        this.post({ type: 'stagedCounts', counts });
      }, STAGED_DELAY_MS);
    });
  }

  private constructor(
    private readonly deps: DiffPanelDeps,
    private readonly kind: PanelKind,
  ) {
    this.panel = vscode.window.createWebviewPanel(
      'lineage.changes',
      'Changes',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        // Keeps the page (and its scroll position) while the tab is in the background; building
        // a large commit's page again is slow.
        retainContextWhenHidden: true,
        localResourceRoots: webviewResourceRoots(deps.extensionUri),
      },
    );
    this.panel.webview.html = getWebviewHtml(this.panel.webview, deps.extensionUri, 'changes');
    this.code = new CodeFeatures(deps.git);
    const panel = this.panel;
    this.disposables.push(
      registerCodePanel({
        get active() {
          return panel.active;
        },
        requestCommand: (command, place) => {
          this.post({ type: 'requestCodeCommand', command, ...(place && { place }) });
        },
      }),
      this.panel.webview.onDidReceiveMessage((message: WebviewToExtension) =>
        this.onMessage(message),
      ),
      onThemeChange(() => {
        this.theme = loadActiveTheme(log);
        void this.postTheme();
      }),
      onDiffSettingsChange(() => {
        const previous = this.settings;
        this.settings = readDiffSettings();
        this.postSettings();
        if (!sameEngineOptions(previous, this.settings)) void this.computeAll();
      }),
      onPaneSizesChange((sizes) => this.post({ type: 'paneSizes', sizes })),
    );
    this.panel.onDidDispose(() => {
      this.version++;
      this.stagedWatch?.dispose();
      clearTimeout(this.stagedTimer);
      for (const disposable of this.disposables) disposable.dispose();
      ChangesPanel.panels.delete(this.kind);
    });
  }

  private async onMessage(message: WebviewToExtension): Promise<void> {
    if (receivePageMessage('Changes page', message)) return;
    const source = this.source;
    if (message.type === 'ready') {
      await this.postTheme();
      this.postSettings();
      this.post({ type: 'paneSizes', sizes: readPaneSizes() });
      this.postPage();
    } else if (message.type === 'changeSettings') {
      await updateDiffSettings(message.settings);
    } else if (message.type === 'savePaneSizes') {
      await savePaneSizes(message.sizes);
    } else if (message.type === 'copySha' && source?.data.commit) {
      const sha = source.data.commit.sha;
      await vscode.env.clipboard.writeText(sha);
      vscode.window.setStatusBarMessage(`Copied ${shortSha(sha)}`, 2000);
    } else if (message.type === 'openOnRemote') {
      await source?.openOnRemote?.();
    } else if (message.type === 'mergeView') {
      await source?.changeMergeView?.(message.view).catch((error: unknown) => {
        showError(`Couldn’t compare the merge: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'openCommit') {
      await source?.openCommit?.(message.sha).catch((error: unknown) => {
        showError(`Couldn’t open the commit: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'codeQuery' || message.type === 'codeCommand') {
      const answer = await this.code.answer(this.codeDiff(message.place.file), message);
      this.post({ type: 'codeAnswer', id: message.id, answer });
    } else if (message.type === 'openHoverLink') {
      await this.code.openHoverLink(message.href).catch((error: unknown) => {
        showError(`Couldn’t open the link: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'openFile') {
      await source?.openFile(message.index).catch((error: unknown) => {
        showError(`Couldn’t open the file’s change: ${gitErrorText(error)}`, error);
      });
    }
  }

  /** A file of the page, as the language features need it. */
  private codeDiff(index: number | undefined): CodeDiff | undefined {
    const input = index === undefined ? undefined : this.inputs[index];
    const root = this.source?.root;
    if (!input || !root) return undefined;
    return { root, workingPath: input.path, input };
  }

  /** Compares every file, in order, sending each result as it's ready. */
  private async computeAll(): Promise<void> {
    const version = ++this.version;
    const source = this.source;
    if (!source) return;
    for (const [index, file] of source.data.files.entries()) {
      let diff: FileDiffState;
      try {
        diff = await this.computeFile(source, index, file);
      } catch (error) {
        diff = { status: 'error', message: error instanceof Error ? error.message : String(error) };
      }
      if (version !== this.version) return;
      this.diffs[index] = diff;
      this.post({ type: 'fileDiff', index, diff });
    }
  }

  private async computeFile(
    source: ChangesSource,
    index: number,
    file: CommitFile,
  ): Promise<FileDiffState> {
    // git reports no line counts for binary files.
    if (file.added === undefined) return { status: 'binary' };
    let input = this.inputs[index];
    if (!input) {
      const { before, after } = await source.readFile(file);
      const { versions } = source.data;
      input = {
        path: file.path,
        languageId: languageIdForPath(file.path),
        before: {
          version: file.before ?? versions.before,
          ...(file.previousPath && file.previousPath !== file.path && { path: file.previousPath }),
          ...(before === undefined && { missing: true }),
          text: before ?? '',
        },
        after: {
          version: versions.after,
          ...(after === undefined && { missing: true }),
          text: after ?? '',
        },
      };
      this.inputs[index] = input;
    }
    if (input.before.text.length + input.after.text.length > MAX_PAGE_FILE_CHARS) {
      return { status: 'error', message: 'This file is too large to show here.' };
    }
    return { status: 'ready', data: await computeDiff(this.deps.engine, input, this.settings) };
  }

  private async postTheme(): Promise<void> {
    this.post({ type: 'theme', theme: await this.theme });
  }

  private postSettings(): void {
    this.post({ type: 'settings', settings: this.settings });
  }

  /** The page, then every diff computed so far. */
  private postPage(): void {
    if (!this.source) return;
    this.post({ type: 'showChanges', data: this.source.data });
    for (const [index, diff] of this.diffs.entries()) {
      if (diff.status !== 'loading') this.post({ type: 'fileDiff', index, diff });
    }
  }

  private post(message: ExtensionToWebview): void {
    void this.panel.webview.postMessage(message);
  }
}

/** The commit's message and people, for the top of its page. */
/** The commit's details for its page; `autolinks` links the issue IDs in its message. */
export function commitInfo(details: CommitDetails, autolinks: readonly Autolink[]): CommitInfo {
  const locale = vscode.env.language;
  const source = dateSource();
  const time = shownTime(details, source);
  const separateCommit = separateCommitNote(details, {
    source,
    locale,
    dateFormat: dateFormat(),
    withEmail: true,
  });
  return {
    sha: details.sha,
    parents: details.parents,
    author: details.author,
    authorEmail: details.authorEmail,
    date: absoluteDate(time, locale, dateFormat()),
    ago: relativeTime(time, Date.now(), locale),
    ...(separateCommit && { separateCommit }),
    message: details.message,
    messageLinks: messageLinks(details.message, autolinks),
  };
}
