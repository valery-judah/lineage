// What Git is in the middle of (a merge, rebase, cherry-pick, or revert), and the files with
// unresolved conflicts. No VS Code imports, so it can be tested on its own.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  AppliedChanges,
  ConflictSideAction,
  MergeSideInfo,
  OperationInfo,
  OperationKind,
  Version,
} from '../../protocol/messages';
import { shortSha, versionName } from '../../protocol/text';
import type { GitRunner } from '../git/runner';
import { commitVersion } from '../revisions/versions';

/** A file Git couldn't merge, and what each side did to it. */
export interface ConflictedFile {
  path: string;
  ours: ConflictSideAction;
  theirs: ConflictSideAction;
}

/** The operation in progress and its two sides. */
export interface OperationState extends OperationInfo {
  ours: MergeSideInfo;
  theirs: MergeSideInfo;
}

const MISSING_MODE = '000000';

/**
 * The unmerged entries of `git status --porcelain=v2 -z`: "u <XY> <sub> <m1> <m2> <m3> <mW>
 * <h1> <h2> <h3> <path>". Mode 000000 means the version is missing: m1 is the base, m2 ours, m3
 * theirs.
 */
export function parseConflictedFiles(output: string): ConflictedFile[] {
  const files: ConflictedFile[] = [];
  for (const entry of output.split('\0')) {
    if (!entry.startsWith('u ')) continue;
    const fields = entry.split(' ');
    const [, , , baseMode, oursMode, theirsMode] = fields;
    const path = fields.slice(10).join(' ');
    if (!path || !baseMode || !oursMode || !theirsMode) continue;
    const action = (mode: string): ConflictSideAction =>
      mode === MISSING_MODE ? 'deleted' : baseMode === MISSING_MODE ? 'added' : 'modified';
    files.push({ path, ours: action(oursMode), theirs: action(theirsMode) });
  }
  return files;
}

export async function readConflictedFiles(git: GitRunner, root: string): Promise<ConflictedFile[]> {
  const output = await git.run(['status', '--porcelain=v2', '-z', '--untracked-files=no'], {
    cwd: root,
  });
  return parseConflictedFiles(output);
}

/** What applied the changes, and the sides, of conflicts that no operation left. */
export interface LooseConflicts {
  applied: AppliedChanges;
  ours: MergeSideInfo;
  theirs: MergeSideInfo;
}

/** The branch checked out, or HEAD's commit when it's detached. */
async function currentVersion(run: (args: string[]) => Promise<string>): Promise<Version> {
  const branch = await run(['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '');
  if (branch) return { kind: 'branch', name: branch, current: true };
  const sha = await run(['rev-parse', 'HEAD']).catch(() => '');
  return sha ? commitVersion(sha) : { kind: 'head' };
}

/**
 * The line `git stash apply` puts after the stash's side of a conflict. When the file was renamed
 * since the stash was made, Git adds the stash's path: "Stashed changes:old.txt".
 */
const STASH_MARKER = /^>>>>>>> Stashed changes(?::.*)?$/m;

/**
 * Names the sides of conflicts that Git left without an operation in progress. `git stash apply`
 * leaves such conflicts and labels the stash's side "Stashed changes" in the files; `git apply
 * --3way` leaves them too. When no file shows they came from a stash, such as a file deleted on
 * one side, which has no conflict markers, they're "the applied changes".
 */
export async function looseConflicts(
  git: GitRunner,
  root: string,
  files: readonly ConflictedFile[],
): Promise<LooseConflicts> {
  const run = (args: string[]) => git.run(args, { cwd: root }).then((output) => output.trim());
  const head = await currentVersion(run);
  const ours: MergeSideInfo = {
    version: head,
    detail:
      head.kind === 'branch'
        ? `${head.name}, your branch`
        : `${versionName(head)}, the current commit`,
  };
  for (const file of files) {
    const text = await readFile(join(root, file.path), 'utf8').catch(() => '');
    if (STASH_MARKER.test(text)) {
      return {
        applied: 'stash',
        ours,
        theirs: { version: { kind: 'stash' }, detail: 'the stash being applied' },
      };
    }
  }
  return {
    applied: 'changes',
    ours,
    theirs: { version: { kind: 'applied' }, detail: 'the changes being applied' },
  };
}

/** What a merge message names: "Merge branch 'feature/x' into main" → the branch feature/x. */
export function mergedVersion(message: string): Version | undefined {
  const firstLine = message.split('\n')[0] ?? '';
  const match = /^Merge (remote-tracking branch|branch|tag|commit) '([^']+)'/.exec(firstLine);
  if (!match) return undefined;
  const [, kind, name = ''] = match;
  if (kind === 'remote-tracking branch') return { kind: 'remote', name };
  if (kind === 'tag') return { kind: 'tag', name };
  if (kind === 'commit') return commitVersion(name);
  return { kind: 'branch', name };
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch {
    return undefined;
  }
}

