import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';

const grammarDir = resolve(import.meta.dirname, '../../../grammars');

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir });
});

describe('engine.parse', () => {
  it('parses TypeScript', async () => {
    const result = await engine.parse('typescript', 'const x: number = 1;\n');
    expect(result).toMatchObject({ grammar: 'typescript', hasErrors: false });
    expect(result?.nodeCount).toBeGreaterThan(5);
  });

  it('parses TSX', async () => {
    const result = await engine.parse(
      'typescriptreact',
      'const a = <div className="x">{y}</div>;\n',
    );
    expect(result).toMatchObject({ grammar: 'tsx', hasErrors: false });
  });

  it('parses JavaScript with the TSX grammar', async () => {
    const result = await engine.parse('javascript', 'export function f(a, b) { return a + b; }\n');
    expect(result).toMatchObject({ grammar: 'tsx', hasErrors: false });
  });

  it('parses Python', async () => {
    const result = await engine.parse('python', 'def f(x):\n    return x + 1\n');
    expect(result).toMatchObject({ grammar: 'python', hasErrors: false });
  });

  it('parses Scala 2 and Scala 3 syntax', async () => {
    const scala2 = 'object App {\n  def f(x: Int): Int = {\n    x + 1\n  }\n}\n';
    const scala3 = 'object App:\n  def f(x: Int): Int =\n    x + 1\n  end f\n';
    for (const text of [scala2, scala3]) {
      expect(await engine.parse('scala', text)).toMatchObject({
        grammar: 'scala',
        hasErrors: false,
      });
    }
  });

  it('reports syntax errors', async () => {
    const result = await engine.parse('typescript', 'const = ;\n');
    expect(result?.hasErrors).toBe(true);
  });

  it('returns undefined for languages without a grammar', async () => {
    expect(engine.supports('rust')).toBe(false);
    expect(await engine.parse('rust', 'fn main() {}\n')).toBeUndefined();
  });
});
