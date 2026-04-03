// What the Worktrees view and Switch Worktree… show for each worktree: Git's list, with each
// worktree's branch, uncommitted changes, an operation in progress, and the windows that have it
// open. No VS Code imports, so it can be tested.
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { type Branch, listBranches } from '../git/branches';
import type { GitRunner } from '../git/runner';
import {
  listWorktrees,
  type Operation,
  operationInProgress,
  samePath,
  type Worktree,
  worktreeFiles,
  worktreeGitDir,
} from '../git/worktrees';
import { type WindowRecord, windowsWith } from './window-records';

export interface WorktreeInfo {
  worktree: Worktree;
  /** The folder's name. */
  name: string;
  /** The worktree's own Git folder; missing when its folder is. */
  gitDir?: string;
  /** Git lists the worktree, but its folder isn't there. */
  missing: boolean;
  /** The branch checked out, with its upstream branch and last commit. */
  branch?: Branch;
  /** Files with uncommitted changes; missing when Git couldn't tell. */
  changes?: number;
  operation?: Operation;
  /** Open in this window. */
  here: boolean;
  /** The other windows that have it open. */
  elsewhere: { name: string; unsaved: number }[];
}

export interface WorktreeSources {
  git: GitRunner;
  /** A folder of the repository, to run Git in. */
  root: string;
  /** The worktrees open in this window, with their changes as VS Code's Git extension counts. */
  here: readonly { path: string; changes: number }[];
  /** The other windows' records. */
  windows: readonly WindowRecord[];
  /** Changes counted before, to use instead of running `git status` again. */
  counted?: (folder: string) => number | undefined;
}

/** How many `git status` run at once, for the worktrees no window has open. */
const STATUS_LIMIT = 4;

const OPERATION_WORDS: Record<Operation, string> = {
  merge: 'merging',
  rebase: 'rebasing',
  'cherry-pick': 'cherry-picking',
  revert: 'reverting',
  bisect: 'bisecting',
};

/**
 * The repository's worktrees, without a bare repository's own folder. A worktree open in a window
 * takes its changes from that window: this one's Git extension or another window's record. The
 * others run `git status`, unless `counted` has their count.
 */
export async function loadWorktrees(sources: WorktreeSources): Promise<WorktreeInfo[]> {
  const { git, root } = sources;
  const [worktrees, branches] = await Promise.all([
    listWorktrees(git, root),
    listBranches(git, root).catch((): Branch[] => []),
  ]);
  const branchByName = new Map(branches.map((branch) => [branch.name, branch]));
  const infos = await Promise.all(
    worktrees
      .filter((worktree) => !worktree.bare)
      .map(async (worktree): Promise<WorktreeInfo> => {
        const missing = worktree.prunable !== undefined || !existsSync(worktree.path);
        const gitDir = missing ? undefined : await worktreeGitDir(worktree.path);
        const operation = gitDir ? await operationInProgress(gitDir) : undefined;
        const here = sources.here.find((open) => samePath(open.path, worktree.path));
        const elsewhere = windowsWith(sources.windows, worktree.path);
        const branch = worktree.branch ? branchByName.get(worktree.branch) : undefined;
        const info: WorktreeInfo = {
          worktree,
          name: path.basename(worktree.path),
          missing,
          here: !!here,
          elsewhere: elsewhere.map(({ record, worktree: open }) => ({
            name: record.name,
            unsaved: open.unsaved,
          })),
        };
        if (gitDir) info.gitDir = gitDir;
        if (branch) info.branch = branch;
        if (operation) info.operation = operation;
        const changes = here ? here.changes : elsewhere[0]?.worktree.changes;
        if (changes !== undefined) info.changes = changes;
        return info;
      }),
  );
  const uncounted = infos.filter((info) => info.changes === undefined && !info.missing);
  await eachLimited(uncounted, STATUS_LIMIT, async (info) => {
    const counted = sources.counted?.(info.worktree.path);
    if (counted !== undefined) {
      info.changes = counted;
      return;
    }
    const files = await worktreeFiles(git, info.worktree.path).catch(() => undefined);
    if (files) info.changes = files.length;
  });
  return infos;
}

async function eachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/**
 * The worktrees open in this window first, then the main worktree, then the others by their
 * branch's last commit, newest first.
 */
export function sortWorktrees(
  infos: readonly WorktreeInfo[],
  time: (branch: Branch) => number,
): WorktreeInfo[] {
  const rank = (info: WorktreeInfo) => (info.here ? 0 : info.worktree.main ? 1 : 2);
  const timeOf = (info: WorktreeInfo) => (info.branch ? time(info.branch) : 0);
  return [...infos].sort(
    (a, b) => rank(a) - rank(b) || timeOf(b) - timeOf(a) || a.name.localeCompare(b.name),
  );
}

/** "feature/search · 3 changed · ↑1 · merging · open in another window" */
export function worktreeDescription(info: WorktreeInfo): string {
  const { worktree, branch } = info;
  const locked = worktree.locked !== undefined && 'locked';
  if (info.missing) return ['folder is missing', locked].filter(Boolean).join(' · ');
  return [
    headText(worktree),
    info.changes ? `${info.changes} changed` : undefined,
    branch && trackingCounts(branch),
    info.operation && OPERATION_WORDS[info.operation],
    locked,
    whereText(info),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The branch checked out, or the commit when HEAD is detached. */
export function headText(worktree: Worktree): string {
  if (worktree.branch) return worktree.branch;
  return worktree.sha ? `detached at ${worktree.sha.slice(0, 7)}` : 'no commits yet';
}

/** "↑2 ↓1": commits to push and to pull. */
function trackingCounts(branch: Branch): string {
  if (!branch.upstream || branch.upstreamGone) return '';
  return [branch.ahead > 0 && `↑${branch.ahead}`, branch.behind > 0 && `↓${branch.behind}`]
    .filter(Boolean)
    .join(' ');
}

export function whereText(info: WorktreeInfo): string | undefined {
  if (info.here) return 'this window';
  const count = info.elsewhere.length;
  if (count === 0) return undefined;
  return count === 1 ? 'open in another window' : `open in ${count} other windows`;
}

/** "A merge is in progress." */
export function operationText(operation: Operation): string {
  return `A ${operation} is in progress.`;
}

/** The unsaved files in the other windows that have the worktree open. */
export function unsavedElsewhere(info: WorktreeInfo): number {
  return info.elsewhere.reduce((sum, window) => sum + window.unsaved, 0);
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
