import * as assert from 'node:assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';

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
});
