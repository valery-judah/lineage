// Remotes and whether a commit is on one. No VS Code imports, so it can be tested on its own.
import type { GitRunner } from './runner';

export interface GitRemote {
  name: string;
  /** The fetch URL. */
  url: string;
}

export async function listRemotes(git: GitRunner, root: string): Promise<GitRemote[]> {
  return parseRemotes(await git.run(['remote', '-v'], { cwd: root }));
}

/** Parses `git remote -v`: "origin\thttps://... (fetch)". Keeps the fetch URL of each remote. */
export function parseRemotes(output: string): GitRemote[] {
  const remotes: GitRemote[] = [];
  for (const line of output.split('\n')) {
    const match = /^(\S+)\t(.+?) \(fetch\)$/.exec(line.trim());
    if (match?.[1] && match[2]) remotes.push({ name: match[1], url: match[2] });
  }
  return remotes;
}

/** The remote the current branch pulls from (`branch.<name>.remote`), if any. */
export async function upstreamRemote(
  git: GitRunner,
  root: string,
  branch: string,
): Promise<string | undefined> {
  try {
    return (
      (await git.run(['config', '--get', `branch.${branch}.remote`], { cwd: root })).trim() ||
      undefined
    );
  } catch {
    return undefined;
  }
}

/** True when a remote-tracking branch of `remote` contains the commit (it has been pushed). */
export async function isOnRemote(
  git: GitRunner,
  root: string,
  sha: string,
  remote: string,
): Promise<boolean> {
  try {
    const output = await git.run(
      ['branch', '--remotes', '--contains', sha, '--format=%(refname)', '--list', `${remote}/*`],
      { cwd: root },
    );
    return output.trim() !== '';
  } catch {
    return false;
  }
}

/** The newest commit both revisions have. */
export async function mergeBase(
  git: GitRunner,
  root: string,
  a: string,
  b: string,
): Promise<string | undefined> {
  try {
    return (await git.run(['merge-base', a, b], { cwd: root })).trim() || undefined;
  } catch {
    return undefined;
  }
}
