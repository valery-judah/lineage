// Opens a version of the diff viewer's file in an editor tab, at the line the viewer shows.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { matchingLine } from '../../engine/line/matching-line';
import { splitLines } from '../../engine/text';
import type { DiffInput, EditorTarget } from '../../protocol/messages';
import type { GitRunner } from '../git/runner';
import { revisionUri } from '../revisions/revision-documents';
import { commitName, resolveCommit, workingTreeSide } from './editor-targets';

/** Where the diff's file is, so the viewer can open its versions. */
export interface DiffFiles {
  /** The repository's folder (a worktree's folder, for a worktree's changes). */
  root: string;
  /** The file's path in the working tree, when it isn't the diff's: it was renamed since. */
  workingPath?: string;
}

/**
 * Opens `target` in the active editor group with the cursor on the line that matches `lines`
 * (0-based, one per side). A side opens at its own line. The working tree, when it isn't a side,
 * opens at the line that matches the new side's line (the old side's for a deleted file), found
 * with a line diff of the two texts. Throws when the file can't be opened.
 */
export async function openInEditor(
  git: GitRunner,
  files: DiffFiles,
  input: DiffInput,
  target: EditorTarget,
  lines: { before: number; after: number },
): Promise<void> {
  const workingPath = files.workingPath ?? input.path;
  const onDisk = (filePath: string) => vscode.Uri.file(path.join(files.root, filePath));

  if (target === 'workingTree') {
    const document = await vscode.workspace.openTextDocument(onDisk(workingPath));
    const shown = workingTreeSide(input);
    if (shown) {
      await showAt(document, lines[shown]);
      return;
    }
    const from = input.after.missing ? 'before' : 'after';
    const line = matchingLine(
      splitLines(input[from].text).lines,
      splitLines(document.getText()).lines,
      lines[from],
    );
    await showAt(document, line);
    return;
  }

  const side = input[target];
  const sidePath = side.path ?? input.path;
  let uri: vscode.Uri;
  if (side.version.kind === 'workingTree') {
    uri = onDisk(sidePath);
  } else {
    const name = commitName(side.version);
    if (!name) return;
    const sha = await resolveCommit(git, files.root, name);
    uri = revisionUri({ root: files.root, sha, path: sidePath, workingPath });
  }
  await showAt(await vscode.workspace.openTextDocument(uri), lines[target]);
}

/** Shows the document with the cursor at the start of `line`, in the middle of the editor. */
async function showAt(document: vscode.TextDocument, line: number): Promise<void> {
  const position = new vscode.Position(Math.max(0, Math.min(line, document.lineCount - 1)), 0);
  const editor = await vscode.window.showTextDocument(document, {
    viewColumn: vscode.ViewColumn.Active,
    selection: new vscode.Selection(position, position),
  });
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
}
