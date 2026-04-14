// One commit's change to a file in the diff viewer, with Older / Newer to step through the file's
// history.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  DiffInput,
  HistoryPosition,
  MergeInfo,
  MergeView,
  Version,
} from '../../protocol/messages';
import { parentName, shortSha } from '../../protocol/text';
import type { BlameService } from '../blame/blame-service';
import { type OpenChangesArgs, openChangesArgs } from '../blame/hover';
import { dateSource } from '../blame/settings';
import { isOn } from '../features';
import {
  type ChangedFile,
  changedFiles,
  commitDetails,
  commitSummaries,
  refsContaining,
  resolvedFiles,
} from '../git/commits';
import { type FileRevision, fileAtRevision, fileHistory, type LineRevision } from '../git/log';
import { autolinksFor } from '../remotes/issue-links';
import { relativeTime, shownTime } from '../text/dates';
import { ChangesPanel, commitInfo } from '../webviews/changes-panel';
import { DiffPanel, type ListPlacement, openFromList } from '../webviews/diff-panel';
import { compareWithRevision } from './compare';
import { activeFileContext, type FileContext, type RevisionDeps } from './context';
import { type MergeEntry, mergeEntries, validView } from './merge-view';
import { revisionUri } from './revision-documents';
import { commitVersion } from './versions';

export interface HistoryFile {
  root: string;
  workingPath: string;
  languageId: string;
}

/**
 * Shows what history[index] changed in the file: its parent's version → its version. For a merge,
 * `parentIndex` picks the parent (0 for the first).
 */
export async function showRevisionChanges(
  deps: RevisionDeps,
  file: HistoryFile,
  history: FileRevision[],
  index: number,
  placement?: ListPlacement,
  parentIndex = 0,
): Promise<void> {
  const revision = history[index];
  if (!revision) return;
  await DiffPanel.show(
    deps,
    {
      ...(await revisionInput(deps, file, revision, parentIndex)),
      history: historyPosition(history, index),
    },
    {
      // Older and Newer leave the list: the other files didn't change in those commits.
      navigate: (direction) =>
        showRevisionChanges(deps, file, history, direction === 'older' ? index + 1 : index - 1),
      files: { root: file.root, workingPath: file.workingPath },
      ...placement,
    },
  );
}

/**
 * Shows what history[index] changed in the file, at the lines a line or function history follows,
 * with Older / Newer to step through the commits that changed those lines (`of`).
 */
export async function showLineRevisionChanges(
  deps: RevisionDeps,
  file: HistoryFile,
  history: LineRevision[],
  index: number,
  of: 'lines' | 'function' = 'lines',
): Promise<void> {
  const revision = history[index];
  if (!revision) return;
  await DiffPanel.show(
    deps,
    {
      ...(await revisionInput(deps, file, revision, 0)),
      history: { ...historyPosition(history, index), of },
      ...(revision.lines && { followedLines: revision.lines }),
    },
    {
      navigate: (direction) =>
        showLineRevisionChanges(
          deps,
          file,
          history,
          direction === 'older' ? index + 1 : index - 1,
          of,
        ),
      files: { root: file.root, workingPath: file.workingPath },
    },
  );
}

/** The two versions of the file that a commit's change compares: a parent's and the commit's. */
async function revisionInput(
  deps: RevisionDeps,
  file: HistoryFile,
  revision: FileRevision,
  parentIndex: number,
): Promise<DiffInput> {
  const parent = revision.parents[parentIndex];
  const [before, after, parentSubject] = await Promise.all([
    parent && revision.previousPath
      ? fileAtRevision(deps.git, file.root, parent, revision.previousPath)
      : Promise.resolve(undefined),
    fileAtRevision(deps.git, file.root, revision.sha, revision.path),
    parent
      ? commitSummaries(deps.git, file.root, [parent]).then(
          (summaries) => summaries.get(parent),
          () => undefined,
        )
      : Promise.resolve(undefined),
  ]);
  const renamed = revision.status === 'R' && revision.previousPath !== revision.path;
  // The older side names the parent by its own hash and subject; the newer side adds who made the
  // commit and when.
  const time = shownTime(revision, dateSource());
  const ago = time > 0 ? relativeTime(time, Date.now(), vscode.env.language) : undefined;
  return {
    path: revision.path,
    languageId: file.languageId,
    before: {
      version: parent
        ? commitVersion(parent, { subject: parentSubject })
        : { kind: 'none', reason: 'firstCommit' },
      ...(renamed && revision.previousPath && { path: revision.previousPath }),
      ...(before === undefined && { missing: true }),
      text: before ?? '',
    },
    after: {
      version: commitVersion(revision.sha, {
        subject: revision.summary,
        author: revision.author,
        ago,
      }),
      ...(after === undefined && { missing: true }),
      text: after ?? '',
    },
  };
}

function historyPosition(history: readonly FileRevision[], index: number): HistoryPosition {
  const revision = history[index] as FileRevision;
  return {
    index: index + 1,
    count: history.length,
    sha: revision.sha,
    author: revision.author,
    summary: revision.summary,
    hasOlder: index < history.length - 1,
    hasNewer: index > 0,
  };
}

