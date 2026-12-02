// How the diff options change what counts as equal text.
import type { DiffOptions } from './api';

/**
 * Maps a piece of text to what comparisons see; two texts with the same key count as equal.
 * `endsLine` says whether the text is followed by a line break or the end of the file, so
 * trailing spaces in it are at the end of a line.
 */
export type CompareKey = (text: string, endsLine?: boolean) => string;

/** True when position `end` of `text` is a line break or the end of the text. */
export function endsLine(text: string, end: number): boolean {
  const next = text.charAt(end);
  return next === '' || next === '\n' || next === '\r';
}

const LINE_BREAK = /\r\n|\r|\n/;

/**
 * The key for the options:
 * - whitespace "all": no whitespace at all;
 * - whitespace "trailing": no spaces or tabs before a line break (or at the end, with `endsLine`);
 * - blank lines ignored: runs of line breaks with only spaces between them count as one;
 * - case ignored: lowercase.
 */
export function compareKey(options: DiffOptions = {}): CompareKey {
  const whitespace = options.ignoreWhitespace ?? 'none';
  const { ignoreCase, ignoreBlankLines } = options;
  if (whitespace === 'none' && !ignoreCase && !ignoreBlankLines) return (text) => text;
  return (text, atLineEnd = false) => {
    let key = text;
    if (whitespace === 'all') {
      key = key.replace(/\s+/g, '');
    } else {
      if (whitespace === 'trailing') {
        key = key.replace(/[ \t]+(?=\r\n|\r|\n)/g, '');
        if (atLineEnd) key = key.replace(/[ \t]+$/, '');
      }
      if (ignoreBlankLines && LINE_BREAK.test(key)) {
        key = key.replace(/(\r\n|\r|\n)(?:[ \t]*(?:\r\n|\r|\n))+/g, '$1');
      }
    }
    return ignoreCase ? key.toLowerCase() : key;
  };
}
