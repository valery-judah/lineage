// Every diff fixture must parse without errors, except the side that is broken on purpose.
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';

const projectRoot = resolve(import.meta.dirname, '../../..');
const fixturesDir = join(projectRoot, 'test/fixtures/diff');
const expectedToFail = new Set(['python/syntax-error/after/words.py']);

const languageIds: Record<string, string> = {
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.scala': 'scala',
};

function fixtureFiles(): string[] {
  return readdirSync(fixturesDir, { recursive: true, encoding: 'utf8' })
    .filter((path) => extname(path) in languageIds)
    .map((path) => join(fixturesDir, path))
    .sort();
}

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

describe('diff fixtures', () => {
  it('has fixtures', () => {
    expect(fixtureFiles().length).toBeGreaterThan(40);
  });

  it.each(fixtureFiles().map((file) => [relative(fixturesDir, file), file]))(
    '%s parses',
    async (name, file) => {
      const languageId = languageIds[extname(file)] ?? '';
      const result = await engine.parse(languageId, readFileSync(file, 'utf8'));
      expect(result?.hasErrors).toBe(expectedToFail.has(name));
    },
  );
});
