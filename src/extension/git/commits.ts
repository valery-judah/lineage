// Commits of a branch, the branch's status against its upstream, and one commit's details.
// No VS Code imports, so it can be tested on its own.
import type { ContainingRef } from '../../protocol/messages';
import { unquotePath } from './blame';
import type { GitRunner } from './runner';

export interface Commit {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** When the change was written, in milliseconds since 1970. */
  authorTime: number;
  /** Who made the commit; differs from the author after a cherry-pick, rebase, or applied patch. */
  committer: string;
  committerEmail: string;
  /** When the commit was made, in milliseconds since 1970. */
  committerTime: number;
  /** First line of the message. */
  summary: string;
}

const RECORD = '\x1e';
const FIELD = '\x1f';
const COMMIT_FORMAT = `${RECORD}%H${FIELD}%P${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%cn${FIELD}%ce${FIELD}%ct${FIELD}%s`;

export interface ListCommitsOptions {
  /** A revision or range, such as "HEAD" or "HEAD..@{u}". */
  revision: string;
  limit: number;
  skip?: number;
}

/** Commits reachable from the revision, newest first. */
export async function listCommits(
  git: GitRunner,
  root: string,
  options: ListCommitsOptions,
): Promise<Commit[]> {
  const output = await git.run(
    [
      'log',
      `--format=${COMMIT_FORMAT}`,
      `--max-count=${options.limit}`,
      `--skip=${options.skip ?? 0}`,
      options.revision,
      '--',
    ],
    { cwd: root },
  );
  return parseCommits(output);
}

export function parseCommits(output: string): Commit[] {
  const commits: Commit[] = [];
  for (const record of output.split(RECORD)) {
    const line = record.split('\n')[0] ?? '';
    const [
      sha = '',
      parents = '',
      author = '',
      authorEmail = '',
      time = '0',
      committer = '',
      committerEmail = '',
      committerTime = '0',
      ...summary
    ] = line.split(FIELD);
    if (!sha) continue;
    commits.push({
      sha,
      parents: parents.split(' ').filter(Boolean),
      author,
      authorEmail,
      authorTime: Number(time) * 1000,
      committer,
      committerEmail,
      committerTime: Number(committerTime) * 1000,
      summary: summary.join(FIELD),
    });
  }
  return commits;
}

export interface BranchStatus {
  /** Undefined when HEAD is detached. */
  branch?: string;
  /** Undefined in a repository without commits. */
  head?: string;
  /** Such as "origin/main"; undefined when the branch has none, or when it's gone. */
  upstream?: string;
  /** The upstream branch that is set but missing: deleted on the remote, or not fetched. */
  goneUpstream?: string;
  /** Commits on the branch that the upstream doesn't have. */
  ahead: number;
  /** Commits on the upstream that the branch doesn't have. */
  behind: number;
}

