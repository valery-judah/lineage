// Which lines of the committed file an editor's selected lines are, when the editor's text has
// changes that aren't committed. No VS Code imports, so it can be tested on its own.
import { diffLines } from '../../engine/line/histogram';
import { shiftHunks } from '../../engine/line/shift';
import type { LineRange } from '../../protocol/messages';

export interface CommittedLines {
  /** The committed lines the selection covers. Missing when every selected line is new. */
  range?: LineRange;
  /** True when a selected line is new or changed, or lines between selected lines were removed. */
  uncommitted: boolean;
}

/**
 * Maps lines `selected` of `edited` to lines of `committed`. A changed line maps to the lines it
 * replaced, so changed lines keep their history; a new line maps to nothing.
 */
export function committedLines(
  committed: readonly string[],
  edited: readonly string[],
  selected: LineRange,
): CommittedLines {
  const hunks = shiftHunks(diffLines(committed, edited), committed, edited);
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  const include = (from: number, to: number) => {
    if (to <= from) return;
    start = Math.min(start, from);
    end = Math.max(end, to);
  };
  let uncommitted = false;
  let unchangedFrom = 0;
  for (const hunk of [
    ...hunks,
    // End marker: the unchanged lines after the last hunk.
    {
      beforeStart: committed.length,
      beforeEnd: committed.length,
      afterStart: edited.length,
      afterEnd: edited.length,
    },
  ]) {
    // Unchanged lines before the hunk: the same lines, shifted.
    const shift = hunk.beforeStart - hunk.afterStart;
    include(
      Math.max(unchangedFrom, selected.start) + shift,
      Math.min(hunk.afterStart, selected.end) + shift,
    );
    const added = hunk.afterEnd > hunk.afterStart;
    const touched = added
      ? hunk.afterStart < selected.end && hunk.afterEnd > selected.start
      : hunk.beforeEnd > hunk.beforeStart &&
        hunk.afterStart > selected.start &&
        hunk.afterStart < selected.end;
    if (touched) {
      uncommitted = true;
      include(hunk.beforeStart, hunk.beforeEnd);
    }
    unchangedFrom = hunk.afterEnd;
  }
  return { ...(end > start && { range: { start, end } }), uncommitted };
}
