import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  commitOnly,
  commitStaged,
  commitStagedAnd,
  lastCommit,
  preparedMessage,
  remoteBranchWith,
  undoLastCommit,
} from '../../../src/extension/git/commit';
import { GitRunner, gitErrorText } from '../../../src/extension/git/runner';

const git = new GitRunner('git');
let root: string;

const ENV = {
  GIT_CONFIG_GLOBAL: devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Alice Ng',
  GIT_AUTHOR_EMAIL: 'alice@example.com',
  GIT_COMMITTER_NAME: 'Alice Ng',
  GIT_COMMITTER_EMAIL: 'alice@example.com',
};
const saved = Object.keys(ENV).map((name) => [name, process.env[name]] as const);

function run(...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trimEnd();
}

const write = (file: string, text: string) => writeFileSync(join(root, file), text);
const read = (file: string) => readFileSync(join(root, file), 'utf8');
const status = () => run('status', '--porcelain', '-uall').split('\n').filter(Boolean);
/** "M a.txt" for each file the last commit changed. */
const committed = () =>
  run('show', '--format=', '--name-status', '--no-renames', 'HEAD')
    .split('\n')
    .filter(Boolean)
    .map((line) => line.replace('\t', ' '));
const atHead = (file: string) => run('show', `HEAD:${file}`);
const leftovers = () =>
  readdirSync(join(root, '.git')).filter((name) => name.startsWith('lineage-'));

function hook(name: string, script: string): void {
  const file = join(root, '.git/hooks', name);
  writeFileSync(file, `#!/bin/sh\n${script}\n`);
  chmodSync(file, 0o755);
}

beforeAll(() => {
  Object.assign(process.env, ENV);
});

/** part.txt is partly staged, a.txt is staged, b.txt is changed, and new.txt is untracked. */
beforeEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lineage-commit-')));
  run('init', '-q', '-b', 'main');
  write('part.txt', '1\n2\n3\n');
  write('a.txt', 'a\n');
  write('b.txt', 'b\n');
  write('c.txt', 'c\n');
  run('add', '-A');
  run('commit', '-q', '-m', 'Add files');
  write('part.txt', '1 staged\n2\n3\n');
  write('a.txt', 'a, edited\n');
  run('add', 'part.txt', 'a.txt');
  write('part.txt', '1 staged\n2\n3 unstaged\n');
  write('b.txt', 'b, edited\n');
  write('new.txt', 'new\n');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('commitStaged', () => {
  it('commits what’s staged and leaves the rest', async () => {
    const { sha } = await commitStaged(git, root, { message: 'Subject\n\nBody\n# kept' });
    expect(sha).toBe(run('rev-parse', 'HEAD'));
    expect(committed()).toEqual(['M a.txt', 'M part.txt']);
    expect(atHead('part.txt')).toBe('1 staged\n2\n3');
    expect(run('log', '-1', '--format=%B').trim()).toBe('Subject\n\nBody\n# kept');
    expect(status()).toEqual([' M b.txt', ' M part.txt', '?? new.txt']);
  });

  it('amends the last commit, and signs off', async () => {
    await commitStaged(git, root, { message: 'All', amend: true, signOff: true });
    expect(run('rev-list', '--count', 'HEAD')).toBe('1');
    expect(run('log', '-1', '--format=%B').trim()).toBe(
      'All\n\nSigned-off-by: Alice Ng <alice@example.com>',
    );
    expect(atHead('a.txt')).toBe('a, edited');
  });

  it('says so when nothing is staged', async () => {
    run('reset', '-q');
    await expect(commitStaged(git, root, { message: 'x' })).rejects.toThrow(
      'There are no changes to commit.',
    );
  });

  it('gives the hook’s message when a hook refuses the commit', async () => {
    hook('pre-commit', 'echo "lint failed in a.txt"; exit 1');
    const error = await commitStaged(git, root, { message: 'x' }).catch((e: unknown) => e);
    expect(gitErrorText(error)).toBe('lint failed in a.txt');
  });
});

