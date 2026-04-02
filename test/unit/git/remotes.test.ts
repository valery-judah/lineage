import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isOnRemote,
  listRemotes,
  mergeBase,
  parseRemotes,
  upstreamRemote,
} from '../../../src/extension/git/remotes';
import { GitRunner } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let base: string;
let root: string;
let origin: string;
let pushed: string;
let local: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(cwd: string, ...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_COMMITTER_NAME: 'Alice Ng',
    GIT_COMMITTER_EMAIL: 'alice@example.com',
  };
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
}

beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  base = mkdtempSync(join(tmpdir(), 'lineage-remotes-'));
  root = join(base, 'repo');
  origin = join(base, 'origin.git');
  mkdirSync(root);
  run(base, 'init', '-q', '--bare', '-b', 'main', origin);
  run(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, 'a.txt'), 'one\n');
  run(root, 'add', '-A');
  run(root, 'commit', '-q', '-m', 'Pushed');
  pushed = run(root, 'rev-parse', 'HEAD');
  run(root, 'remote', 'add', 'origin', origin);
  run(root, 'remote', 'add', 'github', 'git@github.com:owner/repo.git');
  run(root, 'push', '-q', '-u', 'origin', 'main');
  writeFileSync(join(root, 'a.txt'), 'two\n');
  run(root, 'commit', '-q', '-am', 'Local only');
  local = run(root, 'rev-parse', 'HEAD');
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('remotes', () => {
  it('lists remotes with their fetch URLs', async () => {
    expect(await listRemotes(git, root)).toEqual([
      { name: 'github', url: 'git@github.com:owner/repo.git' },
      { name: 'origin', url: origin },
    ]);
  });

  it('finds the remote the branch pulls from', async () => {
    expect(await upstreamRemote(git, root, 'main')).toBe('origin');
    expect(await upstreamRemote(git, root, 'missing')).toBeUndefined();
  });

  it('knows which commits a remote has', async () => {
    expect(await isOnRemote(git, root, pushed, 'origin')).toBe(true);
    expect(await isOnRemote(git, root, local, 'origin')).toBe(false);
    expect(await isOnRemote(git, root, pushed, 'github')).toBe(false);
  });

  it('finds the newest commit shared with the upstream branch', async () => {
    expect(await mergeBase(git, root, local, 'origin/main')).toBe(pushed);
  });

  it('parseRemotes keeps fetch URLs only', () => {
    const output = 'origin\thttps://a/b.git (fetch)\norigin\thttps://push/b.git (push)\n';
    expect(parseRemotes(output)).toEqual([{ name: 'origin', url: 'https://a/b.git' }]);
  });
});
