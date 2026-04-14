import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { shortSha } from '../protocol/text';
import { AuthorCodeLens, SHOW_FILE_BLAME_COMMAND } from './blame/author-lens';
import { BlameService } from './blame/blame-service';
import { CurrentLineBlame } from './blame/current-line';
import { FileBlameAnnotations } from './blame/file-blame';
import { COPY_SHA_COMMAND, OPEN_CHANGES_COMMAND, type OpenChangesArgs } from './blame/hover';
import { affectsDates } from './blame/settings';
import { registerCodeCommands } from './code/code-commands';
import { EngineClient } from './engine-client';
import { chooseFeatures, showEditorSettings } from './features';
import { GitRunner } from './git/runner';
import {
  formatGitVersion,
  isSupportedGitVersion,
  MIN_GIT_VERSION,
  parseGitVersion,
} from './git/version';
import { getGitApi } from './git/vscode-git';
import * as graphCommands from './graph/graph-commands';
import { GRAPH_VIEW_ID, GraphView } from './graph/graph-view';
import { watchLanguages } from './languages';
import { createLog, showFailure } from './log';
import { watchConflictedFiles } from './merge/conflict-context';
import { openMergeTool, showConflicts } from './merge/merge-tool';
import {
  branchLink,
  commitLink,
  comparisonLink,
  fileLink,
  repositoryLink,
} from './remotes/remote-links';
import {
  openLineCommit,
  showCommitChanges,
  showCommitDetails,
  showFileInCommits,
} from './revisions/commit-changes';
import {
  compareWithCommit,
  compareWithHead,
  compareWithPrevious,
  compareWithRef,
} from './revisions/compare';
import { compareRefs, compareWithCurrentBranch } from './revisions/compare-refs';
import {
  openFileAtRevision,
  openNextRevision,
  openPreviousRevision,
  openWorkingFile,
} from './revisions/navigate';
import { REVISION_SCHEME, RevisionDocumentProvider } from './revisions/revision-documents';
import { showStagedChanges, showUnstagedChanges } from './staging/staging';
import { type BranchesNode, BranchesView } from './views/branches-view';
import { CHANGES_VIEW_ID, ChangesView, type CommitMenuRef } from './views/changes-view';
import type { CommitsNode } from './views/commits-contents';
import {
  CommitsView,
  OPEN_BRANCH_CHANGES_COMMAND,
  OPEN_BRANCH_FILE_COMMAND,
} from './views/commits-view';
import { FILE_HISTORY_CHART_VIEW_ID, FileHistoryChartView } from './views/file-history-chart';
import { type FileHistoryNode, FileHistoryView } from './views/file-history-view';
import { type FunctionHistoryNode, FunctionHistoryView } from './views/function-history-view';
import {
  type CommitRef,
  type FileChangeRef,
  OPEN_FILE_CHANGE_COMMAND,
  SHOW_COMMIT_DETAILS_COMMAND,
  StatusFileDecorations,
} from './views/items';
import { type LineHistoryNode, LineHistoryView } from './views/line-history-view';
import {
  OPEN_STASH_COMMAND,
  OPEN_STASH_FILE_COMMAND,
  type StashesNode,
  StashesView,
} from './views/stashes-view';
import {
  SHOW_WORKTREE_COMMITS_COMMAND,
  type WorktreesNode,
  WorktreesView,
} from './views/worktrees-view';
import { DiffPanel } from './webviews/diff-panel';
import { storePaneSizesIn } from './webviews/pane-sizes';
import { OpenWindows } from './worktrees/open-windows';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  context.subscriptions.push(createLog(), storePaneSizesIn(context.globalState));
  const gitApi = await getGitApi();
  const git = new GitRunner(gitApi.git.path);
  void warnIfGitTooOld(git);

  const engine = new EngineClient(context.asAbsolutePath('dist/engine-worker.mjs'), {
    grammarDir: context.asAbsolutePath('dist/grammars'),
    runtimeWasmPath: context.asAbsolutePath('dist/web-tree-sitter.wasm'),
  });

  const revisions = { gitApi, git, engine, extensionUri: context.extensionUri };
  const blame = new BlameService(git, gitApi);
  const fileBlame = new FileBlameAnnotations(blame, gitApi);
  const toggleFileBlame = () => fileBlame.toggle(vscode.window.activeTextEditor);
  const authorLens = new AuthorCodeLens(blame, engine);
  const commitsView = new CommitsView(revisions, context.workspaceState);
  const branchesView = new BranchesView(revisions, context.workspaceState);
  // Each window's file of the worktrees it has open, in a folder all windows share.
  const openWindows = new OpenWindows(
    path.join(context.globalStorageUri.fsPath, 'windows'),
    gitApi,
  );
  const worktreesView = new WorktreesView(revisions, openWindows, context.workspaceState);
  const worktreeCommand = (id: string, run: (node: WorktreesNode) => Promise<void>) =>
    registerCommand(`lineage.worktrees.${id}`, (node) => run(node as WorktreesNode));
  const changesView = new ChangesView(revisions, context.workspaceState);
  // The menus of the Changes view pass what its page says: the files, and what the button commits.
  const changesCommand = (id: string, run: (ref: CommitMenuRef | undefined) => Promise<void>) =>
    registerCommand(`lineage.changes.${id}`, (ref) => run(ref as CommitMenuRef | undefined));
  const links = { git, gitApi, blame };
  const fileHistoryView = new FileHistoryView(revisions);
  const lineHistoryView = new LineHistoryView(revisions);
  const functionHistoryView = new FunctionHistoryView(revisions);
  const stashesView = new StashesView(revisions, context.workspaceState);
  const stashCommand = (id: string, run: (node: StashesNode) => Promise<void>) =>
    registerCommand(id, (node) => run(node as StashesNode));
  const graphView = new GraphView(revisions);
  const fileHistoryChart = new FileHistoryChartView(revisions);
  const graphCommand = (id: string, run: (deps: typeof revisions, arg: unknown) => Promise<void>) =>
    registerCommand(`lineage.graph.${id}`, (arg) => run(revisions, arg));

  context.subscriptions.push(
    engine,
    blame,
    fileBlame,
    new CurrentLineBlame(blame, fileBlame, gitApi),
    authorLens,
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, authorLens),
    registerCommand(SHOW_FILE_BLAME_COMMAND, (uri) => {
      const editor = vscode.window.visibleTextEditors.find(
        (visible) => visible.document.uri.toString() === String(uri),
      );
      return fileBlame.show(editor ?? vscode.window.activeTextEditor);
    }),
    registerCommand('lineage.toggleFileBlame', toggleFileBlame),
    // Same action; a second id so the editor title's button and menu can show a different icon and
    // title while blame is shown.
    registerCommand('lineage.hideFileBlame', toggleFileBlame),
    registerCommand('lineage.showFileBlame', () => fileBlame.show(vscode.window.activeTextEditor)),
    vscode.workspace.registerTextDocumentContentProvider(
      REVISION_SCHEME,
      new RevisionDocumentProvider(git),
    ),
    registerCommand('lineage.showDiffWithHead', () => compareWithHead(revisions)),
    registerCommand('lineage.compareWithPrevious', () => compareWithPrevious(revisions)),
    registerCommand('lineage.compareWithRef', () => compareWithRef(revisions)),
    registerCommand('lineage.compareRefs', () => compareRefs(revisions)),
    registerCommand('lineage.compareWithCurrentBranch', () => compareWithCurrentBranch(revisions)),
    registerCommand('lineage.chooseFeatures', () => chooseFeatures()),
    registerCommand('lineage.showSettings', () => showEditorSettings(context.extension.id)),
    registerCommand('lineage.showUnstagedChanges', (arg) => showUnstagedChanges(revisions, arg)),
    registerCommand('lineage.showStagedChanges', (arg) => showStagedChanges(revisions, arg)),
    watchLanguages(),
    registerCommand('lineage.compareWithCommit', () => compareWithCommit(revisions)),
    registerCommand('lineage.showConflicts', (arg) => showConflicts(revisions, arg)),
    registerCommand('lineage.openMergeTool', (arg) => openMergeTool(revisions, arg)),
    watchConflictedFiles(gitApi),
    graphView,
    vscode.window.registerWebviewViewProvider(GRAPH_VIEW_ID, graphView, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    registerCommand('lineage.showGraph', () => graphView.reveal(undefined, undefined)),
    fileHistoryChart,
    vscode.window.registerWebviewViewProvider(FILE_HISTORY_CHART_VIEW_ID, fileHistoryChart, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    registerCommand('lineage.showFileHistoryChart', () => fileHistoryChart.reveal()),
    registerCommand('lineage.graph.showCommit', async (arg) => {
      const ref = commitRefOf(arg);
      await graphView.reveal(ref?.root, ref?.sha);
    }),
    graphCommand('switchToCommit', graphCommands.switchToCommit),
    graphCommand('createBranch', graphCommands.createBranchAt),
    graphCommand('createTag', graphCommands.createTagAt),
    graphCommand('cherryPick', graphCommands.cherryPickCommit),
    graphCommand('revert', graphCommands.revertCommit),
    graphCommand('reset', graphCommands.resetToCommit),
    graphCommand('compareWithHead', graphCommands.compareCommitWithHead),
    graphCommand('compareWithWorkingTree', graphCommands.compareCommitWithWorkingTree),
    graphCommand('switchToRef', graphCommands.switchToRef),
    graphCommand('mergeIntoCurrent', graphCommands.mergeRefIntoCurrent),
    graphCommand('rebaseOnto', graphCommands.rebaseCurrentOntoRef),
    graphCommand('compareWithCurrent', graphCommands.compareRefWithCurrent),
    graphCommand('deleteRef', graphCommands.deleteRef),
    registerCommand('lineage.openLineCommit', () => openLineCommit(revisions, blame)),
    registerCommand('lineage.openFileAtRevision', () => openFileAtRevision(revisions)),
    registerCommand('lineage.openPreviousRevision', () => openPreviousRevision(revisions)),
    registerCommand('lineage.openNextRevision', () => openNextRevision(revisions)),
    registerCommand('lineage.openWorkingFile', () => openWorkingFile(revisions)),
    registerCommand('lineage.diff.openWorkingFile', async () =>
      DiffPanel.requestOpenInEditor('workingTree'),
    ),
    registerCommand('lineage.diff.save', () => DiffPanel.save()),
    ...registerCodeCommands(),
    registerCommand(OPEN_CHANGES_COMMAND, (args) =>
      showCommitChanges(revisions, args as OpenChangesArgs),
    ),
    commitsView,
    branchesView,
    openWindows,
    worktreesView,
    changesView,
    vscode.window.registerWebviewViewProvider(CHANGES_VIEW_ID, changesView, {
      // Coming back to the sidebar shows the message box at once, as VS Code's own does.
      webviewOptions: { retainContextWhenHidden: true },
    }),
    fileHistoryView,
    lineHistoryView,
    functionHistoryView,
    stashesView,
    vscode.window.registerFileDecorationProvider(new StatusFileDecorations()),
    registerCommand('lineage.commits.refresh', async () => commitsView.refresh()),
    // Commit tooltips show dates.
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!affectsDates(event)) return;
      commitsView.refresh();
      branchesView.refresh();
      worktreesView.refresh();
      fileHistoryView.refresh();
      lineHistoryView.refresh();
      functionHistoryView.refresh();
      stashesView.refresh();
    }),
    registerCommand('lineage.commits.loadMore', async () => commitsView.loadMore()),
    registerCommand('lineage.commits.showOwn', () => commitsView.setMode('own')),
    registerCommand('lineage.commits.showAll', () => commitsView.setMode('all')),
    registerCommand('lineage.commits.showThisWindow', () => commitsView.showThisWindow()),
    registerCommand(OPEN_BRANCH_CHANGES_COMMAND, (node) =>
      commitsView.openChanges(node as CommitsNode),
    ),
    registerCommand(OPEN_BRANCH_FILE_COMMAND, (node) =>
      commitsView.openChangedFile(node as CommitsNode),
    ),
    registerCommand('lineage.commits.openFile', (node) =>
      commitsView.openFile(node as CommitsNode),
    ),
    worktreesView.onDidChangeInGit(() => commitsView.changedOutside()),
    registerCommand(SHOW_WORKTREE_COMMITS_COMMAND, (arg) => {
      const { root, info } = arg as WorktreesNode;
      return commitsView.showWorktree({ root, folder: info.worktree.path });
    }),
    commitsView.onDidPickWorktree((worktree) => void graphView.follow(worktree)),
    worktreesView.onDidChangeInGit(() => void graphView.checkFollowed()),
    registerCommand('lineage.branches.refresh', async () => branchesView.refresh()),
    registerCommand('lineage.branches.loadMore', async (node) =>
      branchesView.loadMore(node as BranchesNode),
    ),
    registerCommand('lineage.branches.checkOut', (node) =>
      branchesView.checkOut(node as BranchesNode),
    ),
    // The view's title bar passes the selected branch too, so its button has a command of its own.
    registerCommand('lineage.branches.newBranch', () => branchesView.newBranch()),
    registerCommand('lineage.branches.newBranchHere', (node) =>
      branchesView.newBranch(node as BranchesNode),
    ),
    registerCommand('lineage.branches.merge', (node) => branchesView.merge(node as BranchesNode)),
    registerCommand('lineage.branches.rebase', (node) => branchesView.rebase(node as BranchesNode)),
    registerCommand('lineage.branches.compareWithCurrent', (node) =>
      branchesView.compareWithCurrent(node as BranchesNode),
    ),
    registerCommand('lineage.branches.compareWithWorkingTree', (node) =>
      branchesView.compareWithWorkingTree(node as BranchesNode),
    ),
    registerCommand('lineage.branches.showInGraph', (node) =>
      branchesView.showInGraph(node as BranchesNode),
    ),
    registerCommand('lineage.branches.rename', (node) => branchesView.rename(node as BranchesNode)),
    registerCommand('lineage.branches.delete', (node) => branchesView.delete(node as BranchesNode)),
    registerCommand('lineage.branches.openInNewWorktree', (node) =>
      branchesView.openInNewWorktree(node as BranchesNode),
    ),
    registerCommand('lineage.worktrees.refresh', async () => worktreesView.refresh()),
    registerCommand('lineage.worktrees.newWorktree', () => worktreesView.newWorktree()),
    registerCommand('lineage.worktrees.newBranchWorktree', () => worktreesView.newBranchWorktree()),
    registerCommand('lineage.worktrees.switch', () => worktreesView.switchWorktree()),
    worktreeCommand('open', (node) => worktreesView.open(node)),
    worktreeCommand('openHere', (node) => worktreesView.openHere(node)),
    worktreeCommand('addToWorkspace', (node) => worktreesView.addToWorkspace(node)),
    worktreeCommand('openTerminal', (node) => worktreesView.openTerminal(node)),
    // One command per system, for the menu's name: Finder, File Explorer, or a file manager.
    worktreeCommand('revealInFinder', (node) => worktreesView.revealInOS(node)),
    worktreeCommand('revealInExplorer', (node) => worktreesView.revealInOS(node)),
    worktreeCommand('openContainingFolder', (node) => worktreesView.revealInOS(node)),
    worktreeCommand('compareWithCurrent', (node) => worktreesView.compareWithCurrent(node)),
    worktreeCommand('lock', (node) => worktreesView.lock(node)),
    worktreeCommand('unlock', (node) => worktreesView.unlock(node)),
    worktreeCommand('delete', (node) => worktreesView.delete(node)),
    worktreeCommand('prune', (node) => worktreesView.prune(node)),
    worktreeCommand('repair', (node) => worktreesView.repair(node)),
    worktreeCommand('openFileChange', (node) => worktreesView.openFileChange(node)),
    worktreeCommand('openFile', (node) => worktreesView.openFile(node)),
    registerCommand('lineage.changes.refresh', () => changesView.refresh()),
    // View as Tree and View as List in the title bar of each view that lists files.
    ...Object.entries({
      changes: changesView,
      commits: commitsView,
      branches: branchesView,
      worktrees: worktreesView,
      stashes: stashesView,
    }).flatMap(([view, provider]) => [
      registerCommand(`lineage.${view}.viewAsTree`, () => provider.setViewMode('tree')),
      registerCommand(`lineage.${view}.viewAsList`, () => provider.setViewMode('list')),
    ]),
    changesCommand('open', (ref) => changesView.act('open', ref)),
    changesCommand('openFile', (ref) => changesView.act('openFile', ref)),
    changesCommand('stage', (ref) => changesView.act('stage', ref)),
    changesCommand('unstage', (ref) => changesView.act('unstage', ref)),
    changesCommand('discard', (ref) => changesView.act('discard', ref)),
    registerCommand('lineage.commitStaged', () => changesView.commit('staged')),
    registerCommand('lineage.commitAll', () => changesView.commit('all')),
    registerCommand('lineage.undoCommit', () => changesView.undoCommit()),
    changesCommand('commit', (ref) => changesView.commitFiles(ref)),
    changesCommand('commitSelected', (ref) => changesView.commitFiles(ref)),
    changesCommand('commitAndPush', (ref) => changesView.commitAnd('git.push', ref)),
    changesCommand('commitAndSync', (ref) => changesView.commitAnd('git.sync', ref)),
    changesCommand('amend', () => changesView.setAmend(true)),
    changesCommand('cancelAmend', () => changesView.setAmend(false)),
    // The same with Amend on, under names that say so.
    changesCommand('amendFiles', (ref) => changesView.commitFiles(ref)),
    changesCommand('amendSelected', (ref) => changesView.commitFiles(ref)),
    changesCommand('amendAll', () => changesView.commit('all')),
    changesCommand('amendMessage', () => changesView.commit('message')),
    registerCommand('lineage.fileHistory.refresh', async () => fileHistoryView.refresh()),
    registerCommand('lineage.fileHistory.openChanges', (node) =>
      fileHistoryView.openChanges(node as FileHistoryNode),
    ),
    registerCommand('lineage.fileHistory.openFile', (node) =>
      fileHistoryView.openFile(node as FileHistoryNode),
    ),
    registerCommand('lineage.showLineHistory', () => lineHistoryView.show()),
    registerCommand('lineage.lineHistory.refresh', async () => lineHistoryView.refresh()),
    registerCommand('lineage.lineHistory.openChanges', (node) =>
      lineHistoryView.openChanges(node as LineHistoryNode),
    ),
    registerCommand('lineage.lineHistory.openFile', (node) =>
      lineHistoryView.openFile(node as LineHistoryNode),
    ),
    registerCommand('lineage.showFunctionHistory', () => functionHistoryView.show()),
    registerCommand('lineage.functionHistory.refresh', async () => functionHistoryView.refresh()),
    registerCommand('lineage.functionHistory.openChanges', (node) =>
      functionHistoryView.openChanges(node as FunctionHistoryNode),
    ),
    registerCommand('lineage.functionHistory.openFile', (node) =>
      functionHistoryView.openFile(node as FunctionHistoryNode),
    ),
    registerCommand('lineage.stashChanges', () => stashesView.stashChanges()),
    registerCommand('lineage.stashes.refresh', async () => stashesView.refresh()),
    stashCommand(OPEN_STASH_COMMAND, (node) => stashesView.open(node)),
    stashCommand(OPEN_STASH_FILE_COMMAND, (node) => stashesView.openFile(node)),
    stashCommand('lineage.stashes.apply', (node) => stashesView.apply(node, false)),
    stashCommand('lineage.stashes.pop', (node) => stashesView.apply(node, true)),
    stashCommand('lineage.stashes.drop', (node) => stashesView.drop(node)),
    stashCommand('lineage.stashes.branch', (node) => stashesView.branch(node)),
    registerCommand(SHOW_COMMIT_DETAILS_COMMAND, async (arg) => {
      const ref = commitRefOf(arg);
      if (ref) await showCommitDetails(revisions, ref.root, ref.sha);
    }),
    registerCommand(OPEN_FILE_CHANGE_COMMAND, async (arg) => {
      const ref = arg as FileChangeRef;
      await showFileInCommits(revisions, ref.root, ref, ref.file, ref.files);
    }),
    registerCommand('lineage.openFileOnRemote', () => fileLink(links, 'open')),
    registerCommand('lineage.copyFileLink', () => fileLink(links, 'copy')),
    registerCommand('lineage.openCommitOnRemote', (arg) =>
      commitLink(links, 'open', commitRefOf(arg)),
    ),
    registerCommand('lineage.copyCommitLink', (arg) => commitLink(links, 'copy', commitRefOf(arg))),
    registerCommand('lineage.openBranchOnRemote', () => branchLink(links, 'open')),
    registerCommand('lineage.copyBranchLink', () => branchLink(links, 'copy')),
    registerCommand('lineage.openRepositoryOnRemote', () => repositoryLink(links, 'open')),
    registerCommand('lineage.openComparisonOnRemote', () => comparisonLink(links, 'open')),
    registerCommand(COPY_SHA_COMMAND, async (arg) => {
      const sha = typeof arg === 'string' ? arg : commitRefOf(arg)?.sha;
      if (!sha) return;
      await vscode.env.clipboard.writeText(sha);
      vscode.window.setStatusBarMessage(`Copied ${shortSha(sha)}`, 2000);
    }),
    registerCommand('lineage.toggleCurrentLineBlame', async () => {
      const config = vscode.workspace.getConfiguration('lineage.blame');
      const enabled = config.get('currentLine.enabled', true);
      await config.update('currentLine.enabled', !enabled, vscode.ConfigurationTarget.Global);
    }),
  );
}

