// The word-level diff inside replaced lines and inside updated code.
import { describe, expect, it } from 'vitest';
import { diffTokens, joinNearbyEdits, type TokenEdit } from '../../../src/engine/line/tokens';
import { compareKey } from '../../../src/engine/options';

/** Each edit as text, with "|" at the place an added or removed edit has on the other side. */
function show(before: string, after: string, edits: TokenEdit[]): string[] {
  const text = (source: string, range: TokenEdit['before']) =>
    range ? source.slice(range.start, range.end) : '';
  const place = (source: string, at: number) => `${source.slice(0, at)}|${source.slice(at)}`;
  return edits.map((edit) => {
    if (edit.kind === 'updated')
      return `updated ${text(before, edit.before)} → ${text(after, edit.after)}`;
    if (edit.kind === 'added')
      return `added ${text(after, edit.after)} at ${place(before, edit.anchor ?? -1)}`;
    return `removed ${text(before, edit.before)} at ${place(after, edit.anchor ?? -1)}`;
  });
}

const diff = (before: string, after: string, key = compareKey()) =>
  show(before, after, diffTokens(before, after, key));

describe('diffTokens', () => {
  it('finds text added between words, with its place on the other side', () => {
    expect(diff('Simple cache.', 'Simple TTL cache.')).toEqual(['added TTL  at Simple |cache.']);
    expect(diff('ttl', 'ttl=60')).toEqual(['added =60 at ttl|']);
  });

  it('keeps punctuation both sides share out of the edits', () => {
    expect(diff('# key -> value', '# key -> (value, expiry time)')).toEqual([
      'added ( at # key -> |value',
      'added , expiry time) at # key -> value|',
    ]);
    expect(diff('monotonic()', 'time()')).toEqual(['updated monotonic → time']);
  });

  it('finds removed text', () => {
    expect(diff('a = {}  # key -> value', 'a = {}')).toEqual([
      'removed   # key -> value at a = {}|',
    ]);
  });

  it('reports text with no words in common as one replacement', () => {
    expect(diff('Simple cache', 'A dictionary whose entries expire')).toEqual([
      'updated Simple cache → A dictionary whose entries expire',
    ]);
  });

  it("doesn't let a shared space or comma split a replacement", () => {
    expect(diff('one two', 'three four')).toEqual(['updated one two → three four']);
  });

  it('follows the compare key', () => {
    expect(diff('Two  words', 'two words', compareKey({ ignoreCase: true }))).toEqual([
      'updated    →  ',
    ]);
    expect(diff('a+b', 'a + b', compareKey({ ignoreWhitespace: 'all' }))).toEqual([]);
  });
});

describe('joinNearbyEdits', () => {
  const joined = (before: string, after: string) =>
    show(before, after, joinNearbyEdits(before, after, diffTokens(before, after)));

  it('joins the pieces of a rewritten sentence that short shared words split', () => {
    const before = 'The row has a link to the Systems screen.';
    const after =
      'The row has a Start button and a link that compares the run in a new experiment.';
    expect(diff(before, after)).toEqual([
      'added Start button and a  at The row has a |link to the Systems screen.',
      'updated to → that compares',
      'updated Systems screen → run in a new experiment',
    ]);
    expect(joined(before, after)).toEqual([
      'updated link to the Systems screen → Start button and a link that compares the run in a new experiment',
    ]);
  });

  it('keeps edits apart when more than a few words are left between them', () => {
    const before = 'Every run made from it, with when it started and its status.';
    const after = 'The last run, with when it started and how it stands.';
    expect(joined(before, after)).toEqual([
      'updated Every run made from it → The last run',
      'updated its status → how it stands',
    ]);
  });

  it('keeps short edits apart', () => {
    expect(joined('one two three', 'uno two tres')).toEqual([
      'updated one → uno',
      'updated three → tres',
    ]);
  });

  it('keeps edits on different lines apart', () => {
    expect(
      joined('alpha beta\ngamma delta', 'alpha beta changed text\ngamma delta another change'),
    ).toEqual([
      'added  changed text at alpha beta|\ngamma delta',
      'added  another change at alpha beta\ngamma delta|',
    ]);
  });
});
