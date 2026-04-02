// The file a revision command works on: the active editor's file, either the working copy or a
// read-only copy at a commit.
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { EngineClient } from '../engine-client';
import { type FileRevision, fileAtRevision, fileHistory } from '../git/log';
import type { GitRunner } from '../git/runner';
import type { GitApi } from '../git/vscode-git';
import { parseRevisionUri, type RevisionRef } from './revision-documents';

export interface RevisionDeps {
  gitApi: GitApi;
  git: GitRunner;
  engine: EngineClient;
  extensionUri: vscode.Uri;
}

export interface FileContext {
  root: string;
  /** Path in the working tree, relative to the root, with forward slashes. */
  workingPath: string;
  workingUri: vscode.Uri;
  /** Set when the editor shows the file at a commit (a lineage-rev document). */
  revision?: RevisionRef;
  document: vscode.TextDocument;
}

/**
 * The repository of the active file, or else the first open repository (the one the Commits view
 * shows). Works without a text editor, such as from a view or a webview tab. Shows a message and
 * returns undefined when no repository is open.
 */
export function currentRepositoryRoot(gitApi: GitApi): string | undefined {
  const uri = vscode.window.activeTextEditor?.document.uri;
  const revision = uri && parseRevisionUri(uri);
  if (revision) return revision.root;
  const repository =
    (uri?.scheme === 'file' ? gitApi.getRepository(uri) : null) ?? gitApi.repositories[0];
  if (!repository) void vscode.window.showInformationMessage('No Git repository is open.');
  return repository?.rootUri.fsPath;
}

/** The active editor's file. Shows a message and returns undefined when there's none. */
export function activeFileContext(gitApi: GitApi): FileContext | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (!document) {
    void vscode.window.showInformationMessage('Open a file first.');
    return undefined;
  }

  const revision = parseRevisionUri(document.uri);
  if (revision) {
    return {
      root: revision.root,
      workingPath: revision.workingPath,
      workingUri: vscode.Uri.file(path.join(revision.root, revision.workingPath)),
      revision,
      document,
    };
  }

  const repository = document.uri.scheme === 'file' ? gitApi.getRepository(document.uri) : null;
  if (!repository) {
    void vscode.window.showInformationMessage('This file is not in a Git repository.');
    return undefined;
  }
  const root = repository.rootUri.fsPath;
  return {
    root,
    workingPath: path.relative(root, document.uri.fsPath).split(path.sep).join('/'),
    workingUri: document.uri,
    document,
  };
}

/** The file's history, or a message and undefined when it has none (not committed yet). */
export async function historyOf(
  git: GitRunner,
  file: FileContext,
): Promise<FileRevision[] | undefined> {
  const history = await fileHistory(git, file.root, file.workingPath);
  if (history.length === 0) {
    void vscode.window.showInformationMessage(`${file.workingPath} has no commits yet.`);
    return undefined;
  }
  return history;
}

/**
 * The commit before what the editor shows. For a file at a commit: the next older commit in its
 * history. For the working copy: the newest commit, unless the working copy is identical to it
 * (nothing to compare), then the one before.
 */
export async function previousRevision(
  git: GitRunner,
  file: FileContext,
  history: FileRevision[],
): Promise<FileRevision | undefined> {
  if (file.revision) {
    const index = history.findIndex((revision) => revision.sha === file.revision?.sha);
    return index < 0 ? undefined : history[index + 1];
  }
  const [newest, older] = history;
  if (!newest) return undefined;
  const newestText = await fileAtRevision(git, file.root, newest.sha, newest.path);
  return newestText === file.document.getText() ? older : newest;
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}
