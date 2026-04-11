// What the Commits view shows for a worktree: its branch's status and commits, or only the commits
// that the base branch doesn't have, with the files that differ and the base branch's new commits.
// No VS Code imports, so it can be tested.
import * as path from 'node:path';
import { joinFacts, operationHeading, operationStep } from '../../protocol/text';
import {
  type BaseBranch,
  changesSinceBase,
  findBaseBranch,
  type SinceBase,
} from '../git/base-branch';
import {
  type BranchStatus,
  branchStatus,
  type ChangedFile,
  type Commit,
  listCommits,
  revList,
} from '../git/commits';
import { tagsByCommit } from '../git/log';
import type { GitRunner } from '../git/runner';
import { readConflictedFiles, readOperation } from '../merge/conflict-state';

/** The commits listed: the branch's own, which the base branch doesn't have, or all of them. */
export type CommitsMode = 'own' | 'all';

/**
 * Where a commit is listed: with the branch's own, or in a group of commits that the branch
 * doesn't have yet. It can be in both groups, when the upstream branch has the base's commits.
 */
export type CommitsList = 'branch' | 'incoming' | 'newOnBase';

/** `root` is the active repository's folder; `folder`, the shown worktree's. */
export type CommitsNode =
  | { kind: 'status'; root: string; status: BranchStatus; worktree?: string; since?: BaseCounts }
  /** A merge, rebase, cherry-pick, or revert in progress. */
  | { kind: 'operation'; folder: string; title: string; step?: string; conflicts: number }
  /** The files that differ from the base branch, also the uncommitted ones. */
  | { kind: 'changes'; folder: string; base: string; since: SinceBase }
  | { kind: 'changedFile'; folder: string; base: string; since: SinceBase; index: number }
  | { kind: 'incoming'; root: string; folder: string; count: number }
  /** The base branch's commits that the branch doesn't have. */
  | { kind: 'newOnBase'; root: string; folder: string; base: BaseBranch; count: number }
  | {
      kind: 'commit';
      root: string;
      commit: Commit;
      unpushed: boolean;
      list: CommitsList;
      tags: string[];
    }
  | {
      kind: 'file';
      root: string;
      commit: Commit;
      list: CommitsList;
      index: number;
      file: ChangedFile;
      /** All files of the commit, so the diff viewer can step through them. */
      files: ChangedFile[];
    }
  | { kind: 'more' };

/** How many commits the branch and the base branch have that the other doesn't. */
export interface BaseCounts {
  base: string;
  ahead: number;
  behind: number;
}

export interface CommitsRequest {
  /** The active repository's folder. */
  root: string;
  /** The folder of the worktree to show, which can be `root`. */
  folder: string;
  /** The worktree isn't this window's own, so its branch isn't the window's current branch. */
  otherWorktree: boolean;
  mode: CommitsMode;
  /** The base branch the settings name; empty for the repository's default branch. */
  baseBranch: string;
  /** Commits to list before "Load more commits…". */
  limit: number;
  /** Show a merge, rebase, cherry-pick, or revert in progress. */
  operations: boolean;
}

export interface CommitsContents {
  nodes: CommitsNode[];
  description: string;
  message?: string;
  /** Missing when there's nothing to compare with, such as on the base branch itself. */
  mode?: CommitsMode;
}

export async function readCommitsContents(
  git: GitRunner,
  request: CommitsRequest,
): Promise<CommitsContents> {
  const { root, folder, otherWorktree, baseBranch, limit } = request;
  const name = path.basename(folder);
  const [status, found] = await Promise.all([
    branchStatus(git, folder),
    findBaseBranch(git, folder, baseBranch),
  ]);
  if (!status.head) {
    const message = `This ${otherWorktree ? 'worktree' : 'repository'} has no commits yet.`;
    return { nodes: [], description: name, message };
  }
  // On the base branch, every commit is its own: there's nothing to compare.
  const base = found && found.branch !== status.branch ? found : undefined;
  const mode = base && request.mode;
  const own = mode === 'own' ? base : undefined;

  const [since, commits, unpushed, tags, operation] = await Promise.all([
    own && changesSinceBase(git, folder, own),
    listCommits(git, folder, { revision: own ? `${own.ref}..HEAD` : 'HEAD', limit: limit + 1 }),
    status.upstream && status.ahead > 0
      ? revList(git, folder, '@{upstream}..HEAD').then((shas) => new Set(shas))
      : new Set<string>(),
    tagsByCommit(git, root),
    request.operations ? readOperation(git, folder) : undefined,
  ]);
  const nodes: CommitsNode[] = [];
  if (operation) {
    const conflicts = (await readConflictedFiles(git, folder)).length;
    nodes.push({
      kind: 'operation',
      folder,
      title: operationHeading(operation),
      step: operationStep(operation),
      conflicts,
    });
  }
  nodes.push({
    kind: 'status',
    root,
    status,
    ...(otherWorktree && { worktree: name }),
    ...(own && since && { since: { base: own.name, ahead: since.ahead, behind: since.behind } }),
  });
  if (own && since && since.files.length > 0) {
    nodes.push({ kind: 'changes', folder, base: own.name, since });
  }
  if (own && since && since.behind > 0) {
    nodes.push({ kind: 'newOnBase', root, folder, base: own, count: since.behind });
  }
  if (status.behind > 0) nodes.push({ kind: 'incoming', root, folder, count: status.behind });
  for (const commit of commits.slice(0, limit)) {
    nodes.push({
      kind: 'commit',
      root,
      commit,
      unpushed: unpushed.has(commit.sha),
      list: 'branch',
      tags: tags.get(commit.sha) ?? [],
    });
  }
  if (commits.length > limit) nodes.push({ kind: 'more' });
  const nothing = since && since.ahead === 0 && since.files.length === 0;
  return {
    nodes,
    description: joinFacts(name, own && `since ${own.name}`),
    ...(own && nothing && { message: `No commits or changes that ${own.name} doesn’t have.` }),
    ...(!found && baseBranch && { message: `Couldn’t find the base branch ${baseBranch}.` }),
    ...(mode && { mode }),
  };
}
