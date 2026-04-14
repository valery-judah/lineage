// Files in a tree of folders, as VS Code's View as Tree shows them: folders first, then files,
// each by name as VS Code compares names, and a folder that has only one folder in it on one row
// with that folder ("src/views"). The Changes view and the tree views both use it.

/** A folder with its folders and files. The tree's root has the path "". */
export interface FileFolder<F> {
  /** From the repository's root: "src/views". */
  path: string;
  /** The folders its row shows, from the folder above it: ["src", "views"]. */
  names: string[];
  folders: FileFolder<F>[];
  files: F[];
}

/** Puts `files` in their folders. `pathOf` gives a file's path, with forward slashes. */
export function fileTree<F>(files: readonly F[], pathOf: (file: F) => string): FileFolder<F> {
  interface Building {
    path: string;
    folders: Map<string, Building>;
    files: F[];
  }
  const root: Building = { path: '', folders: new Map(), files: [] };
  for (const file of files) {
    let folder = root;
    for (const name of pathOf(file).split('/').slice(0, -1)) {
      let inner = folder.folders.get(name);
      if (!inner) {
        const path = folder.path ? `${folder.path}/${name}` : name;
        inner = { path, folders: new Map(), files: [] };
        folder.folders.set(name, inner);
      }
      folder = inner;
    }
    folder.files.push(file);
  }
  const nameOf = (file: F) => {
    const path = pathOf(file);
    return path.slice(path.lastIndexOf('/') + 1);
  };
  const finish = (folder: Building, names: string[]): FileFolder<F> => ({
    path: folder.path,
    names,
    folders: [...folder.folders]
      .sort(([one], [other]) => compareNames(one, other))
      .map(([name, inner]) => {
        const shown = [name];
        let compact = inner;
        while (compact.files.length === 0 && compact.folders.size === 1) {
          const only = compact.folders.entries().next().value;
          if (!only) break;
          shown.push(only[0]);
          compact = only[1];
        }
        return finish(compact, shown);
      }),
    files: [...folder.files].sort((one, other) => compareNames(nameOf(one), nameOf(other))),
  });
  return finish(root, []);
}

/** A folder's files, also those in its folders, in the order of the tree. */
export function filesIn<F>(folder: FileFolder<F>): F[] {
  return [...folder.folders.flatMap((inner) => filesIn(inner)), ...folder.files];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** As VS Code compares file names: "file2" before "file10", and capitals don't matter. */
export function compareNames(one: string, other: string): number {
  return collator.compare(one, other) || (one < other ? -1 : one > other ? 1 : 0);
}
