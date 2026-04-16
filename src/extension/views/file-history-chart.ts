// The File History Chart view in VS Code's panel: the commits that changed the active editor's
// file, on a time axis, with one row per author and the lines each commit added and deleted.
// Follows the active editor, as the File History view does.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  ExtensionToWebview,
  HistoryChartData,
  WebviewToExtension,
} from '../../protocol/messages';
import { dateFormat, dateSource } from '../blame/settings';
import type { FileRevision } from '../git/log';
import { errorDetails, gitErrorText } from '../git/runner';
import { log, showError } from '../log';
import { showRevisionChanges } from '../revisions/commit-changes';
import type { RevisionDeps } from '../revisions/context';
import { getWebviewHtml, webviewResourceRoots } from '../webviews/html';
import { receivePageMessage } from '../webviews/page-messages';
import { readChartCommits } from './history-chart-data';
import { sameTrackedFile, type TrackedFile, trackedFileOf } from './tracked-file';

export const FILE_HISTORY_CHART_VIEW_ID = 'lineage.fileHistoryChart';

/** Wait this long after switching editors, so flipping through tabs doesn't run git for each. */
const FOLLOW_DELAY_MS = 150;

export class FileHistoryChartView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private file: TrackedFile | undefined;
  /** True when the active file isn't in a Git repository. */
  private outside = false;
  /** The history the chart shows, for opening a commit's change. */
  private history: FileRevision[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with every read, so a slow, outdated read can't replace a newer one. */
  private version = 0;
  /** True when the file or its history changed while the view was hidden. */
  private stale = true;

  constructor(private readonly deps: RevisionDeps) {
    for (const repository of deps.gitApi.repositories) this.watch(repository.rootUri.fsPath);
    this.disposables.push(
      // VS Code's Git extension finds repositories after startup: look at the active file again.
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository.rootUri.fsPath);
        this.follow();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.follow(), FOLLOW_DELAY_MS);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('lineage.dates')) void this.refresh();
      }),
    );
    this.follow();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.stale = true;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: webviewResourceRoots(this.deps.extensionUri),
    };
    view.webview.html = getWebviewHtml(view.webview, this.deps.extensionUri, 'historyChart');
    view.webview.onDidReceiveMessage((message: WebviewToExtension) => {
      void this.receive(message).catch((error: unknown) => {
        showError(gitErrorText(error), error);
      });
    });
    view.onDidChangeVisibility(() => {
      if (view.visible && this.stale) void this.refresh();
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
    });
  }

  /** Shows the view; it shows the active editor's file. */
  async reveal(): Promise<void> {
    this.follow();
    await vscode.commands.executeCommand(`${FILE_HISTORY_CHART_VIEW_ID}.focus`);
  }

  /** Tracks the active editor's file; keeps the last one when the editor isn't a file (such as the diff viewer). */
  private follow(): void {
    const document = vscode.window.activeTextEditor?.document;
    if (!document) return;
    const next = trackedFileOf(document, this.deps.gitApi);
    if (next === 'outside') {
      if (this.outside) return;
      this.outside = true;
      this.file = undefined;
    } else {
      if (!next || (!this.outside && sameTrackedFile(this.file, next))) return;
      this.outside = false;
      this.file = next;
    }
    void this.refresh();
  }

  /** New commits change the history: read it again when HEAD moves. */
  private watch(root: string): void {
    if (this.watched.has(root)) return;
    this.watched.add(root);
    const repository = this.deps.gitApi.repositories.find(
      (candidate) => candidate.rootUri.fsPath === root,
    );
    if (!repository) return;
    let head = repository.state.HEAD?.commit;
    this.disposables.push(
      repository.state.onDidChange(() => {
        const next = repository.state.HEAD?.commit;
        if (next === head) return;
        head = next;
        if (this.file?.root === root) void this.refresh();
      }),
    );
  }

  /** Reads the history and sends it to the chart; waits while the view is hidden. */
  private async refresh(): Promise<void> {
    const view = this.view;
    if (!view?.visible) {
      this.stale = true;
      return;
    }
    this.stale = false;
    const version = ++this.version;
    const file = this.file;
    const { data, history } = await this.read(file);
    if (version !== this.version) return;
    this.history = history;
    view.description = file ? path.posix.basename(file.workingPath) : undefined;
    await this.post({ type: 'showHistoryChart', data });
  }

  private async read(
    file: TrackedFile | undefined,
  ): Promise<{ data: HistoryChartData; history: FileRevision[] }> {
    const locale = vscode.env.language;
    if (!file) {
      const message = this.outside
        ? 'This file is not in a Git repository.'
        : 'Open a file in a Git repository to see its history.';
      return { data: { commits: [], locale, message }, history: [] };
    }
    const base = {
      path: file.workingPath,
      root: file.root,
      locale,
      ...(file.shownSha && { shownSha: file.shownSha }),
    };
    try {
      const { history, commits } = await readChartCommits(
        this.deps.git,
        file.root,
        file.workingPath,
        { locale, source: dateSource(), format: dateFormat() },
      );
      const message = history.length === 0 ? `${file.workingPath} has no commits yet.` : undefined;
      return { data: { ...base, commits, ...(message && { message }) }, history };
    } catch (error) {
      log(`File History Chart: ${errorDetails(error)}`);
      return { data: { ...base, commits: [], error: gitErrorText(error) }, history: [] };
    }
  }

  private async receive(message: WebviewToExtension): Promise<void> {
    if (receivePageMessage('File History Chart', message)) return;
    if (message.type === 'ready') {
      await this.refresh();
    } else if (message.type === 'historyChartOpen') {
      const file = this.file;
      const index = this.history.findIndex((revision) => revision.sha === message.sha);
      if (file && index >= 0) await showRevisionChanges(this.deps, file, this.history, index);
    }
  }

  private async post(message: ExtensionToWebview): Promise<void> {
    await this.view?.webview.postMessage(message);
  }
}
