// A merge commit's page: the files compared with one parent, or the files the merge resolved,
// each compared with every parent. No VS Code imports, so it can be tested on its own.
import type { CommitFile, MergeView } from '../../protocol/messages';
import { shortSha } from '../../protocol/text';
import type { ChangedFile } from '../git/commits';

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];

/** "first parent", "second parent", …, "parent 6". */
export function parentName(index: number): string {
  const ordinal = ORDINALS[index];
  return ordinal ? `${ordinal} parent` : `parent ${index + 1}`;
}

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

/** The page's "before" and "after" labels: "39e989e^2" and "39e989e". */
export function mergeLabels(sha: string, view: MergeView): { before: string; after: string } {
  const short = shortSha(sha);
  return { before: view === 'resolutions' ? 'each parent' : `${short}^${view + 1}`, after: short };
}

/**
 * The files of the page. `filesByParent[i]` lists the files that differ between parent i and the
 * merge; only the shown parent's list is needed, except for 'resolutions'. `resolved` lists the
 * files the merge resolved, as `git show --cc` does.
 */
export function mergeEntries(
  sha: string,
  parents: readonly string[],
  view: MergeView,
  filesByParent: readonly (readonly ChangedFile[] | undefined)[],
  resolved: readonly string[],
): MergeEntry[] {
  const short = shortSha(sha);
  if (view === 'resolutions') {
    const entries: MergeEntry[] = [];
    for (const path of resolved) {
      for (const [parentIndex, files] of filesByParent.entries()) {
        const file = files?.find((candidate) => candidate.path === path);
        if (!file) continue;
        entries.push({
          file: {
            ...file,
            resolved: true,
            against: parentName(parentIndex),
            againstDetail: `Compared with the ${parentName(parentIndex)}, ${shortSha(parents[parentIndex] ?? '')}`,
            beforeLabel: `${short}^${parentIndex + 1}`,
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
