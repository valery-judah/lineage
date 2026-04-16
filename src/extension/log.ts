import * as vscode from 'vscode';
import { errorDetails, failureDetails, GitError, gitErrorText } from './git/runner';

let channel: vscode.LogOutputChannel | undefined;

/**
 * Creates the "Lineage" output channel. Call once from activate(). It's a log with levels: VS Code
 * also writes it to Lineage.log in the extension logs folder, and Developer: Set Log Level… sets
 * how much it keeps. Debug adds the steps of showing a view, to find out why one stays blank.
 */
export function createLog(): vscode.Disposable {
  channel = vscode.window.createOutputChannel('Lineage', { log: true });
  return channel;
}

/** Writes a line to the "Lineage" output channel. */
export function log(message: string): void {
  channel?.info(message);
}

/** Writes an error to the output channel. */
export function logError(message: string): void {
  channel?.error(message);
}

/** Writes a step to the output channel, when its log level is Debug or Trace. */
export function logDebug(message: string): void {
  channel?.debug(message);
}

/**
 * Writes an error that Lineage shows in a page, not in a message, to the output channel: what
 * failed, the error, and where it happened.
 */
export function logFailure(text: string, error: unknown): void {
  logError(`${text}\n${failureDetails(error)}`);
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
  logError(error === undefined ? text : `${text}\n${errorDetails(error)}`);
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