export async function branchStatus(git: GitRunner, root: string): Promise<BranchStatus> {
  const optional = (args: string[]) =>
    git.run(args, { cwd: root }).then(
      (output) => output.trim(),
      () => undefined,
    );
  const [branch, head, upstream] = await Promise.all([
    optional(['rev-parse', '--abbrev-ref', 'HEAD']),
    optional(['rev-parse', 'HEAD']),
    optional(['rev-parse', '--abbrev-ref', '@{upstream}']),
  ]);
  const status: BranchStatus = { ahead: 0, behind: 0 };
  if (branch && branch !== 'HEAD') status.branch = branch;
  if (head) status.head = head;
  if (upstream && head) {
    status.upstream = upstream;
    const counts = await optional(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']);
    const [ahead = '0', behind = '0'] = (counts ?? '').split(/\s+/);
    status.ahead = Number(ahead) || 0;
    status.behind = Number(behind) || 0;
  } else if (status.branch) {
    // Git can't resolve @{upstream} when the upstream branch is gone, but still names it.
    const gone = await optional([
      'for-each-ref',
      '--format=%(upstream:short)',
      `refs/heads/${status.branch}`,
    ]);
    if (gone) status.goneUpstream = gone;
  }
  return status;
}

/** Commits of one version that another doesn't have, newest first. */
export interface OnlyIn {
  /** Up to the limit. */
  commits: Commit[];
  /** All of them. */
  total: number;
}

/**
 * The commits only in `a` and only in `b`, as `git log b..a` and `git log a..b` list them, up to
 * `limit` of each.
 */
export async function compareCommits(
  git: GitRunner,
  root: string,
  a: string,
  b: string,
  limit: number,
): Promise<{ onlyInA: OnlyIn; onlyInB: OnlyIn }> {
  const [counts, onlyInA, onlyInB] = await Promise.all([
    git.run(['rev-list', '--left-right', '--count', `${a}...${b}`, '--'], { cwd: root }),
    listCommits(git, root, { revision: `${b}..${a}`, limit }),
    listCommits(git, root, { revision: `${a}..${b}`, limit }),
  ]);
  const { left, right } = parseLeftRightCount(counts);
  return {
    onlyInA: { commits: onlyInA, total: Math.max(left, onlyInA.length) },
    onlyInB: { commits: onlyInB, total: Math.max(right, onlyInB.length) },
  };
}

/** Parses `git rev-list --left-right --count a...b`: "1\t8". */
export function parseLeftRightCount(output: string): { left: number; right: number } {
  const [left = '0', right = '0'] = output.trim().split(/\s+/);
  return { left: Number(left) || 0, right: Number(right) || 0 };
}

/** SHAs in a range, such as "@{upstream}..HEAD" (commits not pushed yet). */
export async function revList(git: GitRunner, root: string, range: string): Promise<string[]> {
  const output = await git.run(['rev-list', range, '--'], { cwd: root });
  return output.split('\n').filter(Boolean);
}

export interface ChangedFile {
  /** A = added, M = modified, D = deleted, R = renamed, C = copied, T = type changed. */
  status: string;
  /** Path after the commit (for a deleted file, the path it had). */
  path: string;
  /** Path before the commit, for renames and copies. */
  previousPath?: string;
  /** Lines added and removed; undefined for binary files. */
  added?: number;
  deleted?: number;
}

export interface CommitDetails extends Commit {
  /** The whole message. */
  message: string;
  /** Changes against the first parent (for a merge, what the merge brought in). */
  files: ChangedFile[];
}

export async function commitDetails(
  git: GitRunner,
  root: string,
  sha: string,
): Promise<CommitDetails> {
  const header = await git.run(
    [
      'show',
      '-s',
      `--format=%H${FIELD}%P${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%cn${FIELD}%ce${FIELD}%ct${FIELD}%B`,
      sha,
    ],
    { cwd: root },
  );
  const [
    fullSha = sha,
    parents = '',
    author = '',
    authorEmail = '',
    authorTime = '0',
    committer = '',
    committerEmail = '',
    committerTime = '0',
    ...messageParts
  ] = header.split(FIELD);
  const message = messageParts.join(FIELD).trimEnd();
  const parentList = parents.split(' ').filter(Boolean);

  const files = await changedFiles(git, root, parentList[0], fullSha);

  return {
    sha: fullSha,
    parents: parentList,
    author,
    authorEmail,
    authorTime: Number(authorTime) * 1000,
    summary: message.split('\n')[0] ?? '',
    message,
    committer,
    committerEmail,
    committerTime: Number(committerTime) * 1000,
    files,
  };
}

/**
 * The local branches, remote branches, and tags that contain the commit, current branch first.
 * With `tags: false`, only the branches.
 */
export async function refsContaining(
  git: GitRunner,
  root: string,
  sha: string,
  { tags = true }: { tags?: boolean } = {},
): Promise<ContainingRef[]> {
  const [output, head] = await Promise.all([
    git
      .run(
        [
          'for-each-ref',
          '--contains',
          sha,
          '--format=%(refname)',
          'refs/heads',
          'refs/remotes',
          ...(tags ? ['refs/tags'] : []),
        ],
        { cwd: root },
      )
      .catch(() => ''),
    git.run(['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root }).then(
      (name) => name.trim(),
      () => '',
    ),
  ]);
  const refs: ContainingRef[] = [];
  for (const line of output.split('\n')) {
    if (line.startsWith('refs/heads/')) {
      const name = line.slice('refs/heads/'.length);
      refs.push({ kind: 'branch', name, ...(name === head && { current: true }) });
    } else if (line.startsWith('refs/remotes/') && !line.endsWith('/HEAD')) {
      refs.push({ kind: 'remote', name: line.slice('refs/remotes/'.length) });
    } else if (line.startsWith('refs/tags/')) {
      refs.push({ kind: 'tag', name: line.slice('refs/tags/'.length) });
    }
  }
  return refs.sort((a, b) => Number(b.current ?? false) - Number(a.current ?? false));
}

/** The first line of each commit's message, by SHA. */
export async function commitSummaries(
  git: GitRunner,
  root: string,
  shas: readonly string[],
): Promise<Map<string, string>> {
  const summaries = new Map<string, string>();
  if (shas.length === 0) return summaries;
  const output = await git.run(['show', '-s', `--format=%H${FIELD}%s`, ...shas], { cwd: root });
  for (const line of output.split('\n')) {
    const [sha, summary = ''] = line.split(FIELD);
    if (sha) summaries.set(sha, summary);
  }
  return summaries;
}

/** The files that differ between two commits; without `from`, every file of `to`. */
export async function changedFiles(
  git: GitRunner,
  root: string,
  from: string | undefined,
  to: string,
): Promise<ChangedFile[]> {
  const diffArgs = ['diff-tree', '-r', '-M', '-z', '--no-commit-id'];
  const revisions = from ? [from, to] : ['--root', to];
  const [numstat, nameStatus] = await Promise.all([
    git.run([...diffArgs, '--numstat', ...revisions], { cwd: root }),
    git.run([...diffArgs, '--name-status', ...revisions], { cwd: root }),
  ]);
  return parseChangedFiles(nameStatus, numstat);
}

/**
 * The files a merge changed in places where it differs from every parent: conflicts it resolved,
 * and edits made during the merge. These are the files `git show --cc` shows; files that merged
 * cleanly from both sides aren't among them.
 */
export async function resolvedFiles(git: GitRunner, root: string, sha: string): Promise<string[]> {
  const output = await git.run(['diff-tree', '-r', '--cc', '--no-commit-id', '-p', sha], {
    cwd: root,
  });
  return parseCombinedDiffPaths(output);
}

/** The paths in the "diff --cc <path>" lines of a combined diff. */
export function parseCombinedDiffPaths(output: string): string[] {
  const paths: string[] = [];
  for (const line of output.split('\n')) {
    if (line.startsWith('diff --cc ')) paths.push(unquotePath(line.slice('diff --cc '.length)));
  }
  return paths;
}

/**
 * Combines `diff-tree -z --name-status` and `-z --numstat` output. With -z, paths are not quoted;
 * a rename is "R100\0old\0new\0" in name-status and "1\t2\t\0old\0new\0" in numstat.
 */
export function parseChangedFiles(nameStatus: string, numstat: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  const statusTokens = nameStatus.split('\0');
  for (let i = 0; i < statusTokens.length; ) {
    const status = statusTokens[i] ?? '';
    if (!status) {
      i++;
      continue;
    }
    const kind = status.charAt(0);
    if (kind === 'R' || kind === 'C') {
      files.push({
        status: kind,
        previousPath: statusTokens[i + 1] ?? '',
        path: statusTokens[i + 2] ?? '',
      });
      i += 3;
    } else {
      files.push({ status: kind, path: statusTokens[i + 1] ?? '' });
      i += 2;
    }
  }

  const counts = new Map<string, { added?: number; deleted?: number }>();
  const numTokens = numstat.split('\0');
  for (let i = 0; i < numTokens.length; ) {
    const [added = '', deleted = '', path = ''] = (numTokens[i] ?? '').split('\t');
    if (!added) {
      i++;
      continue;
    }
    const lines = {
      ...(added !== '-' && { added: Number(added) }),
      ...(deleted !== '-' && { deleted: Number(deleted) }),
    };
    if (path === '') {
      counts.set(numTokens[i + 2] ?? '', lines);
      i += 3;
    } else {
      counts.set(path, lines);
      i += 1;
    }
  }

  return files.map((file) => ({ ...file, ...counts.get(file.path) }));
}
