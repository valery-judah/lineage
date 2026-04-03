// The Commit Graph view in VS Code's panel: every branch's commits with the lines between them,
// the branches and tags, and the selected commit's details. Follows the repository of the
// active editor, as the Commits view does.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  ExtensionToWebview,
  GraphCommit,
  GraphCommitDetails,
  GraphFilters,
  GraphViewData,
  WebviewToExtension,
} from '../../protocol/messages';
import { COPY_SHA_COMMAND } from '../blame/hover';
import { dateFormat, dateSource } from '../blame/settings';
import { type Commit, commitDetails, refsContaining } from '../git/commits';
import { errorDetails, gitErrorText } from '../git/runner';
import { log, showError, showLog } from '../log';
import { autolinksFor, messageLinks } from '../remotes/issue-links';
import { showCommitDetails, showFileInCommits } from '../revisions/commit-changes';
import type { RevisionDeps } from '../revisions/context';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';
import { separateCommitNote } from '../text/people';
import { getWebviewHtml, webviewResourceRoots } from '../webviews/html';
import { onPaneSizesChange, readPaneSizes, savePaneSizes } from '../webviews/pane-sizes';
import { filtersHideCommits, headCommits, readGraphCommits, readGraphRefs } from './graph-git';
import { onGraphSettingsChange, readGraphSettings, updateGraphSettings } from './graph-settings';

export const GRAPH_VIEW_ID = 'lineage.graph';

/** Commits read at first, and added each time the list is scrolled to the end. */
const PAGE_SIZE = 500;

/** Wait this long after the repository changes before reading the graph again. */
const REFRESH_DELAY_MS = 400;

function graphCommit(commit: Commit, locale: string): GraphCommit {
  const separate = commit.committer && commit.committer !== commit.author;
  return {
    sha: commit.sha,
    parents: commit.parents,
    author: commit.author,
    authorEmail: commit.authorEmail,
    ...(separate && { committer: commit.committer }),
    date: absoluteDate(shownTime(commit, dateSource()), locale, dateFormat()),
    summary: commit.summary,
  };
}

