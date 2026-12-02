// Moves added and removed blocks of lines to the place VS Code's own diff puts them.
//
// When lines are added next to identical lines (two blank lines next to a blank line), several
// places give an equally short diff: in "a, blank, b" → "a, blank, blank, blank, b", any two of
// the three blank lines can be the new ones. Each diff algorithm picks its own place, so Git and
// VS Code's gutter can mark different lines as added. This applies VS Code's rule (the
// shiftSequenceDiffs step of its line diff): try every place the block can move to, and keep the
// one where the lines around the block's edges are the least indented. On a tie, the earliest
// place wins.
import type { LineHunk } from './histogram';

/** VS Code moves a block at most this many lines each way. */
const MAX_SHIFT = 100;

/**
 * Returns the hunks with each added or removed block moved to the place VS Code picks. Blocks
 * that replace lines don't move. A block stops one line short of the hunks next to it.
 */
export function shiftHunks(
  hunks: readonly LineHunk[],
  before: readonly string[],
  after: readonly string[],
): LineHunk[] {
  const result = hunks.map((hunk) => ({ ...hunk }));
  for (let index = 0; index < result.length; index++) {
    const hunk = result[index] as LineHunk;
    // The hunk before this one has already moved; the one after hasn't yet.
    const previous = result[index - 1];
    const next = result[index + 1];
    const beforeRange: Range = {
      start: previous ? previous.beforeEnd + 1 : 0,
      end: next ? next.beforeStart - 1 : before.length,
    };
    const afterRange: Range = {
      start: previous ? previous.afterEnd + 1 : 0,
      end: next ? next.afterStart - 1 : after.length,
    };
    if (hunk.beforeStart === hunk.beforeEnd) {
      const added = { at: hunk.beforeStart, start: hunk.afterStart, end: hunk.afterEnd };
      const delta = bestShift(added, before, after, beforeRange, afterRange);
      result[index] = moved(hunk, delta);
    } else if (hunk.afterStart === hunk.afterEnd) {
      const removed = { at: hunk.afterStart, start: hunk.beforeStart, end: hunk.beforeEnd };
      const delta = bestShift(removed, after, before, afterRange, beforeRange);
      result[index] = moved(hunk, delta);
    }
  }
  return result;
}

interface Range {
  start: number;
  /** Exclusive. */
  end: number;
}

/** Lines [start, end) of one side that sit at line `at` of the other side, which has none. */
interface Block {
  at: number;
  start: number;
  end: number;
}

/**
 * How far the block moves (negative is up). `empty` is the side without the block's lines,
 * `full` the side with them; each range limits where the block may go on that side.
 */
function bestShift(
  block: Block,
  empty: readonly string[],
  full: readonly string[],
  emptyRange: Range,
  fullRange: Range,
): number {
  // A block can move up one line when the line above it equals its last line, and down one
  // line when the line below it equals its first line.
  let up = 0;
  while (
    up < MAX_SHIFT - 1 &&
    block.at - (up + 1) >= emptyRange.start &&
    block.start - (up + 1) >= fullRange.start &&
    full[block.start - (up + 1)] === full[block.end - (up + 1)]
  ) {
    up++;
  }
  let down = 0;
  while (
    down < MAX_SHIFT &&
    block.at + down < emptyRange.end &&
    block.end + down < fullRange.end &&
    full[block.start + down] === full[block.end + down]
  ) {
    down++;
  }

  let best = 0;
  let bestScore = -1;
  for (let delta = -up; delta <= down; delta++) {
    const score =
      boundaryScore(empty, block.at + delta) +
      boundaryScore(full, block.start + delta) +
      boundaryScore(full, block.end + delta);
    if (score > bestScore) {
      bestScore = score;
      best = delta;
    }
  }
  return best;
}

/** How good a block edge is between lines `position - 1` and `position`: less indent is better. */
function boundaryScore(lines: readonly string[], position: number): number {
  const above = position === 0 ? 0 : indentation(lines[position - 1] as string);
  const below = position === lines.length ? 0 : indentation(lines[position] as string);
  return 1000 - (above + below);
}

function indentation(line: string): number {
  let count = 0;
  while (count < line.length && (line[count] === ' ' || line[count] === '\t')) count++;
  return count;
}

function moved(hunk: LineHunk, delta: number): LineHunk {
  return {
    beforeStart: hunk.beforeStart + delta,
    beforeEnd: hunk.beforeEnd + delta,
    afterStart: hunk.afterStart + delta,
    afterEnd: hunk.afterEnd + delta,
  };
}
