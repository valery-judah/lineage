// Line-level views of a diff: which lines changed, which unchanged blocks to collapse, and the
// inline layout (one column). No DOM code, so it can be tested on its own.
import { Text } from '@codemirror/state';
import type { DiffViewData, DiffViewSettings, LineRange } from '../../protocol/messages';
import { counterpartLine, otherSide, type PaneLayout, type PaneRange, type Side } from './layout';

const SIDES = ['before', 'after'] as const;

/** What each line ends with: "\n", "\r\n", "\r", or "" for the last line. One entry per line. */
export function lineTerminators(text: string): string[] {
  const result: string[] = [];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) result.push(match[0]);
  result.push('');
  return result;
}

export function endingLabel(terminator: string): string {
  if (terminator === '\r\n') return 'CRLF';
  if (terminator === '\n') return 'LF';
  if (terminator === '\r') return 'CR';
  return 'No newline';
}

/** A line whose line ending differs from its partner's, with the label to show. */
export interface EndingChange {
  /** 0-based. */
  line: number;
  label: string;
}

/**
 * Aligned lines whose line endings differ, including a final newline on one side only. Empty
 * when line endings are ignored.
 */
export function endingChanges(
  data: DiffViewData,
  settings: Pick<DiffViewSettings, 'ignoreLineEndings'>,
): Record<Side, EndingChange[]> {
  const result: Record<Side, EndingChange[]> = { before: [], after: [] };
  if (settings.ignoreLineEndings) return result;
  const before = lineTerminators(data.before.text);
  const after = lineTerminators(data.after.text);
  for (const [b, a] of data.result.alignment) {
    const left = before[b] ?? '';
    const right = after[a] ?? '';
    if (left === right) continue;
    result.before.push({ line: b, label: endingLabel(left) });
    result.after.push({ line: a, label: endingLabel(right) });
  }
  return result;
}

/** Lines the engine counts: an empty text has none, and a final line break doesn't start a line. */
export function realLineCount(text: string, doc: Text): number {
  if (text === '') return 0;
  return /[\r\n]$/.test(text) ? doc.lines - 1 : doc.lines;
}

/**
 * True when the diff shows an added or a deleted file: one version has no file, so every line is
 * new or every line is gone. Its lines aren't colored; that side's header says it has no file.
 */
export function isAddedOrDeletedFile(data: Pick<DiffViewData, 'before' | 'after'>): boolean {
  return (data.before.missing === true) !== (data.after.missing === true);
}

/**
 * The lines (0-based) with something to show on each side: visible changes, lines shown next to
 * added or removed lines, and changed line endings.
 */
export function changedLines(
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, readonly EndingChange[]>,
  settings: Pick<DiffViewSettings, 'showFormatting'>,
): Record<Side, Set<number>> {
  const result: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  for (const side of ['before', 'after'] as const) {
    const { doc, changes, modifiedLines } = layouts[side];
    const lines = result[side];
    for (const { change, range } of changes) {
      if (change.formatting && !settings.showFormatting) continue;
      const first = doc.lineAt(range.from).number - 1;
      const last = doc.lineAt(range.to).number - 1;
      for (let line = first; line <= last; line++) lines.add(line);
    }
    for (const line of modifiedLines) lines.add(line - 1);
    for (const { line } of endings[side]) lines.add(line);
  }
  return result;
}

/**
 * How a line of the side by side view is colored, as in PyCharm: a block with lines on both
 * sides is "changed"; a block with lines on one side only is "added" or "removed". Lines with
 * only moved code are "moved".
 */
export type LineKind = 'added' | 'removed' | 'changed' | 'moved';

/**
 * The kind of each colored line on each side, by line number (1-based). Every line of a block
 * (see `diffBlocks`) has the block's kind, so the colors cover the same lines as the shape
 * between the sides, as in PyCharm: blank lines in the block too. Lines with only moved code are
 * "moved". Lines with only formatting changes are colored only inside a block.
 */
