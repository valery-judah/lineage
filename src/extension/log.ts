import * as vscode from 'vscode';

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
