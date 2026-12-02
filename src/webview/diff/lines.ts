// Line-level views of a diff: which lines changed, which unchanged blocks to collapse, and the
// inline layout (one column). No DOM code, so it can be tested on its own.
import { Text } from '@codemirror/state';
import type { DiffViewData, DiffViewSettings } from '../../protocol/messages';
import { counterpartLine, type PaneLayout, type PaneRange, type Side } from './layout';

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
 * The lines (0-based) with something to show on each side: visible changes, lines shown next to
 * added or removed lines, and changed line endings.
 */
export function changedLines(
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, EndingChange[]>,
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
 * The kind of each colored line on each side, by line number (1-based). Lines with only
 * formatting changes aren't colored.
 */
export function lineKinds(
  layouts: Record<Side, PaneLayout>,
  alignment: readonly [number, number][],
  endings: Record<Side, readonly EndingChange[]>,
  lineCounts: Record<Side, number>,
): Record<Side, Map<number, LineKind>> {
  const sides = ['before', 'after'] as const;
  /** Lines (0-based) with an edit, and lines with moved code. An edit wins over a move. */
  const edited: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  const moved: Record<Side, Set<number>> = { before: new Set(), after: new Set() };
  for (const side of sides) {
    const { doc, changes, modifiedLines } = layouts[side];
    for (const { change, range } of changes) {
      if (range.to <= range.from || change.formatting) continue;
      const lines = change.kind === 'moved' ? moved[side] : edited[side];
      const first = doc.lineAt(range.from).number - 1;
      const last = doc.lineAt(range.to).number - 1;
      for (let line = first; line <= last; line++) lines.add(line);
    }
    // Lines shown next to an edit, and changed line endings, unless the line has moved code.
    const extra = [...modifiedLines.map((line) => line - 1), ...endings[side].map((e) => e.line)];
    for (const line of extra) {
      if (line < doc.lines && !moved[side].has(line)) edited[side].add(line);
    }
  }

  const kinds: Record<Side, Map<number, LineKind>> = { before: new Map(), after: new Map() };
  const oneSided = (side: Side): LineKind => (side === 'before' ? 'removed' : 'added');
  for (const hunk of hunksOf(inlineLines(alignment, edited, lineCounts))) {
    const both =
      hunk.before.some((line) => edited.before.has(line)) &&
      hunk.after.some((line) => edited.after.has(line));
    for (const side of sides) {
      for (const line of hunk[side]) {
        if (edited[side].has(line)) kinds[side].set(line + 1, both ? 'changed' : oneSided(side));
      }
    }
  }
  for (const side of sides) {
    // Lines outside the engine's line count, such as the empty line after a final line break.
    for (const line of edited[side]) {
      if (!kinds[side].has(line + 1)) kinds[side].set(line + 1, oneSided(side));
    }
    for (const line of moved[side]) {
      if (!edited[side].has(line)) kinds[side].set(line + 1, 'moved');
    }
  }
  return kinds;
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

/** Blocks to hide in the inline view: runs of unchanged lines (0-based inline lines, inclusive). */
export function inlineFolds(lines: readonly InlineLine[], context: number): LineSpan[] {
  const spans: LineSpan[] = [];
  let index = 0;
  while (index < lines.length) {
    if (lines[index]?.kind !== 'context') {
      index++;
      continue;
    }
    const start = index;
    while (index < lines.length && lines[index]?.kind === 'context') index++;
    const span = foldSpan(index - start, start === 0, index === lines.length, context);
    if (span) spans.push({ from: start + span[0], to: start + span[1] - 1 });
  }
  return spans;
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
  const own: 0 | 1 = side === 'before' ? 0 : 1;
  const other: 0 | 1 = side === 'before' ? 1 : 0;
  const otherFirst = hunk[side === 'before' ? 'after' : 'before'][0] ?? 0;
  const next = alignment.find((pair) => pair[other] > otherFirst);
  return { spacer: next ? next[own] : docLines };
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