export function lineKinds(
  layouts: Record<Side, PaneLayout>,
  alignment: readonly [number, number][],
  endings: Record<Side, readonly EndingChange[]>,
  lineCounts: Record<Side, number>,
): Record<Side, Map<number, LineKind>> {
  const colored = coloredLines(layouts, endings);
  const { edited, moved } = colored;
  const kinds: Record<Side, Map<number, LineKind>> = { before: new Map(), after: new Map() };
  for (const block of blocksOf(colored, alignment, lineCounts)) {
    for (const side of SIDES) {
      for (let line = block[side].start; line < block[side].end; line++) {
        kinds[side].set(line + 1, moved[side].has(line) ? 'moved' : block.kind);
      }
    }
  }
  for (const side of SIDES) {
    // Lines outside the engine's line count, such as the empty line after a final line break.
    for (const line of edited[side]) {
      if (!kinds[side].has(line + 1)) {
        kinds[side].set(line + 1, side === 'before' ? 'removed' : 'added');
      }
    }
    for (const line of moved[side]) {
      if (!kinds[side].has(line + 1)) kinds[side].set(line + 1, 'moved');
    }
  }
  return kinds;
}

/**
 * The colored lines (0-based) of each side: lines with an edit, and lines with moved code only.
 * A line that keeps code of its own next to moved code, such as `return round(x * y - d)` after
 * `x * y` moved into a variable, counts as edited. Lines with only formatting changes aren't
 * colored.
 */
function coloredLines(
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, readonly EndingChange[]>,
): { edited: Record<Side, Set<number>>; moved: Record<Side, Set<number>> } {
  /** An edit wins over a move. */
  const edited: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  const moved: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  for (const side of SIDES) {
    const { doc, changes, modifiedLines } = layouts[side];
    for (const { change, range } of changes) {
      if (range.to <= range.from || change.formatting) continue;
      const first = doc.lineAt(range.from).number - 1;
      const last = doc.lineAt(range.to).number - 1;
      for (let line = first; line <= last; line++) {
        const movedLine = change.kind === 'moved' && coversLine(doc, line + 1, range);
        (movedLine ? moved : edited)[side].add(line);
      }
    }
    // Lines shown next to an edit, and changed line endings, unless the line has moved code.
    const extra = [...modifiedLines.map((line) => line - 1), ...endings[side].map((e) => e.line)];
    for (const line of extra) {
      if (line < doc.lines && !moved[side].has(line)) edited[side].add(line);
    }
  }
  for (const side of SIDES) {
    for (const line of edited[side]) moved[side].delete(line);
  }
  return { edited, moved };
}

/**
 * True when `range` covers all the text of a line (1-based) except its indentation, trailing
 * spaces, and a `;` or `,` at its end, which goes with the code before it (a reordered field
 * `createdAt: Date;`). A blank line inside the range counts as covered.
 */
export function coversLine(doc: Text, number: number, range: PaneRange): boolean {
  const { from, text } = doc.line(number);
  const start = from + text.length - text.trimStart().length;
  const end = from + text.replace(/[\s;,]+$/, '').length;
  return range.from <= start && range.to >= Math.max(start, end);
}

/** One line's share of a highlighted range (positions in the same doc). */
export interface HighlightPiece {
  from: number;
  to: number;
  /** Color the whole line, edge to edge. */
  wholeLine: boolean;
  /** The range goes on past the end of the line, so the color reaches the right edge. */
  toEdge: boolean;
}

/**
 * How a range of changed words is colored line by line, as in PyCharm: where the range goes on
 * past the end of a line, the color reaches the right edge, and a line the range covers from
 * start to end (such as a blank line inside it) is colored edge to edge. With `wholeLines`, a
 * range of whole lines (indentation and trailing spaces aside), such as a line added inside a
 * changed block, is colored edge to edge too.
 */
