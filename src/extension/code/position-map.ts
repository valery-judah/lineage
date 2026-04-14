// Moves positions between two versions of a file: a diff side's text and the file as VS Code has
// it open, whose language features answer for both. Only lines that are the same in both
// versions, or differ only in indentation, have a position in the other. No VS Code imports.
import { diffLines } from '../../engine/line/histogram';
import type { TextPosition, TextSpan } from '../../protocol/messages';

/** Splits text into lines as VS Code and the diff's panes do: at "\r\n", "\r", or "\n". */
export function codeLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

export interface PositionMap {
  /** The same place in the second version, or undefined when its line changed. */
  forward(position: TextPosition): TextPosition | undefined;
  /** The same place in the first version, or undefined when its line changed. */
  backward(position: TextPosition): TextPosition | undefined;
}

/** Maps positions between two identical texts. */
export const identityMap: PositionMap = {
  forward: (position) => position,
  backward: (position) => position,
};

const indentOf = (line: string) => line.length - line.trimStart().length;

/**
 * Pairs the lines of `from` and `to` that are the same: the lines a line diff keeps, and inside
 * each changed block, the lines that differ only in the whitespace around them, in order.
 */
export function positionMap(from: readonly string[], to: readonly string[]): PositionMap {
  const forwardLines = new Int32Array(from.length).fill(-1);
  const backwardLines = new Int32Array(to.length).fill(-1);
  const pair = (a: number, b: number) => {
    forwardLines[a] = b;
    backwardLines[b] = a;
  };
  let a = 0;
  let b = 0;
  for (const hunk of diffLines(from, to)) {
    for (; a < hunk.beforeStart; a++, b++) pair(a, b);
    // Re-indented lines, such as code moved into a block: each old line takes the next new line
    // with the same text.
    let next = hunk.afterStart;
    for (let line = hunk.beforeStart; line < hunk.beforeEnd; line++) {
      const text = (from[line] as string).trim();
      if (text === '') continue;
      for (let other = next; other < hunk.afterEnd; other++) {
        if ((to[other] as string).trim() === text) {
          pair(line, other);
          next = other + 1;
          break;
        }
      }
    }
    a = hunk.beforeEnd;
    b = hunk.afterEnd;
  }
  for (; a < from.length && b < to.length; a++, b++) pair(a, b);

  const move = (
    position: TextPosition,
    lines: Int32Array,
    source: readonly string[],
    target: readonly string[],
  ): TextPosition | undefined => {
    const line = lines[position.line];
    if (line === undefined || line < 0) return undefined;
    const sourceText = source[position.line] as string;
    const targetText = target[line] as string;
    if (sourceText === targetText) return { line, character: position.character };
    const sourceIndent = indentOf(sourceText);
    const targetIndent = indentOf(targetText);
    const inText = Math.max(0, position.character - sourceIndent);
    return {
      line,
      character: Math.min(targetIndent + inText, targetText.trimEnd().length),
    };
  };
  return {
    forward: (position) => move(position, forwardLines, from, to),
    backward: (position) => move(position, backwardLines, to, from),
  };
}

/** Maps both ends of a span; undefined when either end's line changed. */
export function mapSpan(
  span: TextSpan,
  map: (position: TextPosition) => TextPosition | undefined,
): TextSpan | undefined {
  const start = map(span.start);
  const end = map(span.end);
  return start && end ? { start, end } : undefined;
}
