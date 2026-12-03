// Layout of file blame in the gutter: lines grouped by commit, age colors, fixed-width text.
// No VS Code imports, so it can be tested on its own.

import type { BlameCommit, BlameLine } from '../git/blame';
import { type DateSource, shownTime } from '../text/dates';

/** Consecutive lines last changed by the same commit. Line numbers are 0-based, inclusive. */
export interface BlameGroup {
  startLine: number;
  endLine: number;
  commit: BlameCommit;
}

export function groupLines(lines: readonly (BlameLine | undefined)[]): BlameGroup[] {
  const groups: BlameGroup[] = [];
  lines.forEach((line, index) => {
    if (!line) return;
    const last = groups.at(-1);
    if (last && last.commit === line.commit && last.endLine === index - 1) last.endLine = index;
    else groups.push({ startLine: index, endLine: index, commit: line.commit });
  });
  return groups;
}

const DAY = 24 * 3600 * 1000;

/** Upper age limits of the color buckets; older lines get the last bucket. */
const AGE_LIMITS = [DAY, 7 * DAY, 30 * DAY, 90 * DAY, 180 * DAY, 365 * DAY, 730 * DAY];

/**
 * Colors of the age bar, newest first: from orange (changed today) through green to a dim blue
 * (older than two years). One more than AGE_LIMITS.
 */
export const AGE_COLORS = [
  'rgba(246, 106, 10, 0.9)',
  'rgba(232, 137, 12, 0.85)',
  'rgba(212, 160, 23, 0.8)',
  'rgba(154, 179, 74, 0.75)',
  'rgba(79, 174, 134, 0.7)',
  'rgba(58, 143, 196, 0.65)',
  'rgba(58, 111, 216, 0.55)',
  'rgba(90, 95, 138, 0.5)',
];

/** Index into AGE_COLORS. Uncommitted lines count as newest. */
export function ageBucket(commit: BlameCommit, now: number, source?: DateSource): number {
  if (commit.uncommitted) return 0;
  const age = now - shownTime(commit, source);
  const index = AGE_LIMITS.findIndex((limit) => age < limit);
  return index < 0 ? AGE_LIMITS.length : index;
}

/**
 * Text cut or padded to exactly `width` characters, so the code after it lines up (editor fonts
 * are monospaced). Pads with no-break spaces, which VS Code doesn't collapse.
 */
export function fitText(text: string, width: number): string {
  const chars = [...text];
  const fitted = chars.length > width ? `${chars.slice(0, width - 1).join('')}…` : text;
  return fitted + ' '.repeat(Math.max(0, width - [...fitted].length));
}

/** A position in a document: 0-based line and character. */
export interface TextPosition {
  line: number;
  character: number;
}

/**
 * The label line a mouse click hit, or undefined. VS Code doesn't report clicks on decoration
 * text, but a click on a label puts the cursor at the start of its line. So a single cursor at
 * character 0 of a line that shows a label counts as a click on that label. Empty lines are
 * skipped: a click anywhere on them puts the cursor at character 0.
 */
export function clickedLabelLine(
  selections: readonly { start: TextPosition; end: TextPosition }[],
  labelLines: ReadonlySet<number> | ReadonlyMap<number, unknown>,
  lineLength: (line: number) => number,
): number | undefined {
  if (selections.length !== 1) return undefined;
  const { start, end } = selections[0] as { start: TextPosition; end: TextPosition };
  if (start.line !== end.line || start.character !== 0 || end.character !== 0) return undefined;
  if (!labelLines.has(start.line) || lineLength(start.line) === 0) return undefined;
  return start.line;
}