export function highlightPieces(
  doc: Text,
  from: number,
  to: number,
  wholeLines: boolean,
): HighlightPiece[] {
  const first = doc.lineAt(from);
  const last = doc.lineAt(to);
  const whole =
    wholeLines &&
    first.text.slice(0, from - first.from).trim() === '' &&
    last.text.slice(to - last.from).trim() === '';
  const pieces: HighlightPiece[] = [];
  for (let number = first.number; number <= last.number; number++) {
    const line = doc.line(number);
    const pieceFrom = Math.max(from, line.from);
    const pieceTo = Math.min(to, line.to);
    const toEdge = to > line.to;
    const wholeLine = whole || (pieceFrom === line.from && toEdge);
    if (pieceTo > pieceFrom || wholeLine || toEdge) {
      pieces.push({ from: pieceFrom, to: pieceTo, wholeLine, toEdge });
    }
  }
  return pieces;
}

/**
 * A block with no lines on one side, where a thin line on that side shows where its lines would
 * be: above `line` (0-based), or below the last line when `line` is past it.
 */
export interface Insertion {
  line: number;
  kind: LineKind;
}

/** The line (1-based) whose edge shows an insertion, and the classes that draw it. */
export function insertionMark(
  insertion: Insertion,
  docLines: number,
): { line: number; className: string } {
  const below = insertion.line >= docLines;
  return {
    line: below ? docLines : insertion.line + 1,
    className: `${below ? 'cm-diff-insert-below' : 'cm-diff-insert'} cm-diff-insert-${insertion.kind}`,
  };
}

export type { LineRange };

/**
 * A changed block, for the shapes that connect its two sides: its lines on each side (an empty
 * range on a side where it has none), and its color. A block with edits is "changed" when it has
 * lines on both sides, as in PyCharm, even when one side has only blank lines; it's "added" or
 * "removed" when it has lines on one side only. Lines with moved code don't count there. A block
 * with only moved code is "moved".
 */
export interface DiffBlock {
  kind: LineKind;
  before: LineRange;
  after: LineRange;
}

export function diffBlocks(
  layouts: Record<Side, PaneLayout>,
  alignment: readonly [number, number][],
  endings: Record<Side, readonly EndingChange[]>,
  lineCounts: Record<Side, number>,
): DiffBlock[] {
  return blocksOf(coloredLines(layouts, endings), alignment, lineCounts);
}

/** The blocks from the colored lines (see `coloredLines`). */
function blocksOf(
  { edited, moved }: ReturnType<typeof coloredLines>,
  alignment: readonly [number, number][],
  lineCounts: Record<Side, number>,
): DiffBlock[] {
  const colored: Record<Side, Set<number>> = {
    before: new Set([...edited.before, ...moved.before]),
    after: new Set([...edited.after, ...moved.after]),
  };
  return hunksOf(inlineLines(alignment, colored, lineCounts)).map((hunk) => {
    const hasEdits = SIDES.some((side) => hunk[side].some((line) => edited[side].has(line)));
    const linesOn = (side: Side) => hunk[side].some((line) => !moved[side].has(line));
    const kind: LineKind = !hasEdits
      ? 'moved'
      : linesOn('before') && linesOn('after')
        ? 'changed'
        : linesOn('after')
          ? 'added'
          : 'removed';
    const range = (side: Side): LineRange => {
      const lines = hunk[side];
      const first = lines[0];
      if (first !== undefined) return { start: first, end: (lines.at(-1) as number) + 1 };
      const other = otherSide(side);
      const at = insertionLine(alignment, other, hunk[other][0] ?? 0, lineCounts[side]);
      return { start: at, end: at };
    };
    return { kind, before: range('before'), after: range('after') };
  });
}

/**
 * The line (0-based) of each side at one place in the diff, from line `line` of `side`: the other
 * side's line next to it, or the line its code would come before.
 */
