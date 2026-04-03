// What Git is in the middle of (a merge, rebase, cherry-pick, or revert), and the files with
// unresolved conflicts. No VS Code imports, so it can be tested on its own.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  ConflictSideAction,
  MergeSideInfo,
  OperationInfo,
  OperationKind,
} from '../../protocol/messages';
import { shortSha } from '../../protocol/text';
import type { GitRunner } from '../git/runner';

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

/** The title and sides of conflicts that no merge, rebase, cherry-pick, or revert left. */
export interface LooseConflicts {
  title: string;
  ours: MergeSideInfo;
  theirs: MergeSideInfo;
}

/**
 * The line `git stash apply` puts after the stash's side of a conflict. When the file was renamed
 * since the stash was made, Git adds the stash's path: "Stashed changes:old.txt".
 */
const STASH_MARKER = /^>>>>>>> Stashed changes(?::.*)?$/m;

/**
 * Names the sides of conflicts that Git left without an operation in progress. `git stash apply`
 * leaves such conflicts and labels the stash's side "Stashed changes" in the files; `git apply
 * --3way` leaves them too. `title` is for when no file shows they came from a stash, such as a
 * file deleted on one side, which has no conflict markers.
 */
export async function looseConflicts(
  git: GitRunner,
  root: string,
  files: readonly ConflictedFile[],
  title = 'Conflicted files',
): Promise<LooseConflicts> {
  const run = (args: string[]) => git.run(args, { cwd: root }).then((output) => output.trim());
  const branch = await run(['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '');
  const head = branch || shortSha(await run(['rev-parse', 'HEAD']).catch(() => 'HEAD'));
  const ours = {
    name: head,
    detail: branch ? `${branch}, your branch` : `${head}, the current commit`,
  };
  for (const file of files) {
    const text = await readFile(join(root, file.path), 'utf8').catch(() => '');
    if (STASH_MARKER.test(text)) {
      return {
        title: `Applying a stash to ${head}`,
        ours,
        theirs: { name: 'the stash', detail: 'the stash being applied' },
      };
    }
  }
  return {
    title,
    ours,
    theirs: { name: 'the applied changes', detail: 'the changes being applied' },
  };
}

/** The branch name in a merge message: "Merge branch 'feature/x' into main" → "feature/x". */
export function mergedName(message: string): string | undefined {
  const firstLine = message.split('\n')[0] ?? '';
  return /^Merge (?:remote-tracking branch|branch|tag|commit) '([^']+)'/.exec(firstLine)?.[1];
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
  const branch = await run(['symbolic-ref', '--short', '-q', 'HEAD']).catch(() => '');
  const current = branch || shortSha(await run(['rev-parse', 'HEAD']).catch(() => ''));

  const mergeHead = await readText(at('MERGE_HEAD'));
  if (mergeHead) {
    const sha = mergeHead.split('\n')[0] ?? '';
    const name = mergedName((await readText(at('MERGE_MSG'))) ?? '') ?? shortSha(sha);
    return {
      kind: 'merge',
      title: `Merging ${name} into ${current}`,
      ours: { name: current, detail: `${current}, your branch` },
      theirs: { name, detail: `${name}, the branch being merged` },
    };
  }

  for (const folder of ['rebase-merge', 'rebase-apply']) {
    if (!existsSync(at(folder))) continue;
    const headName = ((await readText(at(`${folder}/head-name`))) ?? '').replace(
      /^refs\/heads\//,
      '',
    );
    const onto = (await readText(at(`${folder}/onto`))) ?? '';
    const ontoName =
      (await run(['name-rev', '--name-only', '--no-undefined', '--refs=refs/heads/*', onto])
        .then((name) => name.replace(/^refs\/heads\//, ''))
        .catch(() => '')) || shortSha(onto);
    const stopped = (await readText(at('REBASE_HEAD'))) ?? '';
    const done = Number(
      (await readText(at(`${folder}/${folder === 'rebase-merge' ? 'msgnum' : 'next'}`))) ?? '',
    );
    const total = Number(
      (await readText(at(`${folder}/${folder === 'rebase-merge' ? 'end' : 'last'}`))) ?? '',
    );
    const progress =
      Number.isInteger(done) && Number.isInteger(total) && total > 0 ? { done, total } : undefined;
    const commit = stopped ? `${shortSha(stopped)} ${await summary(stopped)}`.trim() : 'a commit';
    const branchName = headName || 'the branch';
    return {
      kind: 'rebase',
      title: `Rebasing ${branchName} onto ${ontoName}${progress ? ` (commit ${progress.done} of ${progress.total})` : ''}`,
      ours: {
        name: ontoName,
        detail: `${ontoName}, with the commits of ${branchName} rebased so far`,
      },
      theirs: {
        name: stopped ? shortSha(stopped) : branchName,
        detail: `${commit}, from ${branchName}`,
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
    const commit = `${shortSha(sha)} ${await summary(sha)}`.trim();
    const picking = kind === 'cherry-pick';
    return {
      kind,
      title: picking ? `Cherry-picking ${commit} onto ${current}` : `Reverting ${commit}`,
      ours: { name: current, detail: `${current}, your branch` },
      theirs: picking
        ? { name: shortSha(sha), detail: `${commit}, the commit being cherry-picked` }
        : { name: `revert of ${shortSha(sha)}`, detail: `The changes that undo ${commit}` },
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
