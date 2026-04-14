import { describe, expect, it } from 'vitest';
import type { ListedFile } from '../../../src/protocol/messages';
import {
  filesOf,
  keepListed,
  type ListSelection,
  listRows,
  NO_SELECTION,
  selectFile,
} from '../../../src/webview/changes-list/rows';

const file = (id: string): ListedFile => {
  const [kind, path = ''] = id.split(':');
  return { kind: kind === 'staged' ? 'staged' : 'unstaged', path, status: 'M' };
};
const files = ['staged:a', 'staged:b', 'unstaged:b', 'unstaged:c', 'unstaged:d'].map(file);
const rows = listRows(files, new Set());
const picked = (selection: ListSelection) => [...selection.selected];

describe('listRows', () => {
  it('lists each group with its files, the staged one first', () => {
    expect(rows.map((row) => row.id)).toEqual([
      'staged',
      'staged:a',
      'staged:b',
      'unstaged',
      'unstaged:b',
      'unstaged:c',
      'unstaged:d',
    ]);
  });

  it('leaves out the files of a closed group, but not its count', () => {
    const closed = listRows(files, new Set(['unstaged']));
    expect(closed.map((row) => row.id)).toEqual(['staged', 'staged:a', 'staged:b', 'unstaged']);
    expect(closed.at(-1)).toMatchObject({ collapsed: true, files: { length: 3 } });
  });

  it('shows the staged group only when something is staged', () => {
    expect(listRows([], new Set()).map((row) => row.id)).toEqual(['unstaged']);
  });
});

describe('selectFile', () => {
  it('selects one file, then adds and removes others', () => {
    let selection = selectFile(rows, NO_SELECTION, 'staged:a', 'one');
    selection = selectFile(rows, selection, 'unstaged:c', 'toggle');
    expect(picked(selection)).toEqual(['staged:a', 'unstaged:c']);
    selection = selectFile(rows, selection, 'staged:a', 'toggle');
    expect(picked(selection)).toEqual(['unstaged:c']);
    expect(picked(selectFile(rows, selection, 'unstaged:d', 'one'))).toEqual(['unstaged:d']);
  });

  it('selects the files between two, in both directions and across groups', () => {
    const from = selectFile(rows, NO_SELECTION, 'staged:b', 'one');
    const down = selectFile(rows, from, 'unstaged:c', 'range');
    expect(picked(down)).toEqual(['staged:b', 'unstaged:b', 'unstaged:c']);
    // The range still starts at the file clicked first.
    expect(picked(selectFile(rows, down, 'staged:a', 'range'))).toEqual(['staged:a', 'staged:b']);
  });

  it('selects one file for a range without a start', () => {
    expect(picked(selectFile(rows, NO_SELECTION, 'unstaged:c', 'range'))).toEqual(['unstaged:c']);
  });
});

describe('keepListed', () => {
  it('keeps the selected files that are still listed', () => {
    const selection: ListSelection = {
      selected: new Set(['staged:a', 'unstaged:c', 'unstaged:d']),
      active: 'unstaged:c',
      anchor: 'unstaged:c',
    };
    const left = files.filter((one) => one.path !== 'c');
    const kept = keepListed(selection, rows, left);
    expect(picked(kept)).toEqual(['staged:a', 'unstaged:d']);
    // The keyboard goes on from the next file.
    expect(kept.active).toBe('unstaged:d');
    expect(kept.anchor).toBeUndefined();
  });
});

describe('filesOf', () => {
  const selected = new Set(['unstaged:d', 'staged:a']);
  const row = (id: string) => {
    const found = rows.find((one) => one.id === id);
    if (!found) throw new Error(id);
    return found;
  };

  it('acts on all selected files from one of them, in the order of the list', () => {
    expect(filesOf(row('staged:a'), selected, files)).toEqual(['staged:a', 'unstaged:d']);
  });

  it('acts on one file that isn’t selected, and on a group’s files', () => {
    expect(filesOf(row('unstaged:c'), selected, files)).toEqual(['unstaged:c']);
    expect(filesOf(row('staged'), selected, files)).toEqual(['staged:a', 'staged:b']);
  });
});