export function linesAt(
  alignment: readonly [number, number][],
  side: Side,
  line: number,
  lineCounts: Record<Side, number>,
): Record<Side, number> {
  const other = otherSide(side);
  const partner =
    counterpartLine(alignment, side, line, lineCounts) ??
    insertionLine(alignment, side, line, lineCounts[other]);
  return side === 'before' ? { before: line, after: partner } : { before: partner, after: line };
}

/**
 * Where a line of one side that has no partner sits on the other side: the other side's line
 * (0-based) it comes before, the next aligned one, or `otherLines` past the end.
 */
export function insertionLine(
  alignment: readonly [number, number][],
  side: Side,
  line: number,
  otherLines: number,
): number {
  const own: 0 | 1 = side === 'before' ? 0 : 1;
  const other: 0 | 1 = side === 'before' ? 1 : 0;
  const next = alignment.find((pair) => pair[own] > line);
  return next ? next[other] : otherLines;
}

/**
 * Where the two sides line up, for scrolling them together when they aren't padded: pairs of
 * positions in lines from the top ([before, after]; 2.5 is the middle of the third line). Each
 * aligned line pair gives its top and bottom; the sides end together.
 */
export function syncPoints(
  alignment: readonly [number, number][],
  lineCounts: Record<Side, number>,
): [number, number][] {
  const points: [number, number][] = [[0, 0]];
  const add = (b: number, a: number) => {
    const last = points.at(-1) as [number, number];
    if (last[0] !== b || last[1] !== a) points.push([b, a]);
  };
  for (const [b, a] of alignment) {
    add(b, a);
    add(b + 1, a + 1);
  }
  const last = points.at(-1) as [number, number];
  add(Math.max(lineCounts.before, last[0]), Math.max(lineCounts.after, last[1]));
  return points;
}

/**
 * Maps a position in lines on one side to the other side, through `points` (from `syncPoints`):
 * aligned lines map to each other, and positions in between are spread evenly. Where one side
 * has no lines (an added or removed block), the other side's block is passed over at once.
 */
export function mapLine(points: readonly [number, number][], from: Side, line: number): number {
  const own: 0 | 1 = from === 'before' ? 0 : 1;
  const other: 0 | 1 = from === 'before' ? 1 : 0;
  // The last point at or above the line, and the one after it.
  let low = 0;
  let high = points.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((points[mid] as [number, number])[own] <= line) low = mid;
    else high = mid - 1;
  }
  const p = points[low] as [number, number];
  const q = points[low + 1];
  if (!q || p[own] > line) return p[other] + (line - p[own]);
  const span = q[own] - p[own];
  return p[other] + ((line - p[own]) / span) * (q[other] - p[other]);
}

/** Lines (1-based, inclusive) of one kind, for a mark on the scrollbar. */
export interface KindSpan {
  from: number;
  to: number;
  kind: LineKind;
}

/** Runs of neighboring lines of the same kind. */
export function kindSpans(kinds: ReadonlyMap<number, LineKind>): KindSpan[] {
  const spans: KindSpan[] = [];
  for (const line of [...kinds.keys()].sort((a, b) => a - b)) {
    const kind = kinds.get(line) as LineKind;
    const last = spans.at(-1);
    if (last && last.kind === kind && last.to === line - 1) last.to = line;
    else spans.push({ from: line, to: line, kind });
  }
  return spans;
}

/** Hidden blocks must hide at least this many lines; a smaller one isn't worth a click. */
export const MIN_FOLDED_LINES = 3;

/**
 * Which part of a run of unchanged lines to hide, keeping `context` lines next to changes.
 * Returns [from, to) offsets inside the run, or undefined when too little would be hidden.
 */
export function foldSpan(
  length: number,
  atStart: boolean,
  atEnd: boolean,
  context: number,
): [number, number] | undefined {
  const from = atStart ? 0 : context;
  const to = atEnd ? length : length - context;
  return to - from >= MIN_FOLDED_LINES ? [from, to] : undefined;
}

