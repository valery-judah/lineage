// What the commit graph reads from Git: the commits of every branch (or of what a filter picks),
// the branches and tags, and the branches that contain a commit.
// No VS Code imports, so it can be tested on its own.
import type { GraphFilters, GraphRef } from '../../protocol/messages';
import { type Commit, parseCommits } from '../git/commits';
import type { GitRunner } from '../git/runner';

const RECORD = '\x1e';
const FIELD = '\x1f';
const COMMIT_FORMAT = `${RECORD}%H${FIELD}%P${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%cn${FIELD}%ce${FIELD}%ct${FIELD}%s`;

/** Text that looks like the start of a SHA. */
const SHA_PREFIX = /^[0-9a-f]{4,40}$/i;

/** Escapes text for git's regular expressions (--author). */
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the filters leave out commits between the ones shown. */
export function filtersHideCommits(filters: GraphFilters): boolean {
  return Boolean(filters.text?.trim() || filters.author?.trim() || filters.path?.trim());
}

/** Arguments of `git log` for the graph: newest first, children always before parents. */
export function graphLogArgs(filters: GraphFilters, limit: number): string[] {
  const args = ['log', '--date-order', `--format=${COMMIT_FORMAT}`, `--max-count=${limit}`];
  const text = filters.text?.trim();
  if (text) {
    args.push(`--grep=${text}`);
    if (!filters.matchCase) args.push('--regexp-ignore-case');
    args.push(filters.regex ? '--extended-regexp' : '--fixed-strings');
  }
  const author = filters.author?.trim();
  if (author) args.push(`--author=${escapeRegex(author)}`);
  const since = filters.since?.trim();
  if (since) args.push(`--since=${since}`);
  const ref = filters.ref?.trim();
  if (ref) args.push(ref);
  else args.push('--branches', '--remotes', '--tags', 'HEAD');
  args.push('--');
  const path = filters.path?.trim();
  if (path) args.push(path);
  return args;
}

/**
 * The graph's commits, up to `limit`, and whether there are more. Text that looks like the start
 * of a SHA also finds that commit.
 */
export async function readGraphCommits(
  git: GitRunner,
  root: string,
  filters: GraphFilters,
  limit: number,
): Promise<{ commits: Commit[]; hasMore: boolean }> {
  const run = (args: string[]) => git.run(args, { cwd: root });
  const commits = parseCommits(await run(graphLogArgs(filters, limit + 1)));
  const text = filters.text?.trim() ?? '';
  if (SHA_PREFIX.test(text) && !filters.regex) {
    const bySha = await run(['log', '-1', `--format=${COMMIT_FORMAT}`, `${text}^{commit}`, '--'])
      .then(parseCommits)
      .catch(() => []);
    for (const commit of bySha) {
      if (!commits.some((other) => other.sha === commit.sha)) commits.unshift(commit);
    }
  }
  return { commits: commits.slice(0, limit), hasMore: commits.length > limit };
}

/**
 * Parses `git for-each-ref --format=%(objectname)%1f%(*objectname)%1f%(refname)`: an annotated
 * tag's second field is the commit it points to.
 */
export function parseGraphRefs(output: string, currentBranch: string | undefined): GraphRef[] {
  const prefixes = [
    ['refs/heads/', 'branch'],
    ['refs/remotes/', 'remote'],
    ['refs/tags/', 'tag'],
  ] as const;
  const refs: GraphRef[] = [];
  for (const line of output.split('\n')) {
    const [object = '', peeled = '', refname = ''] = line.split(FIELD);
    const match = prefixes.find(([prefix]) => refname.startsWith(prefix));
    if (!match) continue;
    const name = refname.slice(match[0].length);
    if (match[1] === 'remote' && name.endsWith('/HEAD')) continue;
    refs.push({
      name,
      kind: match[1],
      sha: peeled || object,
      ...(match[1] === 'branch' && name === currentBranch && { current: true }),
    });
  }
  return refs;
}

export interface GraphRefs {
  refs: GraphRef[];
  head: string | undefined;
  currentBranch: string | undefined;
}

export async function readGraphRefs(git: GitRunner, root: string): Promise<GraphRefs> {
  const run = (args: string[]) => git.run(args, { cwd: root }).then((output) => output.trim());
  const [output, head, currentBranch] = await Promise.all([
    run([
      'for-each-ref',
      `--format=%(objectname)${FIELD}%(*objectname)${FIELD}%(refname)`,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]),
    run(['rev-parse', '-q', '--verify', 'HEAD']).catch(() => ''),
    run(['symbolic-ref', '-q', '--short', 'HEAD']).catch(() => ''),
  ]);
  return {
    refs: parseGraphRefs(output, currentBranch || undefined),
    head: head || undefined,
    currentBranch: currentBranch || undefined,
  };
}

/**
 * Commits HEAD contains among the newest `limit` of its history: enough to mark the current
 * branch's commits among the graph's newest `limit` commits.
 */
export async function headCommits(git: GitRunner, root: string, limit: number): Promise<string[]> {
  const output = await git
    .run(['rev-list', '--date-order', `--max-count=${limit}`, 'HEAD', '--'], { cwd: root })
    .catch(() => '');
  return output.split('\n').filter(Boolean);
}

/** Local and remote branches that contain the commit. */
export async function branchesContaining(
  git: GitRunner,
  root: string,
  sha: string,
): Promise<string[]> {
  const output = await git
    .run(['branch', '--all', '--contains', sha, '--format=%(refname)'], { cwd: root })
    .catch(() => '');
  return output
    .split('\n')
    .filter((name) => name && !name.endsWith('/HEAD'))
    .map((name) => name.replace(/^refs\/(heads|remotes)\//, ''));
}
