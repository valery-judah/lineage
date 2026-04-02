// A file's history and the repository's branches and tags. No VS Code imports, so it can be
// tested on its own.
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

/** Commits that changed the file, newest first, following renames. */
export async function fileHistory(
  git: GitRunner,
  root: string,
  path: string,
): Promise<FileRevision[]> {
  const output = await git.run(
    [
      'log',
      '--follow',
      '--name-status',
      `--format=${RECORD}%H${FIELD}%P${FIELD}%an${FIELD}%ae${FIELD}%at${FIELD}%cn${FIELD}%ce${FIELD}%ct${FIELD}%s`,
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
    // The first non-empty line after the header is the file's status line.
    const statusLine = rest.find((line) => line.trim() !== '');
    if (!sha || !statusLine) continue;

    const [status = '', first = '', second] = statusLine.split('\t');
    const kind = status.charAt(0);
    const renamed = (kind === 'R' || kind === 'C') && second !== undefined;
    const path = unquotePath(renamed ? second : first);
    // For a rename the first path is the old one; otherwise the path didn't change.
    const previousPath = kind === 'A' ? undefined : unquotePath(first);
    revisions.push({
      sha,
      parents: parents.split(' ').filter(Boolean),
      author,
      authorEmail,
      authorTime: Number(time) * 1000,
      committer,
      committerEmail,
      committerTime: Number(committerTime) * 1000,
      summary: summary.join(FIELD),
      status: kind,
      path,
      ...(previousPath !== undefined && { previousPath }),
    });
  }
  return revisions;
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
}

/** Local branches, remote branches, and tags, each sorted newest first. */
export async function listRefs(git: GitRunner, root: string): Promise<GitRef[]> {
  const output = await git.run(
    [
      'for-each-ref',
      '--sort=-creatordate',
      `--format=%(refname)${FIELD}%(creatordate:unix)${FIELD}%(contents:subject)`,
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
    const [refname = '', time = '', summary = ''] = line.split(FIELD);
    const match = prefixes.find(([prefix]) => refname.startsWith(prefix));
    if (!match) continue;
    const name = refname.slice(match[0].length);
    // "origin/HEAD" only points at another remote branch.
    if (match[1] === 'remote' && name.endsWith('/HEAD')) continue;
    refs.push({ name, kind: match[1], time: Number(time || 0) * 1000, summary });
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
