// A diff opened from a list of files (a commit, a comparison, the unstaged or staged changes):
// what the viewer needs to move to the other files. No VS Code imports, so it can be tested.
import type { FileListPosition } from '../../protocol/messages';

export type DiffStart = 'first' | 'last';

/** The list of files a diff belongs to, such as a commit's changed files. */
export interface FileList {
  /** What the files are, such as "Commit b84f157". */
  title: string;
  paths: readonly string[];
  /** The shown file. */
  index: number;
  /** Shows another file of the list, at its first or last change. */
  open(index: number, start: DiffStart): Promise<void>;
}

/** Where a diff opened from a list goes: the list, and where in the file the viewer starts. */
export interface ListPlacement {
  fileList: FileList;
  start: DiffStart;
}

/**
 * A function that opens file `index` of a list. `show` shows it, passing `placement` on to
 * DiffPanel.show, so the viewer can move to the other files.
 */
export function openFromList(
  title: string,
  paths: readonly string[],
  show: (index: number, placement: ListPlacement) => Promise<void>,
): (index: number, start?: DiffStart) => Promise<void> {
  const open = (index: number, start: DiffStart = 'first'): Promise<void> =>
    show(index, { fileList: { title, paths, index, open }, start });
  return open;
}

/** What the viewer needs to know about the list. */
export function fileListPosition(list: FileList): FileListPosition {
  const previousPath = list.paths[list.index - 1];
  const nextPath = list.paths[list.index + 1];
  return {
    title: list.title,
    index: list.index + 1,
    count: list.paths.length,
    ...(previousPath !== undefined && { previousPath }),
    ...(nextPath !== undefined && { nextPath }),
  };
}