/** Lines (0-based, inclusive). */
export interface LineSpan {
  from: number;
  to: number;
}

/** A hidden block of unchanged code: the same number of lines on both sides. */
export interface FoldRegion {
  before: LineSpan;
  after: LineSpan;
}

/**
 * Blocks to hide in the side-by-side view: runs of aligned, unchanged line pairs. A run has no
 * padding inside it, so both sides hide the same height.
 */
export function sideBySideFolds(
  alignment: readonly [number, number][],
  changed: Record<Side, Set<number>>,
  lineCounts: Record<Side, number>,
  context: number,
): FoldRegion[] {
  const regions: FoldRegion[] = [];
  let start: readonly [number, number] | undefined;
  let length = 0;
  const close = () => {
    if (!start) return;
    const [b0, a0] = start;
    const atStart = b0 === 0 && a0 === 0;
    const atEnd = b0 + length === lineCounts.before && a0 + length === lineCounts.after;
    const span = foldSpan(length, atStart, atEnd, context);
    if (span) {
      regions.push({
        before: { from: b0 + span[0], to: b0 + span[1] - 1 },
        after: { from: a0 + span[0], to: a0 + span[1] - 1 },
      });
    }
    start = undefined;
    length = 0;
  };
  for (const pair of alignment) {
    const [b, a] = pair;
    const unchanged = !changed.before.has(b) && !changed.after.has(a);
    if (unchanged && start && b === start[0] + length && a === start[1] + length) {
      length++;
      continue;
    }
    close();
    if (unchanged) {
      start = pair;
      length = 1;
    }
  }
  close();
  return regions;
}

/**
 * One line of the inline view. Unchanged lines appear once (from the "after" side); a changed
 * block shows its old lines, then its new lines.
 */
export interface InlineLine {
  kind: 'context' | 'removed' | 'added';
  /** The line's number on each side (0-based), when it has one there. */
  before?: number;
  after?: number;
}

export function inlineLines(
  alignment: readonly [number, number][],
  changed: Record<Side, Set<number>>,
  lineCounts: Record<Side, number>,
): InlineLine[] {
  const lines: InlineLine[] = [];
  let hunkBefore: number[] = [];
  let hunkAfter: number[] = [];
  let visible = false;
  const flush = () => {
    if (visible) {
      for (const before of hunkBefore) lines.push({ kind: 'removed', before });
      for (const after of hunkAfter) lines.push({ kind: 'added', after });
    } else {
      // Nothing to show in the block (such as formatting changes while they're hidden): show the
      // new version as unchanged code.
      for (const after of hunkAfter) lines.push({ kind: 'context', after });
    }
    hunkBefore = [];
    hunkAfter = [];
    visible = false;
  };

  let previousBefore = -1;
  let previousAfter = -1;
  const end: [number, number] = [lineCounts.before, lineCounts.after];
  for (const [b, a] of [...alignment, end]) {
    for (let line = previousBefore + 1; line < b; line++) {
      hunkBefore.push(line);
      if (changed.before.has(line)) visible = true;
    }
    for (let line = previousAfter + 1; line < a; line++) {
      hunkAfter.push(line);
      if (changed.after.has(line)) visible = true;
    }
    if (b === end[0] && a === end[1]) break;
    if (!changed.before.has(b) && !changed.after.has(a)) {
      flush();
      lines.push({ kind: 'context', before: b, after: a });
    } else {
      hunkBefore.push(b);
      hunkAfter.push(a);
      visible = true;
    }
    previousBefore = b;
    previousAfter = a;
  }
  flush();
  return lines;
}

/**
 * Blocks to hide in the inline view: runs of unchanged lines (0-based inline lines, inclusive).
 * Lines in `kept` aren't hidden.
 */
