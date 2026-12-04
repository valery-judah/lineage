// The fallback diff: lines first, then words inside replaced lines.
import { fillAlignmentGaps } from '../align';
import type { Change } from '../api';
import type { CompareKey } from '../options';
import { splitLines } from '../text';
import { diffLines } from './histogram';
import { diffTokens, joinNearbyEdits } from './tokens';

export interface LineChanges {
  changes: Change[];
  /** Unchanged lines, shown side by side (0-based). */
  alignment: [number, number][];
}

/**
 * `key` maps text to what comparisons see (see compareKey): lines with equal keys are unchanged.
 * With `ignoreBlankLines`, the line diff only compares the other lines: blank lines added or
 * removed between them belong to no change. With `prose`, for text written in sentences such as
 * Markdown, word changes close to each other are joined (see joinNearbyEdits).
 */
export function lineModeChanges(
  before: string,
  after: string,
  key: CompareKey = (text) => text,
  ignoreBlankLines = false,
  prose = false,
): LineChanges {
  const a = splitLines(before);
  const b = splitLines(after);
  const changes: Change[] = [];
  const alignment: [number, number][] = [];
  // The lines the line diff compares (0-based), and their position among them.
  const compared = (lines: string[]) =>
    lines.flatMap((line, index) => (ignoreBlankLines && line.trim() === '' ? [] : [index]));
  const keptA = compared(a.lines);
  const keptB = compared(b.lines);
  let nextBefore = 0;
  let nextAfter = 0;

  /** Offsets of lines [from, to): from the first line's start to the last line's end, without its line ending. */
  const span = (side: { lines: string[]; starts: number[] }, from: number, to: number) => {
    const start = side.starts[from] ?? 0;
    const lastStart = side.starts[to - 1] ?? start;
    return { start, end: lastStart + (side.lines[to - 1]?.length ?? 0) };
  };

  /** Compared lines [from, to) as lines of the whole text [first, last + 1). */
  const original = (kept: number[], total: number, from: number, to: number) => {
    const first = kept[from] ?? total;
    return { start: first, end: to > from ? (kept[to - 1] as number) + 1 : first };
  };

  const keyOf = (lines: string[]) => (index: number) => key(lines[index] as string, true);
  for (const compareHunk of [
    ...diffLines(keptA.map(keyOf(a.lines)), keptB.map(keyOf(b.lines))),
    // End marker: pairs the unchanged lines after the last hunk.
    {
      beforeStart: keptA.length,
      beforeEnd: keptA.length,
      afterStart: keptB.length,
      afterEnd: keptB.length,
    },
  ]) {
    while (nextBefore < compareHunk.beforeStart && nextAfter < compareHunk.afterStart) {
      alignment.push([keptA[nextBefore++] as number, keptB[nextAfter++] as number]);
    }
    nextBefore = compareHunk.beforeEnd;
    nextAfter = compareHunk.afterEnd;
    const beforeRange = original(
      keptA,
      a.lines.length,
      compareHunk.beforeStart,
      compareHunk.beforeEnd,
    );
    const afterRange = original(
      keptB,
      b.lines.length,
      compareHunk.afterStart,
      compareHunk.afterEnd,
    );
    const hunk = {
      beforeStart: beforeRange.start,
      beforeEnd: beforeRange.end,
      afterStart: afterRange.start,
      afterEnd: afterRange.end,
    };
    const hasBefore = hunk.beforeEnd > hunk.beforeStart;
    const hasAfter = hunk.afterEnd > hunk.afterStart;
    const beforeSpan = span(a, hunk.beforeStart, hunk.beforeEnd);
    const afterSpan = span(b, hunk.afterStart, hunk.afterEnd);

    if (!hasAfter && !hasBefore) continue;
    if (!hasAfter) {
      changes.push({ kind: 'removed', before: beforeSpan });
    } else if (!hasBefore) {
      changes.push({ kind: 'added', after: afterSpan });
    } else {
      // Compare with "\n" line endings, so a CRLF/LF difference doesn't count; map offsets back.
      const beforeLines = a.lines.slice(hunk.beforeStart, hunk.beforeEnd);
      const afterLines = b.lines.slice(hunk.afterStart, hunk.afterEnd);
      const toOffset = (lines: string[], starts: number[], first: number) => {
        const lineOffsets: number[] = [];
        let offset = 0;
        for (const line of lines) {
          lineOffsets.push(offset);
          offset += line.length + 1;
        }
        return (position: number) => {
          let line = 0;
          while (line + 1 < lineOffsets.length && (lineOffsets[line + 1] as number) <= position)
            line++;
          return (starts[first + line] as number) + position - (lineOffsets[line] as number);
        };
      };
      const mapBefore = toOffset(beforeLines, a.starts, hunk.beforeStart);
      const mapAfter = toOffset(afterLines, b.starts, hunk.afterStart);
      const beforeText = beforeLines.join('\n');
      const afterText = afterLines.join('\n');
      const edits = diffTokens(beforeText, afterText, key);
      for (const edit of prose ? joinNearbyEdits(beforeText, afterText, edits) : edits) {
        changes.push({
          kind: edit.kind,
          ...(edit.before && {
            before: { start: mapBefore(edit.before.start), end: mapBefore(edit.before.end) },
          }),
          ...(edit.after && {
            after: { start: mapAfter(edit.after.start), end: mapAfter(edit.after.end) },
          }),
          ...(edit.anchor !== undefined && {
            anchor: edit.kind === 'added' ? mapBefore(edit.anchor) : mapAfter(edit.anchor),
          }),
        });
      }
    }
  }
  // Blank lines left between aligned lines sit next to each other where they can.
  return {
    changes,
    alignment: ignoreBlankLines ? fillAlignmentGaps(alignment, a.lines, b.lines) : alignment,
  };
}
