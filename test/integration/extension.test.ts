import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { readGraphSettings, updateGraphSettings } from '../../src/extension/graph/graph-settings';
import { applyViewerEdits, saveDocument } from '../../src/extension/webviews/diff-edits';
import { readDiffSettings } from '../../src/extension/webviews/diff-settings';

suite('Extension', () => {
  test('activates and registers its commands', async () => {
    const extension = vscode.extensions.getExtension('lineage-dev.lineage');
    assert.ok(extension, 'extension not found');
    await extension.activate();

    const commands = await vscode.commands.getCommands(true);
    const declared: { command: string }[] = extension.packageJSON.contributes.commands;
    assert.ok(declared.length > 0, 'package.json declares no commands');
    for (const { command } of declared) {
      assert.ok(commands.includes(command), `${command} is not registered`);
    }
  });

  // VS Code has no built-in Scala language, and the test VS Code has no other extensions.
  test('registers .scala files as Scala', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lineage-'));
    try {
      const file = join(dir, 'App.scala');
      await writeFile(file, 'object App:\n  def main(): Unit = ()\n');
      const document = await vscode.workspace.openTextDocument(file);
      assert.strictEqual(document.languageId, 'scala');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // F4 in the diff viewer runs lineage.diff.openWorkingFile: the viewer sends the line it shows,
  // and the working tree's file opens at the same code, past lines added since the commit.
  test('opens the working tree at the diff viewer’s line', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'lineage-')));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: devNull,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Alice Ng',
          GIT_AUTHOR_EMAIL: 'alice@example.com',
          GIT_COMMITTER_NAME: 'Alice Ng',
          GIT_COMMITTER_EMAIL: 'alice@example.com',
        },
      }).trim();
    const file = join(dir, 'a.txt');
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
    try {
      git('init', '-q', '-b', 'main');
      await writeFile(file, `${lines.join('\n')}\n`);
      git('add', '.');
      git('commit', '-q', '-m', 'One');
      const parent = git('rev-parse', 'HEAD');
      // The commit changes line 20 (0-based 19); later, two lines are added at the top.
      lines[19] = 'line twenty';
      await writeFile(file, `${lines.join('\n')}\n`);
      git('commit', '-q', '-am', 'Two');
      const sha = git('rev-parse', 'HEAD');
      await writeFile(file, `new 1\nnew 2\n${lines.join('\n')}\n`);

      await vscode.commands.executeCommand('lineage.blame.openChanges', {
        uri: vscode.Uri.file(file).toString(),
        languageId: 'plaintext',
        root: dir,
        sha,
        uncommitted: false,
        path: 'a.txt',
        previous: { sha: parent, path: 'a.txt' },
      });
      // The viewer starts at the commit's change. Until it has loaded, the request goes unanswered,
      // and F4 only asks the viewer while it's the active tab.
      const viewerActive = () => {
        const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
        return input instanceof vscode.TabInputWebview && input.viewType.endsWith('lineage.diff');
      };
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      for (let tries = 0; tries < 50 && !viewerActive(); tries++) await wait(100);
      assert.ok(viewerActive(), 'the diff viewer didn’t open');
      // Time for the viewer to load and scroll to the change.
      await wait(1000);
      const opened = (editor: vscode.TextEditor | undefined) =>
        editor?.document.uri.fsPath === file ? editor : undefined;
      let editor: vscode.TextEditor | undefined;
      for (let tries = 0; tries < 20 && !editor; tries++) {
        await vscode.commands.executeCommand('lineage.diff.openWorkingFile');
        await wait(250);
        editor = opened(vscode.window.activeTextEditor);
      }
      assert.ok(editor, 'the working tree’s file didn’t open');
      assert.strictEqual(editor.selection.active.line, 21);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await rm(dir, { recursive: true, force: true });
    }
  });

  // The diff viewer's edits are in lines and characters, with "\n" line breaks.
  test('applies the diff viewer’s edits to the document, and saves it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lineage-'));
    const file = join(dir, 'a.txt');
    try {
      await writeFile(file, 'one\r\ntwo\r\nthree\r\n');
      const uri = vscode.Uri.file(file);
      await applyViewerEdits(uri, [
        { from: { line: 0, character: 3 }, to: { line: 0, character: 3 }, text: '!\nnew' },
        { from: { line: 2, character: 0 }, to: { line: 2, character: 5 }, text: '3' },
      ]);
      const document = await vscode.workspace.openTextDocument(uri);
      assert.strictEqual(document.getText(), 'one!\r\nnew\r\ntwo\r\n3\r\n');
      assert.ok(document.isDirty);
      await saveDocument(uri);
      assert.ok(!document.isDirty);
      assert.strictEqual(await readFile(file, 'utf8'), 'one!\r\nnew\r\ntwo\r\n3\r\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // The Commit Graph's View menu saves to lineage.graph.*, and reads changes made in the settings.
  test('saves and reads the commit graph view options', async () => {
    const setting = 'lineage.graph.showHashColumn';
    assert.strictEqual(readGraphSettings().showHashColumn, false);
    try {
      await updateGraphSettings({ showHashColumn: true });
      assert.strictEqual(vscode.workspace.getConfiguration().get(setting), true);
      assert.strictEqual(readGraphSettings().showHashColumn, true);
      // Back to the default: the setting is removed, so settings.json only lists what differs.
      await updateGraphSettings({ showHashColumn: false });
      const inspected = vscode.workspace.getConfiguration().inspect(setting);
      assert.strictEqual(inspected?.globalValue, undefined);
    } finally {
      await vscode.workspace
        .getConfiguration()
        .update(setting, undefined, vscode.ConfigurationTarget.Global);
    }
  });

  // lineage.diff.wordWrap "inherit" follows VS Code's word wrap, also the settings for one
  // language, such as VS Code's own for Markdown.
  test('reads VS Code’s word wrap for each language', async () => {
    const global = vscode.ConfigurationTarget.Global;
    const python = vscode.workspace.getConfiguration('editor', { languageId: 'python' });
    const markdown = vscode.workspace.getConfiguration('diffEditor', { languageId: 'markdown' });
    const diffEditor = vscode.workspace.getConfiguration('diffEditor');
    try {
      let wrap = readDiffSettings().editorWordWrap;
      assert.strictEqual(wrap.on, false);
      assert.strictEqual(wrap.languages.markdown, true);
      assert.strictEqual(wrap.languages.python, undefined);

      await python.update('wordWrap', 'bounded', global, true);
      assert.strictEqual(readDiffSettings().editorWordWrap.languages.python, true);

      await diffEditor.update('wordWrap', 'on', global);
      await markdown.update('wordWrap', 'off', global, true);
      wrap = readDiffSettings().editorWordWrap;
      assert.strictEqual(wrap.on, true);
      assert.strictEqual(wrap.languages.markdown, false);
      assert.strictEqual(wrap.languages.python, undefined);
    } finally {
      await python.update('wordWrap', undefined, global, true);
      await markdown.update('wordWrap', undefined, global, true);
      await diffEditor.update('wordWrap', undefined, global);
    }
  });
});
