// Git's worktrees: the repository's own folder (the main worktree) and the folders that
// `git worktree add` makes, each with a branch or commit of its own checked out. They share one
// repository: its commits, branches, and stashes. No VS Code imports, so it can be tested.
import { randomBytes } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { unquotePath } from './blame';
import { GitError, type GitRunner, gitErrorText } from './runner';

export interface Worktree {
  /** The worktree's folder, as Git lists it. */
  path: string;
  /** The commit checked out; missing before the first commit. */
  sha?: string;
  /** The branch checked out, without refs/heads/; missing when HEAD is detached. */
  branch?: string;
  /** The repository's own folder, which Git lists first. */
  main: boolean;
  /** A bare repository's folder, which has no files checked out. */
  bare: boolean;
  /** Set when the worktree is locked: the reason given, or '' for none. Git 2.31 and later. */
  locked?: string;
  /** Set when Git can't find the worktree's folder: Git's reason. Git 2.31 and later. */
  prunable?: string;
}

/** A file with uncommitted changes in a worktree. */
export interface WorktreeFile {
  /** Relative to the worktree, with forward slashes. */
  path: string;
  /** The old path of a renamed or copied file. */
  previousPath?: string;
  /** Git's two status letters: the staged change, then the unstaged one; "??" when untracked. */
  xy: string;
}

/** What a worktree is in the middle of, from the files Git keeps while it lasts. */
export type Operation = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'bisect';

const OPERATION_FILES: readonly (readonly [string, Operation])[] = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect'],
];

/** Whether `git worktree list` takes -z (Git 2.36 and later), once known. */
let listTakesNul: boolean | undefined;

/** The repository's worktrees, the main one first, as `git worktree list` lists them. */
export async function listWorktrees(git: GitRunner, root: string): Promise<Worktree[]> {
  if (listTakesNul !== false) {
    try {
      const output = await git.run(['worktree', 'list', '--porcelain', '-z'], { cwd: root });
      listTakesNul = true;
      return parseWorktrees(output, '\0');
    } catch (error) {
      // Older Git doesn't know -z and exits with its usage text, code 129.
      if (!(error instanceof GitError) || error.exitCode !== 129) throw error;
      listTakesNul = false;
    }
  }
  const output = await git.run(['worktree', 'list', '--porcelain'], { cwd: root });
  return parseWorktrees(output, '\n');
}

/**
 * Reads `git worktree list --porcelain`, whose fields end with `separator`: NUL with -z, else a
 * newline. An empty field ends each worktree. Without -z, Git quotes a lock reason that has a
 * newline or other unusual characters, as it quotes file names.
 */
export function parseWorktrees(output: string, separator: '\0' | '\n'): Worktree[] {
  const worktrees: Worktree[] = [];
  let current: Worktree | undefined;
  for (const field of output.split(separator)) {
    if (!field) {
      current = undefined;
      continue;
    }
    const space = field.indexOf(' ');
    const key = space < 0 ? field : field.slice(0, space);
    const value = space < 0 ? '' : field.slice(space + 1);
    if (key === 'worktree') {
      current = { path: value, main: worktrees.length === 0, bare: false };
      worktrees.push(current);
    } else if (!current) {
      // A field before any worktree: nothing to add it to.
    } else if (key === 'HEAD') {
      // Before the first commit, Git lists HEAD as all zeros.
      if (!/^0+$/.test(value)) current.sha = value;
    } else if (key === 'branch') {
      current.branch = value.startsWith('refs/heads/') ? value.slice('refs/heads/'.length) : value;
    } else if (key === 'bare') {
      current.bare = true;
    } else if (key === 'locked') {
      current.locked = separator === '\n' ? unquotePath(value) : value;
    } else if (key === 'prunable') {
      current.prunable = value;
    }
  }
  return worktrees;
}

/** The worktree's changed files, staged or not, and its untracked files. */
export async function worktreeFiles(git: GitRunner, worktree: string): Promise<WorktreeFile[]> {
  const output = await git.run(['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    cwd: worktree,
  });
  return parseStatus(output);
}

