// Golden files: the diff output for every fixture case is kept in test/fixtures/diff/<case>/expected.txt.
// When the engine's output changes, review the new output and update the files with `pnpm test -u`.
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEngine, type Engine } from '../../../src/engine';
import { formatDiff } from '../../../src/engine/render';
import { caseNames, diffCase, fixturesDir, projectRoot } from './fixture-cases';

let engine: Engine;
beforeAll(async () => {
  engine = await createEngine({ grammarDir: join(projectRoot, 'grammars') });
});

describe('diff output for each fixture case', () => {
  it.each(caseNames())('%s', async (caseName) => {
    const diffs = await diffCase(engine, caseName);
    const output = diffs
      .map(({ name, before, after, result }) => `# ${name}\n${formatDiff(result, before, after)}`)
      .join('\n');
    await expect(output).toMatchFileSnapshot(join(fixturesDir, caseName, 'expected.txt'));
  });
});
