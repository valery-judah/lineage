// A file's history and the repository's branches and tags. No VS Code imports, so it can be
// tested on its own.
import type { LineRange } from '../../protocol/messages';
import { unquotePath } from './blame';
import type { GitRunner } from './runner';

/** One commit that changed a file. */
export interface FileRevision {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** When the change was written, in milliseconds since 1970. */
  authorTime: number;
  committer: string;
  committerEmail: string;
  /** When the commit was made, in milliseconds since 1970. */
  committerTime: number;
  summary: string;
  /** A = added, M = modified, R = renamed, D = deleted, ... */
  status: string;
  /** The file's path in this commit. */
  path: string;
  /** The file's path in the parent commit: differs after a rename, missing when the file was added. */
  previousPath?: string;
}

const RECORD = '\x1e';
const FIELD = '\x1f';

/** The commit fields each record of a log starts with, on one line. */
const COMMIT_FORMAT = `${RECORD}%H${FIELD}%P${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%cn${FIELD}%ce${FIELD}%ct${FIELD}%s`;

type CommitFields = Omit<FileRevision, 'status' | 'path' | 'previousPath'>;

/** The commit fields of a record's first line (see COMMIT_FORMAT); undefined without a SHA. */
function parseCommitFields(header: string): CommitFields | undefined {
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
  ] = header.split(FIELD);
  if (!sha) return undefined;
  return {
    sha,
    parents: parents.split(' ').filter(Boolean),
    author,
    authorEmail,
    authorTime: Number(time) * 1000,
    committer,
    committerEmail,
    committerTime: Number(committerTime) * 1000,
    summary: summary.join(FIELD),
  };
}

/**
 * Commits that changed the file, newest first, following renames. `revision` is where the history
 * starts (HEAD by default); `path` is the file's path there.
 */
export async function fileHistory(
  git: GitRunner,
  root: string,
  path: string,
  revision?: string,
): Promise<FileRevision[]> {
  const output = await git.run(
    [
      'log',
      '--follow',
      '--name-status',
      `--format=${COMMIT_FORMAT}`,
      ...(revision ? [revision] : []),
      '--',
      path,
    ],
    { cwd: root },
  );
  return parseFileLog(output);
}

export function parseFileLog(output: string): FileRevision[] {
  const revisions: FileRevision[] = [];
  for (const record of output.split(RECORD)) {
    if (!record.trim()) continue;
    const [header = '', ...rest] = record.split('\n');
    const commit = parseCommitFields(header);
    // The first non-empty line after the header is the file's status line.
    const statusLine = rest.find((line) => line.trim() !== '');
    if (!commit || !statusLine) continue;

    const [status = '', first = '', second] = statusLine.split('\t');
    const kind = status.charAt(0);
    const renamed = (kind === 'R' || kind === 'C') && second !== undefined;
    const path = unquotePath(renamed ? second : first);
    // For a rename the first path is the old one; otherwise the path didn't change.
    const previousPath = kind === 'A' ? undefined : unquotePath(first);
    revisions.push({
      ...commit,
      status: kind,
      path,
      ...(previousPath !== undefined && { previousPath }),
    });
  }
  return revisions;
}

/** One commit that changed the lines a line history follows. */
export interface LineRevision extends FileRevision {
  /**
   * The followed lines in the parent's version of the file and in this commit's. Missing when
   * Git shows no change, as for a merge that changed the lines in a way neither parent did.
   */
  lines?: { before: LineRange; after: LineRange };
}

/**
 * Commits that changed lines `range` of the file as it is at `revision`, newest first. Git
 * follows the lines back through older versions of the file, across renames, and into both
 * sides of merges. Throws when the file isn't in `revision`.
 */
export async function lineHistory(
  git: GitRunner,
  root: string,
  path: string,
  range: LineRange,
  revision = 'HEAD',
): Promise<LineRevision[]> {
  if (range.end <= range.start) return [];
  const output = await git.run(
    [
      'log',
      `-L${range.start + 1},${range.end}:${path}`,
      // Git before 2.42 or so always writes "a/" and "b/" here, whatever the options or
      // settings say; newer Git does what the options say. These options make both the same.
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--no-color',
      `--format=${COMMIT_FORMAT}`,
      revision,
    ],
    { cwd: root },
  );
  return parseLineLog(output, path);
}