/** Reads what Git is in the middle of; undefined when nothing is in progress. */
export async function readOperation(
  git: GitRunner,
  root: string,
): Promise<OperationState | undefined> {
  const run = (args: string[]) => git.run(args, { cwd: root }).then((output) => output.trim());
  const gitDir = await run(['rev-parse', '--absolute-git-dir']);
  const at = (name: string) => join(gitDir, name);
  const summary = (sha: string) => run(['log', '-1', '--format=%s', sha]).catch(() => '');
  const current = await currentVersion(run);
  const currentName = versionName(current);
  const yours: MergeSideInfo = { version: current, detail: `${currentName}, your branch` };

  const mergeHead = await readText(at('MERGE_HEAD'));
  if (mergeHead) {
    const sha = mergeHead.split('\n')[0] ?? '';
    const other = mergedVersion((await readText(at('MERGE_MSG'))) ?? '') ?? commitVersion(sha);
    return {
      kind: 'merge',
      current,
      other,
      ours: yours,
      theirs: { version: other, detail: `${versionName(other)}, the branch being merged` },
    };
  }

  for (const folder of ['rebase-merge', 'rebase-apply']) {
    if (!existsSync(at(folder))) continue;
    const headName = (await readText(at(`${folder}/head-name`))) ?? '';
    // A branch, or "detached HEAD" when the rebase started without one.
    const rebased: Version = headName.startsWith('refs/heads/')
      ? { kind: 'branch', name: headName.slice('refs/heads/'.length) }
      : { kind: 'head' };
    const rebasedName = versionName(rebased);
    const onto = (await readText(at(`${folder}/onto`))) ?? '';
    const ontoBranch = await run([
      'name-rev',
      '--name-only',
      '--no-undefined',
      '--refs=refs/heads/*',
      onto,
    ])
      .then((name) => name.replace(/^refs\/heads\//, ''))
      .catch(() => '');
    // name-rev says "main~2" for a commit behind a branch: that's the commit, not the branch.
    const ontoVersion: Version =
      ontoBranch && !/[~^]/.test(ontoBranch)
        ? { kind: 'branch', name: ontoBranch }
        : commitVersion(onto);
    const ontoName = versionName(ontoVersion);
    const stopped = (await readText(at('REBASE_HEAD'))) ?? '';
    const done = Number(
      (await readText(at(`${folder}/${folder === 'rebase-merge' ? 'msgnum' : 'next'}`))) ?? '',
    );
    const total = Number(
      (await readText(at(`${folder}/${folder === 'rebase-merge' ? 'end' : 'last'}`))) ?? '',
    );
    const progress =
      Number.isInteger(done) && Number.isInteger(total) && total > 0 ? { done, total } : undefined;
    const subject = stopped ? await summary(stopped) : '';
    const commit = stopped ? `${shortSha(stopped)} ${subject}`.trim() : 'a commit';
    return {
      kind: 'rebase',
      current: rebased,
      other: ontoVersion,
      ours: {
        version: ontoVersion,
        detail: `${ontoName}, with the commits of ${rebasedName} rebased so far`,
      },
      theirs: {
        version: stopped ? commitVersion(stopped, { subject }) : rebased,
        detail: `${commit}, from ${rebasedName}`,
      },
      ...(progress && { progress }),
    };
  }

  for (const [file, kind] of [
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert'],
  ] as const) {
    const sha = await readText(at(file));
    if (!sha) continue;
    const subject = await summary(sha);
    const other = commitVersion(sha, { subject });
    const commit = `${shortSha(sha)} ${subject}`.trim();
    return {
      kind,
      current,
      other,
      ours: yours,
      theirs:
        kind === 'cherry-pick'
          ? { version: other, detail: `${commit}, the commit being cherry-picked` }
          : { version: other, undo: true, detail: `The changes that undo ${commit}` },
    };
  }
  return undefined;
}

const SUBCOMMAND: Record<OperationKind, string> = {
  merge: 'merge',
  rebase: 'rebase',
  'cherry-pick': 'cherry-pick',
  revert: 'revert',
};

/**
 * Continues the operation with the resolved files; Git uses the prepared commit message without
 * opening an editor.
 */
export async function continueOperation(
  git: GitRunner,
  root: string,
  kind: OperationKind,
): Promise<void> {
  await git.run([SUBCOMMAND[kind], '--continue'], { cwd: root, env: { GIT_EDITOR: 'true' } });
}

/** Stops the operation and puts the branch back as it was before it started. */
export async function abortOperation(
  git: GitRunner,
  root: string,
  kind: OperationKind,
): Promise<void> {
  await git.run([SUBCOMMAND[kind], '--abort'], { cwd: root });
}

/** Leaves out the commit a rebase or cherry-pick stopped at, and goes on with the next one. */
export async function skipCommit(
  git: GitRunner,
  root: string,
  kind: 'rebase' | 'cherry-pick',
): Promise<void> {
  await git.run([kind, '--skip'], { cwd: root, env: { GIT_EDITOR: 'true' } });
}

/** Resolves a conflicted file with one side's version (deleting it when that side deleted it). */
export async function acceptSide(
  git: GitRunner,
  root: string,
  file: ConflictedFile,
  side: 'ours' | 'theirs',
): Promise<void> {
  const run = (args: string[]) => git.run(args, { cwd: root });
  if (file[side] === 'deleted') {
    await run(['rm', '-q', '--', file.path]);
    return;
  }
  await run(['checkout', `--${side}`, '--', file.path]);
  await run(['add', '--', file.path]);
}

/** The three versions of a conflicted file: '' for a version that doesn't exist. */
export interface ConflictVersions {
  base: string;
  ours: string;
  theirs: string;
}

export async function readConflictVersions(
  git: GitRunner,
  root: string,
  path: string,
): Promise<ConflictVersions> {
  const stage = (number: number) =>
    git.run(['show', `:${number}:${path}`], { cwd: root }).catch(() => '');
  const [base, ours, theirs] = await Promise.all([stage(1), stage(2), stage(3)]);
  return { base, ours, theirs };
}
