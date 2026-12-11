// The branch that others start from and go back to, such as main, and what a worktree has that it
// doesn't: commits, and files, also those with uncommitted changes. No VS Code imports, so it can
// be tested on its own.
import { readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { listBranches } from './branches';
import { type ChangedFile, parseChangedFiles, parseLeftRightCount } from './commits';
import type { GitRunner } from './runner';
import { isConflict, type WorktreeFile, worktreeFiles } from './worktrees';

export interface BaseBranch {
  /** As rows name it: "main", or "origin/main". */
  name: string;
  /** Its full name, such as "refs/heads/main", for Git commands. */
  ref: string;
  /** The local branch's name, "main" also for "origin/main": on it, there's nothing to compare. */
  branch: string;
}

const REMOTE_HEAD = 'refs/remotes/origin/HEAD';

/**
 * The repository's base branch. `setting` names it, such as "develop" or "origin/develop". Without
 * one, it's the branch origin's HEAD points to, then main or master. A local branch that is only
 * behind its upstream branch gives way to the upstream, so commits that were pulled into a branch
 * but not into the local main don't count as the branch's own. Undefined when there's none.
 */
export async function findBaseBranch(
  git: GitRunner,
  root: string,
  setting = '',
): Promise<BaseBranch | undefined> {
  const exists = (ref: string) =>
    git.run(['show-ref', '--verify', '--quiet', ref], { cwd: root }).then(
      () => true,
      () => false,
    );
  const remote = (ref: string): BaseBranch => {
    const name = ref.slice('refs/remotes/'.length);
    return { name, ref, branch: name.slice(name.indexOf('/') + 1) };
  };
  if (setting) {
    const local = `refs/heads/${setting}`;
    if (await exists(local)) return { name: setting, ref: local, branch: setting };
    const other = `refs/remotes/${setting}`;
    return (await exists(other)) ? remote(other) : undefined;
  }

  const [remoteHead, branches] = await Promise.all([
    git.run(['symbolic-ref', '--quiet', REMOTE_HEAD], { cwd: root }).then(
      (output) => output.trim(),
      () => '',
    ),
    listBranches(git, root),
  ]);
  const remoteDefault = remoteHead && (await exists(remoteHead)) ? remote(remoteHead) : undefined;
  const names = remoteDefault ? [remoteDefault.branch] : ['main', 'master'];
  const local = names
    .map((name) => branches.find((branch) => branch.name === name))
    .find((branch) => branch !== undefined);
  if (!local) return remoteDefault;
  if (local.upstreamRef && !local.upstreamGone && local.behind > 0 && local.ahead === 0) {
    return { ...remote(local.upstreamRef), branch: local.name };
  }
  return { name: local.name, ref: `refs/heads/${local.name}`, branch: local.name };
}

/** A file that differs from the base branch. `status` is U for an untracked file. */
export interface BranchFile extends ChangedFile {
  /** Set when the file has changes that aren't committed, staged or not. */
  state?: 'uncommitted' | 'conflict';
}

/** What a worktree has that the base branch doesn't, and the other way around. */
export interface SinceBase {
  /**
   * What the files are compared with: the commit where the worktree's branch left the base branch,
   * so the base branch's later changes don't show as undone. The base branch's name while it has
   * no later commits.
   */
  from: string;
  /** Commits the worktree's HEAD has and the base branch doesn't. */
  ahead: number;
  /** Commits the base branch has and the worktree's HEAD doesn't. */
  behind: number;
  /** The files on disk that differ from `from`, by path. */
  files: BranchFile[];
}

/** Compares the worktree in `folder`, with its uncommitted changes, with the base branch. */
export async function changesSinceBase(
  git: GitRunner,
  folder: string,
  base: BaseBranch,
): Promise<SinceBase> {
  const run = (args: string[]) => git.run(args, { cwd: folder });
  const [counts, mergeBase, tip, working] = await Promise.all([
    run(['rev-list', '--left-right', '--count', `${base.ref}...HEAD`, '--']),
    // Branches with no common commit have no merge base: compare with the base branch itself.
    run(['merge-base', base.ref, 'HEAD']).then(
      (output) => output.trim(),
      () => '',
    ),
    run(['rev-parse', '--verify', `${base.ref}^{commit}`]).then((output) => output.trim()),
    worktreeFiles(git, folder),
  ]);
  const from = mergeBase || tip;
  // Without a second version, Git compares with the files on disk.
  const [nameStatus, numstat] = await Promise.all([
    run(['diff', '-M', '-z', '--name-status', from, '--']),
    run(['diff', '-M', '-z', '--numstat', from, '--']),
  ]);
  const { left: behind, right: ahead } = parseLeftRightCount(counts);
  const states = new Map(
    working.map((file) => [file.path, isConflict(file.xy) ? 'conflict' : 'uncommitted'] as const),
  );
  const files = parseChangedFiles(nameStatus, numstat).map((file): BranchFile => {
    const state = states.get(file.path);
    return { ...file, ...(state && { state }) };
  });
  files.push(...(await untrackedFiles(folder, working, new Set(files.map((file) => file.path)))));
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { from: from === tip ? base.name : from, ahead, behind, files };
}

/** Untracked files, which `git diff` leaves out, with their lines counted. */
async function untrackedFiles(
  folder: string,
  working: readonly WorktreeFile[],
  listed: ReadonlySet<string>,
): Promise<BranchFile[]> {
  // A path that ends with a slash is another repository's folder, not a file.
  const untracked = working.filter(
    (file) => file.xy === '??' && !file.path.endsWith('/') && !listed.has(file.path),
  );
  const files: BranchFile[] = [];
  for (const { path: filePath } of untracked) {
    const added = await countLines(path.join(folder, filePath));
    files.push({
      status: 'U',
      path: filePath,
      state: 'uncommitted',
      ...(added !== undefined && { added, deleted: 0 }),
    });
  }
  return files;
}

/** Larger untracked files aren't read: they count as binary. */
const MAX_COUNTED_BYTES = 5_000_000;

/** The file's lines, as Git counts them; undefined for a binary file, or one that can't be read. */
async function countLines(file: string): Promise<number | undefined> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_COUNTED_BYTES) return undefined;
    const content = await readFile(file);
    // Git takes a file with a NUL in its first 8000 bytes as binary.
    if (content.subarray(0, 8000).includes(0)) return undefined;
    let lines = 0;
    for (const byte of content) if (byte === 10) lines++;
    return content.length > 0 && content[content.length - 1] !== 10 ? lines + 1 : lines;
  } catch {
    return undefined;
  }
}