describe('commitOnly', () => {
  it('commits the staged version of a partly staged file, and keeps the rest', async () => {
    await commitOnly(git, root, [{ path: 'part.txt', from: 'index' }], { message: 'Part' });
    expect(committed()).toEqual(['M part.txt']);
    expect(atHead('part.txt')).toBe('1 staged\n2\n3');
    expect(read('part.txt')).toBe('1 staged\n2\n3 unstaged\n');
    expect(status()).toEqual(['M  a.txt', ' M b.txt', ' M part.txt', '?? new.txt']);
    expect(leftovers()).toEqual([]);
  });

  it('commits unstaged and untracked files without staging them first', async () => {
    const result = await commitOnly(
      git,
      root,
      [
        { path: 'b.txt', from: 'workingTree' },
        { path: 'new.txt', from: 'workingTree' },
      ],
      { message: 'Unstaged' },
    );
    expect(result.indexError).toBeUndefined();
    expect(committed()).toEqual(['M b.txt', 'A new.txt']);
    expect(status()).toEqual(['M  a.txt', 'MM part.txt']);
  });

  it('takes the file on disk when a partly staged file is picked in both groups', async () => {
    await commitOnly(
      git,
      root,
      [
        { path: 'part.txt', from: 'index' },
        { path: 'part.txt', from: 'workingTree' },
      ],
      { message: 'Both' },
    );
    expect(atHead('part.txt')).toBe('1 staged\n2\n3 unstaged');
    expect(status()).toEqual(['M  a.txt', ' M b.txt', '?? new.txt']);
  });

  it('commits staged and unstaged deletions and renames', async () => {
    run('reset', '-q', '--hard');
    run('rm', '-q', 'a.txt');
    unlinkSync(join(root, 'b.txt'));
    run('mv', 'c.txt', 'moved.txt');
    await commitOnly(
      git,
      root,
      [
        { path: 'b.txt', from: 'workingTree' },
        { path: 'moved.txt', previousPath: 'c.txt', from: 'index' },
      ],
      { message: 'Move' },
    );
    expect(committed()).toEqual(['D b.txt', 'D c.txt', 'A moved.txt']);
    expect(status()).toEqual(['D  a.txt', '?? new.txt']);
    await commitOnly(git, root, [{ path: 'a.txt', from: 'index' }], { message: 'Delete' });
    expect(committed()).toEqual(['D a.txt']);
  });

  it('commits a staged new file that Git ignores and changed since', async () => {
    write('.gitignore', 'ignored.txt\n');
    write('ignored.txt', 'one\n');
    run('add', '-f', 'ignored.txt');
    write('ignored.txt', 'two\n');
    await commitOnly(git, root, [{ path: 'ignored.txt', from: 'workingTree' }], { message: 'x' });
    expect(atHead('ignored.txt')).toBe('two');
  });

  it('takes names with pattern characters as they are', async () => {
    write('n[1].txt', 'brackets\n');
    write('n1.txt', 'one\n');
    write('sp ace ü.txt', 'space\n');
    await commitOnly(
      git,
      root,
      ['n[1].txt', 'sp ace ü.txt'].map((path) => ({ path, from: 'workingTree' as const })),
      { message: 'Names' },
    );
    expect(run('-c', 'core.quotePath=false', 'show', '--format=', '--name-only', 'HEAD')).toBe(
      'n[1].txt\nsp ace ü.txt',
    );
    expect(status()).toContain('?? n1.txt');
  });

  it('makes the first commit of a repository', async () => {
    rmSync(join(root, '.git'), { recursive: true });
    run('init', '-q', '-b', 'main');
    run('add', 'a.txt');
    await commitOnly(git, root, [{ path: 'b.txt', from: 'workingTree' }], { message: 'First' });
    expect(committed()).toEqual(['A b.txt']);
    expect(status()).toContain('A  a.txt');
  });

  it('amends with only the picked files, or only the message', async () => {
    const before = run('rev-parse', 'HEAD');
    await commitOnly(git, root, [{ path: 'b.txt', from: 'workingTree' }], {
      message: 'Amended',
      amend: true,
    });
    expect(run('rev-parse', 'HEAD')).not.toBe(before);
    expect(atHead('b.txt')).toBe('b, edited');
    expect(atHead('a.txt')).toBe('a');
    const tree = run('rev-parse', 'HEAD^{tree}');
    await commitOnly(git, root, [], { message: 'Reworded', amend: true });
    expect(run('rev-parse', 'HEAD^{tree}')).toBe(tree);
    expect(run('log', '--format=%s')).toBe('Reworded');
    expect(status()).toEqual(['M  a.txt', 'MM part.txt', '?? new.txt']);
  });

  it('leaves the index alone when a hook refuses the commit', async () => {
    const before = status();
    hook('pre-commit', 'exit 1');
    await expect(
      commitOnly(git, root, [{ path: 'b.txt', from: 'workingTree' }], { message: 'x' }),
    ).rejects.toThrow();
    expect(status()).toEqual(before);
    expect(leftovers()).toEqual([]);
  });

  it('refuses during a merge, which would lose the other branch’s changes', async () => {
    run('reset', '-q', '--hard');
    run('switch', '-q', '-c', 'side');
    write('c.txt', 'side\n');
    run('commit', '-q', '-am', 'Side');
    run('switch', '-q', 'main');
    run('merge', '-q', '--no-ff', '--no-commit', 'side');
    write('b.txt', 'b, again\n');
    await expect(
      commitOnly(git, root, [{ path: 'b.txt', from: 'workingTree' }], { message: 'x' }),
    ).rejects.toThrow('Can’t commit only some files during a merge.');
    expect(await preparedMessage(git, root)).toBe("Merge branch 'side'");
    // Everything together is the merge commit.
    await commitStagedAnd(git, root, ['b.txt'], { message: 'Merge' });
    expect(run('log', '-1', '--format=%P').split(' ')).toHaveLength(2);
    expect(status()).toEqual(['?? new.txt']);
    expect(await preparedMessage(git, root)).toBeUndefined();
  });

  it('refuses while files have conflicts', async () => {
    run('reset', '-q', '--hard');
    run('switch', '-q', '-c', 'side');
    write('c.txt', 'side\n');
    run('commit', '-q', '-am', 'Side');
    run('switch', '-q', 'main');
    write('c.txt', 'main\n');
    run('commit', '-q', '-am', 'Main');
    expect(() => run('merge', '-q', 'side')).toThrow();
    // One at a time: a commit started before the previous one is awaited rejects unhandled.
    for (const commit of [
      () => commitStaged(git, root, { message: 'x' }),
      () => commitOnly(git, root, [], { message: 'x' }),
      () => commitStagedAnd(git, root, [], { message: 'x' }),
    ]) {
      await expect(commit()).rejects.toThrow('unresolved merge conflicts');
    }
    expect(await preparedMessage(git, root)).toBe("Merge branch 'side'");
  });
});

