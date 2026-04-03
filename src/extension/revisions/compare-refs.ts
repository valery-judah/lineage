// "Compare Branches or Tags (All Files)": every file that differs between two versions of the
// repository on one page, with the commits only in each of them.
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CommitList, StagedCount, Version } from '../../protocol/messages';
import { changesTitle, versionName } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import {
  branchStatus,
  type ChangedFile,
  compareCommits,
  type OnlyIn,
  parseChangedFiles,
} from '../git/commits';
import { fileAtRevision, listRefs } from '../git/log';
import type { GitRunner } from '../git/runner';
import { languageIdForPath } from '../languages';
import { log } from '../log';
import { readStagedCounts } from '../staging/staged-files';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';
import { ChangesPanel } from '../webviews/changes-panel';
import { DiffPanel, type ListPlacement, openFromList } from '../webviews/diff-panel';
import { showCommitDetails, textFiles } from './commit-changes';
import { compareWithRevision } from './compare';
import { currentRepositoryRoot, type RevisionDeps } from './context';
import { pickRef, pickRefOrCompareWithCurrent, WORKING_TREE } from './pick';
import { headVersion, refVersion } from './versions';

/** Commits shown in each commit list; the rest are counted. */
const COMMIT_LIST_LIMIT = 200;

/** The current branch's name, or "HEAD" when no branch is checked out. */
async function currentBranch(git: GitRunner, root: string): Promise<string> {
  return (await branchStatus(git, root)).branch ?? 'HEAD';
}

/**
 * Picks two versions and compares them. A branch's or tag's compare button compares it with the
 * current branch right away.
 */
export async function compareRefs(deps: RevisionDeps): Promise<void> {
  const root = currentRepositoryRoot(deps.gitApi);
  if (!root) return;
  const [refs, current] = await Promise.all([
    listRefs(deps.git, root),
    currentBranch(deps.git, root),
  ]);
  const first = await pickRefOrCompareWithCurrent(refs, 'Compare: Pick the Older Version', current);
  if (!first) return;
  const target = first.withCurrent
    ? current
    : await pickRef(refs, `Compare ${first.ref} with…`, { workingTree: true });
  if (!target) return;
  await showComparison(deps, root, first.ref, target);
}

/** Picks a branch or tag and compares it with the current branch. */
export async function compareWithCurrentBranch(deps: RevisionDeps): Promise<void> {
  const root = currentRepositoryRoot(deps.gitApi);
  if (!root) return;
  const [refs, current] = await Promise.all([
    listRefs(deps.git, root),
    currentBranch(deps.git, root),
  ]);
  const base = await pickRef(refs, `Compare with ${current} (Current Branch)…`, {
    head: false,
    exclude: current,
  });
  if (base) await showComparison(deps, root, base, current);
}

/** The commits for a commit list, with their dates written as the settings say. */
function commitList(version: Version, otherVersion: Version, onlyIn: OnlyIn): CommitList {
  const now = Date.now();
  const locale = vscode.env.language;
  const source = dateSource();
  return {
    version,
    otherVersion,
    total: onlyIn.total,
    commits: onlyIn.commits.map((commit) => {
      const time = shownTime(commit, source);
      return {
        sha: commit.sha,
        summary: commit.summary,
        author: commit.author,
        ago: relativeTime(time, now, locale),
        date: absoluteDate(time, locale, dateFormat()),
      };
    }),
  };
}

/**
 * The commits only in `base` and only in `target` (HEAD for the working tree). Undefined when
 * both have the same commits, or git can't tell.
 */
