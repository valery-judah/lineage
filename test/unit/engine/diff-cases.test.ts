// What each fixture case must show (see test/fixtures/diff/README.md). These checks hold even
// when the exact output in the golden files changes.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import type { Change, TextRange } from '../../../src/engine/api';
import { diffCase, type FileDiff, projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

/** The single file diff of a one-file case. */
async function diffOne(caseName: string): Promise<FileDiff> {
  const [diff, ...rest] = await diffCase(engine, caseName);
  if (!diff || rest.length > 0) throw new Error(`${caseName} should have one file`);
  return diff;
}

const textOf = (text: string, range: TextRange | undefined) =>
  range ? text.slice(range.start, range.end) : '';
const ofKind = (changes: Change[], kind: Change['kind']) => changes.filter((c) => c.kind === kind);
const real = (changes: Change[]) => changes.filter((c) => !c.formatting);
/** The 0-based line that starts with `prefix`. */
const lineIndex = (text: string, prefix: string) =>
  text.split('\n').findIndex((line) => line.startsWith(prefix));

describe('structure diff', () => {
  it.each([
    'python/reformat',
    'typescript/reformat',
    'python/quote-style',
    'scala/reformat',
    'scala/end-markers',
  ])('%s: only formatting changes', async (caseName) => {
    const { result } = await diffOne(caseName);
    expect(result.mode).toBe('structure');
    expect(result.changes.length).toBeGreaterThan(0);
    expect(real(result.changes)).toEqual([]);
  });

  it.each(['python/reindent-brackets', 'python/whitespace'])('%s: no changes', async (caseName) => {
    const { result } = await diffOne(caseName);
    expect(result).toMatchObject({ mode: 'structure', changes: [] });
  });

  it('python/line-endings: no changes, with a note about line endings', async () => {
    const { result } = await diffOne('python/line-endings');
    expect(result).toMatchObject({ changes: [], lineEndings: { before: 'CRLF', after: 'LF' } });
  });

  it('python/indent-into-block: two statements moved into the if block', async () => {
    const { result, before, after } = await diffOne('python/indent-into-block');
    expect(result.changes.map((c) => c.kind)).toEqual(['moved', 'moved']);
    expect(result.changes.map((c) => textOf(after, c.after))).toEqual([
      'log.warning("attempt %d failed: %s", attempt, error)',
      'delay *= 2',
    ]);
    expect(textOf(before, result.changes[1]?.before)).toBe('delay *= 2');
  });

  it.each([
    ['python/move-function', 'def describe', ['.2f', '.2f']],
    ['typescript/move-function', 'export function average', ['0']],
    ['scala/move-function', 'def average', ['0.0']],
  ])('%s: one function moved, edits inside it', async (caseName, movedStart, edited) => {
    const { result, before } = await diffOne(caseName);
    const moved = ofKind(result.changes, 'moved');
    expect(moved).toHaveLength(1);
    expect(textOf(before, moved[0]?.before)).toMatch(new RegExp(`^${movedStart}`));
    const updates = ofKind(result.changes, 'updated');
    for (const text of edited) expect(updates.map((c) => textOf(before, c.before))).toContain(text);
    // Every edit is inside the moved function.
    const movedRange = moved[0]?.before as TextRange;
    for (const change of result.changes.filter((c) => c.kind !== 'moved')) {
      expect(change.before?.start).toBeGreaterThanOrEqual(movedRange.start);
      expect(change.before?.end).toBeLessThanOrEqual(movedRange.end);
    }
  });

  it.each(['python/reorder-methods', 'typescript/reorder-members', 'scala/reorder-members'])(
    '%s: moves only',
    async (caseName) => {
      const { result } = await diffOne(caseName);
      expect(ofKind(result.changes, 'moved').length).toBeGreaterThan(0);
      expect(real(result.changes).filter((c) => c.kind !== 'moved')).toEqual([]);
    },
  );

  it.each([
    ['python/rename-local', ['lst', 't'], ['items', 'subtotal']],
    ['typescript/rename-local', ['arr', 's'], ['items', 'sum']],
    ['scala/rename-local', ['xs', 's'], ['items', 'sum']],
  ])('%s: only the renamed identifiers change', async (caseName, oldNames, newNames) => {
    const { result, before, after } = await diffOne(caseName);
    expect(result.changes.every((c) => c.kind === 'updated')).toBe(true);
    for (const change of result.changes) {
      expect(oldNames).toContain(textOf(before, change.before));
      expect(newNames).toContain(textOf(after, change.after));
    }
  });

  it('python/extract-function: new function holds the moved blocks; place_order keeps its name', async () => {
    const { result, before, after } = await diffOne('python/extract-function');
    const moved = ofKind(result.changes, 'moved');
    expect(moved.map((c) => textOf(before, c.before).split('\n')[0])).toEqual([
      'if not order.items:',
      'for item in order.items:',
    ]);
    const added = ofKind(result.changes, 'added').map((c) => textOf(after, c.after));
    expect(added).toEqual([
      'def validate_order(order, inventory):',
      'validate_order(order, inventory)',
    ]);
    expect(result.changes.some((c) => textOf(before, c.before).includes('place_order'))).toBe(
      false,
    );
  });

  it.each([
    ['python/wrap-try', ['try:', 'except (OSError']],
    ['typescript/wrap-try', ['try {', '} catch (error)']],
  ])('%s: try block added around unchanged statements', async (caseName, addedStarts) => {
    const { result, after } = await diffOne(caseName);
    expect(ofKind(result.changes, 'moved')).toEqual([]);
    const added = ofKind(result.changes, 'added').map((c) => textOf(after, c.after));
    for (const start of addedStarts)
      expect(added.some((text) => text.startsWith(start))).toBe(true);
  });

  it('typescript/jsx-props: attributes moved, one value changed', async () => {
    const { result, before, after } = await diffOne('typescript/jsx-props');
    const updates = ofKind(result.changes, 'updated');
    expect(updates.map((c) => [textOf(before, c.before), textOf(after, c.after)])).toEqual([
      ['btn', 'btn btn-primary'],
    ]);
    expect(ofKind(real(result.changes), 'added')).toEqual([]);
    expect(ofKind(real(result.changes), 'removed')).toEqual([]);
  });

  it('python/word-changes: updates list the words that differ; added and removed code has a place on the other side', async () => {
    const { result, before, after } = await diffOne('python/word-changes');
    const parts = ofKind(result.changes, 'updated').map((change) =>
      (change.parts ?? []).map((part) =>
        part.kind === 'updated'
          ? `${textOf(before, part.before)} → ${textOf(after, part.after)}`
          : `${part.kind} ${textOf(after, part.after) || textOf(before, part.before)}`,
      ),
    );
    expect(parts).toEqual([['added TTL '], [], []]);
    // Where code added or removed would be on the other side: the start of its line up to "|".
    const placeOf = (kind: 'added' | 'removed', text: string) => {
      const own = (c: Change) =>
        kind === 'added' ? textOf(after, c.after) : textOf(before, c.before);
      const change = result.changes.find((c) => c.kind === kind && own(c) === text);
      const other = kind === 'added' ? before : after;
      const at = change?.anchor ?? -1;
      return `${other.slice(other.lastIndexOf('\n', at - 1) + 1, at).trimStart()}|`;
    };
    expect(placeOf('added', '=60')).toBe('def __init__(self, ttl|');
    expect(placeOf('added', ', None')).toBe('entry = self._data.get(key|');
    expect(placeOf('removed', '# key -> value')).toBe('self._data = {}|');
    expect(placeOf('removed', 'del self._data[key]')).toBe('if time.time() > expires:|');
  });

  it('python/keyword-arguments: one argument added, one renamed, no commas changed', async () => {
    const { result, before, after } = await diffOne('python/keyword-arguments');
    expect(
      result.changes.map((c) => [c.kind, textOf(before, c.before), textOf(after, c.after)]),
    ).toEqual([
      ['added', '', 'invoice_total_score=None,'],
      ['updated', 'total_score', 'transaction_total_score'],
      ['added', '', 'invoice_total_score=None,'],
      ['updated', 'total_score', 'statement_total_score'],
    ]);
  });

  it('python/elif-chain: the changed elif keeps its partner, and the new elif is added', async () => {
    const { result, before, after } = await diffOne('python/elif-chain');
    expect(ofKind(result.changes, 'moved')).toEqual([]);
    const updates = ofKind(result.changes, 'updated');
    expect(updates.map((c) => [textOf(before, c.before), textOf(after, c.after)])).toContainEqual([
      '==',
      'in (',
    ]);
    const added = ofKind(result.changes, 'added').map((c) => textOf(after, c.after));
    expect(added).toContain('elif country == "NL":\n        rate = 5.5');
  });

  it('python/call-arguments: swapped arguments show one move and no lone commas', async () => {
    const { result, before, after } = await diffOne('python/call-arguments');
    const texts = result.changes.flatMap((c) => [textOf(before, c.before), textOf(after, c.after)]);
    expect(texts.filter((text) => text.trim() === ',')).toEqual([]);
    expect(ofKind(result.changes, 'moved').map((c) => textOf(before, c.before))).toEqual([
      'config.workers',
    ]);
  });

  it('typescript/interface-fields: a union type extended at its end shows only the addition', async () => {
    const { result, after } = await diffOne('typescript/interface-fields');
    expect(ofKind(result.changes, 'moved')).toEqual([]);
    expect(ofKind(result.changes, 'added').map((c) => textOf(after, c.after))).toContain(
      "| 'cancelled'",
    );
  });

  it('javascript/var-to-const: a function that became an arrow function keeps its ")" and "}"', async () => {
    const { result, before, after } = await diffOne('javascript/var-to-const');
    // The callbacks' last lines, `});`, stay unchanged.
    const closing = (text: string) =>
      [...text.matchAll(/^\}\);$/gm)].map((match) => match.index as number);
    const touches = (range: TextRange | undefined, starts: number[]) =>
      range !== undefined && starts.some((start) => range.end > start && range.start < start + 3);
    expect(closing(before)).toHaveLength(2);
    expect(
      result.changes.filter(
        (c) => touches(c.before, closing(before)) || touches(c.after, closing(after)),
      ),
    ).toEqual([]);
    expect(ofKind(result.changes, 'removed').map((c) => textOf(before, c.before))).toEqual([
      'function',
      'function',
    ]);
  });

  it('scala/givens: implicit val → given, with no "=" → "=" update', async () => {
    const { result, before, after } = await diffOne('scala/givens');
    expect(
      result.changes.map((c) => [c.kind, textOf(before, c.before), textOf(after, c.after)]),
    ).toEqual([
      ['updated', 'implicit val', 'given'],
      ['updated', 'implicit val', 'given'],
      ['updated', 'implicit', 'using'],
    ]);
  });

  it('scala/collection-chain: a call added on its own line leaves the line above alone', async () => {
    const { result, after } = await diffOne('scala/collection-chain');
    const added = ofKind(result.changes, 'added').find(
      (c) => textOf(after, c.after) === '.filter(_.paid)',
    );
    expect(added?.after?.start).toBe(after.indexOf('.filter'));
    expect(result.changes.some((c) => textOf(after, c.after).startsWith('orders'))).toBe(false);
  });

  it('python/similar-lines: a tuple added above a similar one is added, and the old one changes', async () => {
    const { result, before, after } = await diffOne('python/similar-lines');
    expect(ofKind(result.changes, 'added').map((c) => textOf(after, c.after))).toEqual([
      '("phone", "Phone", 15),',
    ]);
    expect(
      ofKind(result.changes, 'updated').map((c) => [
        textOf(before, c.before),
        textOf(after, c.after),
      ]),
    ).toEqual([
      ['created', 'created_at'],
      ['Created', 'Created at'],
      ['12', '16'],
    ]);
  });

  it('swapped names still show as changed, without their commas', async () => {
    const before = 'g(a, b)\n';
    const after = 'g(b, a)\n';
    const result = await engine.diff('python', before, after);
    expect(
      result.changes.map((c) => [c.kind, textOf(before, c.before), textOf(after, c.after)]),
    ).toEqual([
      ['added', '', 'b'],
      ['removed', 'b', ''],
    ]);
  });

  it('python/block-kinds: the blank line after the docstring stays next to its partner', async () => {
    const { result, before, after } = await diffOne('python/block-kinds');
    const blankAfterDocstring = [
      lineIndex(before, '    def __init__') - 1,
      lineIndex(after, '    def __init__') - 1,
    ];
    expect(result.alignment).toContainEqual(blankAfterDocstring);
  });

  it('typescript/type-annotations: factors moved out of the function', async () => {
    const { result, before } = await diffOne('typescript/type-annotations');
    const moved = ofKind(result.changes, 'moved').map((c) => textOf(before, c.before));
    expect(moved).toEqual([expect.stringMatching(/^const factors = /)]);
  });
});

describe('line diff fallback', () => {
  it('is used when the code has syntax errors', async () => {
    const { result } = await diffOne('python/syntax-error');
    expect(result).toMatchObject({ mode: 'line', fallbackReason: 'syntax-errors' });
    expect(result.changes.length).toBeGreaterThan(0);
  });

  it('is used for languages without a grammar, with word-level changes', async () => {
    const before = 'fn main() {\n    println!("hello");\n}\n';
    const after = 'fn main() {\n    println!("hello, world");\n}\n';
    const result = await engine.diff('rust', before, after);
    expect(result).toMatchObject({ mode: 'line', fallbackReason: 'unsupported-language' });
    expect(result.changes.map((c) => [c.kind, textOf(after, c.after)])).toEqual([
      ['added', ', world'],
    ]);
  });
});