/**
 * Opens a commit's change to a file (from blame). For uncommitted lines, compares the file with
 * HEAD instead.
 */
export async function showCommitChanges(deps: RevisionDeps, args: OpenChangesArgs): Promise<void> {
  const uri = vscode.Uri.parse(args.uri);
  if (args.uncommitted) {
    const document = await vscode.workspace.openTextDocument(uri);
    const file: FileContext = {
      root: args.root,
      workingPath: path.relative(args.root, uri.fsPath).split(path.sep).join('/'),
      workingUri: uri,
      document,
    };
    await compareWithRevision(deps, file, 'HEAD', file.workingPath, { kind: 'head' });
    return;
  }

  const workingPath = path.relative(args.root, uri.fsPath).split(path.sep).join('/');
  const history = await fileHistory(deps.git, args.root, workingPath);
  const index = history.findIndex((revision) => revision.sha === args.sha);
  if (index >= 0) {
    await showRevisionChanges(
      deps,
      { root: args.root, workingPath, languageId: args.languageId },
      history,
      index,
    );
    return;
  }

  // Not in the file's history as `git log --follow` sees it: show the commit on its own.
  const revision: FileRevision = {
    sha: args.sha,
    parents: args.previous ? [args.previous.sha] : [],
    author: '',
    authorEmail: '',
    authorTime: 0,
    committer: '',
    committerEmail: '',
    committerTime: 0,
    summary: '',
    status: args.previous ? 'M' : 'A',
    path: args.path,
    ...(args.previous && { previousPath: args.previous.path }),
  };
  await showRevisionChanges(
    deps,
    { root: args.root, workingPath, languageId: args.languageId },
    [revision],
    0,
  );
}

/** Opens the change of the commit that last changed the line with the cursor. */
export async function openLineCommit(deps: RevisionDeps, blame: BlameService): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const file = activeFileContext(deps.gitApi);
  if (!editor || !file) return;
  if (file.revision) {
    void vscode.window.showInformationMessage(
      'Open the file in the working tree to see line history.',
    );
    return;
  }
  const documentBlame = await blame.get(editor.document);
  const line = documentBlame?.blame.lines[editor.selection.active.line];
  if (!documentBlame || !line) {
    void vscode.window.showInformationMessage('No blame for this line.');
    return;
  }
  await showCommitChanges(deps, openChangesArgs(editor.document, documentBlame.root, line.commit));
}

/** Files that the diff viewer can show: binary files are left out. */
export function textFiles(files: readonly ChangedFile[]): ChangedFile[] {
  return files.filter((file) => file.added !== undefined);
}

/**
 * Opens one file's change in a commit (from the Commits view or the commit page), as part of the
 * commit's list of files when `files` is given: the viewer can then move to the other files.
 */
export async function showFileInCommits(
  deps: RevisionDeps,
  root: string,
  commit: { sha: string; parents: string[] },
  file: ChangedFile,
  files?: readonly ChangedFile[],
): Promise<void> {
  const listed = files ? textFiles(files) : [];
  const index = listed.findIndex((other) => other.path === file.path);
  if (index < 0) {
    await showFileInCommit(deps, root, commit, file);
    return;
  }
  const open = openFromList(
    `Commit ${shortSha(commit.sha)}`,
    listed.map((other) => other.path),
    (at, placement) => showFileInCommit(deps, root, commit, listed[at] as ChangedFile, placement),
  );
  await open(index);
}

/**
 * Opens one file's change in a commit. Steps through the file's history with Older / Newer when
 * the commit is part of it. For a merge, `parentIndex` picks the parent to compare with; the
 * history (which follows first parents) is only used for the first.
 */
export async function showFileInCommit(
  deps: RevisionDeps,
  root: string,
  commit: { sha: string; parents: string[] },
  file: ChangedFile,
  placement?: ListPlacement,
  parentIndex = 0,
): Promise<void> {
  const parent = commit.parents[parentIndex];
  // Ask VS Code which language the file is, from a version of it that exists.
  const languageSource =
    file.status === 'D' && parent
      ? { sha: parent, path: file.previousPath ?? file.path }
      : { sha: commit.sha, path: file.path };
  const languageId = (
    await vscode.workspace.openTextDocument(
      revisionUri({ root, ...languageSource, workingPath: file.path }),
    )
  ).languageId;

  const history = parentIndex === 0 ? await fileHistory(deps.git, root, file.path) : [];
  const index = history.findIndex((revision) => revision.sha === commit.sha);
  if (index >= 0) {
    await showRevisionChanges(
      deps,
      { root, workingPath: file.path, languageId },
      history,
      index,
      placement,
    );
    return;
  }

  const previousPath = file.status === 'A' ? undefined : (file.previousPath ?? file.path);
  const revision: FileRevision = {
    sha: commit.sha,
    parents: commit.parents,
    author: '',
    authorEmail: '',
    authorTime: 0,
    committer: '',
    committerEmail: '',
    committerTime: 0,
    summary: '',
    status: file.status,
    path: file.path,
    ...(previousPath !== undefined && { previousPath }),
  };
  await showRevisionChanges(
    deps,
    { root, workingPath: file.path, languageId },
    [revision],
    0,
    placement,
    parentIndex,
  );
}

