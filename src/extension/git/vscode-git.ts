import * as vscode from 'vscode';

// The parts of VS Code's built-in Git extension API that we use.
// Full API: extensions/git/src/api/git.d.ts in the VS Code repository.

export interface GitApi {
  readonly git: { readonly path: string };
  /** "uninitialized" until the repositories in the workspace were looked for. */
  readonly state?: 'uninitialized' | 'initialized';
  readonly onDidChangeState?: vscode.Event<'uninitialized' | 'initialized'>;
  readonly repositories: readonly Repository[];
  readonly onDidOpenRepository: vscode.Event<Repository>;
  readonly onDidCloseRepository: vscode.Event<Repository>;
  getRepository(uri: vscode.Uri): Repository | null;
}

export interface Repository {
  readonly rootUri: vscode.Uri;
  readonly state: RepositoryState;
  /** Reads the repository's status again, updating `state`. */
  status(): Promise<void>;
  /**
   * Runs `git worktree add`, then copies the files that git.worktreeIncludeFiles names, links the
   * folders git.worktreeSymlinkFolders names, and runs tasks set to run when a worktree is made.
   * Returns the worktree's folder. Missing in older VS Code.
   */
  createWorktree?(options: { path: string; commitish: string; branch?: string }): Promise<string>;
}

export interface RepositoryState {
  readonly HEAD:
    | {
        readonly name?: string;
        readonly commit?: string;
        readonly upstream?: { readonly name: string; readonly remote: string };
        readonly ahead?: number;
        readonly behind?: number;
      }
    | undefined;
  /** Files with unresolved merge conflicts. */
  readonly mergeChanges?: readonly Change[];
  /** Staged changes. */
  readonly indexChanges: readonly Change[];
  /** Unstaged changes; also untracked files, unless git.untrackedChanges puts them apart. */
  readonly workingTreeChanges: readonly Change[];
  /** Untracked files when git.untrackedChanges is "separate"; missing in older VS Code. */
  readonly untrackedChanges?: readonly Change[];
  readonly remotes: readonly Remote[];
  /** Fires on any change: HEAD, index, working tree, refs. */
  readonly onDidChange: vscode.Event<void>;
}

export interface Remote {
  readonly name: string;
  readonly fetchUrl?: string;
  readonly pushUrl?: string;
}

export interface Change {
  /** The file now (the new name, for renames). */
  readonly uri: vscode.Uri;
  /** The file before the change (the old name, for renames). */
  readonly originalUri: vscode.Uri;
  /** The API's `Status` enum: 0-4 staged (modified, added, deleted, renamed, copied), 5 modified, 6 deleted, 7 untracked, 9 intent to add, 11 type changed. */
  readonly status: number;
}

interface GitExtension {
  readonly enabled: boolean;
  getAPI(version: 1): GitApi;
}

export async function getGitApi(): Promise<GitApi> {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension) throw new Error('VS Code’s built-in Git extension is missing.');
  const exports = extension.isActive ? extension.exports : await extension.activate();
  if (!exports.enabled) throw new Error('Git is turned off in VS Code settings (git.enabled).');
  return exports.getAPI(1);
}
