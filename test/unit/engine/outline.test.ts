import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';

const grammarDir = resolve(import.meta.dirname, '../../../grammars');

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir });
});

const rows = (items: Awaited<ReturnType<Engine['outline']>>) =>
  items?.map((item) => `${item.kind} ${item.name} ${item.startLine}-${item.endLine}`);

describe('engine.outline', () => {
  it('lists Python functions, classes, and methods, with decorators', async () => {
    const text = [
      'import re', //                    0
      '',
      'def top(x):', //                  2
      '    def inner():', //             3
      '        return 1',
      '    return inner()',
      '',
      '@dataclass', //                   7
      'class Shape:',
      '    @property', //                9
      '    def area(self):',
      '        return 0',
      '',
      '    async def load(self):', //    13
      '        pass',
      '',
    ].join('\n');
    expect(rows(await engine.outline('python', text))).toEqual([
      'function top 2-5',
      'class Shape 7-14',
      'method area 9-11',
      'method load 13-14',
    ]);
  });

  it('lists TypeScript functions, named function values, classes, and methods', async () => {
    const text = [
      "import { x } from './x';", //            0
      'export function one(): void {', //        1
      '  const nested = () => 1;',
      '}',
      'export const two = async (a: number) => {', // 4
      '  return a;',
      '};',
      'const value = 3;', //                     7
      'export class Three {', //                 8
      '  handler = () => {};', //                9
      '  run(): void {}', //                     10
      '}',
      "describe('x', () => {", //               12
      '  function hidden() {}',
      '});',
      '',
    ].join('\n');
    expect(rows(await engine.outline('typescript', text))).toEqual([
      'function one 1-3',
      'function two 4-6',
      'class Three 8-11',
      'method handler 9-9',
      'method run 10-10',
    ]);
  });

  it('works for JavaScript and returns undefined without a grammar', async () => {
    expect(rows(await engine.outline('javascript', 'function f() {}\n'))).toEqual([
      'function f 0-0',
    ]);
    expect(await engine.outline('rust', 'fn main() {}\n')).toBeUndefined();
  });
});
