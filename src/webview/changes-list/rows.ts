// The rows of the Changes view and which of them are selected, as VS Code's lists do it: a click
// selects one file, Ctrl or Cmd adds and removes files, and Shift selects a range. In the tree,
// the files are in their folders, as src/protocol/file-tree.ts arranges them.
import { type FileFolder, filesIn, fileTree } from '../../protocol/file-tree';
import type { ListedFile, StagingKind, ViewMode } from '../../protocol/messages';
import { listedFileId } from '../../protocol/text';

export type ListRow =
  | { kind: 'group'; id: string; group: StagingKind; files: ListedFile[]; collapsed: boolean }
  | {
      kind: 'folder';
      id: string;
      group: StagingKind;
      /** From the repository's root: "src/views". */
      path: string;
      /** The folders the row shows, from the row above it: ["src", "views"]. */
      names: string[];
      /** All files in it, also in its folders. */
      files: ListedFile[];
      collapsed: boolean;
      /** Levels below the group: 0 for the rows right under it. */
      depth: number;
      /** The row of the group or the folder it's in. */
      parent: string;
    }
  | { kind: 'file'; id: string; file: ListedFile; depth: number; parent: string };

export interface ListSelection {
  selected: ReadonlySet<string>;
  /** The row the keyboard is on. */
  active?: string | undefined;
  /** The file a Shift+click selects from. */
  anchor?: string | undefined;
}

export const NO_SELECTION: ListSelection = { selected: new Set() };

/**
 * The groups with their files, in a list or in a tree. Without staged files, there's no group for
 * them, as in VS Code. `collapsed` has the IDs of closed groups and folders.
 */
export function listRows(
  files: readonly ListedFile[],
  collapsed: ReadonlySet<string>,
  mode: ViewMode = 'list',
): ListRow[] {
  const group = (kind: StagingKind): ListRow[] => {
    const its = files.filter((file) => file.kind === kind);
    if (its.length === 0 && kind === 'staged') return [];
    const closed = collapsed.has(kind);
    const rows: ListRow[] = [
      { kind: 'group', id: kind, group: kind, files: its, collapsed: closed },
    ];
    if (closed) return rows;
    if (mode === 'tree') addFolder(rows, fileTree(its, pathOf), kind, collapsed, 0, kind);
    else {
      for (const file of its) {
        rows.push({ kind: 'file', id: listedFileId(file), file, depth: 0, parent: kind });
      }
    }
    return rows;
  };
  return [...group('staged'), ...group('unstaged')];
}

const pathOf = (file: ListedFile) => file.path;

/** The ID of a folder's row. Paths of files don't end with "/", so it's never a file's. */
export function folderRowId(group: StagingKind, path: string): string {
  return `${group}:${path}/`;
}

export function isFolderRowId(id: string): boolean {
  return id.endsWith('/');
}

/** The IDs of the folder rows the tree has with every folder open. */
export function folderRowIds(files: readonly ListedFile[]): Set<string> {
  return new Set(
    listRows(files, new Set(), 'tree')
      .filter((row) => row.kind === 'folder')
      .map((row) => row.id),
  );
}

/** Adds the rows of a folder's folders, then of its files. */
function addFolder(
  rows: ListRow[],
  folder: FileFolder<ListedFile>,
  group: StagingKind,
  collapsed: ReadonlySet<string>,
  depth: number,
  parent: string,
): void {
  for (const inner of folder.folders) {
    const { path, names } = inner;
    const id = folderRowId(group, path);
    const closed = collapsed.has(id);
    const files = filesIn(inner);
    rows.push({ kind: 'folder', id, group, path, names, files, collapsed: closed, depth, parent });
    if (!closed) addFolder(rows, inner, group, collapsed, depth + 1, id);
  }
  for (const file of folder.files) {
    rows.push({ kind: 'file', id: listedFileId(file), file, depth, parent });
  }
}

/** The selection after a click on a file, or after Shift and an arrow key moved to it. */
export function selectFile(
  rows: readonly ListRow[],
  before: ListSelection,
  id: string,
  how: 'one' | 'toggle' | 'range',
): ListSelection {
  if (how === 'toggle') {
    const selected = new Set(before.selected);
    if (!selected.delete(id)) selected.add(id);
    return { selected, active: id, anchor: id };
  }
  if (how === 'range') {
    const from = rows.findIndex((row) => row.id === (before.anchor ?? before.active ?? id));
    const to = rows.findIndex((row) => row.id === id);
    const range = rows.slice(Math.min(from < 0 ? to : from, to), Math.max(from, to) + 1);
    return {
      selected: new Set(range.filter((row) => row.kind === 'file').map((row) => row.id)),
      active: id,
      anchor: rows[from]?.id ?? id,
    };
  }
  return { selected: new Set([id]), active: id, anchor: id };
}

/**
 * Keeps the selected files that are still listed, such as after some of them were committed, and
 * the row the keyboard is on. `before` and `after` are the rows before and after the change.
 */
export function keepListed(
  selection: ListSelection,
  before: readonly ListRow[],
  after: readonly ListRow[],
  files: readonly ListedFile[],
): ListSelection {
  const listed = new Set<string>(files.map(listedFileId));
  const rows = new Set(after.map((row) => row.id));
  const here = (id: string | undefined) => id !== undefined && (listed.has(id) || rows.has(id));
  const { active, anchor } = selection;
  // The keyboard stays about where it was: on the next row that's still there.
  const from = before.findIndex((row) => row.id === active);
  const next = here(active)
    ? active
    : (before.slice(from + 1).find((row) => row.kind !== 'group' && here(row.id))?.id ??
      (active === undefined ? undefined : 'unstaged'));
  return {
    selected: new Set([...selection.selected].filter((id) => listed.has(id))),
    active: next,
    anchor: here(anchor) ? anchor : undefined,
  };
}

/**
 * The files a row's buttons and menu act on: all selected ones when the row is one of them, and
 * all files of a group or a folder.
 */
export function filesOf(
  row: ListRow,
  selected: ReadonlySet<string>,
  files: readonly ListedFile[],
): string[] {
  if (row.kind !== 'file') return row.files.map(listedFileId);
  return selected.has(row.id) ? files.map(listedFileId).filter((id) => selected.has(id)) : [row.id];
}
