// The diff viewer's settings (lineage.diff.*). The viewer's toolbar changes them, so they're the
// same in every diff and kept between sessions.
import * as vscode from 'vscode';
import type { DiffOptions } from '../../engine/api';
import type { DiffViewSettings } from '../../protocol/messages';
import { updateSetting } from '../features';

const SECTION = 'lineage.diff';

export function readDiffSettings(): DiffViewSettings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const layout = config.get<string>('layout', 'sideBySide');
  return {
    layout: layout === 'inline' ? 'inline' : 'sideBySide',
    collapseUnchanged: config.get('collapseUnchanged', true),
    contextLines: Math.max(0, Math.min(100, Math.round(config.get('contextLines', 3)))),
    showFormatting: config.get('showFormatting', false),
    ignoreWhitespace: whitespaceSetting(config.get<unknown>('ignoreWhitespace', 'none')),
    ignoreBlankLines: config.get('ignoreBlankLines', false),
    ignoreCase: config.get('ignoreCase', false),
    ignoreLineEndings: config.get('ignoreLineEndings', true),
    continueToNextFile: config.get('continueToNextFile', true),
    alignChanges: config.get('alignChanges', false),
    wordWrap: config.get('wordWrap', false),
    showOutline: config.get('showOutline', true),
  };
}

/** Reads the whitespace setting; `true` and `false` from before it was a choice mean "all" and "none". */
function whitespaceSetting(value: unknown): DiffViewSettings['ignoreWhitespace'] {
  if (value === true) return 'all';
  return value === 'trailing' || value === 'all' ? value : 'none';
}

/**
 * Saves changes from the viewer's toolbar to the user settings. A setting changed back to its
 * default is removed, so settings.json only lists what differs.
 */
export async function updateDiffSettings(changes: Partial<DiffViewSettings>): Promise<void> {
  for (const [key, value] of Object.entries(changes))
    await updateSetting(`${SECTION}.${key}`, value);
}

export function onDiffSettingsChange(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration(SECTION)) listener();
  });
}

/** The settings the engine uses. A change to these needs the diff computed again. */
export function engineOptions(settings: DiffViewSettings): DiffOptions {
  return {
    ignoreWhitespace: settings.ignoreWhitespace,
    ignoreCase: settings.ignoreCase,
    ignoreBlankLines: settings.ignoreBlankLines,
  };
}

export function sameEngineOptions(a: DiffViewSettings, b: DiffViewSettings): boolean {
  return (
    a.ignoreWhitespace === b.ignoreWhitespace &&
    a.ignoreCase === b.ignoreCase &&
    a.ignoreBlankLines === b.ignoreBlankLines
  );
}
