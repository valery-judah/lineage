// The diff viewer's settings (lineage.diff.*). The viewer's toolbar changes them, so they're the
// same in every diff and kept between sessions. With them goes VS Code's word wrap, which
// lineage.diff.wordWrap follows when it's "inherit".
import * as vscode from 'vscode';
import type { DiffOptions } from '../../engine/api';
import type { DiffSettingsChange, DiffViewSettings } from '../../protocol/messages';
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
    wordWrap: wrapSetting(config.get<unknown>('wordWrap', 'inherit')),
    editorWordWrap: readEditorWordWrap(),
    showOutline: config.get('showOutline', true),
  };
}

/** Reads the whitespace setting; `true` and `false` from before it was a choice mean "all" and "none". */
function whitespaceSetting(value: unknown): DiffViewSettings['ignoreWhitespace'] {
  if (value === true) return 'all';
  return value === 'trailing' || value === 'all' ? value : 'none';
}

function wrapSetting(value: unknown): DiffViewSettings['wordWrap'] {
  return value === 'off' || value === 'on' ? value : 'inherit';
}

/** VS Code's settings that the "inherit" word wrap follows. */
const EDITOR_WRAP = ['diffEditor.wordWrap', 'editor.wordWrap'];

/**
 * Whether VS Code's diff editor wraps lines, for files of one language or by default. Its
 * "wordWrapColumn" and "bounded" wrap at a column; here they wrap at the pane's edge.
 */
function editorWraps(languageId?: string): boolean {
  const scope = languageId === undefined ? undefined : { languageId };
  const diff = vscode.workspace
    .getConfiguration('diffEditor', scope)
    .get<string>('wordWrap', 'inherit');
  if (diff === 'on' || diff === 'off') return diff === 'on';
  return (
    vscode.workspace.getConfiguration('editor', scope).get<string>('wordWrap', 'off') !== 'off'
  );
}

function readEditorWordWrap(): DiffViewSettings['editorWordWrap'] {
  const on = editorWraps();
  const languages: Record<string, boolean> = {};
  const config = vscode.workspace.getConfiguration();
  // The languages with their own value for either setting, in any settings file or by default.
  const ids = new Set(EDITOR_WRAP.flatMap((key) => config.inspect(key)?.languageIds ?? []));
  for (const id of ids) {
    const wraps = editorWraps(id);
    if (wraps !== on) languages[id] = wraps;
  }
  return { on, languages };
}

/**
 * Saves changes from the viewer's toolbar to the user settings. A setting changed back to its
 * default is removed, so settings.json only lists what differs.
 */
export async function updateDiffSettings(changes: DiffSettingsChange): Promise<void> {
  for (const [key, value] of Object.entries(changes))
    await updateSetting(`${SECTION}.${key}`, value);
}

export function onDiffSettingsChange(listener: () => void): vscode.Disposable {
  return vscode.workspace.onDidChangeConfiguration((event) => {
    const affected = [SECTION, ...EDITOR_WRAP].some((key) => event.affectsConfiguration(key));
    if (affected) listener();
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
