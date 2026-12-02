// A file's entry in the index (the staging area): reading its content and replacing it.
// No VS Code imports, so it can be tested on its own.
import { GitError, type GitRunner } from './runner';

export interface IndexEntry {
  /** Such as "100644" (file) or "100755" (executable). */
  mode: string;
  /** True while a merge conflict in the file isn't resolved: the index has several versions. */
  conflicted: boolean;
}

/** The file's index entry, or undefined when the file isn't in the index (untracked). */
export async function indexEntry(
  git: GitRunner,
  root: string,
  path: string,
): Promise<IndexEntry | undefined> {
  const output = await git.run(['ls-files', '--stage', '-z', '--', path], { cwd: root });
  // "<mode> <sha> <stage>\t<path>\0" per entry; a conflicted file has stages 1-3.
  const entries = output
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const [mode = '', , stage = '0'] = (entry.split('\t')[0] ?? '').split(' ');
      return { mode, stage };
    });
  const first = entries[0];
  if (!first) return undefined;
  return { mode: first.mode, conflicted: entries.some((entry) => entry.stage !== '0') };
}

/** The file's content in the index, or undefined when the file isn't in the index. */
export async function readIndexFile(
  git: GitRunner,
  root: string,
  path: string,
): Promise<string | undefined> {
  try {
    return await git.run(['show', `:${path}`], { cwd: root });
  } catch (error) {
    if (error instanceof GitError) return undefined;
    throw error;
  }
}

export interface WriteIndexOptions {
  /** Used when the file isn't in the index yet. */
  mode: string;
  /**
   * True for text from the working copy: git converts it as `git add` would (line endings,
   * clean filters). False for text that came from Git (HEAD or the index).
   */
  fromWorkingCopy: boolean;
}

/** Replaces the file's content in the index, leaving the working copy alone. */
export async function writeIndexFile(
  git: GitRunner,
  root: string,
  path: string,
  content: string,
  options: WriteIndexOptions,
): Promise<void> {
  const entry = await indexEntry(git, root, path);
  if (entry?.conflicted) {
    throw new Error(`${path} has unresolved merge conflicts.`);
  }
  // Without --path, git hashes standard input as is.
  const hashArgs = [
    'hash-object',
    '-w',
    '--stdin',
    ...(options.fromWorkingCopy ? [`--path=${path}`] : []),
  ];
  const sha = (await git.run(hashArgs, { cwd: root, input: content })).trim();
  const mode = entry?.mode ?? options.mode;
  await git.run(['update-index', '--add', '--cacheinfo', `${mode},${sha},${path}`], { cwd: root });
}