/**
 * Opens the commit's page: its message and details, and the diff of every file it changed. A
 * merge is compared with one parent (`view`, the first by default), or the page shows only the
 * files the merge resolved, each compared with every parent.
 */
export async function showCommitDetails(
  deps: RevisionDeps,
  root: string,
  sha: string,
  view: MergeView = 0,
): Promise<void> {
  const [details, refs] = await Promise.all([
    commitDetails(deps.git, root, sha),
    refsContaining(deps.git, root, sha),
  ]);
  const parent = details.parents[0];
  const short = shortSha(details.sha);
  const isMerge = details.parents.length > 1;
  let entries: MergeEntry[];
  let before: Version;
  let merge: MergeInfo | undefined;
  if (isMerge) {
    const shown = validView(view, details.parents.length);
    const [resolved, summaries, filesByParent] = await Promise.all([
      resolvedFiles(deps.git, root, details.sha).catch(() => []),
      commitSummaries(deps.git, root, details.parents).catch(() => new Map<string, string>()),
      Promise.all(
        details.parents.map((parentSha, index) =>
          index === 0
            ? details.files
            : shown === 'resolutions' || shown === index
              ? changedFiles(deps.git, root, parentSha, details.sha)
              : undefined,
        ),
      ),
    ]);
    entries = mergeEntries(details.parents, shown, filesByParent, resolved, summaries);
    const shownParent = shown === 'resolutions' ? undefined : details.parents[shown];
    before = shownParent
      ? commitVersion(shownParent, { subject: summaries.get(shownParent) })
      : { kind: 'parents' };
    merge = {
      parents: details.parents.map((parentSha) => ({
        sha: parentSha,
        summary: summaries.get(parentSha) ?? '',
      })),
      view: shown,
      resolvedCount: resolved.length,
    };
  } else {
    entries = details.files.map((file) => ({ file, parentIndex: 0 }));
    before = parent ? commitVersion(parent) : { kind: 'none', reason: 'firstCommit' };
  }
  const files = entries.map((entry) => entry.file);
  const parentOf = new Map(entries.map((entry) => [entry.file, entry.parentIndex]));
  const listTitle =
    merge?.view === 'resolutions'
      ? `Files resolved in ${short}`
      : merge && merge.view !== 0
        ? `Commit ${short} against its ${parentName(merge.view)}`
        : `Commit ${short}`;

  ChangesPanel.show(deps, {
    root,
    data: {
      commit: {
        ...commitInfo(details, autolinksFor(deps.gitApi, root)),
        ...(refs.length > 0 && { refs }),
      },
      versions: { before, after: commitVersion(details.sha) },
      files,
      openOnRemote: isOn('lineage.remotes.enabled'),
      ...(merge && { merge }),
    },
    readFile: async (file) => {
      const base = details.parents[parentOf.get(file) ?? 0];
      const [before, after] = await Promise.all([
        base && file.status !== 'A'
          ? fileAtRevision(deps.git, root, base, file.previousPath ?? file.path)
          : Promise.resolve(undefined),
        file.status === 'D'
          ? Promise.resolve(undefined)
          : fileAtRevision(deps.git, root, details.sha, file.path),
      ]);
      return { before, after };
    },
    openFile: async (index) => {
      const entry = entries[index];
      if (entry) await showEntryInCommit(deps, root, details, entries, entry, listTitle);
    },
    openOnRemote: async () => {
      await vscode.commands.executeCommand('lineage.openCommitOnRemote', {
        root,
        sha: details.sha,
      });
    },
    openCommit: (parentSha) => showCommitDetails(deps, root, parentSha),
    ...(isMerge && {
      changeMergeView: (next: MergeView) => showCommitDetails(deps, root, sha, next),
    }),
  });
}

/**
 * Opens one file of a commit page in the diff viewer, compared with its entry's parent, as part
 * of the page's list of files (binary files are left out).
 */
async function showEntryInCommit(
  deps: RevisionDeps,
  root: string,
  commit: { sha: string; parents: string[] },
  entries: readonly MergeEntry[],
  entry: MergeEntry,
  title: string,
): Promise<void> {
  const listed = entries.filter((other) => other.file.added !== undefined);
  const index = listed.indexOf(entry);
  if (index < 0) {
    await showFileInCommit(deps, root, commit, entry.file, undefined, entry.parentIndex);
    return;
  }
  const open = openFromList(
    title,
    listed.map((other) => other.file.path),
    (at, placement) => {
      const target = listed[at] as MergeEntry;
      return showFileInCommit(deps, root, commit, target.file, placement, target.parentIndex);
    },
  );
  await open(index);
}
