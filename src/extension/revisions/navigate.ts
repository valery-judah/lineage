// Opening a file as it was at a commit, and stepping to the previous or next commit that changed
// it while keeping the cursor on the same line.
import * as vscode from 'vscode';
import type { FileRevision } from '../git/log';
import {
  activeFileContext,
  type FileContext,
  historyOf,
  previousRevision,
  type RevisionDeps,
} from './context';
import { pickRevision } from './pick';
import { revisionUri } from './revision-documents';

/** Opens the file at `revision` in the active editor's place, on the same line. */
async function openRevision(file: FileContext, revision: FileRevision): Promise<void> {
  const uri = revisionUri({
    root: file.root,
    sha: revision.sha,
    path: revision.path,
    workingPath: file.workingPath,
  });
  await openKeepingLine(uri);
}

async function openKeepingLine(uri: vscode.Uri): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const line = editor?.selection.active.line ?? 0;
  const document = await vscode.workspace.openTextDocument(uri);
  const target = Math.min(line, document.lineCount - 1);
  const position = new vscode.Position(target, 0);
  await vscode.window.showTextDocument(document, {
    ...(editor?.viewColumn !== undefined && { viewColumn: editor.viewColumn }),
    selection: new vscode.Selection(position, position),
    preview: true,
  });
}

export async function openPreviousRevision(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;
  const previous = await previousRevision(deps.git, file, history);
  if (!previous) {
    void vscode.window.showInformationMessage('This is the oldest version of the file.');
    return;
  }
  await openRevision(file, previous);
}

/** From a file at a commit: the next newer commit, or the working copy after the newest. */
export async function openNextRevision(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file?.revision) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;
  const index = history.findIndex((revision) => revision.sha === file.revision?.sha);
  const next = index > 0 ? history[index - 1] : undefined;
  if (next) await openRevision(file, next);
  else await openKeepingLine(file.workingUri);
}

export async function openWorkingFile(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (file) await openKeepingLine(file.workingUri);
}

export async function openFileAtRevision(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;
  const revision = await pickRevision(history, 'Open File at Commit');
  if (revision) await openRevision(file, revision);
}
