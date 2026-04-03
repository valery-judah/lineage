// Local branches, their upstream branches and how far apart they are; renaming and deleting a
// branch, and bringing a deleted one back. No VS Code imports, so it can be tested on its own.
import type { GitRunner } from './runner';

export interface Branch {
  /** Such as "feature/search". */
  name: string;
  /** The branch's last commit. */
  sha: string;
  /** Checked out in this worktree. */
  current: boolean;
  /** Such as "origin/main"; undefined when the branch has none. */
  upstream?: string;
  /** The upstream's full name, such as "refs/remotes/origin/main", for Git commands. */
  upstreamRef?: string;
  /** The upstream branch is set but missing: deleted on the remote, or never fetched. */
  upstreamGone: boolean;
  /** Commits on the branch that the upstream doesn't have. */
  ahead: number;
  /** Commits on the upstream that the branch doesn't have. */
  behind: number;
  /** The folder of another worktree that has the branch checked out. */
  worktree?: string;
  /** The last commit's first line. */
  summary: string;
  /** The last commit's author. */
  author: string;
  /** When the last commit's change was written, in milliseconds since 1970. */
  authorTime: number;
  /** When the last commit was made, in milliseconds since 1970. */
  committerTime: number;
}

const FIELDS = [
  '%(refname)',
  '%(HEAD)',
  '%(objectname)',
  '%(upstream)',
  '%(upstream:short)',
  // for-each-ref writes these words in English in any language; `git branch -vv` translates them.
  '%(upstream:track,nobracket)',
  '%(worktreepath)',
  '%(authorname)',
  '%(authordate:unix)',
  '%(committerdate:unix)',
  '%(subject)',
];
/** A NUL after each field, so each record ends with a NUL and a newline. */
const FORMAT = `${FIELDS.join('%00')}%00`;

/** The local branches, in Git's order (by name). */
export async function listBranches(git: GitRunner, root: string): Promise<Branch[]> {
  return parseBranches(await readBranchRecords(git, root));
}

/** The text listBranches reads; it changes whenever a branch, its upstream, or HEAD does. */
export function readBranchRecords(git: GitRunner, root: string): Promise<string> {
  return git.run(['for-each-ref', `--format=${FORMAT}`, 'refs/heads'], { cwd: root });
}

export function parseBranches(output: string): Branch[] {
  const branches: Branch[] = [];
  for (const record of output.split('\0\n')) {
    const [
      refname = '',
      head = '',
      sha = '',
      upstreamRef = '',
      upstream = '',
      track = '',
      worktree = '',
      author = '',
      authorTime = '0',
      committerTime = '0',
      summary = '',
    ] = record.split('\0');
    if (!refname.startsWith('refs/heads/')) continue;
    const current = head === '*';
    const { ahead, behind, gone } = parseTrack(track);
    branches.push({
      name: refname.slice('refs/heads/'.length),
      sha,
      current,
      ...(upstream && { upstream, upstreamRef }),
      upstreamGone: gone,
      ahead,
      behind,
      // %(worktreepath) also names this worktree for the current branch.
      ...(worktree && !current && { worktree }),
      summary,
      author,
      authorTime: Number(authorTime) * 1000,
      committerTime: Number(committerTime) * 1000,
    });
  }
  return branches;
}

/**
 * The current branch first, then the others by their last commit, newest first. `time` gives the
 * time shown for a branch's last commit.
 */
export function sortBranches(branches: Branch[], time: (branch: Branch) => number): Branch[] {
  return [...branches].sort(
    (a, b) =>
      Number(b.current) - Number(a.current) || time(b) - time(a) || a.name.localeCompare(b.name),
  );
}

/** Parses `%(upstream:track,nobracket)`: "ahead 2, behind 1", "ahead 2", "behind 1", "gone", or "". */
export function parseTrack(track: string): { ahead: number; behind: number; gone: boolean } {
  return {
    ahead: Number(/\bahead (\d+)/.exec(track)?.[1] ?? 0),
    behind: Number(/\bbehind (\d+)/.exec(track)?.[1] ?? 0),
    gone: track.trim() === 'gone',
  };
}

export async function branchExists(git: GitRunner, root: string, name: string): Promise<boolean> {
  return git.run(['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { cwd: root }).then(
    () => true,
    () => false,
  );
}

export async function renameBranch(
  git: GitRunner,
  root: string,
  from: string,
  to: string,
): Promise<void> {
  await git.run(['branch', '-m', from, to], { cwd: root });
}

/**
 * The number of commits on the branch that `git branch -d` checks before deleting it: those not
 * on its upstream branch, or not on HEAD when it has none (`upstream` is then undefined). It
 * refuses to delete the branch when there are some.
 */
export async function unmergedCommits(
  git: GitRunner,
  root: string,
  branch: Branch,
): Promise<{ count: number; upstream?: string }> {
  const upstream = branch.upstreamGone ? undefined : branch.upstream;
  const into = (upstream && branch.upstreamRef) || 'HEAD';
  const output = await git.run(
    ['rev-list', '--count', `${into}..refs/heads/${branch.name}`, '--'],
    {
      cwd: root,
    },
  );
  return { count: Number(output.trim()) || 0, ...(upstream && { upstream }) };
}

/** What it takes to bring a deleted branch back. */
export interface DeletedBranch {
  name: string;
  sha: string;
  /** The branch's `branch.<name>.*` settings, such as its upstream, as [key, value] in order. */
  config: [string, string][];
}

/**
 * Deletes the branch with `git branch -d`, or `-D` when `force` is set, which deletes it even when
 * it has unmerged commits. Returns what restoreBranch needs to bring it back.
 */
export async function deleteBranch(
  git: GitRunner,
  root: string,
  name: string,
  force: boolean,
): Promise<DeletedBranch> {
  const [sha, config] = await Promise.all([
    git.run(['rev-parse', '--verify', `refs/heads/${name}^{commit}`], { cwd: root }),
    branchConfig(git, root, name),
  ]);
  await git.run(['branch', force ? '-D' : '-d', name], { cwd: root });
  return { name, sha: sha.trim(), config };
}

/** Makes the branch again at its last commit, with the settings it had. */
export async function restoreBranch(
  git: GitRunner,
  root: string,
  deleted: DeletedBranch,
): Promise<void> {
  await git.run(['branch', '--no-track', deleted.name, deleted.sha], { cwd: root });
  for (const [key, value] of deleted.config) {
    await git.run(['config', '--local', '--add', key, value], { cwd: root });
  }
}

/** The branch's settings in the repository's config, which `git branch -d` removes. */
async function branchConfig(
  git: GitRunner,
  root: string,
  name: string,
): Promise<[string, string][]> {
  // The branch name is the key's middle part; the last part can't contain a dot.
  const pattern = `^branch\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[^.]+$`;
  // Exits with 1 when nothing matches.
  const output = await git
    .run(['config', '--local', '-z', '--get-regexp', pattern], { cwd: root })
    .catch(() => '');
  return output
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      // "key\nvalue"; a key written without a value means true.
      const newline = entry.indexOf('\n');
      return newline < 0 ? [entry, 'true'] : [entry.slice(0, newline), entry.slice(newline + 1)];
    });
}
