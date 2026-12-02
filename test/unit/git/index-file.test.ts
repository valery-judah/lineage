import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indexEntry, readIndexFile, writeIndexFile } from '../../../src/extension/git/index-file';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let root: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: devNull,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Alice Ng',
      GIT_AUTHOR_EMAIL: 'alice@example.com',
      GIT_COMMITTER_NAME: 'Alice Ng',
      GIT_COMMITTER_EMAIL: 'alice@example.com',
    },
    encoding: 'utf8',
  });
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  root = join(mkdtempSync(join(tmpdir(), 'lineage-index-')), 'repo');
  mkdirSync(root);
  run('init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'one\ntwo\n');
  run('add', '-A');
  run('commit', '-q', '-m', 'First');
});

afterAll(() => {
  rmSync(join(root, '..'), { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('index file', () => {
  it('reads index entries', async () => {
    expect(await indexEntry(git, root, 'a.txt')).toEqual({ mode: '100644', conflicted: false });
    expect(await indexEntry(git, root, 'missing.txt')).toBeUndefined();
    expect(await readIndexFile(git, root, 'a.txt')).toBe('one\ntwo\n');
    expect(await readIndexFile(git, root, 'missing.txt')).toBeUndefined();
  });

  it('replaces the content in the index without touching the working copy', async () => {
    await writeIndexFile(git, root, 'a.txt', 'one\nTWO\n', {
      mode: '100644',
      fromWorkingCopy: false,
    });
    expect(await readIndexFile(git, root, 'a.txt')).toBe('one\nTWO\n');
    expect(readFileSync(join(root, 'a.txt'), 'utf8')).toBe('one\ntwo\n');
    expect(run('diff', '--cached', '--name-only').trim()).toBe('a.txt');
  });

  it('adds a file that is not in the index yet', async () => {
    writeFileSync(join(root, 'new.txt'), 'x\ny\n');
    await writeIndexFile(git, root, 'new.txt', 'x\n', { mode: '100644', fromWorkingCopy: true });
    expect(await readIndexFile(git, root, 'new.txt')).toBe('x\n');
  });

  it('converts line endings of working copy text as git add would', async () => {
    run('config', 'core.autocrlf', 'true');
    try {
      await writeIndexFile(git, root, 'a.txt', 'one\r\ntwo\r\n', {
        mode: '100644',
        fromWorkingCopy: true,
      });
      expect(await readIndexFile(git, root, 'a.txt')).toBe('one\ntwo\n');
    } finally {
      run('config', '--unset', 'core.autocrlf');
    }
  });
});
