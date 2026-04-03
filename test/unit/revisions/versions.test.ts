import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import { commitVersion, refVersion } from '../../../src/extension/revisions/versions';

const git = new GitRunner('git');
let dir: string;
let head: string;

function run(...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_COMMITTER_NAME: 'Alice Ng',
    GIT_COMMITTER_EMAIL: 'alice@example.com',
  };
  return execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lineage-versions-'));
  run('init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  run('add', '.');
  run('commit', '-q', '-m', 'First');
  head = run('rev-parse', 'HEAD');
  run('tag', 'v1.0.0');
  run('update-ref', 'refs/remotes/origin/main', 'HEAD');
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('refVersion', () => {
  it('tells branches, remote branches, tags, HEAD, and commits apart', async () => {
    expect(await refVersion(git, dir, 'main')).toEqual({ kind: 'branch', name: 'main' });
    expect(await refVersion(git, dir, 'origin/main')).toEqual({
      kind: 'remote',
      name: 'origin/main',
    });
    expect(await refVersion(git, dir, 'v1.0.0')).toEqual({ kind: 'tag', name: 'v1.0.0' });
    expect(await refVersion(git, dir, 'HEAD')).toEqual({ kind: 'head' });
    expect(await refVersion(git, dir, head)).toEqual({ kind: 'commit', sha: head });
    expect(await refVersion(git, dir, head.slice(0, 7))).toEqual({ kind: 'commit', sha: head });
    expect(await refVersion(git, dir, 'gone')).toEqual({ kind: 'branch', name: 'gone' });
  });
});

describe('commitVersion', () => {
  it('leaves out empty facts', () => {
    expect(commitVersion(head, { subject: '', author: 'Alice Ng', ago: undefined })).toEqual({
      kind: 'commit',
      sha: head,
      author: 'Alice Ng',
    });
  });
});