/** A hunk header's range ("12,4", "12", "0,0") as 0-based lines [start, end). */
function hunkRange(start: string, count: string | undefined): LineRange {
  const length = count === undefined ? 1 : Number(count);
  // An empty range names the line before the place: "12,0" is a place after line 12.
  const first = length === 0 ? Number(start) : Number(start) - 1;
  return { start: first, end: first + length };
}

/**
 * Parses `git log -L` output, with the "a/" and "b/" prefixes: each commit, then a patch of the
 * followed lines.
 * `startPath` is the file's path in the revision the log started from.
 */
export function parseLineLog(output: string, startPath: string): LineRevision[] {
  const revisions: LineRevision[] = [];
  for (const record of output.split(RECORD)) {
    if (!record.trim()) continue;
    const [header = '', ...rest] = record.split('\n');
    const commit = parseCommitFields(header);
    if (!commit) continue;
    let oldPath: string | undefined;
    let newPath: string | undefined;
    let before: LineRange | undefined;
    let after: LineRange | undefined;
    // "--- " and "+++ " are file names only between "diff --git" and the first hunk; inside a
    // hunk they're removed or added lines.
    let inHeader = false;
    for (const line of rest) {
      if (line.startsWith('diff --git ')) inHeader = true;
      else if (inHeader && line.startsWith('--- ')) oldPath = line.slice(4);
      else if (inHeader && line.startsWith('+++ ')) newPath = line.slice(4);
      else if (line.startsWith('@@ ')) {
        inHeader = false;
        const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (!match) continue;
        const old = hunkRange(match[1] as string, match[2]);
        const current = hunkRange(match[3] as string, match[4]);
        // One range can come out as several hunks: keep the lines from the first to the last.
        before = before ? cover(before, old) : old;
        after = after ? cover(after, current) : current;
      }
    }
    const path = newPath && patchPath(newPath, 'b/');
    const previousPath = oldPath && patchPath(oldPath, 'a/');
    revisions.push({
      ...commit,
      status: !path ? 'M' : !previousPath ? 'A' : previousPath !== path ? 'R' : 'M',
      // Filled in below for commits whose patch Git didn't show.
      path: path ?? '',
      ...(previousPath !== undefined && { previousPath }),
      ...(before && after && { lines: { before, after } }),
    });
  }
  // A commit without a patch (a merge) has the path that the newer commits came from.
  let path = startPath;
  for (const revision of revisions) {
    if (!revision.path) {
      revision.path = path;
      revision.previousPath = path;
    } else if (revision.previousPath) path = revision.previousPath;
  }
  return revisions;
}

/**
 * The file name of a "--- " or "+++ " line, without its prefix ("a/" or "b/"). Undefined for
 * /dev/null. A quoted name has its prefix inside the quotes, and a name with a space may end
 * with a tab.
 */
