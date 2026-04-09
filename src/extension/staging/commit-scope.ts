// Which files a commit takes, from the files the Changes view lists. No VS Code imports, so it can
// be tested.
import { plural } from '../../protocol/text';
import type { PickedFile } from '../git/commit';
import type { ChangedFile } from './changed-files';

/**
 * The versions to commit of picked files: the staged version of a file picked under Staged
 * Changes, and the file on disk for one picked under Changes.
 */
export function pickedFiles(files: readonly ChangedFile[]): PickedFile[] {
  return files.map((file) => ({
    path: file.path,
    // A copied file has an old path too, but its original stays.
    ...(file.status === 'R' && file.previousPath && { previousPath: file.previousPath }),
    from: file.kind === 'staged' ? 'index' : 'workingTree',
  }));
}

/** The unstaged files that Commit All takes: without untracked ones when `trackedOnly`. */
export function unstagedToCommit(
  unstaged: readonly ChangedFile[],
  trackedOnly: boolean,
): ChangedFile[] {
  return trackedOnly ? unstaged.filter((file) => file.status !== 'U') : [...unstaged];
}

/** How many files these are: a partly staged file is listed twice, and counts once. */
export function fileCount(files: readonly ChangedFile[]): number {
  return new Set(files.map((file) => file.path)).size;
}

/** The modal question when files to commit have unsaved edits. Paths start at the root. */
export function saveQuestion(paths: readonly string[]): { message: string; detail: string } {
  const [path] = paths;
  return {
    message:
      paths.length === 1
        ? `Save ${path} before committing?`
        : `Save ${plural(paths.length, 'file')} before committing?`,
    detail: `${paths.length === 1 ? 'It has' : 'They have'} unsaved edits, and Git commits the files on disk.`,
  };
}
