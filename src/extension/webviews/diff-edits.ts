// Edits made in the diff viewer's new side, applied to the file's document in VS Code.
import * as vscode from 'vscode';
import type { TextEdit } from '../../protocol/messages';

/**
 * Applies the viewer's edits to the document at `uri`, opening it when it isn't open. The document
 * gets unsaved changes, as when typing in its editor. Throws when VS Code refuses the edit.
 */
export async function applyViewerEdits(uri: vscode.Uri, changes: TextEdit[]): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const edit = new vscode.WorkspaceEdit();
  for (const change of changes) {
    const range = new vscode.Range(
      document.validatePosition(new vscode.Position(change.from.line, change.from.character)),
      document.validatePosition(new vscode.Position(change.to.line, change.to.character)),
    );
    edit.replace(uri, range, change.text);
  }
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('the editor refused the change');
}

/** How the file is indented: as its editor has it when one is open, else as the settings say. */
export function indentation(uri: vscode.Uri): { tabSize: number; insertSpaces: boolean } {
  const editor = vscode.window.visibleTextEditors.find(
    (e) => e.document.uri.toString() === uri.toString(),
  );
  const { tabSize, insertSpaces } = editor?.options ?? {};
  const settings = vscode.workspace.getConfiguration('editor', uri);
  return {
    tabSize: typeof tabSize === 'number' ? tabSize : settings.get<number>('tabSize', 4),
    insertSpaces:
      typeof insertSpaces === 'boolean'
        ? insertSpaces
        : settings.get<boolean>('insertSpaces', true),
  };
}

/** Saves the document at `uri` when it's open and has unsaved changes. */
export async function saveDocument(uri: vscode.Uri): Promise<void> {
  const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (document?.isDirty && !(await document.save())) throw new Error('VS Code didn’t save it');
}
