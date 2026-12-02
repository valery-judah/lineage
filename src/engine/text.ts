import type { LineEnding } from './api';

/** Splits text into lines without their line endings, with the offset where each line starts. */
export function splitLines(text: string): { lines: string[]; starts: number[] } {
  const lines: string[] = [];
  const starts: number[] = [];
  let start = 0;
  for (const match of text.matchAll(/\r?\n/g)) {
    lines.push(text.slice(start, match.index));
    starts.push(start);
    start = match.index + match[0].length;
  }
  // An empty text has no lines; a final line break doesn't start another line.
  if (start < text.length) {
    lines.push(text.slice(start));
    starts.push(start);
  }
  return { lines, starts };
}

export function detectLineEnding(text: string): LineEnding {
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf;
  if (crlf === 0 && lf === 0) return 'none';
  if (crlf === 0) return 'LF';
  if (lf === 0) return 'CRLF';
  return 'mixed';
}

/** Returns a function that converts an offset into a 0-based line number. */
export function lineIndexer(text: string): (offset: number) => number {
  const { starts } = splitLines(text);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
}
