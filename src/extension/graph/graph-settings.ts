// The commit graph's view options (lineage.graph.*). Its View menu changes them, so they're the
// same in every window and kept between sessions, and they can be set in the Settings editor.
import * as vscode from 'vscode';
import { GRAPH_SETTING_KEYS, validGraphSettings } from '../../protocol/graph-settings';
import type { GraphViewSettings } from '../../protocol/messages';
import { updateSetting } from '../features';

const SECTION = 'lineage.graph';

export function readGraphSettings(): GraphViewSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  return validGraphSettings((key) => config.get<unknown>(key));
}

/**
 * Saves changes from the View menu to the user settings. A setting changed back to its default is
 * removed, so settings.json only lists what differs.
 */
export async function updateGraphSettings(changes: Partial<GraphViewSettings>): Promise<void> {
  for (const key of GRAPH_SETTING_KEYS) {
    const value = changes[key];
    if (typeof value === 'boolean') await updateSetting(`${SECTION}.${key}`, value);
  }
}

export function onGraphSettingsChange(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration(SECTION)) listener();
  });
}
