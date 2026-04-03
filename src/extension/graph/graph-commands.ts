// Commands of the commit graph's right-click menus: on a commit (switch to it, new branch or
// tag, cherry-pick, revert, reset, compare) and on a branch or tag (switch, merge, rebase,
// compare, delete). Operations that stop on conflicts offer the conflicts page.
import * as vscode from 'vscode';
import { refLabel, shortSha } from '../../protocol/text';
import { gitErrorText } from '../git/runner';
import { showError } from '../log';
import { readConflictedFiles } from '../merge/conflict-state';
import { showConflicts } from '../merge/merge-tool';
import { showComparison } from '../revisions/compare-refs';
import type { RevisionDeps } from '../revisions/context';
import { WORKING_TREE } from '../revisions/pick';
import { detachedSentence } from '../text/refs';

/** What a right-click in the graph is on, from the row's or label's data-vscode-context. */
export interface GraphMenuContext {
  root?: string;
  sha?: string;
  ref?: string;
  refKind?: 'branch' | 'remote' | 'tag';
  current?: boolean;
}

function contextOf(arg: unknown): GraphMenuContext {
  return arg && typeof arg === 'object' ? (arg as GraphMenuContext) : {};
}

/**
 * Runs a Git command that changes the repository. When it stops on conflicts, offers the
 * conflicts page; other failures show Git's message.
 */
async function runChanging(
  deps: RevisionDeps,
  root: string,
  args: string[],
  what: string,
): Promise<boolean> {
  try {
    await deps.git.run(args, { cwd: root, env: { GIT_EDITOR: 'true' } });
    return true;
  } catch (error) {
    const conflicts = await readConflictedFiles(deps.git, root).catch(() => []);
    if (conflicts.length > 0) {
      const choice = await vscode.window.showWarningMessage(
        `The ${what} stopped with conflicts in ${conflicts.length === 1 ? conflicts[0]?.path : `${conflicts.length} files`}.`,
        'Show Conflicts',
      );
      if (choice) await showConflicts(deps, root);
    } else {
      showError(`Couldn’t ${what}: ${gitErrorText(error)}`, error);
    }
    return false;
  }
}

async function isMerge(deps: RevisionDeps, root: string, sha: string): Promise<boolean> {
  const output = await deps.git.run(['rev-list', '--parents', '-n', '1', sha], { cwd: root });
  return output.trim().split(' ').length > 2;
}

async function currentBranch(deps: RevisionDeps, root: string): Promise<string | undefined> {
  const name = await deps.git
    .run(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root })
    .catch(() => '');
  return name.trim() || undefined;
}

export function validBranchName(deps: RevisionDeps, root: string) {
  return async (name: string): Promise<string | undefined> => {
    if (!name.trim()) return 'Enter a name.';
    try {
      await deps.git.run(['check-ref-format', '--branch', name.trim()], { cwd: root });
      return undefined;
    } catch {
      return `“${name}” isn’t a valid branch name.`;
    }
  };
}

export async function switchToCommit(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (root && sha) await switchDetached(deps, root, sha, `the commit ${shortSha(sha)}`);
}

/** Asks, then checks out a commit or a tag without a branch: a detached HEAD. */
async function switchDetached(
  deps: RevisionDeps,
  root: string,
  target: string,
  name: string,
): Promise<void> {
  const choice = await vscode.window.showWarningMessage(
    `Switch to ${name}?`,
    {
      modal: true,
      detail:
        'HEAD will point at the commit instead of a branch (a “detached HEAD”). Commits made there belong to no branch until you create one.',
    },
    'Switch',
  );
  if (choice) await runChanging(deps, root, ['switch', '--detach', target], `switch to ${name}`);
}

export async function createBranchAt(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha, ref } = contextOf(arg);
  const target = sha ?? ref;
  if (!root || !target) return;
  const name = await vscode.window.showInputBox({
    title: `New Branch at ${sha ? shortSha(sha) : ref}`,
    prompt: 'The new branch is checked out.',
    validateInput: validBranchName(deps, root),
  });
  if (!name) return;
  await runChanging(
    deps,
    root,
    ['switch', '-c', name.trim(), target],
    `create the branch ${name.trim()}`,
  );
}

export async function createTagAt(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (!root || !sha) return;
  const name = await vscode.window.showInputBox({
    title: `New Tag at ${shortSha(sha)}`,
    validateInput: async (value) => {
      if (!value.trim()) return 'Enter a name.';
      try {
        await deps.git.run(['check-ref-format', `refs/tags/${value.trim()}`], { cwd: root });
        return undefined;
      } catch {
        return `“${value}” isn’t a valid tag name.`;
      }
    },
  });
  if (!name) return;
  await runChanging(deps, root, ['tag', name.trim(), sha], `create the tag ${name.trim()}`);
}

export async function cherryPickCommit(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (!root || !sha) return;
  const mainline = (await isMerge(deps, root, sha)) ? ['-m', '1'] : [];
  await runChanging(deps, root, ['cherry-pick', ...mainline, sha], `cherry-pick ${shortSha(sha)}`);
}

export async function revertCommit(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (!root || !sha) return;
  const mainline = (await isMerge(deps, root, sha)) ? ['-m', '1'] : [];
  await runChanging(
    deps,
    root,
    ['revert', '--no-edit', ...mainline, sha],
    `revert ${shortSha(sha)}`,
  );
}

