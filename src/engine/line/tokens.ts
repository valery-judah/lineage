// Word-level diff inside a replaced block of lines.
import { lcs } from '../match/sequences';
import { type CompareKey, endsLine } from '../options';

export interface TokenEdit {
  kind: 'added' | 'removed' | 'updated';
  /** Offsets relative to the start of each block. */
  before?: { start: number; end: number };
  after?: { start: number; end: number };
}

interface Token {
  /** The comparison key of the token's text. */
  text: string;
  start: number;
  end: number;
  index: number;
}

/** Above this many token pairs, the whole block is reported as one replacement. */
const MAX_PAIRS = 4_000_000;

/** Words, runs of whitespace, and single other characters. */
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;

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
    });
  }
  return tokens;
}

/** `key` maps text to what comparisons see (see compareKey). */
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

  const pairs = lcs(a, b, (x, y) => x.text === y.text);
  const edits: TokenEdit[] = [];
  let i = 0;
  let j = 0;
  const flush = (toI: number, toJ: number) => {
    const removed = a.slice(i, toI);
    const added = b.slice(j, toJ);
    const r0 = removed[0];
    const a0 = added[0];
    const range = (tokens: Token[], first: Token) => ({
      start: first.start,
      end: (tokens.at(-1) as Token).end,
    });
    if (r0 && a0)
      edits.push({ kind: 'updated', before: range(removed, r0), after: range(added, a0) });
    else if (r0) edits.push({ kind: 'removed', before: range(removed, r0) });
    else if (a0) edits.push({ kind: 'added', after: range(added, a0) });
  };
  for (const [x, y] of pairs) {
    flush(x.index, y.index);
    i = x.index + 1;
    j = y.index + 1;
  }
  flush(a.length, b.length);
  return edits;
}
