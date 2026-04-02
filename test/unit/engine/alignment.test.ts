// Line alignment: which lines the viewer shows side by side.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import { fillAlignmentGaps } from '../../../src/engine/align';
import { caseNames, diffCase, projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

const lineStartingWith = (text: string, prefix: string) =>
  text.split('\n').findIndex((line) => line.trimStart().startsWith(prefix));

describe('fillAlignmentGaps', () => {
  it('pairs blank lines in a gap, leaving out lines that hold a change', () => {
    // Gap: before line 1 (blank); after lines 1 (blank, inside a changed docstring) and 2 (blank).
    const before = ['a', '', 'b'];
    const after = ['a', '', '', 'b'];
    const alignment: [number, number][] = [
      [0, 0],
      [2, 3],
    ];
    expect(fillAlignmentGaps(alignment, before, after)).toContainEqual([1, 1]);
    const changed = { before: new Set<number>(), after: new Set([1]) };
    expect(fillAlignmentGaps(alignment, before, after, changed)).toEqual([
      [0, 0],
      [1, 2],
      [2, 3],
    ]);
  });
});

describe('alignment', () => {
  it.each(caseNames())('%s: increasing on both sides', async (caseName) => {
    for (const { result } of await diffCase(engine, caseName)) {
      for (let i = 1; i < result.alignment.length; i++) {
        const [b0, a0] = result.alignment[i - 1] as [number, number];
        const [b1, a1] = result.alignment[i] as [number, number];
        expect(b1).toBeGreaterThan(b0);
        expect(a1).toBeGreaterThan(a0);
      }
    }
  });

  it('python/move-function: functions that stayed are side by side; the moved one is not', async () => {
    const [{ result, before, after }] = (await diffCase(engine, 'python/move-function')) as [
      Awaited<ReturnType<typeof diffCase>>[number],
    ];
    for (const name of ['def circle_area', 'def rectangle_perimeter']) {
      expect(result.alignment).toContainEqual([
        lineStartingWith(before, name),
        lineStartingWith(after, name),
      ]);
    }
    const describeLine = lineStartingWith(before, 'def describe');
    expect(result.alignment.some(([line]) => line === describeLine)).toBe(false);
  });

  it('python/reformat: lines after a wrapped signature line up again', async () => {
    const [{ result, before, after }] = (await diffCase(engine, 'python/reformat')) as [
      Awaited<ReturnType<typeof diffCase>>[number],
    ];
    expect(result.alignment).toContainEqual([
      lineStartingWith(before, 'totals = {}'),
      lineStartingWith(after, 'totals = {}'),
    ]);
  });

  it('pairs nothing with an empty file (added or deleted file)', async () => {
    expect((await engine.diff('python', '', 'x = 1\n\ny = 2\n')).alignment).toEqual([]);
    expect((await engine.diff('python', 'x = 1\n', '')).alignment).toEqual([]);
    expect((await engine.diff('rust', '', 'fn main() {}\n')).alignment).toEqual([]);
  });

  it('line diff: unchanged lines are side by side', async () => {
    const result = await engine.diff('rust', 'a\nb\nc\nd\n', 'a\nx\ny\nc\nd\n');
    expect(result.alignment).toEqual([
      [0, 0],
      [2, 3],
      [3, 4],
    ]);
  });
});
