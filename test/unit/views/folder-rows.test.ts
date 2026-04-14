import { describe, expect, it } from 'vitest';
import { arrangeFiles, type FolderNode } from '../../../src/extension/views/folder-rows';
import { compareNames, filesIn, fileTree } from '../../../src/protocol/file-tree';

const same = (path: string) => path;

describe('fileTree', () => {
  it('puts folders first, then files, each by name', () => {
    const tree = fileTree(['b.ts', 'src/z.ts', 'a.ts', 'docs/x.md', 'src/a.ts'], same);
    expect(tree.folders.map((folder) => folder.path)).toEqual(['docs', 'src']);
    expect(tree.folders[1]?.files).toEqual(['src/a.ts', 'src/z.ts']);
    expect(tree.files).toEqual(['a.ts', 'b.ts']);
  });

  it('puts a folder with only one folder in it on one row with it', () => {
    const tree = fileTree(['src/extension/views/a.ts', 'src/extension/git/b.ts'], same);
    const [top] = tree.folders;
    expect(top).toMatchObject({ path: 'src/extension', names: ['src', 'extension'] });
    expect(top?.folders.map((folder) => folder.names)).toEqual([['git'], ['views']]);
  });

  it('keeps a folder with files in it on its own row', () => {
    const tree = fileTree(['a/x.ts', 'a/b/c/y.ts'], same);
    expect(tree.folders[0]?.names).toEqual(['a']);
    expect(tree.folders[0]?.folders[0]?.names).toEqual(['b', 'c']);
  });

  it('lists a folder’s files in the order of the tree', () => {
    expect(
      filesIn(fileTree(['a/z.ts', 'a/b/y.ts', 'a/a.ts'], same).folders[0] ?? fileTree([], same)),
    ).toEqual(['a/b/y.ts', 'a/a.ts', 'a/z.ts']);
  });
});

describe('compareNames', () => {
  it('compares numbers by value and ignores capitals, as VS Code does', () => {
    expect(['file10', 'File2', 'file1'].sort(compareNames)).toEqual(['file1', 'File2', 'file10']);
    expect(compareNames('a', 'A')).not.toBe(0);
  });
});

describe('arrangeFiles', () => {
  const rows = [{ path: 'README.md' }, { path: 'src/a.ts' }, { path: 'src/views/b.ts' }];
  const pathOf = (row: { path: string }) => row.path;

  it('leaves a list as it is', () => {
    expect(arrangeFiles(rows, pathOf, 'list', 'commit:1')).toEqual(rows);
  });

  it('puts the files in folder rows with IDs of their own', () => {
    const [src, readme] = arrangeFiles(rows, pathOf, 'tree', 'commit:1');
    expect(readme).toBe(rows[0]);
    const folder = src as FolderNode<{ path: string }>;
    expect(folder).toMatchObject({ kind: 'folder', id: 'commit:1:src/', path: 'src', count: 2 });
    expect(folder.children[0]).toMatchObject({ id: 'commit:1:src/views/', names: ['views'] });
    expect(folder.children[1]).toBe(rows[1]);
  });
});
