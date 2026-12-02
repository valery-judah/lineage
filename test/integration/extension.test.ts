import * as assert from 'node:assert';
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
});
