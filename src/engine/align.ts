// Line alignment: which lines the viewer shows side by side.
import { lcs, longestIncreasing } from './match/sequences';

/**
 * Picks the largest set of line pairs that can all be shown side by side: increasing on both
 * sides, and each line used once.
 */
export function monotoneLinePairs(pairs: readonly [number, number][]): [number, number][] {
  const unique = [...new Map(pairs.map((pair) => [`${pair[0]}:${pair[1]}`, pair])).values()];
  // Sorting "before" ascending and "after" descending makes a strictly increasing run on the
  // "after" side use each "before" line at most once.
  unique.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
  const afterLines = unique.map((pair) => pair[1]);
  // Among equally long runs, prefer lower "after" lines: a statement that was wrapped onto
  // several lines then lines up with its first line, not its last.
  const keep = longestIncreasing(
    afterLines,
    afterLines.map((line) => -line),
  );
  return keep.map((index) => unique[index] as [number, number]);
}

/** Gaps larger than this (lines on one side × the other) are left as they are. */
const MAX_GAP_PAIRS = 1_000_000;

/**
 * Inside each gap between aligned pairs, also pairs lines with the same text (ignoring
 * indentation), such as blank lines, so they sit next to each other. Lines in `changed` (0-based)
 * are part of a change, such as a blank line inside an edited docstring, and stay unpaired.
 */
export function fillAlignmentGaps(
  alignment: readonly [number, number][],
  beforeLines: readonly string[],
  afterLines: readonly string[],
  changed: { before: ReadonlySet<number>; after: ReadonlySet<number> } = {
    before: new Set(),
    after: new Set(),
  },
): [number, number][] {
  const result: [number, number][] = [];
  let previous: [number, number] = [-1, -1];
  for (const pair of [...alignment, [beforeLines.length, afterLines.length] as [number, number]]) {
    const gapBefore = range(previous[0] + 1, pair[0]);
    const gapAfter = range(previous[1] + 1, pair[1]);
    if (
      gapBefore.length > 0 &&
      gapAfter.length > 0 &&
      gapBefore.length * gapAfter.length <= MAX_GAP_PAIRS
    ) {
      const same = (b: number, a: number) =>
        !changed.before.has(b) &&
        !changed.after.has(a) &&
        beforeLines[b]?.trim() === afterLines[a]?.trim();
      result.push(...lcs(gapBefore, gapAfter, same));
    }
    if (pair[0] < beforeLines.length) result.push(pair);
    previous = pair;
  }
  return result;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
}