export async function resetToCommit(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (!root || !sha) return;
  const branch = (await currentBranch(deps, root)) ?? 'HEAD';
  const modes = [
    {
      label: 'Soft',
      mode: '--soft',
      detail: 'Keep the changes of the commits after it staged, and your files as they are.',
    },
    {
      label: 'Mixed',
      mode: '--mixed',
      detail: 'Keep the changes of the commits after it in your files, unstaged.',
    },
    {
      label: 'Hard',
      mode: '--hard',
      detail: 'Throw away the commits after it and every uncommitted change.',
    },
    {
      label: 'Keep',
      mode: '--keep',
      detail:
        'Throw away the commits after it, but keep uncommitted changes (stops if they’re in files those commits changed).',
    },
  ];
  const picked = await vscode.window.showQuickPick(modes, {
    title: `Reset ${branch} to ${shortSha(sha)}`,
    placeHolder: 'Pick what happens to the changes after this commit',
  });
  if (!picked) return;
  if (picked.mode === '--hard') {
    const confirm = await vscode.window.showWarningMessage(
      `Reset ${branch} to ${shortSha(sha)} and discard every uncommitted change?`,
      { modal: true, detail: 'Uncommitted changes can’t be brought back.' },
      'Reset',
    );
    if (!confirm) return;
  }
  await runChanging(deps, root, ['reset', picked.mode, sha], `reset ${branch}`);
}

export async function compareCommitWithHead(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (root && sha) await showComparison(deps, root, sha, 'HEAD');
}

export async function compareCommitWithWorkingTree(
  deps: RevisionDeps,
  arg: unknown,
): Promise<void> {
  const { root, sha } = contextOf(arg);
  if (root && sha) await showComparison(deps, root, sha, WORKING_TREE);
}

export async function switchToRef(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, ref, refKind } = contextOf(arg);
  if (!root || !ref) return;
  if (refKind === 'branch') {
    await runChanging(deps, root, ['switch', ref], `switch to the branch ${ref}`);
    return;
  }
  if (refKind === 'remote') {
    // A local branch that tracks the remote one: reuse it, or create it.
    const local = ref.slice(ref.indexOf('/') + 1);
    const exists = await deps.git
      .run(['rev-parse', '-q', '--verify', `refs/heads/${local}`], { cwd: root })
      .then(() => true)
      .catch(() => false);
    const args = exists ? ['switch', local] : ['switch', '-c', local, '--track', ref];
    await runChanging(deps, root, args, `switch to the branch ${local}`);
    return;
  }
  await switchDetached(deps, root, ref, refKind === 'tag' ? `the tag ${ref}` : refLabel(ref));
}

export async function mergeRefIntoCurrent(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, ref } = contextOf(arg);
  if (!root || !ref) return;
  const branch = (await currentBranch(deps, root)) ?? 'HEAD';
  await runChanging(deps, root, ['merge', '--no-edit', ref], `merge ${ref} into ${branch}`);
}

export async function rebaseCurrentOntoRef(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, ref } = contextOf(arg);
  if (!root || !ref) return;
  const branch = await currentBranch(deps, root);
  if (!branch) {
    const head = await deps.git.run(['rev-parse', 'HEAD'], { cwd: root }).catch(() => '');
    void vscode.window.showInformationMessage(
      `Switch to a branch first: ${detachedSentence(head.trim() || undefined)}`,
    );
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    `Rebase ${branch} onto ${ref}?`,
    {
      modal: true,
      detail: `The commits of ${branch} that ${ref} doesn’t have are applied again on top of ${ref}, as new commits.`,
    },
    'Rebase',
  );
  if (choice) await runChanging(deps, root, ['rebase', ref], `rebase ${branch} onto ${ref}`);
}

export async function compareRefWithCurrent(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, ref } = contextOf(arg);
  if (!root || !ref) return;
  await showComparison(deps, root, ref, (await currentBranch(deps, root)) ?? 'HEAD');
}

export async function deleteRef(deps: RevisionDeps, arg: unknown): Promise<void> {
  const { root, ref, refKind, current } = contextOf(arg);
  if (!root || !ref || !refKind) return;
  if (current) {
    void vscode.window.showInformationMessage(`Switch to another branch before deleting ${ref}.`);
    return;
  }
  if (refKind === 'tag') {
    const choice = await vscode.window.showWarningMessage(
      `Delete the tag ${ref}?`,
      { modal: true, detail: 'Only the local tag is deleted; a pushed tag stays on the remote.' },
      'Delete',
    );
    if (choice) await runChanging(deps, root, ['tag', '-d', ref], `delete the tag ${ref}`);
    return;
  }
  if (refKind === 'remote') {
    void vscode.window.showInformationMessage(
      `To delete the remote branch ${ref}, use “git push --delete”.`,
    );
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    `Delete the branch ${ref}?`,
    { modal: true, detail: 'Its commits stay in the branches that contain them.' },
    'Delete',
  );
  if (!choice) return;
  try {
    await deps.git.run(['branch', '-d', ref], { cwd: root });
  } catch (error) {
    const message = gitErrorText(error);
    if (!/not fully merged/.test(message)) {
      showError(`Couldn’t delete the branch ${ref}: ${message}`, error);
      return;
    }
    const force = await vscode.window.showWarningMessage(
      `The branch ${ref} has commits no other branch has.`,
      {
        modal: true,
        detail: 'Deleting it anyway leaves those commits without a branch; Git removes them later.',
      },
      'Delete Anyway',
    );
    if (force) await runChanging(deps, root, ['branch', '-D', ref], `delete the branch ${ref}`);
  }
}
