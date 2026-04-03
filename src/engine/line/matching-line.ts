// Finding a line of one version of a file in another version, such as the line of an old
// commit's version in the working tree.
import { diffLines } from './histogram';

/**
 * The line (0-based) of `to` that matches line `line` of `from`. An unchanged line keeps its
 * place among the unchanged lines around it. A line inside a changed block goes to the line at the
 * same place in the block's new lines, or to the block's last new line when the block has fewer
 * lines; a removed block goes to the line after it. The result is a line of `to`, or 0 when `to`
 * has no lines.
 */
export function matchingLine(from: readonly string[], to: readonly string[], line: number): number {
  const last = Math.max(0, to.length - 1);
  let shift = 0;
  for (const hunk of diffLines(from, to)) {
    if (line < hunk.beforeStart) break;
    if (line < hunk.beforeEnd) {
      const newLines = hunk.afterEnd - hunk.afterStart;
      const inBlock = Math.min(line - hunk.beforeStart, Math.max(0, newLines - 1));
      return Math.min(hunk.afterStart + inBlock, last);
    }
    shift = hunk.afterEnd - hunk.beforeEnd;
  }
  return Math.max(0, Math.min(line + shift, last));
}
