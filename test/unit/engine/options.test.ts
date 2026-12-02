// The "ignore whitespace" and "ignore case" options, in both the structure diff and the line diff.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type DiffResult, type Engine } from '../../../src/engine';
import { compareKey } from '../../../src/engine/options';
import { projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

/** The changed text on each side, for readable expectations. */
function changedTexts(result: DiffResult, before: string, after: string): string[] {
  return result.changes
    .filter((change) => !change.formatting)
    .map((change) =>
      [
        change.kind,
        change.before && before.slice(change.before.start, change.before.end),
        change.after && after.slice(change.after.start, change.after.end),
      ]
        .filter((part) => part !== undefined)
        .join(': '),
    );
}

describe('compareKey', () => {
  it('leaves text alone by default', () => {
    expect(compareKey()('A  b')).toBe('A  b');
  });

  it('drops whitespace and lowercases', () => {
    expect(compareKey({ ignoreWhitespace: 'all' })('A  b\tc')).toBe('Abc');
    expect(compareKey({ ignoreCase: true })('A  b')).toBe('a  b');
    expect(compareKey({ ignoreWhitespace: 'all', ignoreCase: true })('A  B')).toBe('ab');
  });
});

describe('line diff options', () => {
  const before = 'one\nTwo  words\nthree\n';
  const after = 'one\ntwo words\nthree\n';

  it('reports whitespace and case changes by default', async () => {
    const result = await engine.diff('plaintext', before, after);
    expect(changedTexts(result, before, after)).toEqual(['updated: Two  : two ']);
  });

  it('ignores whitespace', async () => {
    const result = await engine.diff('plaintext', before, after, { ignoreWhitespace: 'all' });
    expect(changedTexts(result, before, after)).toEqual(['updated: Two: two']);
  });

  it('ignores case', async () => {
    const result = await engine.diff('plaintext', before, after, { ignoreCase: true });
    expect(changedTexts(result, before, after)).toEqual(['updated:   :  ']);
  });

  it('ignores both: the lines are unchanged and stay side by side', async () => {
    const result = await engine.diff('plaintext', before, after, {
      ignoreWhitespace: 'all',
      ignoreCase: true,
    });
    expect(result.changes).toEqual([]);
    expect(result.alignment).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
    ]);
  });

  it('still reports real changes inside a line with whitespace changes', async () => {
    const result = await engine.diff('plaintext', 'a  +  b\n', 'a + c\n', {
      ignoreWhitespace: 'all',
    });
    expect(changedTexts(result, 'a  +  b\n', 'a + c\n')).toEqual(['updated: b: c']);
  });
});

describe('structure diff options', () => {
  it('ignores whitespace inside strings and comments', async () => {
    const before = 'x = "a  b"  # Note  here\n';
    const after = 'x = "a b"  # Note here\n';
    expect((await engine.diff('python', before, after)).changes).not.toEqual([]);
    const result = await engine.diff('python', before, after, { ignoreWhitespace: 'all' });
    expect(result.mode).toBe('structure');
    expect(result.changes).toEqual([]);
  });

  it('ignores case in names', async () => {
    const before = 'const userName = getUser();\n';
    const after = 'const username = getuser();\n';
    const plain = await engine.diff('typescript', before, after);
    expect(changedTexts(plain, before, after)).toEqual([
      'updated: userName: username',
      'updated: getUser: getuser',
    ]);
    const result = await engine.diff('typescript', before, after, { ignoreCase: true });
    expect(result.changes).toEqual([]);
  });

  it('keeps reporting other changes', async () => {
    const before = 'def f(a, b):\n    return A + b\n';
    const after = 'def f(a, b):\n    return a - b\n';
    const result = await engine.diff('python', before, after, { ignoreCase: true });
    expect(changedTexts(result, before, after)).toEqual(['updated: +: -']);
  });
});

describe('trailing whitespace', () => {
  it('compareKey drops spaces and tabs before line breaks, and at the end with endsLine', () => {
    const key = compareKey({ ignoreWhitespace: 'trailing' });
    expect(key('a  \nb\t\nc ')).toBe('a\nb\nc ');
    expect(key('c ', true)).toBe('c');
    expect(key('a  b')).toBe('a  b');
  });

  it('line diff: a line that only gained trailing spaces is unchanged', async () => {
    const before = 'one\ntwo\nthree\n';
    const after = 'one  \ntwo\t\nthree 3\n';
    const result = await engine.diff('plaintext', before, after, { ignoreWhitespace: 'trailing' });
    expect(changedTexts(result, before, after)).toEqual(['added:  3']);
    expect(result.alignment).toContainEqual([0, 0]);
    expect(result.alignment).toContainEqual([1, 1]);
  });

  it('line diff: spaces inside a line still count', async () => {
    const before = 'a b\n';
    const after = 'a  b\n';
    const result = await engine.diff('plaintext', before, after, { ignoreWhitespace: 'trailing' });
    expect(result.changes).not.toEqual([]);
  });

  it('structure diff: trailing spaces in a comment are ignored, spaces before a closing quote are not', async () => {
    const before = 'x = 1  # note\ny = "a"\n';
    const after = 'x = 1  # note   \ny = "a "\n';
    const result = await engine.diff('python', before, after, { ignoreWhitespace: 'trailing' });
    expect(result.mode).toBe('structure');
    expect(changedTexts(result, before, after)).toEqual(['updated: a: a ']);
  });
});

describe('blank lines', () => {
  it('compareKey collapses blank lines', () => {
    const key = compareKey({ ignoreBlankLines: true });
    expect(key('a\n\n  \nb')).toBe('a\nb');
    expect(key('a b')).toBe('a b');
  });

  it('line diff: added and removed blank lines are not changes', async () => {
    const before = 'one\n\ntwo\nthree\n';
    const after = 'one\ntwo\n\n\nthree\nfour\n';
    const plain = await engine.diff('plaintext', before, after);
    expect(plain.changes.length).toBeGreaterThan(1);
    const result = await engine.diff('plaintext', before, after, { ignoreBlankLines: true });
    expect(changedTexts(result, before, after)).toEqual(['added: four']);
    // The unchanged lines stay side by side.
    expect(result.alignment).toEqual(
      expect.arrayContaining([
        [0, 0],
        [2, 1],
        [3, 4],
      ]),
    );
  });

  it('structure diff: blank lines inside a docstring are ignored', async () => {
    const before = 'def f():\n    """Doc.\n\n    More."""\n';
    const after = 'def f():\n    """Doc.\n\n\n    More."""\n';
    expect((await engine.diff('python', before, after)).changes).not.toEqual([]);
    const result = await engine.diff('python', before, after, { ignoreBlankLines: true });
    expect(result.changes).toEqual([]);
  });
});
