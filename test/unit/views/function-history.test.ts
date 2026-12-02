import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import { fileAtRevision, fileHistory } from '../../../src/extension/git/log';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  cachedVersions,
  definitionAt,
  type FunctionHistorySource,
  functionHistory,
  namedDefinitions,
} from '../../../src/extension/views/function-history';
import { projectRoot } from '../engine/fixture-cases';

const git = new GitRunner('git');
let root: string;
let engine: Engine;
let source: FunctionHistorySource;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(date: string, ...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_NAME: 'Alice Ng',
    GIT_COMMITTER_EMAIL: 'alice@example.com',
    GIT_COMMITTER_DATE: date,
  };
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

function commit(day: number, message: string, lines: string[]): void {
  const date = `2025-01-${String(day).padStart(2, '0')}T10:00:00Z`;
  writeFileSync(join(root, 'shop.py'), `${lines.join('\n')}\n`);
  run(date, 'add', '-A');
  run(date, 'commit', '-q', '-m', message);
}

const total = (body: string) => ['def total(items):', `    return ${body}`, ''];
const tax = (rate: string) => ['def tax(amount):', `    return amount * ${rate}`, ''];
const cart = (body: string) => ['class Cart:', '    def add(self, item):', `        ${body}`, ''];

beforeAll(async () => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
  root = mkdtempSync(join(tmpdir(), 'lineage-function-history-'));
  run('2025-01-01T10:00:00Z', 'init', '-q', '-b', 'main');
  commit(1, 'Add shop.py', [...total('sum(items)'), ...tax('0.2'), ...cart('pass')]);
  commit(2, 'Skip empty items', [
    ...total('sum(i for i in items if i)'),
    ...tax('0.2'),
    ...cart('pass'),
  ]);
  commit(3, 'Raise the tax', [
    ...total('sum(i for i in items if i)'),
    ...tax('0.25'),
    ...cart('pass'),
  ]);
  commit(4, 'Put tax first', [
    ...tax('0.25'),
    ...total('sum(i for i in items if i)'),
    ...cart('pass'),
  ]);
  commit(5, 'Rename total to subtotal', [
    ...tax('0.25'),
    ...total('sum(i for i in items if i)').map((line) => line.replace('total', 'subtotal')),
    ...cart('pass'),
  ]);
  commit(6, 'Round the subtotal', [
    ...tax('0.25'),
    'def subtotal(items):',
    '    return round(sum(i for i in items if i), 2)',
    '',
    ...cart('self.items.append(item)'),
  ]);
  const read = cachedVersions(
    (sha, path) => fileAtRevision(git, root, sha, path),
    async (text) => (await engine.outline('python', text)) ?? null,
  );
  source = {
    version: read,
    diff: (before, after) => engine.diff('python', before.text, after.text),
  };
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('functionHistory', () => {
  it('lists the commits that changed the function, across a move and a rename', async () => {
    const history = await fileHistory(git, root, 'shop.py');
    const found = await functionHistory(source, history, ['subtotal']);
    expect(found.map((revision) => [revision.summary, revision.lines])).toEqual([
      // Lines 4-5 after the move; "Put tax first" only moved it.
      ['Round the subtotal', { before: { start: 3, end: 5 }, after: { start: 3, end: 5 } }],
      ['Rename total to subtotal', { before: { start: 3, end: 5 }, after: { start: 3, end: 5 } }],
      ['Skip empty items', { before: { start: 0, end: 2 }, after: { start: 0, end: 2 } }],
      ['Add shop.py', { before: { start: 0, end: 0 }, after: { start: 0, end: 2 } }],
    ]);
    expect(found.map((revision) => revision.previousNames)).toEqual([
      undefined,
      ['total'],
      undefined,
      undefined,
    ]);
  });

  it('follows a method by its class', async () => {
    const history = await fileHistory(git, root, 'shop.py');
    const found = await functionHistory(source, history, ['Cart', 'add']);
    expect(found.map((revision) => revision.summary)).toEqual([
      'Round the subtotal',
      'Add shop.py',
    ]);
  });

  it('stops when cancelled, and says how far it got', async () => {
    const history = await fileHistory(git, root, 'shop.py');
    const read: number[] = [];
    const found = await functionHistory(source, history, ['tax'], {
      onProgress: (count) => read.push(count),
      cancelled: () => read.length >= 2,
    });
    expect(read).toEqual([0, 1]);
    expect(found).toEqual([]);
  });
});

describe('namedDefinitions', () => {
  it('names methods with their class, and finds the innermost definition at a line', () => {
    const definitions = namedDefinitions([
      { kind: 'class', name: 'Cart', startLine: 0, endLine: 5 },
      { kind: 'method', name: 'add', startLine: 1, endLine: 2 },
      { kind: 'method', name: 'drop', startLine: 4, endLine: 5 },
      { kind: 'function', name: 'total', startLine: 7, endLine: 8 },
    ]);
    expect(definitions.map((definition) => definition.names)).toEqual([
      ['Cart'],
      ['Cart', 'add'],
      ['Cart', 'drop'],
      ['total'],
    ]);
    expect(definitionAt(definitions, 2)?.names).toEqual(['Cart', 'add']);
    expect(definitionAt(definitions, 3)?.names).toEqual(['Cart']);
    expect(definitionAt(definitions, 6)).toBeUndefined();
  });
});
