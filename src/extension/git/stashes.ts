// The repository's stashes, the files each one changed, and the stash commands. No VS Code
// imports, so it can be tested on its own.
import { lstat, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type ChangedFile, type Commit, changedFiles } from './commits';
import { type GitRunner, gitErrorText } from './runner';

/** A stash, as `git stash list` lists it. */
export interface Stash extends Commit {
  /** Where it was in the list when it was read: 0 for the newest. */
  index: number;
  /** The branch it was made on, when Git recorded one. */
  branch?: string;
  /** True when it was made on a detached HEAD. */
  detached?: boolean;
  /**
   * What `git stash push -m` was given, or Git's own message for a stash without one, such as
   * "WIP on main: b84f157 Add docstrings".
   */
  message: string;
  /** The commit it was made on (its first parent). */
  base: string;
  /** The commit that holds its untracked files (its third parent), when it has some. */
  untracked?: string;
}

/** A file a stash changed. Untracked files are in it when it was made with them. */
export interface StashFile extends ChangedFile {
  untracked?: boolean;
}

/** What `git stash push` puts away. */
export type StashScope = 'tracked' | 'untracked' | 'staged';

/**
 * Thrown when Git did only part of a stash command. The message says what Git did and what it
 * didn't, so it's shown as it is.
 */
export class PartlyDoneError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PartlyDoneError';
  }
}

