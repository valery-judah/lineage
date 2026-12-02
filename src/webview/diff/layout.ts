// Turns the engine's result into what each CodeMirror pane needs: positions, spacer lines, and
// the changes on that side.
import { Text } from '@codemirror/state';
import type { Change, ChangeKind, DiffViewData, TextRange } from '../../protocol/messages';

export type Side = 'before' | 'after';

export const otherSide = (side: Side): Side => (side === 'before' ? 'after' : 'before');

/** Blank lines inserted before a line (0-based), or at the end when `line` is past the last line. */
export interface Spacer {
  line: number;
  count: number;
}

/** A change range in CodeMirror positions. */
export interface PaneRange {
  from: number;
  to: number;
}

export interface PaneChange {
  change: Change;
  range: PaneRange;
  /** The same change on the other side (for updates and moves). */
  partner?: PaneRange;
  /** The words that differ inside an update, on this side (see `Change.parts`). */
  parts?: { kind: ChangeKind; range: PaneRange }[];
}

/**
 * A place on one side where code was added or removed on the other side (see `Change.anchor`):
 * on the before side, code the after side added; on the after side, code it removed.
 */
export interface Bar {
  at: number;
  kind: 'added' | 'removed';
}

export interface PaneLayout {
  doc: Text;
  spacers: Spacer[];
  changes: PaneChange[];
  /** Where code added or removed on the other side would be, for a thin bar inside changed lines. */
  bars: Bar[];
  /**
   * Lines (1-based) with no change of their own, shown next to a line where something was only
   * added or only removed. They get the same background, so the pair reads as one modified line.
   */
  modifiedLines: number[];
}

export function layoutPanes(data: DiffViewData): Record<Side, PaneLayout> {
  const docs = {
    before: Text.of(data.before.text.split(/\r\n|\r|\n/)),
    after: Text.of(data.after.text.split(/\r\n|\r|\n/)),
  };
  const toPos = {
    before: offsetMapper(data.before.text),
    after: offsetMapper(data.after.text),
  };
  const spacers = spacersFor(data.result.alignment, docs.before.lines, docs.after.lines);

  const changesOn = (side: Side): PaneChange[] => {
    const other = otherSide(side);
    const toRange = (s: Side, range: TextRange): PaneRange => ({
      from: toPos[s](range.start),
      to: toPos[s](range.end),
    });
    return data.result.changes.flatMap((change) => {
      const range = change[side];
      if (!range) return [];
      const partner = change[other];
      const parts = change.parts?.flatMap((part) => {
        const partRange = part[side];
        return partRange ? [{ kind: part.kind, range: toRange(side, partRange) }] : [];
      });
      return [
        {
          change,
          range: toRange(side, range),
          ...(partner && { partner: toRange(other, partner) }),
          ...(parts && { parts }),
        },
      ];
    });
  };

  /** Code added on the after side shows as a bar on the before side, and removed code the other way. */
  const barsOn = (side: Side): Bar[] => {
    const kind = side === 'before' ? 'added' : 'removed';
    return data.result.changes
      .flatMap((change) => [change, ...(change.parts ?? [])])
      .filter((change) => change.kind === kind && !change.formatting)
      .flatMap((change) =>
        change.anchor === undefined ? [] : [{ at: toPos[side](change.anchor), kind }],
      );
  };

  const modifiedLines: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  // Lines as the engine counts them: CodeMirror adds an empty last line after a final line break.
  // An empty text has no lines at all, though CodeMirror shows one empty line.
  const realLines = (text: string, doc: Text) =>
    text === '' ? 0 : /[\r\n]$/.test(text) ? doc.lines - 1 : doc.lines;
  const lineCounts = {
    before: realLines(data.before.text, docs.before),
    after: realLines(data.after.text, docs.after),
  };
  for (const change of data.result.changes) {
    if (change.formatting || (change.kind !== 'added' && change.kind !== 'removed')) continue;
    const side: Side = change.kind === 'added' ? 'after' : 'before';
    const range = change[side];
    if (!range) continue;
    const first = docs[side].lineAt(toPos[side](range.start)).number - 1;
    const last = docs[side].lineAt(toPos[side](range.end)).number - 1;
    for (let line = first; line <= last; line++) {
      const other = counterpartLine(data.result.alignment, side, line, lineCounts);
      if (other !== undefined) modifiedLines[otherSide(side)].add(other + 1);
    }
  }

  return {
    before: {
      doc: docs.before,
      spacers: spacers.before,
      changes: changesOn('before'),
      bars: barsOn('before'),
      modifiedLines: [...modifiedLines.before],
    },
    after: {
      doc: docs.after,
      spacers: spacers.after,
      changes: changesOn('after'),
      bars: barsOn('after'),
      modifiedLines: [...modifiedLines.after],
    },
  };
}

/**
 * The line (0-based) shown next to `line` on the other side: its aligned partner, or the line at
 * the same height inside the same gap. Undefined when a spacer is shown there instead.
 */
export function counterpartLine(
  alignment: readonly [number, number][],
  side: Side,
  line: number,
  lineCounts: Record<Side, number>,
): number | undefined {
  const own: 0 | 1 = side === 'before' ? 0 : 1;
  const other: 0 | 1 = side === 'before' ? 1 : 0;
  let previous: readonly [number, number] = [-1, -1];
  let next: readonly [number, number] = [lineCounts.before, lineCounts.after];
  for (const pair of alignment) {
    if (pair[own] <= line) previous = pair;
    else {
      next = pair;
      break;
    }
  }
  if (previous[own] === line) return previous[other];
  const candidate = previous[other] + (line - previous[own]);
  return candidate < next[other] ? candidate : undefined;
}

/**
 * Pads the gaps between aligned line pairs so each pair sits at the same height: the side with
 * fewer lines in a gap gets blank lines at the end of the gap.
 */
export function spacersFor(
  alignment: readonly [number, number][],
  beforeLines: number,
  afterLines: number,
): Record<Side, Spacer[]> {
  const result: Record<Side, Spacer[]> = { before: [], after: [] };
  let previousBefore = -1;
  let previousAfter = -1;
  for (const [before, after] of [...alignment, [beforeLines, afterLines] as const]) {
    const gapBefore = before - previousBefore - 1;
    const gapAfter = after - previousAfter - 1;
    if (gapBefore < gapAfter) result.before.push({ line: before, count: gapAfter - gapBefore });
    else if (gapAfter < gapBefore) result.after.push({ line: after, count: gapBefore - gapAfter });
    previousBefore = before;
    previousAfter = after;
  }
  return result;
}

/**
 * The engine counts "\r\n" as two characters, as JavaScript strings do; CodeMirror counts any
 * line break as one. Converts engine offsets to CodeMirror positions.
 */
export function offsetMapper(text: string): (offset: number) => number {
  const carriageReturns = [...text.matchAll(/\r\n/g)].map((match) => match.index);
  if (carriageReturns.length === 0) return (offset) => offset;
  return (offset) => {
    let lo = 0;
    let hi = carriageReturns.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((carriageReturns[mid] as number) < offset) lo = mid + 1;
      else hi = mid;
    }
    return offset - lo;
  };
}