export function inlineFolds(
  lines: readonly InlineLine[],
  context: number,
  kept: ReadonlySet<number> = new Set(),
): LineSpan[] {
  const spans: LineSpan[] = [];
  const foldable = (index: number) => lines[index]?.kind === 'context' && !kept.has(index);
  let index = 0;
  while (index < lines.length) {
    if (!foldable(index)) {
      index++;
      continue;
    }
    const start = index;
    while (index < lines.length && foldable(index)) index++;
    const span = foldSpan(index - start, start === 0, index === lines.length, context);
    if (span) spans.push({ from: start + span[0], to: start + span[1] - 1 });
  }
  return spans;
}

/** The lines a line history follows, on each side (see `DiffInput.followedLines`). */
export type FollowedLines = DiffViewData['followedLines'];

/** True when line `line` (0-based) of `side` is one a line history follows. */
export function isFollowed(followed: FollowedLines, side: Side, line: number): boolean {
  const range = followed?.[side];
  return range !== undefined && range.start <= line && line < range.end;
}

/** `changed` with the followed lines added, for folding: neither is hidden as unchanged code. */
export function keptLines(
  changed: Record<Side, Set<number>>,
  followed: FollowedLines,
): Record<Side, Set<number>> {
  if (!followed) return changed;
  const kept = { before: new Set(changed.before), after: new Set(changed.after) };
  for (const side of SIDES) {
    const range = followed[side];
    if (range) for (let line = range.start; line < range.end; line++) kept[side].add(line);
  }
  return kept;
}

/** The inline lines (0-based) that show followed lines. */
export function followedInlineLines(
  lines: readonly InlineLine[],
  followed: FollowedLines,
): Set<number> {
  const result = new Set<number>();
  if (!followed) return result;
  for (const [index, line] of lines.entries()) {
    const shown =
      line.kind === 'removed'
        ? isFollowed(followed, 'before', line.before as number)
        : isFollowed(followed, 'after', line.after as number);
    if (shown) result.add(index);
  }
  return result;
}

/** The inline view's text, and how positions on each side map into it. */
export interface InlineDoc {
  doc: Text;
  lines: InlineLine[];
  /** Inline line (0-based) of each side's line, for the lines shown from that side. */
  lineOf: Record<Side, Map<number, number>>;
  /** A range on one side → the parts of it shown in the inline view, one per line. */
  mapRange(side: Side, from: number, to: number): PaneRange[];
}

export function inlineDoc(lines: InlineLine[], docs: Record<Side, Text>): InlineDoc {
  const texts: string[] = [];
  const lineOf: Record<Side, Map<number, number>> = { before: new Map(), after: new Map() };
  for (const [index, line] of lines.entries()) {
    const side: Side = line.kind === 'removed' ? 'before' : 'after';
    const source = (side === 'before' ? line.before : line.after) as number;
    texts.push(docs[side].line(source + 1).text);
    lineOf[side].set(source, index);
  }
  const doc = Text.of(texts.length > 0 ? texts : ['']);

  const mapRange = (side: Side, from: number, to: number): PaneRange[] => {
    const sideDoc = docs[side];
    const parts: PaneRange[] = [];
    const first = sideDoc.lineAt(from).number;
    const last = sideDoc.lineAt(to).number;
    for (let number = first; number <= last; number++) {
      const index = lineOf[side].get(number - 1);
      if (index === undefined) continue;
      const sideLine = sideDoc.line(number);
      const inlineLine = doc.line(index + 1);
      const start = Math.max(from, sideLine.from) - sideLine.from;
      const end = Math.min(to, sideLine.to) - sideLine.from;
      if (end >= start) parts.push({ from: inlineLine.from + start, to: inlineLine.from + end });
    }
    return parts;
  };

  return { doc, lines, lineOf, mapRange };
}

/** A changed block: its lines on each side (0-based), which one click stages or discards. */
export interface Hunk {
  before: number[];
  after: number[];
}

export interface InlineHunk extends Hunk {
  /** The block's first line in the inline layout (0-based). */
  start: number;
}