/** Reads `git status --porcelain=v1 -z`. A renamed or copied file's old path is the next field. */
export function parseStatus(output: string): WorktreeFile[] {
  const fields = output.split('\0');
  const files: WorktreeFile[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i] as string;
    if (field.length < 4) continue;
    const xy = field.slice(0, 2);
    const file: WorktreeFile = { path: field.slice(3), xy };
    if (/[RC]/.test(xy)) {
      i++;
      const previous = fields[i];
      if (previous) file.previousPath = previous;
    }
    files.push(file);
  }
  return files;
}

const CONFLICTS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** True for a file with a merge conflict. */
export function isConflict(xy: string): boolean {
  return CONFLICTS.has(xy);
}

/**
 * One letter for the file's change, as the other views show it: ! for a conflict, R or C for a
 * renamed or copied file, U for an untracked one, else the unstaged change, or the staged one
 * when there's none.
 */
export function statusLetter(xy: string): string {
  if (xy === '??') return 'U';
  if (isConflict(xy)) return '!';
  const rename = /[RC]/.exec(xy);
  if (rename) return rename[0];
  const [staged = ' ', unstaged = ' '] = xy;
  return unstaged !== ' ' ? unstaged : staged;
}

/**
 * The worktree's own Git folder: .git in the main worktree. A linked worktree's .git is a file
 * that names its folder, inside the main worktree's .git/worktrees.
 */
export async function worktreeGitDir(worktree: string): Promise<string | undefined> {
  const dotGit = path.join(worktree, '.git');
  try {
    if ((await stat(dotGit)).isDirectory()) return dotGit;
    const match = /^gitdir: (.+)$/m.exec(await readFile(dotGit, 'utf8'));
    return match?.[1] ? path.resolve(worktree, match[1].trim()) : undefined;
  } catch {
    return undefined;
  }
}

/** True when both folders are worktrees of one repository, or the same worktree. */
export async function sameRepository(git: GitRunner, a: string, b: string): Promise<boolean> {
  if (samePath(a, b)) return true;
  const [first, second] = await Promise.all([sharedGitDir(git, a), sharedGitDir(git, b)]);
  return first !== undefined && second !== undefined && samePath(first, second);
}

/**
 * Of the worktrees at `folders`, the one that belongs to the repository with the worktree `root`:
 * `root` itself when it's among them, else the first. Undefined when there's none.
 */
export async function worktreeAmong(
  git: GitRunner,
  folders: readonly string[],
  root: string,
): Promise<string | undefined> {
  if (folders.some((folder) => samePath(folder, root))) return root;
  for (const folder of folders) {
    if (await sameRepository(git, folder, root)) return folder;
  }
  return undefined;
}

/** The Git folder that the repository's worktrees share; missing when the worktree's folder is. */
async function sharedGitDir(git: GitRunner, worktree: string): Promise<string | undefined> {
  const output = await git
    .run(['rev-parse', '--git-common-dir'], { cwd: worktree })
    .catch(() => '');
  return output.trim() ? path.resolve(worktree, output.trim()) : undefined;
}

/** The merge, rebase, cherry-pick, revert, or bisect that the worktree is in the middle of. */
export async function operationInProgress(gitDir: string): Promise<Operation | undefined> {
  for (const [file, operation] of OPERATION_FILES) {
    const found = await access(path.join(gitDir, file)).then(
      () => true,
      () => false,
    );
    if (found) return operation;
  }
  return undefined;
}

/**
 * Makes a worktree in `folder`: with `newBranch` made at `start`, else with `start` checked out,
 * a branch name or a commit.
 */
export async function addWorktree(
  git: GitRunner,
  root: string,
  options: { folder: string; start: string; newBranch?: string },
): Promise<void> {
  const args = ['worktree', 'add'];
  if (options.newBranch) args.push('-b', options.newBranch);
  args.push(options.folder, options.start);
  await git.run(args, { cwd: root });
}

/**
 * Removes the worktree and its folder. Git refuses when the worktree has uncommitted changes or
 * untracked files, unless `force` is 1, and when it's locked, unless `force` is 2.
 */
