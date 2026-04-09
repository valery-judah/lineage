// Making commits: from what's staged, from picked files only, or from every change; amending and
// undoing the last commit. Git itself makes each commit, so hooks, signing, and the user's Git
// settings work as in a terminal. No VS Code imports, so it can be tested on its own.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { GitError, type GitRunner, pathRuns } from './runner';

export interface CommitOptions {
  message: string;
  /** Replaces the last commit, keeping its changes. */
  amend?: boolean;
  /** Adds a "Signed-off-by" line. */
  signOff?: boolean;
  /** Signs the commit, also when the user's Git settings don't ask for it. */
  sign?: boolean;
}

/** A file picked for a commit, and which of its versions goes in. */
export interface PickedFile {
  /** Relative to the root, with forward slashes. */
  path: string;
  /** The old path of a renamed file, which the commit deletes. */
  previousPath?: string;
  /** `index` for its staged version, `workingTree` for the file on disk. */
  from: 'index' | 'workingTree';
}

export interface CommitResult {
  sha: string;
  /** Why the index couldn't be updated after the commit; the commit itself is made. */
  indexError?: unknown;
}

export interface LastCommit {
  sha: string;
  parents: string[];
  message: string;
}

/** Paths are files' names, never patterns: "a[1].txt" is one file. */
const LITERAL = { GIT_LITERAL_PATHSPECS: '1' };
const PATHS_FROM_INPUT = ['--pathspec-from-file=-', '--pathspec-file-nul'];

const nulList = (paths: readonly string[]) => paths.map((path) => `${path}\0`).join('');

/** Commits what's staged. With `amend` and nothing staged, changes only the message. */
export async function commitStaged(
  git: GitRunner,
  root: string,
  options: CommitOptions,
): Promise<CommitResult> {
  await refuseConflicts(git, root);
  return { sha: await runCommit(git, root, options) };
}

/**
 * Commits only the picked files, each in its picked version. Other staged changes stay staged,
 * and a partly staged file picked from the index keeps its unstaged changes. `git commit --only`
 * can't do that: it always takes the whole file from disk. With `amend` and no files, changes
 * only the message.
 *
 * The commit is put together in a temporary index, so when it fails, such as when a hook refuses
 * it, what was staged is as it was.
 */
export async function commitOnly(
  git: GitRunner,
  root: string,
  files: readonly PickedFile[],
  options: CommitOptions,
): Promise<CommitResult> {
  await refuseConflicts(git, root);
  const gitDir = await absoluteGitDir(git, root);
  // The other parent's changes are in the index: a commit without them would lose them.
  const operation = existsSync(join(gitDir, 'MERGE_HEAD'))
    ? 'merge'
    : existsSync(join(gitDir, 'CHERRY_PICK_HEAD'))
      ? 'cherry-pick'
      : undefined;
  if (operation) {
    throw new Error(
      `Can’t commit only some files during a ${operation}. Commit everything that’s staged, or abort the ${operation}.`,
    );
  }
  const paths = allPaths(files);
  const fromDisk = allPaths(files.filter((file) => file.from === 'workingTree'));
  const sha = await withTemporaryIndex(gitDir, async (env) => {
    // -i: compare with the index only, whatever the files on disk are. Entries that are the same
    // in HEAD keep what Git knows about their files, so it needn't read every file again.
    const start = (await hasHead(git, root)) ? ['-i', '-m', 'HEAD'] : ['--empty'];
    await git.run(['read-tree', ...start], { cwd: root, env });
    await copyEntries(git, root, paths, env);
    await addFiles(git, root, fromDisk, env);
    return runCommit(git, root, options, env);
  });
  return updateIndex(sha, async () => {
    if (paths.length === 0) return;
    await git.run(['reset', '-q', ...PATHS_FROM_INPUT], {
      cwd: root,
      env: LITERAL,
      input: nulList(paths),
    });
  });
}

/**
 * Commits what's staged together with the files in `paths` as they are on disk. Like
 * `commitOnly`, it leaves the index as it was when the commit fails.
 */
export async function commitStagedAnd(
  git: GitRunner,
  root: string,
  paths: readonly string[],
  options: CommitOptions,
): Promise<CommitResult> {
  await refuseConflicts(git, root);
  const sha = await withTemporaryIndex(await absoluteGitDir(git, root), async (env) => {
    await addFiles(git, root, paths, env);
    return runCommit(git, root, options, env);
  });
  // Everything staged is in the commit now, also what a hook changed.
  return updateIndex(sha, () => git.run(['read-tree', '-i', '-m', 'HEAD'], { cwd: root }));
}

/**
 * Takes the last commit off the branch. Its changes are staged, and the files on disk don't
 * change. Returns the commit, for its message.
 */
export async function undoLastCommit(git: GitRunner, root: string): Promise<LastCommit> {
  const commit = await lastCommit(git, root);
  if (!commit) throw new Error('There’s no commit to undo.');
  const [parent] = commit.parents;
  if (parent) await git.run(['reset', '--soft', parent], { cwd: root });
  // The first commit: the branch goes back to having none.
  else await git.run(['update-ref', '-d', 'HEAD', commit.sha], { cwd: root });
  return commit;
}

/** The commit HEAD is at; undefined in a repository without commits. */
export async function lastCommit(git: GitRunner, root: string): Promise<LastCommit | undefined> {
  if (!(await hasHead(git, root))) return undefined;
  const output = await git.run(['log', '-1', '--no-show-signature', '--format=%H%x00%P%x00%B'], {
    cwd: root,
  });
  const [sha = '', parents = '', message = ''] = output.split('\0');
  return { sha, parents: parents.split(' ').filter(Boolean), message: message.trim() };
}

