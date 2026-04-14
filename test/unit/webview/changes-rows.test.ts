import { describe, expect, it } from 'vitest';
import type { ListedFile } from '../../../src/protocol/messages';
import {
  filesOf,
  folderRowIds,
  keepListed,
  type ListRow,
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
    const kept = keepListed(selection, rows, listRows(left, new Set()), left);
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

describe('listRows in a tree', () => {
  const tree = (paths: string[], closed: string[] = []) =>
    listRows(
      paths.map((path) => file(`unstaged:${path}`)),
      new Set(closed),
      'tree',
    );
  const shown = (rows: readonly ListRow[]) =>
    rows.map((row) => {
      const indent = row.kind === 'group' ? '' : '  '.repeat(row.depth + 1);
      return `${indent}${row.kind === 'folder' ? `${row.names.join('/')}/` : row.kind === 'file' ? row.file.path.split('/').at(-1) : row.id}`;
    });

  it('puts files in their folders, folders first, by name as VS Code sorts them', () => {
    expect(
      shown(
        tree([
          'README.md',
          'src/b.ts',
          'src/a.ts',
          'docs/guide.md',
          'src/file10.ts',
          'src/file2.ts',
          'Makefile',
        ]),
      ),
    ).toEqual([
      'unstaged',
      '  docs/',
      '    guide.md',
      '  src/',
      '    a.ts',
      '    b.ts',
      '    file2.ts',
      '    file10.ts',
      '  Makefile',
      '  README.md',
    ]);
  });

  it('shows a folder that has only one folder in it on one row with it', () => {
    const rows = tree([
      'src/extension/views/a.ts',
      'src/extension/views/b.ts',
      'src/extension/git/c.ts',
    ]);
    expect(shown(rows)).toEqual([
      'unstaged',
      '  src/extension/',
      '    git/',
      '      c.ts',
      '    views/',
      '      a.ts',
      '      b.ts',
    ]);
    expect(rows[1]).toMatchObject({ path: 'src/extension', names: ['src', 'extension'] });
    expect(rows[2]).toMatchObject({ path: 'src/extension/git', parent: rows[1]?.id });
    // A folder with files in it stays on a row of its own.
    expect(shown(tree(['a/x.ts', 'a/b/y.ts']))).toEqual([
      'unstaged',
      '  a/',
      '    b/',
      '      y.ts',
      '    x.ts',
    ]);
  });

  it('leaves out what’s in a closed folder, and keeps its files for its buttons', () => {
    const rows = tree(['src/a.ts', 'src/views/b.ts', 'c.ts'], ['unstaged:src/']);
    expect(shown(rows)).toEqual(['unstaged', '  src/', '  c.ts']);
    expect(filesOf(rows[1] as ListRow, new Set(), [])).toEqual([
      'unstaged:src/views/b.ts',
      'unstaged:src/a.ts',
    ]);
  });

  it('builds a tree for each group', () => {
    const both = listRows([file('staged:src/a.ts'), file('unstaged:src/a.ts')], new Set(), 'tree');
    expect(both.map((row) => row.id)).toEqual([
      'staged',
      'staged:src/',
      'staged:src/a.ts',
      'unstaged',
      'unstaged:src/',
      'unstaged:src/a.ts',
    ]);
  });

  it('names every folder row with all folders open', () => {
    const listed = ['src/a.ts', 'src/views/b.ts', 'src/views/c.ts'].map((path) =>
      file(`unstaged:${path}`),
    );
    expect([...folderRowIds(listed)]).toEqual(['unstaged:src/', 'unstaged:src/views/']);
  });

  it('selects only files in a range across folders', () => {
    const rows = tree(['a/x.ts', 'b/y.ts', 'c.ts']);
    const from = selectFile(rows, NO_SELECTION, 'unstaged:a/x.ts', 'one');
    expect(picked(selectFile(rows, from, 'unstaged:c.ts', 'range'))).toEqual([
      'unstaged:a/x.ts',
      'unstaged:b/y.ts',
      'unstaged:c.ts',
    ]);
  });

  it('moves the keyboard to the next row when its folder is gone', () => {
    const listed = ['a/x.ts', 'b/y.ts'].map((path) => file(`unstaged:${path}`));
    const before = listRows(listed, new Set(), 'tree');
    const left = listed.filter((one) => one.path !== 'a/x.ts');
    const kept = keepListed(
      { selected: new Set(), active: 'unstaged:a/' },
      before,
      listRows(left, new Set(), 'tree'),
      left,
    );
    expect(kept.active).toBe('unstaged:b/');
  });

  it('keeps the keyboard on a file when switching to the list', () => {
    const listed = ['a/x.ts'].map((path) => file(`unstaged:${path}`));
    const before = listRows(listed, new Set(), 'tree');
    const kept = keepListed(
      { selected: new Set(['unstaged:a/x.ts']), active: 'unstaged:a/' },
      before,
      listRows(listed, new Set()),
      listed,
    );
    expect(kept.active).toBe('unstaged:a/x.ts');
    expect(picked(kept)).toEqual(['unstaged:a/x.ts']);
  });
});
