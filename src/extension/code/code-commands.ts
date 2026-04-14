// The code commands (Go to Definition and the others) as VS Code commands, for the keybindings
// and the right-click menu of the diff's code. Each runs in the active panel that shows code.
import * as vscode from 'vscode';
import type { CodeCommand, CodePlace } from '../../protocol/messages';

/** A webview panel whose pages show code that the commands can run on. */
export interface CodePanel {
  /** The panel is the active tab. */
  readonly active: boolean;
  /**
   * Runs the command at `place`, from the right-click menu, or at the page's cursor (a
   * keybinding). The page sends the place, and shows the answer next to it.
   */
  requestCommand(command: CodeCommand, place?: CodePlace): void;
}

/** The VS Code command of each code command. */
export const CODE_COMMAND_IDS: Record<CodeCommand, string> = {
  definition: 'lineage.code.goToDefinition',
  declaration: 'lineage.code.goToDeclaration',
  typeDefinition: 'lineage.code.goToTypeDefinition',
  implementation: 'lineage.code.goToImplementations',
  references: 'lineage.code.goToReferences',
  findAllReferences: 'lineage.code.findAllReferences',
  findAllImplementations: 'lineage.code.findAllImplementations',
  callHierarchy: 'lineage.code.showCallHierarchy',
  typeHierarchy: 'lineage.code.showTypeHierarchy',
};

const panels = new Set<CodePanel>();

export function registerCodePanel(panel: CodePanel): vscode.Disposable {
  panels.add(panel);
  return new vscode.Disposable(() => panels.delete(panel));
}

/**
 * The place a right-click menu was opened on: the page puts it in the element's
 * data-vscode-context, and VS Code passes that to the command.
 */
export function placeFromMenu(context: unknown): CodePlace | undefined {
  if (typeof context !== 'object' || context === null) return undefined;
  const { side, line, character, file } = context as Record<string, unknown>;
  if (side !== 'before' && side !== 'after') return undefined;
  if (!Number.isInteger(line) || !Number.isInteger(character)) return undefined;
  return {
    side,
    line: line as number,
    character: character as number,
    ...(Number.isInteger(file) && { file: file as number }),
  };
}

export function registerCodeCommands(): vscode.Disposable[] {
  return (Object.entries(CODE_COMMAND_IDS) as [CodeCommand, string][]).map(([command, id]) =>
    vscode.commands.registerCommand(id, (context?: unknown) => {
      const panel = [...panels].find((candidate) => candidate.active);
      panel?.requestCommand(command, placeFromMenu(context));
    }),
  );
}
