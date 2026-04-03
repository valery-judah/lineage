import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  canOpenSide,
  commitName,
  editorTargets,
  resolveCommit,
  workingTreeSide,
} from '../../../src/extension/webviews/editor-targets';
import type { DiffInput, DiffSide, Version } from '../../../src/protocol/messages';

function side(version: Version, missing = false): DiffSide {
  return { version, text: missing ? '' : 'x\n', ...(missing && { missing: true }) };
}

function input(before: DiffSide, after: DiffSide): DiffInput {
  return { path: 'a.txt', languageId: 'plaintext', before, after };
}

const SHA = 'b84f157c2a9e4d1f8b3c6a7e5d4f3a2b1c0d9e8f';

describe('commitName', () => {
  it('names the versions that are commits', () => {
    expect(commitName({ kind: 'commit', sha: SHA })).toBe(SHA);
    expect(commitName({ kind: 'head', branch: 'main' })).toBe('HEAD');
    expect(commitName({ kind: 'head', sha: SHA })).toBe(SHA);
    expect(commitName({ kind: 'branch', name: 'feature/search' })).toBe(
      'refs/heads/feature/search',
    );
    expect(commitName({ kind: 'remote', name: 'origin/main' })).toBe('refs/remotes/origin/main');
    expect(commitName({ kind: 'tag', name: 'v1.1.0' })).toBe('refs/tags/v1.1.0');
    expect(commitName({ kind: 'stash', name: 'stash@{0}' })).toBe('stash@{0}');
  });

  it('has no name for the other versions', () => {
    expect(commitName({ kind: 'staged' })).toBeUndefined();
    expect(commitName({ kind: 'workingTree' })).toBeUndefined();
    expect(commitName({ kind: 'stash' })).toBeUndefined();
    expect(commitName({ kind: 'none', reason: 'firstCommit' })).toBeUndefined();
  });
});

describe('canOpenSide', () => {
  it('opens commits and the working tree that have the file', () => {
    expect(canOpenSide(side({ kind: 'commit', sha: SHA }))).toBe(true);
    expect(canOpenSide(side({ kind: 'workingTree', unsaved: true }))).toBe(true);
    expect(canOpenSide(side({ kind: 'commit', sha: SHA }, true))).toBe(false);
    expect(canOpenSide(side({ kind: 'workingTree' }, true))).toBe(false);
  });

  it("doesn't open the staged version", () => {
    expect(canOpenSide(side({ kind: 'staged' }))).toBe(false);
  });
});

describe('editorTargets', () => {
  it('opens the working tree when it is a side, though the file is unsaved', () => {
    const diff = input(side({ kind: 'staged' }), side({ kind: 'workingTree' }));
    expect(workingTreeSide(diff)).toBe('after');
    expect(editorTargets(diff, false)).toEqual({ workingTree: true, before: false, after: true });
  });

  it('opens the working tree of a commit’s change when the file is on disk', () => {
    const diff = input(side({ kind: 'commit', sha: SHA }), side({ kind: 'commit', sha: SHA }));
    expect(workingTreeSide(diff)).toBeUndefined();
    expect(editorTargets(diff, true)).toEqual({ workingTree: true, before: true, after: true });
    expect(editorTargets(diff, false)).toEqual({ workingTree: false, before: true, after: true });
  });

  it('leaves out a side without the file', () => {
    const diff = input(side({ kind: 'none', reason: 'firstCommit' }, true), side({ kind: 'head' }));
    expect(editorTargets(diff, true)).toEqual({ workingTree: true, before: false, after: true });
  });
});

describe('resolveCommit', () => {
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
    dir = mkdtempSync(join(tmpdir(), 'lineage-editor-targets-'));
    run('init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    run('add', '.');
    run('commit', '-q', '-m', 'One');
    run('tag', '-a', 'v1', '-m', 'Version 1');
    head = run('rev-parse', 'HEAD');
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('finds the commit of HEAD, a branch, and an annotated tag', async () => {
    expect(await resolveCommit(git, dir, 'HEAD')).toBe(head);
    expect(await resolveCommit(git, dir, 'refs/heads/main')).toBe(head);
    expect(await resolveCommit(git, dir, 'refs/tags/v1')).toBe(head);
  });

  it('throws for a branch that is gone', async () => {
    await expect(resolveCommit(git, dir, 'refs/heads/gone')).rejects.toThrow();
  });
});