async function commitsOnlyIn(
  git: GitRunner,
  root: string,
  base: string,
  target: string,
): Promise<[OnlyIn, OnlyIn] | undefined> {
  const other = target === WORKING_TREE ? 'HEAD' : target;
  try {
    const { onlyInA, onlyInB } = await compareCommits(git, root, base, other, COMMIT_LIST_LIMIT);
    if (onlyInA.total === 0 && onlyInB.total === 0) return undefined;
    return [onlyInA, onlyInB];
  } catch (error) {
    log(
      `Commit lists for ${base} and ${other}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/** Opens the page that compares two versions. */
export async function showComparison(
  deps: RevisionDeps,
  root: string,
  base: string,
  target: string,
): Promise<void> {
  // Two versions compared directly (two dots), like `git diff base target`. Without a target,
  // git compares with the working tree.
  const args = ['diff', '-M', '-z', base, ...(target === WORKING_TREE ? [] : [target])];
  const withWorkingTree = target === WORKING_TREE;
  const [nameStatus, numstat, onlyIn, counts, baseVersion, targetVersion, head] = await Promise.all(
    [
      deps.git.run([...args, '--name-status'], { cwd: root }),
      deps.git.run([...args, '--numstat'], { cwd: root }),
      commitsOnlyIn(deps.git, root, base, target),
      withWorkingTree ? readStagedCounts(deps.git, root) : undefined,
      refVersion(deps.git, root, base),
      withWorkingTree
        ? ({ kind: 'workingTree' } satisfies Version)
        : refVersion(deps.git, root, target),
      withWorkingTree ? headVersion(deps.git, root) : undefined,
    ],
  );
  // The commits of the working tree are HEAD's.
  const listVersion = head ?? targetVersion;
  const lists: [CommitList, CommitList] | undefined = onlyIn && [
    commitList(baseVersion, listVersion, onlyIn[0]),
    commitList(listVersion, baseVersion, onlyIn[1]),
  ];
  const files = parseChangedFiles(nameStatus, numstat);
  const stagedOf = (byPath: Map<string, StagedCount>) =>
    files.map((file) => byPath.get(file.path) ?? null);
  const repository = withWorkingTree ? deps.gitApi.getRepository(vscode.Uri.file(root)) : null;
  if (files.length === 0 && !lists) {
    const other = withWorkingTree ? 'the working tree' : versionName(targetVersion);
    void vscode.window.showInformationMessage(
      `No differences between ${versionName(baseVersion)} and ${other}.`,
    );
    return;
  }

  const readTarget = (filePath: string): Promise<string | undefined> =>
    target === WORKING_TREE
      ? readFile(path.join(root, filePath), 'utf8').catch(() => undefined)
      : fileAtRevision(deps.git, root, target, filePath);
  const readBase = (filePath: string) => fileAtRevision(deps.git, root, base, filePath);

  /** Opens one file's diff in the viewer. */
  const showFile = async (file: ChangedFile, placement?: ListPlacement): Promise<void> => {
    const basePath = file.previousPath ?? file.path;
    if (target === WORKING_TREE && file.status !== 'D') {
      // The working copy in the diff viewer follows edits, including unsaved ones.
      const workingUri = vscode.Uri.file(path.join(root, file.path));
      const document = await vscode.workspace.openTextDocument(workingUri);
      const context = { root, workingPath: file.path, workingUri, document };
      await compareWithRevision(deps, context, base, basePath, baseVersion, placement);
      return;
    }
    const [before, after] = await Promise.all([
      file.status === 'A' ? Promise.resolve(undefined) : readBase(basePath),
      file.status === 'D' ? Promise.resolve(undefined) : readTarget(file.path),
    ]);
    await DiffPanel.show(
      deps,
      {
        path: file.path,
        languageId: languageIdForPath(file.path),
        before: {
          version: baseVersion,
          ...(basePath !== file.path && { path: basePath }),
          ...(before === undefined && { missing: true }),
          text: before ?? '',
        },
        after: {
          version: targetVersion,
          ...(after === undefined && { missing: true }),
          text: after ?? '',
        },
      },
      { ...placement, files: { root } },
    );
  };
  const versions = { before: baseVersion, after: targetVersion };
  const title = changesTitle({ versions });
  const listed = textFiles(files);
  const openListed = openFromList(
    title,
    listed.map((file) => file.path),
    (index, placement) => showFile(listed[index] as ChangedFile, placement),
  );

  ChangesPanel.show(deps, {
    data: {
      versions,
      files,
      ...(lists && { commitLists: lists }),
      ...(counts && { staged: stagedOf(counts) }),
    },
    readFile: async (file) => {
      const [before, after] = await Promise.all([
        file.status === 'A' ? Promise.resolve(undefined) : readBase(file.previousPath ?? file.path),
        file.status === 'D' ? Promise.resolve(undefined) : readTarget(file.path),
      ]);
      return { before, after };
    },
    openFile: async (index) => {
      const file = files[index];
      if (!file) return;
      // Binary files aren't in the list the viewer steps through.
      const listedIndex = listed.indexOf(file);
      if (listedIndex >= 0) await openListed(listedIndex);
      else await showFile(file);
    },
    openCommit: (sha) => showCommitDetails(deps, root, sha),
    ...(repository && {
      staged: {
        read: async () => stagedOf(await readStagedCounts(deps.git, root)),
        onDidChange: repository.state.onDidChange,
      },
    }),
  });
}
