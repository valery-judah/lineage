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
 * Git's own message for a failed command, or the error's message. Errors from VS Code's Git
 * extension carry Git's message in `stderr` too.
 */
export function gitErrorText(error: unknown): string {
  if (error instanceof GitError) return error.stderr.trim() || error.message;
  const stderr = (error as { stderr?: unknown } | undefined)?.stderr;
  if (typeof stderr === 'string' && stderr.trim()) return stderr.trim();
  return error instanceof Error ? error.message : String(error);
}

export interface RunOptions {
  /** Working directory. Usually the repository root. */
  cwd?: string;
  /** Text written to git's standard input. */
  input?: string;
  /** Environment variables added to the current ones. */
  env?: Record<string, string>;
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
