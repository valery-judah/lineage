// Applying some of a file's changed lines: the core of staging, unstaging, and discarding lines.
// No VS Code imports, so it can be tested on its own.
import { diffLines } from '../../engine/line/histogram';

/** Line numbers (0-based) picked on each side of a diff. */
export interface LineSelection {
  before: readonly number[];
  after: readonly number[];
}

/**
 * Splits text into lines that keep their line endings, so joining them gives the text back.
 * The last line has no line ending when the text doesn't end with one.
 */
export function splitKeepingEndings(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
}

const withoutEnding = (line: string) => line.replace(/(?:\r\n|\r|\n)$/, '');

/**
 * Compares `before` and `after` line by line (line endings don't count) and applies only the
 * picked changed lines. Lines a line diff finds unchanged are kept whatever is picked.
 *
 * - "forward" starts from `before`: picked removed lines are removed, picked added lines are
 *   added. Staging: index + picked lines of the working copy → new index.
 * - "reverse" starts from `after`: picked removed lines come back, picked added lines go away.
 *   Discarding (working copy → new working copy) and unstaging (index → new index).
 *
 * In a changed block, the old lines that stay come before the new lines that are added, as in
 * a unified diff.
 */
export function applyLines(
  before: string,
  after: string,
  selection: LineSelection,
  direction: 'forward' | 'reverse',
): string {
  const a = splitKeepingEndings(before);
  const b = splitKeepingEndings(after);
  const pickedBefore = new Set(selection.before);
  const pickedAfter = new Set(selection.after);
  const forward = direction === 'forward';
  const output: string[] = [];

  const push = (line: string) => {
    // A line without a line ending (the old last line) gets one when another line follows it.
    const previous = output.at(-1);
    if (previous !== undefined && withoutEnding(previous) === previous) {
      output[output.length - 1] = previous + lineEndingOf(before || after);
    }
    output.push(line);
  };

  let i = 0;
  let j = 0;
  const end = {
    beforeStart: a.length,
    beforeEnd: a.length,
    afterStart: b.length,
    afterEnd: b.length,
  };
  for (const hunk of [...diffLines(a.map(withoutEnding), b.map(withoutEnding)), end]) {
    // Unchanged lines: from the side the result starts from.
    while (i < hunk.beforeStart && j < hunk.afterStart) {
      push((forward ? a[i] : b[j]) as string);
      i++;
      j++;
    }
    for (let line = hunk.beforeStart; line < hunk.beforeEnd; line++) {
      // A removed line stays (forward) unless picked, or comes back (reverse) only if picked.
      if (pickedBefore.has(line) !== forward) push(a[line] as string);
    }
    for (let line = hunk.afterStart; line < hunk.afterEnd; line++) {
      // An added line is added (forward) only if picked, or stays (reverse) unless picked.
      if (pickedAfter.has(line) === forward) push(b[line] as string);
    }
    i = hunk.beforeEnd;
    j = hunk.afterEnd;
  }
  return output.join('');
}

/** The text's first line ending, or "\n" when it has none. */
function lineEndingOf(text: string): string {
  return /\r\n|\r|\n/.exec(text)?.[0] ?? '\n';
}
