// Runs `git blame` and parses its porcelain output. No VS Code imports, so it can be tested on its own.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { GitRunner } from './runner';

/** The SHA git uses for lines that aren't committed. */
export const UNCOMMITTED_SHA = '0000000000000000000000000000000000000000';

export interface BlameCommit {
  sha: string;
  /** True for lines that differ from the last commit (unsaved or uncommitted edits). */
  uncommitted: boolean;
  author: string;
  authorEmail: string;
  /** When the change was written, in milliseconds since 1970. */
  authorTime: number;
  /** Who made the commit; differs from the author after a cherry-pick, rebase, or applied patch. */
  committer: string;
  committerEmail: string;
  /** When the commit was made, in milliseconds since 1970. */
  committerTime: number;
  /** First line of the commit message. */
  summary: string;
  /** The file's path in this commit (it differs after a rename). */
  path: string;
  /** The parent commit and the file's path there; missing when the commit added the file. */
  previous?: { sha: string; path: string };
}

export interface BlameLine {
  commit: BlameCommit;
  /** 1-based line number in the commit's version of the file. */
  originalLine: number;
}

export interface FileBlame {
  /** One entry per line of the blamed text, index 0 = line 1. */
  lines: BlameLine[];
  commits: Map<string, BlameCommit>;
}

/** Blame as git prints it, with the text of each blamed line. */
export interface ParsedBlame extends FileBlame {
  /** Each line's text, without its line ending. */
  text: string[];
}

export interface BlameOptions {
  /** Path relative to the repository root, with forward slashes. */
  path: string;
  /** Blame the file as it is in this revision, such as HEAD. Without it, the file on disk. */
  rev?: string;
  /** Skip the commits listed in .git-blame-ignore-revs, when the file exists. */
  useIgnoreRevsFile?: boolean;
}

export const IGNORE_REVS_FILE = '.git-blame-ignore-revs';

export async function blameFile(
  git: GitRunner,
  root: string,
  options: BlameOptions,
): Promise<ParsedBlame> {
  const args = ['blame', '--porcelain'];
  if (options.useIgnoreRevsFile && existsSync(join(root, IGNORE_REVS_FILE))) {
    args.push('--ignore-revs-file', IGNORE_REVS_FILE);
  }
  if (options.rev) args.push(options.rev);
  args.push('--', options.path);
  return parseBlamePorcelain(await git.run(args, { cwd: root }));
}

/**
 * The commit blame gives lines that aren't committed. `summary` is "Not committed yet" for a file
 * Git doesn't know, and "Uncommitted changes" for edits to a committed file.
 */
export function uncommittedCommit(path: string, summary: string, now = Date.now()): BlameCommit {
  return {
    sha: UNCOMMITTED_SHA,
    uncommitted: true,
    author: '',
    authorEmail: '',
    authorTime: now,
    committer: '',
    committerEmail: '',
    committerTime: now,
    summary,
    path,
  };
}

/**
 * Parses `git blame --porcelain`. Each group of lines starts with
 * "<sha> <original line> <final line> [<lines in group>]". The first time a commit appears, its
 * details follow ("author ...", "summary ...", ...). Every line's text follows a tab.
 */
export function parseBlamePorcelain(output: string): ParsedBlame {
  const commits = new Map<string, BlameCommit>();
  const lines: BlameLine[] = [];
  const text: string[] = [];
  let current: BlameCommit | undefined;
  let originalLine = 0;
  let finalLine = 0;

  for (const line of output.split('\n')) {
    if (line.startsWith('\t')) {
      if (current) {
        lines[finalLine - 1] = { commit: current, originalLine };
        // Git splits lines at "\n" only: a CRLF file's lines end with "\r".
        text[finalLine - 1] = line.slice(1).replace(/\r$/, '');
      }
      continue;
    }

    const header = /^([0-9a-f]{40}) (\d+) (\d+)/.exec(line);
    if (header) {
      const [, sha = '', original = '0', final = '0'] = header;
      originalLine = Number(original);
      finalLine = Number(final);
      current = commits.get(sha);
      if (!current) {
        current = {
          sha,
          uncommitted: sha === UNCOMMITTED_SHA,
          author: '',
          authorEmail: '',
          authorTime: 0,
          committer: '',
          committerEmail: '',
          committerTime: 0,
          summary: '',
          path: '',
        };
        commits.set(sha, current);
      }
      continue;
    }

    if (!current) continue;
    const space = line.indexOf(' ');
    const key = space < 0 ? line : line.slice(0, space);
    const value = space < 0 ? '' : line.slice(space + 1);
    switch (key) {
      case 'author':
        current.author = value;
        break;
      case 'author-mail':
        current.authorEmail = value.replace(/^<|>$/g, '');
        break;
      case 'author-time':
        current.authorTime = Number(value) * 1000;
        break;
      case 'committer':
        current.committer = value;
        break;
      case 'committer-mail':
        current.committerEmail = value.replace(/^<|>$/g, '');
        break;
      case 'committer-time':
        current.committerTime = Number(value) * 1000;
        break;
      case 'summary':
        current.summary = value;
        break;
      case 'filename':
        current.path = unquotePath(value);
        break;
      case 'previous': {
        const separator = value.indexOf(' ');
        current.previous = {
          sha: value.slice(0, separator),
          path: unquotePath(value.slice(separator + 1)),
        };
        break;
      }
    }
  }

  // VS Code doesn't show a byte order mark as text, so it can't be part of the first line.
  if (text[0]?.startsWith('\uFEFF')) text[0] = text[0].slice(1);
  return { lines, commits, text };
}

/**
 * Git writes paths with unusual characters in C-style quotes: "src/\303\274.py" for src/ü.py.
 * Returns the path as it is on disk.
 */
export function unquotePath(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) return value;
  const bytes: number[] = [];
  const escapes: Record<string, number> = {
    n: 10,
    t: 9,
    r: 13,
    '"': 34,
    '\\': 92,
    a: 7,
    b: 8,
    f: 12,
    v: 11,
  };
  const encoder = new TextEncoder();
  const inner = value.slice(1, -1);
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i] as string;
    if (char !== '\\') {
      bytes.push(...encoder.encode(char));
      continue;
    }
    const next = inner[i + 1] ?? '';
    const octal = /^[0-7]{3}/.exec(inner.slice(i + 1));
    if (octal) {
      bytes.push(Number.parseInt(octal[0], 8));
      i += 3;
    } else {
      bytes.push(escapes[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** The full commit message (all lines). */
export async function commitMessage(git: GitRunner, root: string, sha: string): Promise<string> {
  return (await git.run(['show', '-s', '--format=%B', sha], { cwd: root })).trimEnd();
}
