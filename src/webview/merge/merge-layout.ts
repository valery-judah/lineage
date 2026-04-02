// Where the merge tool's blocks are in lines, for the shapes between the panes, the thin line
// where a block has no lines, and scrolling the panes together when they aren't padded.
import type { Text } from '@codemirror/state';
import type { LineRange } from '../diff/lines';

/**
 * The lines (0-based, [start, end)) of the text from `from` to `to`. When it's empty, `start` is
 * where its lines would go: before that line.
 */
export function lineRangeOf(doc: Text, from: number, to: number): LineRange {
  const first = doc.lineAt(Math.min(from, doc.length));
  if (to <= from) {
    // At the end of a line that isn't followed by a line break, the lines would go after it.
    const line = from === first.from ? first.number - 1 : first.number;
    return { start: line, end: line };
  }
  return { start: first.number - 1, end: doc.lineAt(Math.min(to, doc.length) - 1).number };
}

/**
 * The line (1-based) whose top edge shows where an empty block's lines would go, or with `below`,
 * the last line, whose bottom edge shows it.
 */
export function insertionAt(range: LineRange, docLines: number): { line: number; below: boolean } {
  return range.start >= docLines
    ? { line: docLines, below: true }
    : { line: range.start + 1, below: false };
}

/**
 * Where two panes line up, for `mapLine`: pairs of positions in lines from the top. Each block
 * of `blocks` (its lines in the first pane and in the second, in order) starts and ends at the
 * same place in both, and the lines between blocks are the same.
 */
export function blockPoints(
  blocks: readonly (readonly [LineRange, LineRange])[],
  lines: readonly [number, number],
): [number, number][] {
  const points: [number, number][] = [[0, 0]];
  const add = (a: number, b: number) => {
    const last = points.at(-1) as [number, number];
    if (a >= last[0] && b >= last[1] && (a !== last[0] || b !== last[1])) points.push([a, b]);
  };
  for (const [a, b] of blocks) {
    add(a.start, b.start);
    add(a.end, b.end);
  }
  const last = points.at(-1) as [number, number];
  add(Math.max(lines[0], last[0]), Math.max(lines[1], last[1]));
  return points;
}