export async function removeWorktree(
  git: GitRunner,
  root: string,
  folder: string,
  force: 0 | 1 | 2,
): Promise<void> {
  const forces = Array.from({ length: force }, () => '--force');
  await git.run(['worktree', 'remove', ...forces, folder], { cwd: root });
}

/** Locks the worktree, so `git worktree prune` keeps it when its folder can't be found. */
export async function lockWorktree(
  git: GitRunner,
  root: string,
  folder: string,
  reason: string,
): Promise<void> {
  const args = ['worktree', 'lock', ...(reason ? ['--reason', reason] : []), folder];
  await git.run(args, { cwd: root });
}

export async function unlockWorktree(git: GitRunner, root: string, folder: string): Promise<void> {
  await git.run(['worktree', 'unlock', folder], { cwd: root });
}

/** Links a worktree whose folder was moved to `folder` with its repository again. */
export async function repairWorktree(git: GitRunner, root: string, folder: string): Promise<void> {
  await git.run(['worktree', 'repair', folder], { cwd: root });
}

/**
 * A folder for a new worktree: "<repo>.worktrees/<name>" next to the main worktree, where VS
 * Code's Create Worktree… puts them, with a number added when it's taken.
 */
export function newWorktreePath(
  mainPath: string,
  name: string,
  taken: (folder: string) => boolean,
): string {
  const parent = path.join(path.dirname(mainPath), `${path.basename(mainPath)}.worktrees`);
  // Slashes in a branch name would make subfolders, and Windows doesn't allow some characters
  // that Git does.
  const base = name.replace(/[\\/:*?"<>|]/g, '-');
  let folder = path.join(parent, base);
  for (let n = 2; taken(folder); n++) folder = path.join(parent, `${base}-${n}`);
  return folder;
}

/**
 * Moves the uncommitted changes, with untracked files, from one worktree to another at the same
 * commit: stashes them in the first, applies the stash in the second with what was staged, then
 * drops the stash. If a step fails, the changes stay in the stash, which the error names.
 * Returns false when there was nothing to move.
 */
export async function moveChanges(
  git: GitRunner,
  from: string,
  to: string,
  label: string,
): Promise<boolean> {
  if ((await worktreeFiles(git, from)).length === 0) return false;
  const tag = randomBytes(4).toString('hex');
  const message = `Lineage: changes moved to ${label} (${tag})`;
  await git.run(['stash', 'push', '--include-untracked', '-m', message], { cwd: from });
  // Worktrees share one list of stashes, and another stash could come on top: find this one by
  // its message.
  const list = await git.run(['stash', 'list', '--format=%H%x00%s'], { cwd: from });
  const sha = list
    .split('\n')
    .map((line) => line.split('\0'))
    .find(([, subject]) => subject?.endsWith(`(${tag})`))?.[0];
  if (!sha) throw new Error(`Couldn’t find the stash “${message}” after making it.`);
  try {
    await git.run(['stash', 'apply', '--index', sha], { cwd: to });
  } catch (error) {
    throw new Error(
      `Couldn’t apply the changes in ${to}, so they’re still in the stash “${message}”: ${gitErrorText(error)}`,
      { cause: error },
    );
  }
  // Drop it by its place in the list, looked up again: the list may have changed meanwhile.
  const shas = (await git.run(['stash', 'list', '--format=%H'], { cwd: from })).split('\n');
  const index = shas.indexOf(sha);
  if (index >= 0) await git.run(['stash', 'drop', '-q', `stash@{${index}}`], { cwd: from });
  return true;
}

/** A path to compare folders by: macOS and Windows ignore case in file names. */
export function pathKey(folder: string): string {
  const resolved = path.resolve(folder);
  return process.platform === 'darwin' || process.platform === 'win32'
    ? resolved.toLowerCase()
    : resolved;
}

export function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b);
}

/** True when `file` is in `folder`, or is the folder. */
export function isInside(file: string, folder: string): boolean {
  const relative = path.relative(pathKey(folder), pathKey(file));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
