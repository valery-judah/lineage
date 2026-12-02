// Imports in a new order count as formatting.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import type { DiffResult } from '../../../src/engine/api';
import { diffCase, projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

/** Each change as "kind text", with "(formatting)" after formatting changes. */
function changesOf(result: DiffResult, before: string, after: string): string[] {
  return result.changes.map((change) => {
    const range = change.after ?? change.before;
    const text = change.after ? after : before;
    const words = range ? text.slice(range.start, range.end) : '';
    return `${change.kind}${change.formatting ? ' (formatting)' : ''} ${words}`;
  });
}

async function diff(language: string, before: string[], after: string[]) {
  const [old, current] = [before.join('\n'), after.join('\n')];
  const result = await engine.diff(language, old, current);
  return { result, changes: changesOf(result, old, current) };
}

describe('import order', () => {
  it('counts sorted imports as formatting, and keeps added and removed ones', async () => {
    const [file] = await diffCase(engine, 'python/import-order');
    if (!file) throw new Error('no file');
    const code = file.result.changes.filter((change) => !change.formatting);
    expect(changesOf({ ...file.result, changes: code }, file.before, file.after)).toEqual([
      'added import json',
      'removed , save_records',
      'added args.out.with_suffix(".json").write_text(json.dumps(counts))',
    ]);
    // `Counter` moved inside `from collections import …` too.
    expect(file.result.changes.filter((change) => change.formatting)).toHaveLength(5);
  });

  it('counts names that moved inside an import list as formatting', async () => {
    const { changes } = await diff(
      'typescript',
      ["import { writeFile, readFile } from 'node:fs/promises';", 'export { readFile };'],
      ["import { readFile, writeFile } from 'node:fs/promises';", 'export { readFile };'],
    );
    expect(changes).toEqual(['moved (formatting) readFile']);
    // A dotted name isn't a list: `a.b` → `b.a` imports another module.
    const python = await diff('python', ['import a.b', ''], ['import b.a', '']);
    expect(python.changes.some((change) => change.includes('formatting'))).toBe(false);
  });

  it('keeps imports that only run a module in their order', async () => {
    const { changes } = await diff(
      'typescript',
      ["import './polyfill';", "import './setup';", "import b from 'b';", "import a from 'a';"],
      ["import './setup';", "import './polyfill';", "import a from 'a';", "import b from 'b';"],
    );
    expect(changes).toEqual(["moved import './setup';", "moved (formatting) import a from 'a';"]);
    // Another import moved past one isn't formatting either.
    const past = await diff(
      'typescript',
      ["import a from 'a';", "import './setup';", "import b from 'b';"],
      ["import './setup';", "import a from 'a';", "import b from 'b';"],
    );
    expect(past.changes.some((change) => change.includes('formatting'))).toBe(false);
  });

  it("doesn't count imports moved past other code or into a function", async () => {
    const pastCode = await diff(
      'python',
      ['import json', 'import os', '', 'X = 1', '', 'import sys', ''],
      ['import os', '', 'X = 1', '', 'import json', 'import sys', ''],
    );
    expect(pastCode.changes).toEqual(['moved import json']);
    const intoFunction = await diff(
      'python',
      ['import os', 'import sys', '', '', 'def cwd():', '    return os.getcwd()', ''],
      ['import sys', '', '', 'def cwd():', '    import os', '    return os.getcwd()', ''],
    );
    expect(intoFunction.changes).toEqual(['moved import os']);
  });

  it('shows the imports side by side in their new order, edited ones next to their old versions', async () => {
    const { result } = await diff(
      'python',
      ['import sys', 'import os', 'from .b import x, y', 'from .a import z', '', 'X = 1', ''],
      [
        'import json',
        'import os',
        'import sys',
        'from .a import z',
        'from .b import x',
        '',
        'X = 1',
        '',
      ],
    );
    const aligned = new Map(result.alignment);
    // `import json` was added: it has no partner, and nothing else around it changed.
    expect([...aligned.values()]).not.toContain(0);
    expect(aligned.get(0)).toBe(1); // import sys ↔ import os
    expect(aligned.get(1)).toBe(2); // import os ↔ import sys
    expect(aligned.get(2)).toBe(4); // from .b, which lost `y`, stays next to its new version
    expect(aligned.get(5)).toBe(6); // X = 1
  });

  it('counts reordered imports inside a function as formatting in the outline', async () => {
    const { result } = await diff(
      'python',
      ['def main():', '    import sys', '    import os', '    return os, sys', ''],
      ['def main():', '    import os', '    import sys', '    return os, sys', ''],
    );
    expect(result.outline).toEqual([
      expect.objectContaining({ name: 'main', status: 'changed', changes: 0, formatting: 1 }),
    ]);
  });

  it('counts reordered names in Scala import selectors as formatting', async () => {
    const { changes } = await diff(
      'scala',
      ['import scala.collection.{Map, Set, Seq}', 'import java.io.File', '', 'object A'],
      ['import java.io.File', 'import scala.collection.{Map, Seq, Set}', '', 'object A'],
    );
    expect(changes.every((change) => change.startsWith('moved (formatting)'))).toBe(true);
  });
});
