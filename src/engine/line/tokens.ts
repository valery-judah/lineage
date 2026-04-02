// Word-level diff inside a replaced block of lines, or inside an updated piece of code.
import { lcs } from '../match/sequences';
import { type CompareKey, endsLine } from '../options';

export interface TokenEdit {
  kind: 'added' | 'removed' | 'updated';
  /** Offsets relative to the start of each block. */
  before?: { start: number; end: number };
  after?: { start: number; end: number };
  /** Added and removed edits: the offset in the other block where the text would be. */
  anchor?: number;
}

interface Token {
  /** The comparison key of the token's text. */
  text: string;
  start: number;
  end: number;
  index: number;
  /** Letters, digits, or underscores. */
  word: boolean;
}

/** Above this many token pairs, the whole block is reported as one replacement. */
const MAX_PAIRS = 4_000_000;

/** Words, runs of whitespace, and single other characters. */
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;
const WORD = /^[\p{L}\p{N}_]/u;

/**
 * Splits text into tokens and maps each to its comparison key. Tokens whose key is empty
 * (whitespace, when whitespace is ignored) are left out, so they never count as changes.
 */
function tokenize(text: string, key: CompareKey): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const tokenKey = key(match[0], endsLine(text, match.index + match[0].length));
    if (tokenKey === '') continue;
    tokens.push({
      text: tokenKey,
      start: match.index,
      end: match.index + match[0].length,
      index: tokens.length,
      word: WORD.test(match[0]),
    });
  }
  return tokens;
}

/**
 * The edits that turn `before` into `after`, as PyCharm finds them: words are matched first, so
 * spaces and punctuation never hold two edits apart on their own. Between matched words, the
 * spaces and punctuation both sides share at the edges are left out of the edit: "ttl" → "ttl=60"
 * is "=60" added, and "# key -> value" → "# key -> (value)" is "(" and ")" added.
 *
 * `key` maps text to what comparisons see (see compareKey).
 */
export function diffTokens(
  before: string,
  after: string,
  key: CompareKey = (text) => text,
): TokenEdit[] {
  const a = tokenize(before, key);
  const b = tokenize(after, key);
  if (a.length * b.length > MAX_PAIRS) {
    return [
      {
        kind: 'updated',
        before: { start: 0, end: before.length },
        after: { start: 0, end: after.length },
      },
    ];
  }

  const pairs = lcs(
    a.filter((token) => token.word),
    b.filter((token) => token.word),
    (x, y) => x.text === y.text,
  );
  const edits: TokenEdit[] = [];
  // The tokens after the last matched pair.
  let i = 0;
  let j = 0;
  const gap = (toI: number, toJ: number) => {
    const gapA = a.slice(i, toI);
    const gapB = b.slice(j, toJ);
    let prefix = 0;
    while (
      prefix < gapA.length &&
      prefix < gapB.length &&
      gapA[prefix]?.text === gapB[prefix]?.text
    ) {
      prefix++;
    }
    let suffix = 0;
    while (
      suffix < gapA.length - prefix &&
      suffix < gapB.length - prefix &&
      gapA[gapA.length - 1 - suffix]?.text === gapB[gapB.length - 1 - suffix]?.text
    ) {
      suffix++;
    }
    const removed = gapA.slice(prefix, gapA.length - suffix);
    const added = gapB.slice(prefix, gapB.length - suffix);
    /** Where the edit is on a side where it has no tokens. */
    const place = (tokens: Token[], gapTokens: Token[], gapStart: number) => {
      const next = gapTokens[prefix];
      if (next) return next.start;
      const previous = gapTokens[prefix - 1] ?? tokens[gapStart - 1];
      return previous ? previous.end : (tokens[gapStart]?.start ?? 0);
    };
    const span = (tokens: Token[]) => ({
      start: (tokens[0] as Token).start,
      end: (tokens.at(-1) as Token).end,
    });
    if (removed.length > 0 && added.length > 0) {
      edits.push({ kind: 'updated', before: span(removed), after: span(added) });
    } else if (removed.length > 0) {
      edits.push({ kind: 'removed', before: span(removed), anchor: place(b, gapB, j) });
    } else if (added.length > 0) {
      edits.push({ kind: 'added', after: span(added), anchor: place(a, gapA, i) });
    }
  };
  for (const [x, y] of pairs) {
    gap(x.index, y.index);
    i = x.index + 1;
    j = y.index + 1;
  }
  gap(a.length, b.length);
  return edits;
}
