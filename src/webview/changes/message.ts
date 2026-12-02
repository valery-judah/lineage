// A commit message on the commit page: its summary line and body, with issue IDs as links.
import type { TextLink } from '../../protocol/messages';

export interface TextRange {
  start: number;
  end: number;
}

export interface MessagePiece {
  text: string;
  url?: string;
}

const SPACE = /\s/;

/** Where the summary (first line) and the body (the rest, trimmed) are in the message. */
export function messageRanges(message: string): { summary: TextRange; body: TextRange } {
  const newline = message.indexOf('\n');
  const summaryEnd = newline === -1 ? message.length : newline;
  let start = newline === -1 ? message.length : newline + 1;
  let end = message.length;
  while (start < end && SPACE.test(message.charAt(start))) start++;
  while (end > start && SPACE.test(message.charAt(end - 1))) end--;
  return { summary: { start: 0, end: summaryEnd }, body: { start, end } };
}

/** The text of `range` in pieces: plain text, and the links inside the range. */
export function linkedPieces(
  message: string,
  range: TextRange,
  links: readonly TextLink[] = [],
): MessagePiece[] {
  const pieces: MessagePiece[] = [];
  let at = range.start;
  for (const link of links) {
    // A link that crosses the range's edges (a pattern that spans lines) stays plain text.
    if (link.start < at || link.end > range.end) continue;
    if (link.start > at) pieces.push({ text: message.slice(at, link.start) });
    pieces.push({ text: message.slice(link.start, link.end), url: link.url });
    at = link.end;
  }
  if (at < range.end) pieces.push({ text: message.slice(at, range.end) });
  return pieces;
}