// The fields of each stash, with NULs between them and after each stash (`-z`). A message can
// hold any other character.
const STASH_FIELDS = ['%H', '%P', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%s', '%gs'];

/** The stashes, newest first. */
export async function listStashes(git: GitRunner, root: string): Promise<Stash[]> {
  const output = await git.run(['stash', 'list', '-z', `--format=${STASH_FIELDS.join('%x00')}`], {
    cwd: root,
  });
  return parseStashList(output);
}

export function parseStashList(output: string): Stash[] {
  const fields = output.split('\0');
  const stashes: Stash[] = [];
  for (let at = 0; at + STASH_FIELDS.length <= fields.length; at += STASH_FIELDS.length) {
    const [
      sha = '',
      parents = '',
      author = '',
      authorEmail = '',
      authorTime = '0',
      committer = '',
      committerEmail = '',
      committerTime = '0',
      commitSubject = '',
      subject = '',
    ] = fields.slice(at, at + STASH_FIELDS.length);
    const parentList = parents.split(' ').filter(Boolean);
    const [base, , untracked] = parentList;
    if (!sha || !base) continue;
    stashes.push({
      sha,
      parents: parentList,
      author,
      authorEmail,
      authorTime: Number(authorTime) * 1000,
      committer,
      committerEmail,
      committerTime: Number(committerTime) * 1000,
      summary: subject,
      index: at / STASH_FIELDS.length,
      ...parseStashSubject(subject, commitSubject),
      base,
      ...(untracked && { untracked }),
    });
  }
  return stashes;
}

/** "On main: " or "WIP on main: ". Branch names have no spaces and no ":". */
const STASH_SUBJECT = /^(?:WIP on|On) ([^\s:]+|\(no branch\)): /;

/**
 * The branch and message of a stash. `subject` is its line in the stash list: "On main: Fix" for
 * a stash made with a message, or "WIP on main: b84f157 Add docstrings" for one without, which is
 * its message as a whole. `commitSubject` is the stash commit's own subject, which Git always
 * writes this way, so it gives the branch also when the list shows other text: `git rebase
 * --autostash` lists just "autostash", and `git stash store -m` takes any message.
 */
export function parseStashSubject(
  subject: string,
  commitSubject = '',
): { branch?: string; detached?: boolean; message: string } {
  const madeOn = (STASH_SUBJECT.exec(commitSubject) ?? STASH_SUBJECT.exec(subject))?.[1];
  if (madeOn === undefined) return { message: subject };
  const prefix = `On ${madeOn}: `;
  const message = subject.startsWith(prefix) ? subject.slice(prefix.length) : subject;
  return madeOn === '(no branch)' ? { detached: true, message } : { branch: madeOn, message };
}

/** The files the stash changed, compared with the commit it was made on, then its untracked files. */
export async function stashFiles(git: GitRunner, root: string, stash: Stash): Promise<StashFile[]> {
  const [tracked, untracked] = await Promise.all([
    changedFiles(git, root, stash.base, stash.sha),
    stash.untracked ? changedFiles(git, root, undefined, stash.untracked) : [],
  ]);
  return [...tracked, ...untracked.map((file) => ({ ...file, untracked: true }))];
}

/**
 * "refs/stash@{n}" for the stash with this SHA, where it is in the list now: the list changes
 * when stashes are made or dropped. The full name still works when a branch or tag is named
 * "stash". Throws when the stash is gone.
 */
export async function stashRef(git: GitRunner, root: string, sha: string): Promise<string> {
  const index = (await stashShas(git, root)).indexOf(sha);
  if (index < 0) throw new Error('That stash isn’t in the list any more.');
  return `refs/stash@{${index}}`;
}

/** The SHAs of the stashes, newest first: a quick way to tell whether the list changed. */
export async function stashShas(git: GitRunner, root: string): Promise<string[]> {
  const output = await git.run(['stash', 'list', '--format=%H'], { cwd: root });
  return output.split('\n').filter(Boolean);
}

/** The paths a Git command prints, one after another with NULs between them (`-z`). */
async function paths(git: GitRunner, root: string, args: string[]): Promise<string[]> {
  const output = await git.run(args, { cwd: root, env: { GIT_LITERAL_PATHSPECS: '1' } });
  return output.split('\0').filter(Boolean);
}

/** The ones of these paths that are in the working tree. */
async function present(root: string, files: readonly string[]): Promise<Set<string>> {
  const found = await Promise.all(
    files.map((path) =>
      lstat(join(root, path)).then(
        () => path,
        () => undefined,
      ),
    ),
  );
  return new Set(found.filter((path): path is string => path !== undefined));
}

/** A path Git would write, and what's in the working tree in its place. */
interface Obstacle {
  path: string;
  /** The path itself, or a folder on its way that's a file, so Git can't make the folder. */
  obstacle: string;
}

/** What's in the working tree where Git would write these paths. */
async function obstacles(root: string, files: readonly string[]): Promise<Obstacle[]> {
  const kinds = new Map<string, Promise<'folder' | 'file' | undefined>>();
  const kind = (path: string) => {
    let known = kinds.get(path);
    if (!known) {
      known = stat(join(root, path)).then(
        (info) => (info.isDirectory() ? 'folder' : 'file'),
        () => undefined,
      );
      kinds.set(path, known);
    }
    return known;
  };
  const found = await Promise.all(
    files.map(async (path): Promise<Obstacle | undefined> => {
      const exists = await lstat(join(root, path)).then(
        () => true,
        () => false,
      );
      if (exists) return { path, obstacle: path };
      const parts = path.split('/');
      for (let end = 1; end < parts.length; end++) {
        const folder = parts.slice(0, end).join('/');
        const folderKind = await kind(folder);
        if (folderKind === undefined) return undefined;
        if (folderKind === 'file') return { path, obstacle: folder };
      }
      return undefined;
    }),
  );
  return found.filter((item): item is Obstacle => item !== undefined);
}

/**
 * Which of these paths Git tracks. When Git ignores case, as it does on a file system that
 * ignores case, a tracked foo.txt counts for Foo.txt.
 */
async function trackedPaths(
  git: GitRunner,
  root: string,
  files: readonly string[],
): Promise<(path: string) => boolean> {
  if (files.length === 0) return () => false;
  const ignoreCase = await git.run(['config', '--bool', 'core.ignorecase'], { cwd: root }).then(
    (output) => output.trim() === 'true',
    () => false,
  );
  const magic = ignoreCase ? ':(literal,icase)' : ':(literal)';
  const key = (path: string) => (ignoreCase ? path.toLowerCase() : path);
  const tracked = new Set<string>();
  for (const batch of commandLines(files)) {
    const output = await git.run(['ls-files', '-z', '--', ...batch.map((path) => magic + path)], {
      cwd: root,
    });
    for (const path of output.split('\0')) if (path) tracked.add(key(path));
  }
  return (path) => tracked.has(key(path));
}

/** The paths in groups that fit on a command line: Windows allows 32,767 characters. */
function commandLines(files: readonly string[], limit = 16_000): string[][] {
  const groups: string[][] = [];
  let group: string[] = [];
  let length = 0;
  for (const path of files) {
    if (group.length > 0 && length + path.length > limit) {
      groups.push(group);
      group = [];
      length = 0;
    }
    group.push(path);
    length += path.length + 20;
  }
  if (group.length > 0) groups.push(group);
  return groups;
}

/** "a.txt", "a.txt and b.txt", "a.txt, b.txt, and c.txt", or "a.txt, b.txt, and 3 more". */
export function pathList(files: readonly string[]): string {
  if (files.length <= 2) return files.join(' and ');
  if (files.length === 3) return `${files[0]}, ${files[1]}, and ${files[2]}`;
  return `${files[0]}, ${files[1]}, and ${files.length - 2} more`;
}

/** "file a.txt is" or "files a.txt and b.txt are", for messages about the paths. */
function filesAre(files: readonly string[]): string {
  return files.length === 1 ? `file ${files[0]} is` : `files ${pathList(files)} are`;
}

/** "it" or "them". */
function them(files: readonly unknown[]): string {
  return files.length === 1 ? 'it' : 'them';
}

/** Paths with conflicts that aren't resolved yet. */
async function unmergedPaths(git: GitRunner, root: string): Promise<string[]> {
  return paths(git, root, ['diff', '--name-only', '--diff-filter=U', '-z']);
}

/** The untracked files a stash holds. */
async function untrackedFiles(git: GitRunner, root: string, stash: Stash): Promise<string[]> {
  return stash.untracked
    ? paths(git, root, ['ls-tree', '-r', '-z', '--name-only', stash.untracked])
    : [];
}

/**
 * Why Git would apply only part of the stash, checked before it runs. Git puts a stash's
 * untracked files back apart from its other changes: also after refusing the others because of
 * local changes, and not at all when something is in their way. `git stash branch` leaves its new
 * branch behind when the stash doesn't apply there. Git's own checks have more cases, such as a
 * file renamed since the stash with local edits; then it can still put back the untracked files.
 */
async function applyProblem(
  git: GitRunner,
  root: string,
  stash: Stash,
  untracked: readonly string[],
  forBranch: boolean,
): Promise<string | undefined> {
  let inTheWay = await obstacles(root, untracked);
  if (forBranch && inTheWay.length > 0) {
    // `git stash branch` first checks out the commit the stash was made on, which takes away
    // the files committed since, such as a file the stash holds as untracked.
    const removed = new Set(
      await paths(git, root, [
        'diff',
        '--name-only',
        '--no-renames',
        '-z',
        '--diff-filter=D',
        'HEAD',
        stash.base,
      ]),
    );
    inTheWay = inTheWay.filter(({ obstacle }) => !removed.has(obstacle));
  }
  if (inTheWay.length > 0) {
    if (inTheWay.every(({ path, obstacle }) => path === obstacle)) {
      const files = inTheWay.map(({ path }) => path);
      return `The stash’s untracked ${filesAre(files)} already in the working tree. Move or delete ${them(files)} first.`;
    }
    const files = [...new Set(inTheWay.map(({ obstacle }) => obstacle))];
    return `The ${filesAre(files)} in the way of the stash’s untracked files. Move or delete ${them(files)} first.`;
  }
  // Without untracked files, Git applies all of the stash or nothing.
  if (!forBranch && untracked.length === 0) return undefined;

  const diff = ['diff', '--name-only', '--no-renames', '-z'];
  const [changed, unstaged] = await Promise.all([
    paths(git, root, [...diff, stash.base, stash.sha]),
    // Git writes over a deleted file, and doesn't look at a submodule's checkout.
    paths(git, root, [...diff, '--diff-filter=d', '--ignore-submodules']),
  ]);
  const local = new Set(unstaged);
  const edited = changed.filter((path) => local.has(path));
  if (edited.length > 0) {
    return `Your changes to ${pathList(edited)} would be overwritten. Commit or stash them first.`;
  }

  // An untracked file where the stash writes a file that Git doesn't track now stops Git.
  const [written, notTracked] = await Promise.all([
    paths(git, root, [...diff, '--diff-filter=d', stash.base, stash.sha]),
    paths(git, root, [
      'diff-index',
      '--cached',
      '--name-only',
      '--no-renames',
      '-z',
      '--diff-filter=D',
      stash.sha,
    ]),
  ]);
  const notInIndex = new Set(notTracked);
  const found = await obstacles(
    root,
    written.filter((path) => notInIndex.has(path)),
  );
  const tracked = await trackedPaths(
    git,
    root,
    found.map(({ obstacle }) => obstacle),
  );
  const blocking = [
    ...new Set(found.map(({ obstacle }) => obstacle).filter((path) => !tracked(path))),
  ];
  if (blocking.length > 0) {
    return `The untracked ${filesAre(blocking)} in the way of the stash’s changes. Move or delete ${them(blocking)} first.`;
  }

  const stashIndex = stash.parents[1];
  if (forBranch && stashIndex) {
    // `git stash branch` puts the stash's staged changes back in the index too, which fails when
    // other changes are staged.
    const [stashStaged, staged] = await Promise.all([
      paths(git, root, ['diff', '--name-only', '-z', stash.base, stashIndex]),
      paths(git, root, ['diff', '--cached', '--name-only', '-z']),
    ]);
    if (stashStaged.length > 0 && staged.length > 0) {
      return 'The stash has staged changes, and Git puts them back in the index. Commit or unstage your staged changes first.';
    }
  }
  return undefined;
}

/** What applying a stash did. */
export interface ApplyResult {
  /** Files left with conflicts. Git keeps the stash then. */
  conflicts: string[];
  /**
   * The stash's untracked files that Git didn't put back. Git 2.34 leaves them out when the other
   * changes have conflicts; the stash still holds them.
   */
  untrackedLeft: string[];
}

/**
 * Applies the stash to the working tree; `pop` also drops it when it applied without conflicts.
 * Throws without changing anything when something is in the way, and throws Git's message when
 * it couldn't apply for another reason.
 */
export async function applyStash(
  git: GitRunner,
  root: string,
  stash: Stash,
  pop: boolean,
): Promise<ApplyResult> {
  await stashRef(git, root, stash.sha);
  const untracked = await untrackedFiles(git, root, stash);
  const problem = await applyProblem(git, root, stash, untracked, false);
  if (problem) throw new Error(problem);
  const result = await apply(git, root, stash, untracked, []);
  if (pop && result.conflicts.length === 0) await drop(git, root, stash, 'Applied the stash');
  return result;
}

/**
 * `git stash apply` with the stash's SHA, so that a stash made or dropped meanwhile can't change
 * which stash it applies.
 */
async function apply(
  git: GitRunner,
  root: string,
  stash: Stash,
  untracked: readonly string[],
  options: string[],
): Promise<ApplyResult> {
  const before = new Set(await unmergedPaths(git, root));
  try {
    await git.run(['stash', 'apply', ...options, stash.sha], { cwd: root });
    return { conflicts: [], untrackedLeft: [] };
  } catch (error) {
    const conflicts = (await unmergedPaths(git, root)).filter((path) => !before.has(path));
    const back = await present(root, untracked);
    if (conflicts.length > 0) {
      return { conflicts, untrackedLeft: untracked.filter((path) => !back.has(path)) };
    }
    if (back.size === 0) throw error;
    throw new Error(
      `Git put back the stash’s untracked ${back.size === 1 ? 'file' : 'files'} ${pathList([...back])}, then stopped: ${gitErrorText(error)}`,
      { cause: error },
    );
  }
}

/** Drops the stash after `done`, which a failure message starts with. */
async function drop(git: GitRunner, root: string, stash: Stash, done: string): Promise<void> {
  try {
    await dropStash(git, root, stash.sha);
  } catch (error) {
    throw new PartlyDoneError(`${done}, but couldn’t drop it: ${gitErrorText(error)}`, {
      cause: error,
    });
  }
}

export async function dropStash(git: GitRunner, root: string, sha: string): Promise<void> {
  await git.run(['stash', 'drop', await stashRef(git, root, sha)], { cwd: root });
}

/**
 * Does what `git stash branch` does: makes a branch at the commit the stash was made on, switches
 * to it, applies the stash there with its staged changes, and drops it. The steps run one at a
 * time to tell which one failed. Throws without changing anything when something is in the way;
 * after Git made the branch, a failure throws a {@link PartlyDoneError}.
 */
export async function branchFromStash(
  git: GitRunner,
  root: string,
  stash: Stash,
  name: string,
): Promise<ApplyResult> {
  await stashRef(git, root, stash.sha);
  const untracked = await untrackedFiles(git, root, stash);
  const problem = await applyProblem(git, root, stash, untracked, true);
  if (problem) throw new Error(problem);
  const before = await currentBranch(git, root);
  try {
    await git.run(['checkout', '-b', name, stash.base], { cwd: root });
  } catch (error) {
    // Git can fail after it switched, such as when a post-checkout hook fails.
    if (before === name || (await currentBranch(git, root)) !== name) throw error;
    throw new PartlyDoneError(
      `Made the branch ${name} and switched to it, but Git reported an error, so the stash wasn’t applied: ${gitErrorText(error)}`,
      { cause: error },
    );
  }
  let result: ApplyResult;
  try {
    result = await apply(git, root, stash, untracked, ['--index']);
  } catch (error) {
    throw new PartlyDoneError(
      `Made the branch ${name} and switched to it, but couldn’t apply the stash there, so the stash is kept: ${gitErrorText(error)}`,
      { cause: error },
    );
  }
  if (result.conflicts.length === 0) {
    await drop(git, root, stash, `Made the branch ${name} and applied the stash there`);
  }
  return result;
}

async function currentBranch(git: GitRunner, root: string): Promise<string> {
  return git.run(['branch', '--show-current'], { cwd: root }).then(
    (output) => output.trim(),
    () => '',
  );
}

/** Whether a branch with this name exists. */
export async function branchExists(git: GitRunner, root: string, name: string): Promise<boolean> {
  return git.run(['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { cwd: root }).then(
    () => true,
    () => false,
  );
}

/** What `git stash push` did. */
export interface PushResult {
  /** False when there was nothing to stash. */
  stashed: boolean;
  /**
   * Git's message when it made the stash but couldn't take all the changes out of the working
   * tree. `--staged` can't when unstaged edits touch the staged lines, and a failure to delete
   * one untracked file stops Git after it deleted others.
   */
  changesLeft?: string;
}

/**
 * Puts the changes away in a new stash: changes to tracked files, also untracked files, or only
 * the staged changes (Git 2.35 or later). Whether Git made a stash is read from the list before
 * and after, which works whatever language Git writes its messages in.
 */
export async function pushStash(
  git: GitRunner,
  root: string,
  message: string,
  scope: StashScope,
): Promise<PushResult> {
  // With nothing staged, `git stash push --staged` fails instead of saying there's nothing to do.
  if (scope === 'staged') {
    const staged = await paths(git, root, ['diff', '--cached', '--name-only', '-z']);
    if (staged.length === 0) return { stashed: false };
  }
  const before = (await stashShas(git, root)).join(' ');
  const args = [
    'stash',
    'push',
    ...(scope === 'untracked' ? ['--include-untracked'] : scope === 'staged' ? ['--staged'] : []),
    ...(message ? ['-m', message] : []),
  ];
  try {
    await git.run(args, { cwd: root });
  } catch (error) {
    const after = await stashShas(git, root).then(
      (shas) => shas.join(' '),
      () => before,
    );
    if (after === before) throw error;
    return { stashed: true, changesLeft: gitErrorText(error) };
  }
  const after = (await stashShas(git, root)).join(' ');
  return { stashed: after !== before };
}