/** A remote branch that has the commit, such as "origin/main"; undefined when it isn't pushed. */
export async function remoteBranchWith(
  git: GitRunner,
  root: string,
  sha: string,
): Promise<string | undefined> {
  const output = await git.run(
    ['for-each-ref', `--contains=${sha}`, '--format=%(symref)%00%(refname:short)', 'refs/remotes'],
    { cwd: root },
  );
  for (const line of output.split('\n')) {
    const [symref, name] = line.split('\0');
    // origin/HEAD only points to another branch.
    if (!symref && name) return name;
  }
  return undefined;
}

/**
 * The message Git wrote for the commit it's waiting for: after a merge with conflicts or
 * `--no-commit`, `git merge --squash`, or `git cherry-pick --no-commit`. Without its comments.
 */
export async function preparedMessage(git: GitRunner, root: string): Promise<string | undefined> {
  const gitDir = await absoluteGitDir(git, root);
  for (const name of ['MERGE_MSG', 'SQUASH_MSG']) {
    const text = await readFile(join(gitDir, name), 'utf8').catch(() => '');
    const message = text.replace(/^#.*(?:\n|$)/gm, '').trim();
    if (message) return message;
  }
  return undefined;
}

async function runCommit(
  git: GitRunner,
  root: string,
  options: CommitOptions,
  env: Record<string, string> = {},
): Promise<string> {
  const args = [
    'commit',
    '-q',
    ...(options.amend ? ['--amend'] : []),
    ...(options.signOff ? ['--signoff'] : []),
    ...(options.sign ? ['--gpg-sign'] : []),
    '--file=-',
  ];
  try {
    await git.run(args, { cwd: root, env, input: options.message });
  } catch (error) {
    // Git says "nothing to commit" on its standard output, which a GitError doesn't have.
    if (error instanceof GitError && !error.stderr.trim()) {
      throw new Error('There are no changes to commit.', { cause: error });
    }
    throw error;
  }
  return (await git.run(['rev-parse', 'HEAD'], { cwd: root })).trim();
}

async function refuseConflicts(git: GitRunner, root: string): Promise<void> {
  if (await git.run(['ls-files', '--unmerged', '-z'], { cwd: root })) {
    throw new Error('Some files have unresolved merge conflicts. Resolve them first.');
  }
}

/** The commit is made at this point, so a failure here doesn't throw. */
async function updateIndex(sha: string, update: () => Promise<unknown>): Promise<CommitResult> {
  try {
    await update();
    return { sha };
  } catch (indexError) {
    return { sha, indexError };
  }
}

/** Runs `use` with a copy of the index as Git's index, and deletes the copy. */
async function withTemporaryIndex<T>(
  gitDir: string,
  use: (env: Record<string, string>) => Promise<T>,
): Promise<T> {
  const file = join(gitDir, `lineage-index-${randomBytes(6).toString('hex')}`);
  try {
    await copyFile(join(gitDir, 'index'), file).catch((error: NodeJS.ErrnoException) => {
      // A new repository has no index yet.
      if (error.code !== 'ENOENT') throw error;
    });
    return await use({ GIT_INDEX_FILE: file });
  } finally {
    await rm(file, { force: true });
    await rm(`${file}.lock`, { force: true });
  }
}

/** Puts the files' entries of the real index into the one `env` names, or takes them out. */
async function copyEntries(
  git: GitRunner,
  root: string,
  paths: readonly string[],
  env: Record<string, string>,
): Promise<void> {
  const missing = new Set(paths);
  const entries: string[] = [];
  for (const run of pathRuns(paths)) {
    const output = await git.run(['ls-files', '--stage', '-z', '--', ...run], {
      cwd: root,
      env: LITERAL,
    });
    for (const entry of output.split('\0').filter(Boolean)) {
      // A folder's name also lists the files in it.
      if (missing.delete(entry.slice(entry.indexOf('\t') + 1))) entries.push(entry);
    }
  }
  if (missing.size > 0) {
    await git.run(['update-index', '--force-remove', '-z', '--stdin'], {
      cwd: root,
      env,
      input: nulList([...missing]),
    });
  }
  if (entries.length > 0) {
    await git.run(['update-index', '-z', '--index-info'], {
      cwd: root,
      env,
      input: nulList(entries),
    });
  }
}

/** Stages files as they are on disk, also new and deleted ones, in the index `env` names. */
async function addFiles(
  git: GitRunner,
  root: string,
  paths: readonly string[],
  env: Record<string, string>,
): Promise<void> {
  if (paths.length === 0) return;
  await git.run(['add', '-A', ...PATHS_FROM_INPUT], {
    cwd: root,
    env: { ...env, ...LITERAL },
    input: nulList(paths),
  });
}

function allPaths(files: readonly PickedFile[]): string[] {
  return [
    ...new Set(
      files.flatMap((file) => (file.previousPath ? [file.path, file.previousPath] : [file.path])),
    ),
  ];
}

async function hasHead(git: GitRunner, root: string): Promise<boolean> {
  return git.run(['rev-parse', '-q', '--verify', 'HEAD'], { cwd: root }).then(
    () => true,
    () => false,
  );
}

async function absoluteGitDir(git: GitRunner, root: string): Promise<string> {
  return (await git.run(['rev-parse', '--absolute-git-dir'], { cwd: root })).trim();
}
