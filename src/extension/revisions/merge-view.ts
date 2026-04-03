// A merge commit's page: the files compared with one parent, or the files the merge resolved,
// each compared with every parent. No VS Code imports, so it can be tested on its own.
import type { CommitFile, MergeView } from '../../protocol/messages';
import type { ChangedFile } from '../git/commits';
import { commitVersion } from './versions';

/** The view, or the first parent when the view names a parent the merge doesn't have. */
export function validView(view: MergeView, parentCount: number): MergeView {
  if (view === 'resolutions') return view;
  return Number.isInteger(view) && view >= 0 && view < parentCount ? view : 0;
}

/** One file of the page and the parent it's compared with. */
export interface MergeEntry {
  file: CommitFile;
  parentIndex: number;
}

/**
 * The files of the page. `filesByParent[i]` lists the files that differ between parent i and the
 * merge; only the shown parent's list is needed, except for 'resolutions'. `resolved` lists the
 * files the merge resolved, as `git show --cc` does. `summaries` has the parents' subjects.
 */
export function mergeEntries(
  parents: readonly string[],
  view: MergeView,
  filesByParent: readonly (readonly ChangedFile[] | undefined)[],
  resolved: readonly string[],
  summaries: ReadonlyMap<string, string> = new Map(),
): MergeEntry[] {
  if (view === 'resolutions') {
    const entries: MergeEntry[] = [];
    for (const path of resolved) {
      for (const [parentIndex, files] of filesByParent.entries()) {
        const file = files?.find((candidate) => candidate.path === path);
        if (!file) continue;
        const parent = parents[parentIndex] ?? '';
        entries.push({
          file: {
            ...file,
            resolved: true,
            parentIndex,
            before: commitVersion(parent, { subject: summaries.get(parent) }),
          },
          parentIndex,
        });
      }
    }
    return entries;
  }
  const isResolved = new Set(resolved);
  return (filesByParent[view] ?? []).map((file) => ({
    file: isResolved.has(file.path) ? { ...file, resolved: true } : file,
    parentIndex: view,
  }));
}