/** The changed blocks of the inline layout: runs of lines that aren't unchanged. */
export function hunksOf(lines: readonly InlineLine[]): InlineHunk[] {
  const hunks: InlineHunk[] = [];
  let current: InlineHunk | undefined;
  for (const [index, line] of lines.entries()) {
    if (line.kind === 'context') {
      current = undefined;
      continue;
    }
    if (!current) {
      current = { before: [], after: [], start: index };
      hunks.push(current);
    }
    if (line.kind === 'removed' && line.before !== undefined) current.before.push(line.before);
    if (line.kind === 'added' && line.after !== undefined) current.after.push(line.after);
  }
  return hunks;
}

/**
 * What each block's button acts on. Moved code shows as two blocks (where it was and where it
 * is); acting on one also acts on the other, so the code isn't staged twice or lost. `moves`
 * lists each move's lines on both sides.
 */
export function hunkActionLines(hunks: readonly Hunk[], moves: readonly Hunk[]): Hunk[] {
  const group = hunks.map((_, index) => index);
  const find = (index: number): number => {
    while (group[index] !== index) index = group[index] as number;
    return index;
  };
  const hunkOf = { before: new Map<number, number>(), after: new Map<number, number>() };
  for (const [index, hunk] of hunks.entries()) {
    for (const line of hunk.before) hunkOf.before.set(line, index);
    for (const line of hunk.after) hunkOf.after.set(line, index);
  }
  for (const move of moves) {
    const linked = [
      ...move.before.map((line) => hunkOf.before.get(line)),
      ...move.after.map((line) => hunkOf.after.get(line)),
    ].filter((index): index is number => index !== undefined);
    for (const index of linked.slice(1)) group[find(index)] = find(linked[0] as number);
  }
  return hunks.map((_, index) => {
    const members = hunks.filter((__, other) => find(other) === find(index));
    return {
      before: members.flatMap((member) => member.before),
      after: members.flatMap((member) => member.after),
    };
  });
}

/**
 * Where a block's controls go on one side of the side by side view: its first line there
 * (1-based), or, when it has no lines on that side, the blank lines drawn in their place,
 * identified by the spacer's `line` (see `Spacer`). `docLines` is that side's line count in
 * CodeMirror, which places a spacer after the last line there.
 */
export function blockPlace(
  hunk: Hunk,
  side: Side,
  alignment: readonly [number, number][],
  docLines: number,
): { line: number } | { spacer: number } {
  const first = hunk[side][0];
  if (first !== undefined) return { line: first + 1 };
  // The block is all in a gap between aligned lines, so the spacer is drawn before the next
  // aligned line on this side.
  const other = otherSide(side);
  return { spacer: insertionLine(alignment, other, hunk[other][0] ?? 0, docLines) };
}

/**
 * Lines picked in one pane of the side-by-side view, as whole rows: each picked line with the
 * line shown next to it, so picking a changed line picks both its old and new version.
 */
export function rowSelection(
  alignment: readonly [number, number][],
  side: Side,
  lines: readonly number[],
  lineCounts: Record<Side, number>,
): Hunk {
  const counterparts = lines
    .map((line) => counterpartLine(alignment, side, line, lineCounts))
    .filter((line): line is number => line !== undefined);
  return side === 'before'
    ? { before: [...lines], after: counterparts }
    : { before: counterparts, after: [...lines] };
}

/** The lines of each moved block on both sides (0-based), for `hunkActionLines`. */
export function moveLines(layouts: Record<Side, PaneLayout>): Hunk[] {
  const linesOf = (side: Side, range: PaneRange) => {
    const doc = layouts[side].doc;
    const first = doc.lineAt(range.from).number - 1;
    const last = doc.lineAt(range.to).number - 1;
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  };
  return layouts.before.changes
    .filter(({ change, partner }) => change.kind === 'moved' && !change.formatting && partner)
    .map(({ range, partner }) => ({
      before: linesOf('before', range),
      after: linesOf('after', partner as PaneRange),
    }));
}