function patchPath(value: string, prefix: string): string | undefined {
  const name = value.replace(/\t$/, '');
  if (name === '/dev/null') return undefined;
  const path = unquotePath(name);
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** The lines from the first range's start, or the second's, to the later end. */
function cover(a: LineRange, b: LineRange): LineRange {
  if (a.end === a.start) return b;
  if (b.end === b.start) return a;
  return { start: Math.min(a.start, b.start), end: Math.max(a.end, b.end) };
}

/** The lines one commit added to and deleted from a file. Git doesn't count lines of binary files. */
export interface LineCounts {
  added: number;
  deleted: number;
  binary?: boolean;
}

/**
 * The lines each commit added to and deleted from the file, by commit, following renames. It
 * lists the same commits as fileHistory; Git can't show line counts and file status in one log.
 */
export async function fileLineCounts(
  git: GitRunner,
  root: string,
  path: string,
): Promise<Map<string, LineCounts>> {
  const output = await git.run(
    ['log', '--follow', '--numstat', `--format=${RECORD}%H`, '--', path],
    { cwd: root },
  );
  return parseLineCounts(output);
}

export function parseLineCounts(output: string): Map<string, LineCounts> {
  const counts = new Map<string, LineCounts>();
  for (const record of output.split(RECORD)) {
    const [sha = '', ...lines] = record.split('\n');
    if (!sha.trim()) continue;
    let added = 0;
    let deleted = 0;
    let binary = false;
    let found = false;
    for (const line of lines) {
      // "<added>\t<deleted>\t<path>"; a binary file has "-" for both counts.
      const match = /^(\d+|-)\t(\d+|-)\t/.exec(line);
      if (!match) continue;
      found = true;
      if (match[1] === '-' || match[2] === '-') binary = true;
      else {
        added += Number(match[1]);
        deleted += Number(match[2]);
      }
    }
    if (found)
      counts.set(sha.trim(), binary ? { added: 0, deleted: 0, binary } : { added, deleted });
  }
  return counts;
}

export interface GitRef {
  /** Short name, such as "main", "origin/main", or "v1.0.0". */
  name: string;
  kind: 'branch' | 'remote' | 'tag';
  /** Milliseconds since 1970, of the commit the ref points to (0 when unknown). */
  time: number;
  summary: string;
  /** True for the branch that's checked out. */
  current?: boolean;
}

/** Local branches, remote branches, and tags, each sorted newest first. */
export async function listRefs(git: GitRunner, root: string): Promise<GitRef[]> {
  const output = await git.run(
    [
      'for-each-ref',
      '--sort=-creatordate',
      `--format=%(refname)${FIELD}%(creatordate:unix)${FIELD}%(contents:subject)${FIELD}%(HEAD)`,
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ],
    { cwd: root },
  );
  return parseRefs(output);
}

export function parseRefs(output: string): GitRef[] {
  const prefixes = [
    ['refs/heads/', 'branch'],
    ['refs/remotes/', 'remote'],
    ['refs/tags/', 'tag'],
  ] as const;
  const refs: GitRef[] = [];
  for (const line of output.split('\n')) {
    const [refname = '', time = '', summary = '', head = ''] = line.split(FIELD);
    const match = prefixes.find(([prefix]) => refname.startsWith(prefix));
    if (!match) continue;
    const name = refname.slice(match[0].length);
    // "origin/HEAD" only points at another remote branch.
    if (match[1] === 'remote' && name.endsWith('/HEAD')) continue;
    const ref: GitRef = { name, kind: match[1], time: Number(time || 0) * 1000, summary };
    // %(HEAD) is "*" for the branch that's checked out.
    if (head.trim() === '*') ref.current = true;
    refs.push(ref);
  }
  const order = { branch: 0, remote: 1, tag: 2 };
  return refs.sort((a, b) => order[a.kind] - order[b.kind] || b.time - a.time);
}

/** The file's text at a commit or ref, or undefined when it doesn't exist there. */
export async function fileAtRevision(
  git: GitRunner,
  root: string,
  revision: string,
  path: string,
): Promise<string | undefined> {
  try {
    return await git.run(['show', `${revision}:${path}`], { cwd: root });
  } catch {
    return undefined;
  }
}

/** Tag names by the commit they point to. Annotated tags are followed to their commit. */
export async function tagsByCommit(git: GitRunner, root: string): Promise<Map<string, string[]>> {
  const output = await git.run(
    ['for-each-ref', `--format=%(objectname)${FIELD}%(*objectname)${FIELD}%(refname)`, 'refs/tags'],
    { cwd: root },
  );
  return parseTags(output);
}

export function parseTags(output: string): Map<string, string[]> {
  const tags = new Map<string, string[]>();
  for (const line of output.split('\n')) {
    const [object = '', peeled = '', ref = ''] = line.split(FIELD);
    if (!ref.startsWith('refs/tags/')) continue;
    // For an annotated tag, the object is the tag itself and the peeled object its commit.
    const commit = peeled || object;
    const names = tags.get(commit) ?? [];
    names.push(ref.slice('refs/tags/'.length));
    tags.set(commit, names.sort());
  }
  return tags;
}
