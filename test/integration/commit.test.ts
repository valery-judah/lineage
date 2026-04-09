import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { GitApi, Repository } from '../../src/extension/git/vscode-git';
import type { ListedFilesRef } from '../../src/protocol/messages';

interface OpeningGitApi extends GitApi {
  openRepository(root: vscode.Uri): Promise<Repository | null>;
}

// The commit commands, from the Changes view's rows to Git. Nothing can type in the message box
// here, so the messages are ones Lineage puts there: the message Git prepared, and an undone
// commit's.
suite('Commit', () => {
  let dir: string;
  let repository: Repository;
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
    }).trimEnd();
  const write = (file: string, text: string) => writeFile(join(dir, file), text);
  const status = () => git('status', '--porcelain').split('\n').filter(Boolean);
  const committed = () =>
    git('show', '--format=', '--name-only', 'HEAD').split('\n').filter(Boolean);

  /** Waits until `check` holds: VS Code reads the repository, and the view loads, on their own time. */
  async function until(what: string, check: () => boolean): Promise<void> {
    for (let tries = 0; tries < 100; tries++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail(`timed out: ${what}`);
  }

  /** Runs a commit command until it has made a commit: the message box may still be loading. */
  async function commitWith(command: string, ...args: unknown[]): Promise<void> {
    const before = git('rev-parse', 'HEAD');
    await vscode.commands.executeCommand(command, ...args);
    assert.notStrictEqual(git('rev-parse', 'HEAD'), before, `${command} made no commit`);
  }

  /** What the menus of the Changes view pass for rows, such as "unstaged:b.txt". */
  const rows = (...files: string[]): ListedFilesRef => ({ root: dir, files });

  suiteSetup(async () => {
    dir = await realpath(await mkdtemp(join(tmpdir(), 'lineage-commit-')));
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Alice Ng');
    git('config', 'user.email', 'alice@example.com');
    for (const file of ['a.txt', 'b.txt', 'c.txt']) await write(file, `${file}\n`);
    git('add', '.');
    git('commit', '-q', '-m', 'Add files');
    await write('.git/SQUASH_MSG', 'Edit files\n\nWith a body.\n');
    await write('a.txt', 'staged\n');
    git('add', 'a.txt');
    await write('a.txt', 'staged\nunstaged\n');
    await write('b.txt', 'edited\n');
    await write('new.txt', 'new\n');

    await vscode.extensions.getExtension('lineage-dev.lineage')?.activate();
    const extension = vscode.extensions.getExtension<{ getAPI(version: 1): OpeningGitApi }>(
      'vscode.git',
    );
    const api = (await extension?.activate())?.getAPI(1);
    const opened = await api?.openRepository(vscode.Uri.file(dir));
    assert.ok(opened, 'the repository didn’t open');
    repository = opened;
    // The views follow the repository of the active editor's file.
    await vscode.window.showTextDocument(vscode.Uri.file(join(dir, 'c.txt')));
    await repository.status();
    await until('VS Code lists the changes', () => repository.state.indexChanges.length === 1);
    await vscode.commands.executeCommand('lineage.changes.focus');
    // Time for the view to load and for Git's message to be put in the box.
    await new Promise((resolve) => setTimeout(resolve, 1500));
  });

  suiteTeardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await rm(dir, { recursive: true, force: true });
  });

  test('commits the staged changes, undoes the commit, and commits everything', async () => {
    await commitWith('lineage.commitStaged');
    assert.deepStrictEqual(committed(), ['a.txt']);
    assert.strictEqual(git('show', 'HEAD:a.txt'), 'staged');
    assert.strictEqual(git('log', '-1', '--format=%B').trim(), 'Edit files\n\nWith a body.');
    assert.deepStrictEqual(status(), [' M a.txt', ' M b.txt', '?? new.txt']);

    await vscode.commands.executeCommand('lineage.undoCommit');
    assert.strictEqual(git('log', '--format=%s'), 'Add files');
    assert.deepStrictEqual(status(), ['MM a.txt', ' M b.txt', '?? new.txt']);

    // The undone commit's message is back in the box.
    await commitWith('lineage.commitAll');
    assert.deepStrictEqual(committed(), ['a.txt', 'b.txt', 'new.txt']);
    assert.strictEqual(git('log', '-1', '--format=%B').trim(), 'Edit files\n\nWith a body.');
    assert.deepStrictEqual(status(), []);
  });

  test('commits only the selected rows, staged or not', async () => {
    await vscode.commands.executeCommand('lineage.undoCommit');
    git('reset', '-q');
    git('add', 'a.txt');
    await repository.status();
    await commitWith('lineage.changes.commit', rows('unstaged:b.txt', 'unstaged:new.txt'));
    assert.deepStrictEqual(committed(), ['b.txt', 'new.txt']);
    assert.deepStrictEqual(status(), ['M  a.txt']);
  });

  test('stages and unstages all selected rows', async () => {
    await write('b.txt', 'again\n');
    await write('c.txt', 'again\n');
    await repository.status();
    const run = (id: string, ...files: string[]) =>
      vscode.commands.executeCommand(`lineage.changes.${id}`, rows(...files));
    await run('stage', 'unstaged:b.txt', 'unstaged:c.txt');
    assert.deepStrictEqual(status(), ['M  a.txt', 'M  b.txt', 'M  c.txt']);
    await run('unstage', 'staged:b.txt', 'staged:c.txt');
    assert.deepStrictEqual(status(), ['M  a.txt', ' M b.txt', ' M c.txt']);
  });

  test('amends the last commit with the staged files, keeping its message', async () => {
    const before = git('log', '--format=%s');
    await vscode.commands.executeCommand('lineage.changes.amend');
    await commitWith('lineage.commitStaged');
    assert.strictEqual(git('log', '--format=%s'), before);
    assert.deepStrictEqual(committed(), ['a.txt', 'b.txt', 'new.txt']);
    assert.deepStrictEqual(status(), [' M b.txt', ' M c.txt']);
  });

  test('commits and pushes', async () => {
    // Puts the commit's message back in the box, where this commit takes it from.
    await vscode.commands.executeCommand('lineage.undoCommit');
    const remote = join(dir, '.git', 'remote.git');
    git('init', '-q', '--bare', remote);
    git('remote', 'add', 'origin', remote);
    git('push', '-q', '-u', 'origin', 'main');
    await repository.status();
    await commitWith('lineage.changes.commitAndPush', { ...rows(), scope: 'staged' });
    assert.deepStrictEqual(committed(), ['a.txt', 'b.txt', 'new.txt']);
    assert.strictEqual(git('--git-dir', remote, 'rev-parse', 'main'), git('rev-parse', 'HEAD'));
    assert.deepStrictEqual(status(), [' M b.txt', ' M c.txt']);
  });
});