export function deactivate(): void {}

/**
 * The commit a command is about: from a command link ({ root, sha }), a File History, Line
 * History, or Function History item, or a Commits view item ({ root, commit }).
 */
function commitRefOf(arg: unknown): CommitRef | undefined {
  if (!arg || typeof arg !== 'object') return undefined;
  if ('commit' in arg && 'root' in arg) {
    const node = arg as { root: string; commit: { sha: string } };
    return { root: node.root, sha: node.commit.sha };
  }
  if ('history' in arg) {
    const node = arg as FileHistoryNode;
    const revision = node.history[node.index];
    return revision && { root: node.file.root, sha: revision.sha };
  }
  if ('root' in arg && 'sha' in arg) return arg as CommitRef;
  return undefined;
}

/** Registers a command and shows any error it throws as an error message. */
function registerCommand(id: string, run: (arg: unknown) => Promise<void>): vscode.Disposable {
  return vscode.commands.registerCommand(id, async (arg: unknown) => {
    try {
      await run(arg);
    } catch (error) {
      showFailure(error);
    }
  });
}

async function warnIfGitTooOld(git: GitRunner): Promise<void> {
  const version = parseGitVersion(await git.run(['--version'], { cwd: os.homedir() }));
  if (version && !isSupportedGitVersion(version)) {
    void vscode.window.showWarningMessage(
      `Lineage needs Git ${formatGitVersion(MIN_GIT_VERSION)} or later. You have ${formatGitVersion(version)}.`,
    );
  }
}
