import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { GitRunner } from '../../../src/extension/git/runner';
import {
  applyStash,
  branchFromStash,
  dropStash,
  listStashes,
  PartlyDoneError,
  parseStashSubject,
  pathList,
  pushStash,
  type Stash,
  stashFiles,
  stashRef,
} from '../../../src/extension/git/stashes';
import {
  looseConflicts,
  readConflictedFiles,
  readOperation,
} from '../../../src/extension/merge/conflict-state';

const git = new GitRunner('git');
let root: string;
const savedGlobalConfig = process.env.GIT_CONFIG_GLOBAL;

function run(...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Alice Ng',
    GIT_AUTHOR_EMAIL: 'alice@example.com',
    GIT_AUTHOR_DATE: '2025-01-01T10:00:00Z',
    GIT_COMMITTER_NAME: 'Alice Ng',
    GIT_COMMITTER_EMAIL: 'alice@example.com',
    GIT_COMMITTER_DATE: '2025-01-01T10:00:00Z',
  };
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

const write = (file: string, text: string) => writeFileSync(join(root, file), text);
const read = (file: string) => readFileSync(join(root, file), 'utf8');

/** A repository with two commits' worth of files and two stashes: "Second" on top. */
beforeEach(() => {
  process.env.GIT_CONFIG_GLOBAL = devNull;
  if (root) rmSync(root, { recursive: true, force: true });
  root = mkdtempSync(join(tmpdir(), 'lineage-stashes-'));
  run('init', '-q', '-b', 'main');
  write('a.txt', 'one\n');
  write('b.txt', 'two\n');
  run('add', '-A');
  run('commit', '-q', '-m', 'Add files');
  write('a.txt', 'one, edited\n');
  run('stash', 'push', '-q', '-m', 'First');
  write('b.txt', 'two, edited\n');
  write('c.txt', 'new\n');
  run('stash', 'push', '-q', '--include-untracked', '-m', 'Second');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  if (savedGlobalConfig === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = savedGlobalConfig;
});

describe('listStashes', () => {
  it('lists the stashes newest first, with their branch, base, and untracked files', async () => {
    const head = run('rev-parse', 'HEAD');
    const stashes = await listStashes(git, root);
    expect(stashes.map((s) => [s.index, s.message, s.branch, s.base === head])).toEqual([
      [0, 'Second', 'main', true],
      [1, 'First', 'main', true],
    ]);
    expect(stashes[0]?.untracked).toBeDefined();
    expect(stashes[1]?.untracked).toBeUndefined();
    expect(stashes[0]).toMatchObject({
      author: 'Alice Ng',
      summary: 'On main: Second',
      authorTime: Date.parse('2025-01-01T10:00:00Z'),
    });
  });

  it('lists the files of a stash, then its untracked files', async () => {
    const [second, first] = await listStashes(git, root);
    if (!second || !first) throw new Error('no stashes');
    expect(await stashFiles(git, root, second)).toEqual([
      { status: 'M', path: 'b.txt', added: 1, deleted: 1 },
      { status: 'A', path: 'c.txt', added: 1, deleted: 0, untracked: true },
    ]);
    expect((await stashFiles(git, root, first)).map((file) => file.path)).toEqual(['a.txt']);
  });

  it('is empty without stashes', async () => {
    run('stash', 'clear');
    expect(await listStashes(git, root)).toEqual([]);
  });
});

describe('parseStashSubject', () => {
  it('reads the branch and message, and keeps Git’s own message whole', () => {
    expect(parseStashSubject('On main: WIP: README badges')).toEqual({
      branch: 'main',
      message: 'WIP: README badges',
    });
    expect(parseStashSubject('WIP on feature/x: b84f157 Add docstrings')).toEqual({
      branch: 'feature/x',
      message: 'WIP on feature/x: b84f157 Add docstrings',
    });
    expect(parseStashSubject('On (no branch): Try')).toEqual({ detached: true, message: 'Try' });
  });

  it('takes the branch from the stash commit when the list has only a message', () => {
    expect(parseStashSubject('autostash', 'On feature: autostash')).toEqual({
      branch: 'feature',
      message: 'autostash',
    });
    expect(parseStashSubject('Saved by a tool', 'Saved by a tool')).toEqual({
      message: 'Saved by a tool',
    });
  });

  it('lists a stash stored by `git rebase --autostash` with its branch', async () => {
    write('a.txt', 'one, auto\n');
    const sha = run('stash', 'create');
    run('checkout', '--', 'a.txt');
    run('stash', 'store', '-m', 'autostash', sha);
    expect((await listStashes(git, root))[0]).toMatchObject({
      message: 'autostash',
      branch: 'main',
    });
  });

  it('takes the branch from the stash commit when a stored message looks like Git’s', async () => {
    expect(parseStashSubject('On hold: waiting', 'WIP on main: b84f157 Add docstrings')).toEqual({
      branch: 'main',
      message: 'On hold: waiting',
    });
    write('a.txt', 'one, held\n');
    const sha = run('stash', 'create');
    run('checkout', '--', 'a.txt');
    run('stash', 'store', '-m', 'On hold: waiting for the API', sha);
    expect((await listStashes(git, root))[0]).toMatchObject({
      message: 'On hold: waiting for the API',
      branch: 'main',
    });
  });

  it('reads messages with control characters', async () => {
    write('a.txt', 'one, odd\n');
    run('stash', 'push', '-q', '-m', 'unit\x1fand\x1erecord');
    const list = await listStashes(git, root);
    expect(list.map((s) => [s.index, s.message])).toEqual([
      [0, 'unit\x1fand\x1erecord'],
      [1, 'Second'],
      [2, 'First'],
    ]);
  });
});

describe('stash commands', () => {
  it('finds a stash by its SHA after the list changed', async () => {
    const first = (await listStashes(git, root))[1];
    expect(await stashRef(git, root, first?.sha ?? '')).toBe('refs/stash@{1}');
    write('a.txt', 'one, again\n');
    run('stash', 'push', '-q', '-m', 'Third');
    expect(await stashRef(git, root, first?.sha ?? '')).toBe('refs/stash@{2}');
    await expect(stashRef(git, root, 'f'.repeat(40))).rejects.toThrow();
  });

  it('applies a stash and keeps it, or pops it', async () => {
    const [second, first] = await stashes();
    expect(await applyStash(git, root, first, false)).toEqual(applied);
    expect(read('a.txt')).toBe('one, edited\n');
    expect(await listStashes(git, root)).toHaveLength(2);
    run('checkout', '--', 'a.txt');
    expect(await applyStash(git, root, second, true)).toEqual(applied);
    expect(read('b.txt')).toBe('two, edited\n');
    expect(read('c.txt')).toBe('new\n');
    expect((await listStashes(git, root)).map((s) => s.message)).toEqual(['First']);
  });

  it('works when a branch is named "stash"', async () => {
    run('branch', 'stash');
    const [second, first] = await stashes();
    expect(await applyStash(git, root, first, false)).toEqual(applied);
    run('checkout', '--', 'a.txt');
    await dropStash(git, root, second.sha);
    await branchFromStash(git, root, first, 'from-stash');
    expect(run('branch', '--show-current')).toBe('from-stash');
  });

  it('returns the files left with conflicts, and keeps a popped stash then', async () => {
    write('a.txt', 'one, changed in a commit\n');
    run('commit', '-q', '-am', 'Change a');
    const [, first] = await stashes();
    expect(await applyStash(git, root, first, true)).toEqual({
      conflicts: ['a.txt'],
      untrackedLeft: [],
    });
    expect(await listStashes(git, root)).toHaveLength(2);
    // The conflicts page lists them, though no merge or other operation is in progress, and
    // names the sides from Git's labels in the file.
    expect(await readOperation(git, root)).toBeUndefined();
    const conflicted = await readConflictedFiles(git, root);
    expect(conflicted).toMatchObject([{ path: 'a.txt', ours: 'modified', theirs: 'modified' }]);
    expect(await looseConflicts(git, root, conflicted)).toEqual({
      applied: 'stash',
      ours: {
        version: { kind: 'branch', name: 'main', current: true },
        detail: 'main, your branch',
      },
      theirs: { version: { kind: 'stash' }, detail: 'the stash being applied' },
    });
  });

  it('puts back the untracked files of a stash that left conflicts', async () => {
    write('b.txt', 'two, changed in a commit\n');
    run('commit', '-q', '-am', 'Change b');
    const [second] = await stashes();
    expect(await applyStash(git, root, second, true)).toEqual({
      conflicts: ['b.txt'],
      untrackedLeft: [],
    });
    expect(read('c.txt')).toBe('new\n');
  });

  it('names the stash’s side of a conflict in a file renamed since the stash', async () => {
    const lines = (change: string) =>
      Array.from({ length: 12 }, (_, n) => (n === 5 ? change : `line ${n + 1}`)).join('\n');
    write('long.txt', `${lines('line 6')}\n`);
    run('add', 'long.txt');
    run('commit', '-q', '-m', 'Add long.txt');
    write('long.txt', `${lines('line 6, stashed')}\n`);
    run('stash', 'push', '-q', '-m', 'Long');
    run('mv', 'long.txt', 'renamed.txt');
    write('renamed.txt', `${lines('line 6, committed')}\n`);
    run('commit', '-q', '-am', 'Rename long.txt');
    const [long] = await stashes();
    expect((await applyStash(git, root, long, false)).conflicts).toEqual(['renamed.txt']);
    expect(read('renamed.txt')).toContain('>>>>>>> Stashed changes:long.txt');
    const conflicted = await readConflictedFiles(git, root);
    expect((await looseConflicts(git, root, conflicted)).applied).toBe('stash');
  });

  it('throws Git’s message when local changes are in the way', async () => {
    write('a.txt', 'one, local\n');
    const [, first] = await stashes();
    await expect(applyStash(git, root, first, false)).rejects.toThrow(/a\.txt/);
  });

  it('applies none of a stash with untracked files that Git would apply in part', async () => {
    const [second] = await stashes();
    // One of its untracked files is back in the working tree.
    write('c.txt', 'other\n');
    await expect(applyStash(git, root, second, true)).rejects.toThrow(
      'The stash’s untracked file c.txt is already in the working tree.',
    );
    expect(read('b.txt')).toBe('two\n');
    expect(read('c.txt')).toBe('other\n');
    // Local changes to a file it changed.
    rmSync(join(root, 'c.txt'));
    write('b.txt', 'two, local\n');
    await expect(applyStash(git, root, second, true)).rejects.toThrow(
      'Your changes to b.txt would be overwritten.',
    );
    expect(existsSync(join(root, 'c.txt'))).toBe(false);
    expect(await listStashes(git, root)).toHaveLength(2);
  });

  it('applies none of a stash when a file is where it needs a folder', async () => {
    mkdirSync(join(root, 'dir'));
    write('dir/new.txt', 'new\n');
    write('a.txt', 'one, with dir\n');
    run('stash', 'push', '-q', '--include-untracked', '-m', 'Dir');
    write('dir', 'a file\n');
    const [dir] = await stashes();
    await expect(applyStash(git, root, dir, true)).rejects.toThrow(
      'The file dir is in the way of the stash’s untracked files.',
    );
    expect(read('a.txt')).toBe('one\n');
  });

  it('applies none of a stash when an untracked file is where it writes a file', async () => {
    run('checkout', '-q', '-b', 'feature');
    write('x.txt', 'x\n');
    run('add', 'x.txt');
    run('commit', '-q', '-m', 'Add x');
    write('x.txt', 'x, stashed\n');
    write('u.txt', 'u\n');
    run('stash', 'push', '-q', '--include-untracked', '-m', 'On feature');
    run('checkout', '-q', 'main');
    write('x.txt', 'x, untracked here\n');
    const [onFeature] = await stashes();
    await expect(applyStash(git, root, onFeature, false)).rejects.toThrow(
      'The untracked file x.txt is in the way of the stash’s changes.',
    );
    expect(existsSync(join(root, 'u.txt'))).toBe(false);
  });

  it('applies a stash that deletes a file deleted in the working tree too', async () => {
    rmSync(join(root, 'b.txt'));
    write('u.txt', 'u\n');
    run('stash', 'push', '-q', '--include-untracked', '-m', 'Delete b');
    rmSync(join(root, 'b.txt'));
    const [deleting] = await stashes();
    expect(await applyStash(git, root, deleting, true)).toEqual(applied);
    expect(read('u.txt')).toBe('u\n');
  });

  it('applies a stash that changed a submodule’s commit', async () => {
    run('init', '-q', '-b', 'main', 'sub');
    run('-C', 'sub', 'commit', '-q', '--allow-empty', '-m', 'One');
    const one = run('-C', 'sub', 'rev-parse', 'HEAD');
    run('-C', 'sub', 'commit', '-q', '--allow-empty', '-m', 'Two');
    run('update-index', '--add', '--cacheinfo', `160000,${one},sub`);
    run('commit', '-q', '-m', 'Add sub');
    // The submodule's checkout is at its second commit, which is staged and stashed. Git leaves
    // the checkout there.
    run('add', 'sub');
    write('u.txt', 'u\n');
    run('stash', 'push', '-q', '--include-untracked', '-m', 'Bump sub');
    const [bump] = await stashes();
    expect(await applyStash(git, root, bump, true)).toEqual(applied);
    expect(read('u.txt')).toBe('u\n');
  });

  it.runIf(ignoresCase())(
    'applies a stash that changed only the case of a name, where names ignore case',
    async () => {
      write('foo.txt', 'foo\n');
      run('add', 'foo.txt');
      run('commit', '-q', '-m', 'Add foo');
      run('mv', 'foo.txt', 'Foo.txt');
      write('u.txt', 'u\n');
      run('stash', 'push', '-q', '--include-untracked', '-m', 'Case');
      const [renamed] = await stashes();
      expect(await applyStash(git, root, renamed, true)).toEqual(applied);
    },
  );

  it('says when Git popped a stash but couldn’t drop it', async () => {
    const [, first] = await stashes();
    const lock = join(root, '.git', 'refs', 'stash.lock');
    writeFileSync(lock, '');
    const popping = applyStash(git, root, first, true);
    await expect(popping).rejects.toThrow(/^Applied the stash, but couldn’t drop it: cannot lock/);
    await expect(popping).rejects.toBeInstanceOf(PartlyDoneError);
    rmSync(lock);
    expect(read('a.txt')).toBe('one, edited\n');
    expect(await listStashes(git, root)).toHaveLength(2);
  });

  it('drops a stash, and makes a branch from one', async () => {
    const [second, first] = await stashes();
    await dropStash(git, root, second.sha);
    expect((await listStashes(git, root)).map((s) => s.message)).toEqual(['First']);
    expect(await branchFromStash(git, root, first, 'from-stash')).toEqual(applied);
    expect(run('branch', '--show-current')).toBe('from-stash');
    expect(read('a.txt')).toBe('one, edited\n');
    expect(await listStashes(git, root)).toEqual([]);
  });

  it('makes a branch from a stash whose untracked file was committed since', async () => {
    write('c.txt', 'committed\n');
    run('add', 'c.txt');
    run('commit', '-q', '-m', 'Add c');
    const [second] = await stashes();
    expect(await branchFromStash(git, root, second, 'from-second')).toEqual(applied);
    expect(read('c.txt')).toBe('new\n');
    expect(read('b.txt')).toBe('two, edited\n');
  });

  it('returns the conflicts when the stash conflicts with staged changes on the new branch', async () => {
    write('a.txt', 'one, staged\n');
    run('add', 'a.txt');
    const [, first] = await stashes();
    expect(await branchFromStash(git, root, first, 'from-stash')).toEqual({
      conflicts: ['a.txt'],
      untrackedLeft: [],
    });
    expect(run('branch', '--show-current')).toBe('from-stash');
    expect(await listStashes(git, root)).toHaveLength(2);
  });

  it('makes no branch when the stash wouldn’t apply there', async () => {
    const [, first] = await stashes();
    write('a.txt', 'one, local\n');
    await expect(branchFromStash(git, root, first, 'from-stash')).rejects.toThrow(
      'Your changes to a.txt would be overwritten.',
    );
    run('checkout', '--', 'a.txt');
    // The name of the current branch.
    const existing = branchFromStash(git, root, first, 'main');
    await expect(existing).rejects.toThrow(/already exists/);
    await expect(existing).rejects.not.toBeInstanceOf(PartlyDoneError);
    // A stash with staged changes, while other changes are staged.
    write('a.txt', 'one, staged\n');
    run('add', 'a.txt');
    run('stash', 'push', '-q', '-m', 'Staged');
    write('b.txt', 'two, staged\n');
    run('add', 'b.txt');
    const [staged] = await stashes();
    await expect(branchFromStash(git, root, staged, 'from-stash')).rejects.toThrow(
      /Commit or unstage your staged changes first/,
    );
    expect(run('branch', '--show-current')).toBe('main');
    expect(run('branch', '--list', 'from-stash')).toBe('');
  });

  it('stashes changes with a message, and says when there was nothing to stash', async () => {
    expect(await pushStash(git, root, 'Nothing', 'tracked')).toEqual({ stashed: false });
    write('a.txt', 'one, more\n');
    write('d.txt', 'untracked\n');
    expect(await pushStash(git, root, 'Tracked only', 'tracked')).toEqual({ stashed: true });
    expect(read('d.txt')).toBe('untracked\n');
    expect(await pushStash(git, root, '', 'untracked')).toEqual({ stashed: true });
    const [newest, tracked] = await listStashes(git, root);
    expect(newest?.message).toMatch(/^WIP on main: /);
    expect(newest?.untracked).toBeDefined();
    expect(tracked?.message).toBe('Tracked only');
  });

  it('stashes staged changes, or says there are none', async () => {
    write('a.txt', 'one, unstaged\n');
    expect(await pushStash(git, root, 'Staged', 'staged')).toEqual({ stashed: false });
    write('b.txt', 'two, staged\n');
    run('add', 'b.txt');
    expect(await pushStash(git, root, 'Staged', 'staged')).toEqual({ stashed: true });
    expect(read('b.txt')).toBe('two\n');
    expect(read('a.txt')).toBe('one, unstaged\n');
  });

  it('says when Git made a staged stash but left the changes in place', async () => {
    write('a.txt', 'one, staged\n');
    run('add', 'a.txt');
    write('a.txt', 'one, staged and edited\n');
    const result = await pushStash(git, root, 'Staged', 'staged');
    expect(result).toMatchObject({ stashed: true, changesLeft: expect.stringMatching(/a\.txt/) });
    expect((await listStashes(git, root))[0]?.message).toBe('Staged');
  });
});

describe('pathList', () => {
  it('names up to three paths, then counts the rest', () => {
    expect(pathList(['a'])).toBe('a');
    expect(pathList(['a', 'b'])).toBe('a and b');
    expect(pathList(['a', 'b', 'c'])).toBe('a, b, and c');
    expect(pathList(['a', 'b', 'c', 'd', 'e'])).toBe('a, b, and 3 more');
  });
});

const applied = { conflicts: [], untrackedLeft: [] };

/** Whether the file system of the temporary folder ignores the case of names. */
function ignoresCase(): boolean {
  const folder = mkdtempSync(join(tmpdir(), 'lineage-case-'));
  try {
    writeFileSync(join(folder, 'probe'), '');
    return existsSync(join(folder, 'PROBE'));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The stashes, newest first; every test starts with two. */
async function stashes(): Promise<[Stash, Stash, ...Stash[]]> {
  const list = await listStashes(git, root);
  if (list.length < 2) throw new Error('expected at least two stashes');
  return list as [Stash, Stash, ...Stash[]];
}
