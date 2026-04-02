// Finds the color theme VS Code is using and reads its token colors, so the diff viewer can
// color code the same way the editor does.
import * as vscode from 'vscode';
import type { SyntaxTheme } from '../../protocol/messages';
import { loadThemeFile, withCustomizations } from './theme-file';

interface ThemeContribution {
  id?: string;
  label?: string;
  uiTheme?: string;
  path?: string;
}

/**
 * The active theme's colors, or null when its file can't be found or read. The viewer then uses
 * a built-in theme of the same kind (light or dark).
 */
export async function loadActiveTheme(log: (message: string) => void): Promise<SyntaxTheme | null> {
  const themeName = vscode.workspace.getConfiguration('workbench').get<string>('colorTheme');
  if (!themeName) return null;

  for (const extension of vscode.extensions.all) {
    const themes: unknown = extension.packageJSON?.contributes?.themes;
    if (!Array.isArray(themes)) continue;
    const theme = (themes as ThemeContribution[]).find(
      (t) => t.path && (t.id === themeName || t.label === themeName),
    );
    if (!theme?.path) continue;

    try {
      const file = await loadThemeFile(
        vscode.Uri.joinPath(extension.extensionUri, theme.path).toString(),
        {
          read: async (location) =>
            new TextDecoder().decode(
              await vscode.workspace.fs.readFile(vscode.Uri.parse(location)),
            ),
          resolve: (from, relative) =>
            vscode.Uri.joinPath(vscode.Uri.parse(from), '..', relative).toString(),
        },
      );
      for (const warning of file.warnings) log(warning);
      // The id is what settings use (labels can be translation keys such as "%darkPlusLabel%").
      const label = theme.id ?? theme.label ?? themeName;
      const customizations = vscode.workspace
        .getConfiguration('editor')
        .get('tokenColorCustomizations');
      return {
        name: label,
        type: isLight(theme.uiTheme) ? 'light' : 'dark',
        colors: file.colors,
        tokenColors: withCustomizations(file.tokenColors, customizations, label),
      };
    } catch (error) {
      log(`Couldn't read the color theme "${themeName}": ${String(error)}`);
      return null;
    }
  }

  log(`Couldn't find the color theme "${themeName}" among installed extensions.`);
  return null;
}

/** Calls `listener` when the theme or the user's token color settings change. */
export function onThemeChange(listener: () => void): vscode.Disposable {
  return vscode.Disposable.from(
    vscode.window.onDidChangeActiveColorTheme(listener),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('editor.tokenColorCustomizations')) listener();
    }),
  );
}

function isLight(uiTheme: string | undefined): boolean {
  return uiTheme === 'vs' || uiTheme === 'hc-light';
}
