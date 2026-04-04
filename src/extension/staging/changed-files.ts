// The files with staged and unstaged changes, as VS Code's Git extension reports them: for the
// Changes view and for stepping from file to file in the diff viewer. Staged files come first, as
// in PyCharm's Commit window; a partly staged file is in both groups. No VS Code imports, so it
// can be tested.
import * as path from 'node:path';
import type { StagingKind } from '../../protocol/messages';
import { capitalize, plural } from '../../protocol/text';
import type { Change, RepositoryState } from '../git/vscode-git';

/** A file's staged or unstaged change. */
export interface ChangedFile {
  kind: StagingKind;
  /** Relative to the root, with forward slashes. */
  path: string;
  /** The old path of a renamed file. */
  previousPath?: string;
  /** A, M, D, R, C, T, or U (untracked). */
  status: string;
}

/** Status letters by the Git extension's `Status` numbers (extensions/git/src/api/git.d.ts). */
const STATUS_LETTERS: readonly string[] = [
  'M', // INDEX_MODIFIED
  'A', // INDEX_ADDED
  'D', // INDEX_DELETED
  'R', // INDEX_RENAMED
  'C', // INDEX_COPIED
  'M', // MODIFIED
  'D', // DELETED
  'U', // UNTRACKED
  'I', // IGNORED
  'A', // INTENT_TO_ADD
  'R', // INTENT_TO_RENAME
  'T', // TYPE_CHANGED
];

function relative(root: string, fsPath: string): string {
  return path.relative(root, fsPath).split(path.sep).join('/');
}

/** The files with staged (or unstaged) changes, sorted by path. */
export function changedFiles(
  state: RepositoryState,
  root: string,
  kind: StagingKind,
): ChangedFile[] {
  const changes: readonly Change[] =
    kind === 'staged'
      ? state.indexChanges
      : [...state.workingTreeChanges, ...(state.untrackedChanges ?? [])];
  const files = new Map<string, ChangedFile>();
  for (const change of changes) {
    const file = relative(root, change.uri.fsPath);
    if (files.has(file)) continue;
    const previous = change.originalUri && relative(root, change.originalUri.fsPath);
    files.set(file, {
      kind,
      path: file,
      ...(previous && previous !== file && { previousPath: previous }),
      status: STATUS_LETTERS[change.status] ?? 'M',
    });
  }
  return [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** The staged files, then the unstaged ones. */
export function stagingFiles(state: RepositoryState, root: string): ChangedFile[] {
  return [...changedFiles(state, root, 'staged'), ...changedFiles(state, root, 'unstaged')];
}

/** How a file shows in the diff viewer's list, which has each file once per group. */
export function stagingLabel(file: ChangedFile): string {
  return `${file.path} (${file.kind})`;
}

/** The modal question before discarding the unstaged changes of some files. */
export interface DiscardQuestion {
  message: string;
  detail: string;
  button: string;
}

/**
 * Asks before discarding: tracked files go back to their staged versions (the last commit's
 * when nothing is staged), and untracked files move to the trash.
 */
export function discardQuestion(files: readonly ChangedFile[]): DiscardQuestion {
  const untracked = files.filter((file) => file.status === 'U').length;
  const tracked = files.length - untracked;
  const [file] = files;
  if (files.length === 1 && file) {
    return file.status === 'U'
      ? {
          message: `Delete the untracked file ${file.path}?`,
          detail: 'The file moves to the trash.',
          button: 'Delete',
        }
      : {
          message: `Discard the unstaged changes in ${file.path}?`,
          detail:
            'The file goes back to its staged version, or to the last commit’s version when nothing is staged. This can’t be undone.',
          button: 'Discard Changes',
        };
  }
  const parts: string[] = [];
  if (tracked) {
    parts.push(
      tracked === 1
        ? '1 file goes back to its staged version, or to the last commit’s version when nothing is staged. This can’t be undone.'
        : `${tracked} files go back to their staged versions, or to the last commit’s versions when nothing is staged. This can’t be undone.`,
    );
  }
  if (untracked) {
    parts.push(
      `${capitalize(plural(untracked, 'untracked file'))} ${untracked === 1 ? 'moves' : 'move'} to the trash.`,
    );
  }
  return {
    message: `Discard the unstaged changes in ${plural(files.length, 'file')}?`,
    detail: parts.join(' '),
    button: 'Discard Changes',
  };
}