describe('commitStagedAnd', () => {
  it('commits staged and unstaged files together', async () => {
    await commitStagedAnd(git, root, ['b.txt', 'new.txt', 'part.txt'], { message: 'All' });
    expect(committed()).toEqual(['M a.txt', 'M b.txt', 'A new.txt', 'M part.txt']);
    expect(atHead('part.txt')).toBe('1 staged\n2\n3 unstaged');
    expect(status()).toEqual([]);
    expect(leftovers()).toEqual([]);
  });

  it('leaves the index alone when the commit fails, and follows a hook that changes it', async () => {
    const before = status();
    hook('commit-msg', 'exit 1');
    await expect(commitStagedAnd(git, root, ['b.txt'], { message: 'x' })).rejects.toThrow();
    expect(status()).toEqual(before);
    unlinkSync(join(root, '.git/hooks/commit-msg'));
    // As formatters run by a hook do.
    hook('pre-commit', 'echo formatted > b.txt && git add b.txt');
    await commitStagedAnd(git, root, ['b.txt'], { message: 'x' });
    expect(atHead('b.txt')).toBe('formatted');
    expect(status()).toEqual([' M part.txt', '?? new.txt']);
  });
});

describe('undoLastCommit', () => {
  it('stages the commit’s changes and gives its message', async () => {
    await commitStaged(git, root, { message: 'Subject\n\nBody' });
    const undone = await undoLastCommit(git, root);
    expect(undone.message).toBe('Subject\n\nBody');
    expect(run('log', '--format=%s')).toBe('Add files');
    expect(status()).toEqual(['M  a.txt', ' M b.txt', 'MM part.txt', '?? new.txt']);
  });

  it('undoes the first commit, and then there is none', async () => {
    await undoLastCommit(git, root);
    expect(await lastCommit(git, root)).toBeUndefined();
    expect(existsSync(join(root, 'c.txt'))).toBe(true);
    expect(status()).toContain('A  c.txt');
    await expect(undoLastCommit(git, root)).rejects.toThrow('There’s no commit to undo.');
  });
});

describe('remoteBranchWith', () => {
  it('names the remote branch that has the commit', async () => {
    const first = run('rev-parse', 'HEAD');
    expect(await remoteBranchWith(git, root, first)).toBeUndefined();
    run('update-ref', 'refs/remotes/origin/main', first);
    run('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    expect(await remoteBranchWith(git, root, first)).toBe('origin/main');
    const { sha } = await commitStaged(git, root, { message: 'Next' });
    expect(await remoteBranchWith(git, root, sha)).toBeUndefined();
  });
});
