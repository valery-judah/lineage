import { spawn } from 'node:child_process';

export class GitError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(`git ${args.join(' ')} failed (exit code ${exitCode}): ${stderr.trim()}`);
    this.name = 'GitError';
  }
}

/**
 * Git's message for a failed command, in one line: the first line that says what went wrong,
 * without Git's "error:" or "fatal:", and the files Git lists after it. Other errors give their
 * message. Errors from VS Code's Git extension carry Git's message in `stderr` too.
 * `errorDetails` has the whole output, for the output channel.
 */
export function gitErrorText(error: unknown): string {
  const stderr = gitStderr(error);
  if (stderr) return firstGitError(stderr);
  const message = error instanceof Error ? error.message : String(error);
  // A Git error with no output keeps "git … failed (exit code 1)", the only fact there is.
  return message.replace(/^git .*? failed \(exit code [^)]*\): (?=\S)/, '').replace(/: $/, '');
}

/** Most files a one-line error names before "and N more". */
const LISTED_FILES = 3;

/** The first line of Git's output that says what went wrong, with the files listed after it. */
export function firstGitError(stderr: string): string {
  const lines = stderr.split('\n');
  let index = lines.findIndex((line) => /^(error|fatal):/.test(line));
  if (index < 0) index = lines.findIndex((line) => line.trim() && !/^hint:/.test(line));
  const first = (lines[index] ?? stderr).replace(/^(error|fatal|warning):\s*/, '').trim();
  if (!first.endsWith(':')) return first;
  // "…would be overwritten by checkout:" is followed by the files, each on a line of its own.
  // Git can print the same line again for another group of files, such as the staged ones,
  // so the files after every copy of the line count.
  const found = new Set<string>();
  lines.forEach((line, start) => {
    if (start < index || line !== lines[index]) return;
    for (const fileLine of lines.slice(start + 1)) {
      if (!/^\s/.test(fileLine) || !fileLine.trim()) break;
      found.add(fileLine.trim());
    }
  });
  const files = [...found];
  if (files.length === 0) return first.slice(0, -1);
  const more = files.length - LISTED_FILES;
  const shown = files.slice(0, LISTED_FILES).join(', ');
  return `${first} ${shown}${more > 0 ? `, and ${more} more` : ''}`;
}

function gitStderr(error: unknown): string | undefined {
  const stderr =
    error instanceof GitError ? error.stderr : (error as { stderr?: unknown } | undefined)?.stderr;
  return typeof stderr === 'string' && stderr.trim() ? stderr.trim() : undefined;
}

/** A failed command's whole output, with the command, for the output channel. */
export function errorDetails(error: unknown): string {
  if (error instanceof GitError) {
    return `git ${error.args.join(' ')} (exit code ${error.exitCode})\n${error.stderr.trim()}`;
  }
  const message = error instanceof Error ? error.message : String(error);
  const stderr = gitStderr(error);
  const cause =
    error instanceof Error && error.cause !== undefined ? errorDetails(error.cause) : '';
  return [message, stderr && !message.includes(stderr) ? stderr : '', cause]
    .filter(Boolean)
    .join('\n');
}

/**
 * An error of Lineage's own code for the output channel: `errorDetails`, then where it happened,
 * from its stack. A Git error has no stack there, since its command says what ran.
 */
export function failureDetails(error: unknown): string {
  const details = errorDetails(error);
  if (!(error instanceof Error) || error instanceof GitError || !error.stack) return details;
  const places = error.stack.split('\n').filter((line) => /^\s+at /.test(line));
  return [details, ...places].join('\n');
}

export interface RunOptions {
  /** Working directory. Usually the repository root. */
  cwd?: string;
  /** Text written to git's standard input. */
  input?: string;
  /** Environment variables added to the current ones. */
  env?: Record<string, string>;
}

/** Git runs this many paths at a time, to keep command lines short. */
const PATHS_PER_RUN = 100;

/** Splits the paths of a command into runs that fit on a command line. */
export function pathRuns(paths: readonly string[]): string[][] {
  const runs: string[][] = [];
  for (let at = 0; at < paths.length; at += PATHS_PER_RUN) {
    runs.push(paths.slice(at, at + PATHS_PER_RUN));
  }
  return runs;
}

/** Runs the git command and returns its standard output. */
export class GitRunner {
  constructor(private readonly gitPath: string) {}

  run(args: readonly string[], options: RunOptions = {}): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.gitPath, args, {
        cwd: options.cwd,
        // Don't take locks that only refresh the index; avoids clashing with other Git tools.
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', ...options.env },
      });

      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
      child.on('error', reject);
      child.on('close', (exitCode) => {
        if (exitCode === 0) resolve(Buffer.concat(stdout).toString('utf8'));
        else reject(new GitError(args, exitCode, Buffer.concat(stderr).toString('utf8')));
      });

      child.stdin.end(options.input);
    });
  }
}
