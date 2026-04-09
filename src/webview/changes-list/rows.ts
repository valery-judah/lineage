// The rows of the Changes view and which of them are selected, as VS Code's lists do it: a click
// selects one file, Ctrl or Cmd adds and removes files, and Shift selects a range.
import type { ListedFile, StagingKind } from '../../protocol/messages';
import { listedFileId } from '../../protocol/text';

export type ListRow =
  | { kind: 'group'; id: string; group: StagingKind; files: ListedFile[]; collapsed: boolean }
  | { kind: 'file'; id: string; file: ListedFile };

export interface ListSelection {
  selected: ReadonlySet<string>;
  /** The row the keyboard is on. */
  active?: string | undefined;
  /** The file a Shift+click selects from. */
  anchor?: string | undefined;
}

export const NO_SELECTION: ListSelection = { selected: new Set() };

/** The groups with their files. Without staged files, there's no group for them, as in VS Code. */
export function listRows(
  files: readonly ListedFile[],
  collapsed: ReadonlySet<StagingKind>,
): ListRow[] {
  const group = (kind: StagingKind): ListRow[] => {
    const its = files.filter((file) => file.kind === kind);
    if (its.length === 0 && kind === 'staged') return [];
    const closed = collapsed.has(kind);
    return [
      { kind: 'group', id: kind, group: kind, files: its, collapsed: closed },
      ...(closed
        ? []
        : its.map((file): ListRow => ({ kind: 'file', id: listedFileId(file), file }))),
    ];
  };
  return [...group('staged'), ...group('unstaged')];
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

/** Keeps the selected files that are still listed, such as after some of them were committed. */
export function keepListed(
  selection: ListSelection,
  before: readonly ListRow[],
  files: readonly ListedFile[],
): ListSelection {
  const listed = new Set<string>(files.map(listedFileId));
  const here = (id: string | undefined) =>
    id !== undefined && (listed.has(id) || id === 'staged' || id === 'unstaged');
  const { active, anchor } = selection;
  // The keyboard stays about where it was: on the next row that's still there.
  const from = before.findIndex((row) => row.id === active);
  const next = here(active)
    ? active
    : (before.slice(from + 1).find((row) => row.kind === 'file' && here(row.id))?.id ??
      (active === undefined ? undefined : 'unstaged'));
  return {
    selected: new Set([...selection.selected].filter((id) => listed.has(id))),
    active: next,
    anchor: here(anchor) ? anchor : undefined,
  };
}

/** The files a row's buttons and menu act on: all selected ones when the row is one of them. */
export function filesOf(
  row: ListRow,
  selected: ReadonlySet<string>,
  files: readonly ListedFile[],
): string[] {
  if (row.kind === 'group') return row.files.map(listedFileId);
  return selected.has(row.id) ? files.map(listedFileId).filter((id) => selected.has(id)) : [row.id];
}
