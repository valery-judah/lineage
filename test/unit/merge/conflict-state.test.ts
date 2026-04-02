import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  acceptSide,
  mergedName,
  parseConflictedFiles,
  readConflictedFiles,
  readConflictVersions,
  readOperation,
} from '../../../src/extension/merge/conflict-state';

describe('parseConflictedFiles', () => {
  it('reads what each side did from the stage modes', () => {
    const output = [
      '1 M. N... 100644 100644 100644 a b README.md',
      'u UU N... 100644 100644 100644 100644 h1 h2 h3 pricing.py',
      'u UD N... 100644 100644 000000 100644 h1 h2 h3 shipping.py',
      'u AA N... 000000 100644 100644 100644 h1 h2 h3 new file.py',
      '',
    ].join('\0');
    expect(parseConflictedFiles(output)).toEqual([
      { path: 'pricing.py', ours: 'modified', theirs: 'modified' },
      { path: 'shipping.py', ours: 'modified', theirs: 'deleted' },
      { path: 'new file.py', ours: 'added', theirs: 'added' },
    ]);
  });
});

describe('mergedName', () => {
  it('reads the branch from a merge message', () => {
    expect(mergedName("Merge branch 'feature/discounts'\n\n# Conflicts:")).toBe(
      'feature/discounts',
    );
    expect(mergedName("Merge remote-tracking branch 'origin/main' into dev")).toBe('origin/main');
    expect(mergedName('Something else')).toBeUndefined();
  });
});

describe('a merge in progress', () => {
  let dir: string;
  const git = new GitRunner('git');
  const run = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'A',
        GIT_AUTHOR_EMAIL: 'a@example.com',
        GIT_COMMITTER_NAME: 'A',
        GIT_COMMITTER_EMAIL: 'a@example.com',
      },
    });

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'lineage-merge-'));
    run('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n');
    run('add', '.');
    run('commit', '-q', '-m', 'base');
    run('switch', '-q', '-c', 'side');
    writeFileSync(join(dir, 'a.txt'), 'one\nTWO side\n');
    run('commit', '-q', '-am', 'side');
    run('switch', '-q', 'main');
    writeFileSync(join(dir, 'a.txt'), 'one\nTWO main\n');
    run('commit', '-q', '-am', 'main');
    try {
      run('merge', 'side');
    } catch {
      // The conflict is the point.
    }
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('names the operation and its sides', async () => {
    const operation = await readOperation(git, dir);
    expect(operation).toMatchObject({
      kind: 'merge',
      title: 'Merging side into main',
      ours: { name: 'main' },
      theirs: { name: 'side' },
    });
  });

  it('lists the conflicted file and its three versions', async () => {
    expect(await readConflictedFiles(git, dir)).toEqual([
      { path: 'a.txt', ours: 'modified', theirs: 'modified' },
    ]);
    expect(await readConflictVersions(git, dir, 'a.txt')).toEqual({
      base: 'one\ntwo\n',
      ours: 'one\nTWO main\n',
      theirs: 'one\nTWO side\n',
    });
  });

  it('resolves a file with one side', async () => {
    await acceptSide(git, dir, { path: 'a.txt', ours: 'modified', theirs: 'modified' }, 'theirs');
    expect(readFileSync(join(dir, 'a.txt'), 'utf8')).toBe('one\nTWO side\n');
    expect(await readConflictedFiles(git, dir)).toEqual([]);
  });
});
