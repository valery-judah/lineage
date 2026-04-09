import * as vscode from 'vscode';
import { errorDetails, GitError, gitErrorText } from './git/runner';

let channel: vscode.OutputChannel | undefined;

/** Creates the "Lineage" output channel. Call once from activate(). */
export function createLog(): vscode.Disposable {
  channel = vscode.window.createOutputChannel('Lineage');
  return channel;
}

/** Writes a line to the "Lineage" output channel. */
export function log(message: string): void {
  channel?.appendLine(`[${new Date().toISOString()}] ${message}`);
}

/** Shows the "Lineage" output channel, keeping the focus where it is. */
export function showLog(): void {
  channel?.show(true);
}

const SHOW_OUTPUT = 'Show Output';

/**
 * Shows an error message in one line, such as "Couldn’t delete the branch fix: the branch 'fix'
 * is not fully merged", with Show Output. The whole error, with Git's full output and command,
 * goes to the output channel first.
 */
export function showError(text: string, error?: unknown): void {
  log(error === undefined ? text : `${text}\n${errorDetails(error)}`);
  void vscode.window.showErrorMessage(text, SHOW_OUTPUT).then((choice) => {
    if (choice === SHOW_OUTPUT) showLog();
  });
}

/**
 * Shows an error a command threw. An error's cause, such as the Git error behind "Couldn’t delete
 * the branch fix: …", goes to the output channel. A Git error that no sentence of Lineage's wraps
 * shows Git's own first line.
 */
export function showFailure(error: unknown): void {
  if (error instanceof Error && !(error instanceof GitError)) showError(error.message, error.cause);
  else showError(gitErrorText(error), error);
}