export class GraphView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  private root: string | undefined;
  private filters: GraphFilters = {};
  private limit = PAGE_SIZE;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with every read, so a slow, outdated read can't replace a newer one. */
  private version = 0;
  private selected: string | undefined;
  /** A commit to select once the graph is shown (Show in Commit Graph). */
  private pendingSelect: string | undefined;

  constructor(private readonly deps: RevisionDeps) {
    for (const repository of deps.gitApi.repositories) this.watch(repository.rootUri.fsPath);
    this.disposables.push(
      deps.gitApi.onDidOpenRepository((repository) => {
        this.watch(repository.rootUri.fsPath);
        this.pickRepository();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => this.pickRepository()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('lineage.dates')) this.scheduleRefresh();
      }),
      onPaneSizesChange((sizes) => void this.post({ type: 'paneSizes', sizes })),
      onGraphSettingsChange(
        () => void this.post({ type: 'graphSettings', settings: readGraphSettings() }),
      ),
    );
    this.pickRepository();
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: webviewResourceRoots(this.deps.extensionUri),
    };
    view.webview.html = getWebviewHtml(view.webview, this.deps.extensionUri, 'graph');
    view.webview.onDidReceiveMessage((message: WebviewToExtension) => {
      void this.receive(message).catch((error: unknown) => {
        showError(gitErrorText(error), error);
      });
    });
    view.onDidChangeVisibility(() => {
      if (view.visible) this.scheduleRefresh();
    });
  }

  /** The repository the graph shows. */
  get repositoryRoot(): string | undefined {
    return this.root;
  }

  /** Shows the graph and selects a commit in it. */
  async reveal(root: string | undefined, sha: string | undefined): Promise<void> {
    if (root && root !== this.root) {
      this.root = root;
      this.filters = {};
      this.limit = PAGE_SIZE;
    }
    this.pendingSelect = sha;
    await vscode.commands.executeCommand(`${GRAPH_VIEW_ID}.focus`);
    await this.refresh();
  }

  private pickRepository(): void {
    const uri = vscode.window.activeTextEditor?.document.uri;
    const repository =
      (uri?.scheme === 'file' ? this.deps.gitApi.getRepository(uri) : null) ??
      (this.root ? null : this.deps.gitApi.repositories[0]);
    const root = repository?.rootUri.fsPath;
    if (!root || root === this.root) return;
    this.root = root;
    this.filters = {};
    this.limit = PAGE_SIZE;
    this.selected = undefined;
    this.scheduleRefresh();
  }

  private watch(root: string): void {
    if (this.watched.has(root)) return;
    this.watched.add(root);
    const repository = this.deps.gitApi.repositories.find(
      (candidate) => candidate.rootUri.fsPath === root,
    );
    if (!repository) return;
    let last = '';
    this.disposables.push(
      repository.state.onDidChange(() => {
        const head = repository.state.HEAD;
        const key = `${head?.name}|${head?.commit}|${head?.ahead}|${head?.behind}`;
        if (key === last) return;
        last = key;
        if (root === this.root) this.scheduleRefresh();
      }),
    );
  }

  scheduleRefresh(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), REFRESH_DELAY_MS);
  }

  async refresh(): Promise<void> {
    clearTimeout(this.timer);
    const root = this.root;
    if (!this.view || !root) return;
    const version = ++this.version;
    const data = await this.read(root);
    if (version !== this.version) return;
    await this.post({ type: 'showGraph', data });
    const select = this.pendingSelect;
    this.pendingSelect = undefined;
    if (select) {
      await this.post({ type: 'graphSelect', sha: select });
      await this.showDetails(select);
    }
  }

  private async read(root: string): Promise<GraphViewData> {
    const { git } = this.deps;
    const locale = vscode.env.language;
    const filters = this.filters;
    const base = {
      repository: path.basename(root),
      root,
      filters,
      lines: !filtersHideCommits(filters),
    };
    try {
      const [{ commits, hasMore }, refs, inHead, userEmail] = await Promise.all([
        readGraphCommits(git, root, filters, this.limit),
        readGraphRefs(git, root),
        headCommits(git, root, this.limit + 1),
        git
          .run(['config', 'user.email'], { cwd: root })
          .then((output) => output.trim())
          .catch(() => ''),
      ]);
      const shown = new Set(commits.map((commit) => commit.sha));
      return {
        ...base,
        commits: commits.map((commit) => graphCommit(commit, locale)),
        refs: refs.refs,
        ...(refs.head && { head: refs.head }),
        inHead: inHead.filter((sha) => shown.has(sha)),
        ...(userEmail && { userEmail }),
        hasMore,
        authors: [...new Set(commits.map((commit) => commit.author))].sort((a, b) =>
          a.localeCompare(b),
        ),
      };
    } catch (error) {
      log(`Commit graph: ${errorDetails(error)}`);
      return {
        ...base,
        commits: [],
        refs: [],
        inHead: [],
        hasMore: false,
        authors: [],
        error: gitErrorText(error),
      };
    }
  }

  private async receive(message: WebviewToExtension): Promise<void> {
    const root = this.root;
    if (message.type === 'ready') {
      await this.post({ type: 'graphSettings', settings: readGraphSettings() });
      await this.post({ type: 'paneSizes', sizes: readPaneSizes() });
      await this.refresh();
      if (this.selected) await this.showDetails(this.selected);
    } else if (message.type === 'graphFilter') {
      this.filters = message.filters;
      this.limit = PAGE_SIZE;
      await this.refresh();
    } else if (message.type === 'changeGraphSettings') {
      await updateGraphSettings(message.settings);
    } else if (message.type === 'graphLoadMore') {
      this.limit += PAGE_SIZE;
      await this.refresh();
    } else if (message.type === 'graphRefresh') {
      await this.refresh();
    } else if (message.type === 'savePaneSizes') {
      await savePaneSizes(message.sizes);
    } else if (message.type === 'graphSelectCommit') {
      await this.showDetails(message.sha);
    } else if (message.type === 'graphOpenCommit' && root) {
      await showCommitDetails(this.deps, root, message.sha);
    } else if (message.type === 'showOutput') {
      showLog();
    } else if (message.type === 'graphCopySha') {
      await vscode.commands.executeCommand(COPY_SHA_COMMAND, message.sha);
    } else if (message.type === 'graphOpenFile' && root) {
      const details = await commitDetails(this.deps.git, root, message.sha);
      const file = details.files[message.index];
      if (file) {
        await showFileInCommits(
          this.deps,
          root,
          { sha: details.sha, parents: details.parents },
          file,
          details.files,
        );
      }
    }
  }

  private async showDetails(sha: string | undefined): Promise<void> {
    this.selected = sha;
    const root = this.root;
    if (!sha || !root) {
      await this.post({ type: 'graphDetails', details: undefined });
      return;
    }
    const [details, branches] = await Promise.all([
      commitDetails(this.deps.git, root, sha),
      refsContaining(this.deps.git, root, sha, { tags: false }),
    ]);
    if (this.selected !== sha) return;
    const locale = vscode.env.language;
    const source = dateSource();
    const note = separateCommitNote(details, {
      locale,
      dateFormat: dateFormat(),
      source,
      withEmail: true,
    });
    const links = messageLinks(details.message, autolinksFor(this.deps.gitApi, root));
    const time = shownTime(details, source);
    const result: GraphCommitDetails = {
      sha: details.sha,
      parents: details.parents,
      message: details.message,
      ...(links.length > 0 && { messageLinks: links }),
      author: details.author,
      authorEmail: details.authorEmail,
      date: absoluteDate(time, locale, dateFormat()),
      ago: relativeTime(time, Date.now(), locale),
      ...(note && { separateCommit: note }),
      branches,
      files: details.files,
    };
    await this.post({ type: 'graphDetails', details: result });
  }

  private async post(message: ExtensionToWebview): Promise<void> {
    await this.view?.webview.postMessage(message);
  }
}
