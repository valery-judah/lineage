// The rows of a tree view's files in View as Tree: folder rows with the rows in them, as
// src/protocol/file-tree.ts arranges them. No VS Code imports, so tests can use it.
import { type FileFolder, filesIn, fileTree } from '../../protocol/file-tree';
import type { ViewMode } from '../../protocol/messages';

/** A folder's row in a tree view, with the rows in it. */
export interface FolderNode<N> {
  kind: 'folder';
  id: string;
  /** From the repository's root: "src/views". */
  path: string;
  /** The folders the row shows: ["src", "views"]. */
  names: string[];
  children: (N | FolderNode<N>)[];
  /** How many files are in it, also in its folders. */
  count: number;
}

/**
 * The rows of files: as they are in a list, or in their folders in a tree. `id` starts the IDs of
 * the folder rows, so they differ from those under another commit or stash.
 */
export function arrangeFiles<N>(
  files: readonly N[],
  pathOf: (file: N) => string,
  mode: ViewMode,
  id: string,
): (N | FolderNode<N>)[] {
  if (mode === 'list') return [...files];
  const rows = (folder: FileFolder<N>): (N | FolderNode<N>)[] => [
    ...folder.folders.map(
      (inner): FolderNode<N> => ({
        kind: 'folder',
        id: `${id}:${inner.path}/`,
        path: inner.path,
        names: inner.names,
        children: rows(inner),
        count: filesIn(inner).length,
      }),
    ),
    ...folder.files,
  ];
  return rows(fileTree(files, pathOf));
}
