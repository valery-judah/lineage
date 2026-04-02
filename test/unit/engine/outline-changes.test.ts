// The change outline: the functions, classes, and methods a diff added, removed, changed, or moved.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import type { OutlineChange } from '../../../src/engine/api';
import { diffCase, projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

/** One row per item: indentation, status, kind, name, and the line it shows (1-based). */
const rows = (outline: OutlineChange[] | undefined) =>
  outline?.map((item) => {
    const name = item.previousName ? `${item.previousName} → ${item.name}` : item.name;
    const target = `${item.target.side} ${item.target.line + 1}`;
    return `${'  '.repeat(item.depth)}${item.status} ${item.kind} ${name} @ ${target}`;
  });

async function outlineOf(caseName: string) {
  const [diff] = await diffCase(engine, caseName);
  if (!diff) throw new Error(`no file in ${caseName}`);
  return diff.result.outline;
}

describe('change outline', () => {
  it('nests methods under their class, with added and removed ones in the new order', async () => {
    expect(rows(await outlineOf('python/word-changes'))).toEqual([
      'changed class TTLCache @ after 2',
      '  changed method __init__ @ after 4',
      '  changed method get @ after 8',
      '  removed method set @ before 22',
    ]);
    expect(rows(await outlineOf('typescript/class-members'))).toEqual([
      'changed class Timer @ after 3',
      '  added method constructor @ after 5',
      '  changed method start @ before 5',
      '  added method stop @ after 12',
      '  changed method elapsed @ after 17',
    ]);
  });

  it('lists added and removed functions of added and deleted files', async () => {
    const [added, removed] = await diffCase(engine, 'python/add-delete-file');
    expect(rows(added?.result.outline)).toEqual(['added function export @ after 5']);
    expect(rows(removed?.result.outline)).toEqual(['removed function export @ before 1']);
  });

  it('shows a renamed function as one function with its old name', async () => {
    const outline = await outlineOf('python/rename-function');
    expect(rows(outline)?.[0]).toBe('changed function fetch → download @ after 1');
  });

  it('pairs a function with an arrow function of the same name', async () => {
    expect(rows(await outlineOf('typescript/arrow-to-function'))).toEqual([
      'changed function onDelete @ after 7',
      'changed function onRename @ after 13',
    ]);
  });

  it('marks moved definitions, and their class as changed', async () => {
    expect(rows(await outlineOf('python/reorder-methods'))).toEqual([
      'changed class Account @ after 7',
      '  moved method balance @ after 7',
      '  moved method history @ after 11',
    ]);
    // A moved function with an edit inside shows the edit.
    const [moved] = (await outlineOf('typescript/move-function')) ?? [];
    expect(moved).toMatchObject({ status: 'moved', name: 'average', changes: 1 });
    expect(moved?.target).toEqual({ side: 'after', line: 1 });
  });

  it("doesn't mark the methods of a moved class as moved", async () => {
    // The functions are larger than the class, so the class is what moves.
    const fn = (name: string, result: string) => [
      `def ${name}(items):`,
      '    total = 0',
      '    for item in items:',
      '        total += item.price * item.count',
      `    return ${result}`,
      '',
      '',
    ];
    const shape = [
      'class Shape:',
      '    def area(self):',
      '        return 0',
      '',
      '    def name(self):',
      '        return "shape"',
      '',
      '',
    ];
    const before = [
      ...shape,
      ...fn('first', 'total'),
      ...fn('second', 'total'),
      ...fn('last', 'total'),
    ];
    const after = [
      ...fn('first', 'total'),
      ...fn('second', 'total'),
      ...shape,
      ...fn('last', 'total + 1'),
    ];
    const { outline } = await engine.diff('python', before.join('\n'), after.join('\n'));
    expect(rows(outline)).toEqual([
      'moved class Shape @ after 15',
      'changed function last @ after 27',
    ]);
  });

  it('counts formatting changes apart from the code changes', async () => {
    const outline = await outlineOf('python/quote-style');
    expect(outline).toEqual([
      expect.objectContaining({ name: 'get', status: 'changed', changes: 0, formatting: 2 }),
    ]);
  });

  it('counts changes in methods for their class too', async () => {
    const outline = (await outlineOf('python/word-changes')) ?? [];
    const methods = outline.filter((item) => item.depth === 1);
    const total = methods.reduce((sum, item) => sum + item.changes, 0);
    expect(outline[0]?.changes).toBeGreaterThanOrEqual(total);
  });

  it('is empty for identical texts, and missing for the line diff', async () => {
    expect(
      (await engine.diff('python', 'def f():\n    pass\n', 'def f():\n    pass\n')).outline,
    ).toEqual([]);
    expect(await outlineOf('python/syntax-error')).toBeUndefined();
    expect((await engine.diff('plaintext', 'a\n', 'b\n')).outline).toBeUndefined();
  });
});
