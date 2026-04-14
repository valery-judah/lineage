// The icons of VS Code's file icon theme, for file rows in a webview. Tree views get them from VS
// Code; a webview has to load the theme's images and fonts itself.
import * as vscode from 'vscode';
import type { FileIcon, FileIcons, FolderIcons } from '../../protocol/messages';
import { languageIdForPath } from '../languages';
import {
  folderIconFor,
  type IconColors,
  type IconTheme,
  iconCharacter,
  iconFor,
  parseIconTheme,
} from './icon-theme';

interface LoadedTheme {
  theme: IconTheme;
  /** The folder of the theme's file, which its paths start from. */
  folder: vscode.Uri;
  /** The extension's folder, which a webview needs permission to load from. */
  extension: vscode.Uri;
}

/** The icons of files and folders, and how to draw them. */
export interface ThemeIcons {
  /** The icon of each file path that has one. */
  byPath: Map<string, string>;
  /** The icons of each folder path that has one. */
  byFolder: Record<string, FolderIcons>;
  icons: FileIcons;
}

export class FileIconTheme implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  /** Fires after another icon theme was read, or when the colors changed between light and dark. */
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [this.changed];
  private loaded: LoadedTheme | undefined;
  /** Icons by path: finding one asks for the file's language. */
  private readonly found = new Map<string, string | undefined>();

  constructor(private readonly log: (message: string) => void) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('workbench.iconTheme')) void this.load();
        else if (event.affectsConfiguration('files.associations')) this.forget();
      }),
      vscode.extensions.onDidChange(() => void this.load()),
      vscode.window.onDidChangeActiveColorTheme(() => this.forget()),
    );
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Reads the icon theme VS Code uses. Without one, or when it can't be read, files have no icon. */
  async load(): Promise<void> {
    const name = vscode.workspace.getConfiguration('workbench').get<string | null>('iconTheme');
    this.loaded = name ? await this.read(name) : undefined;
    this.forget();
  }

  /** The folders a webview that shows the icons loads from. */
  get roots(): vscode.Uri[] {
    return this.loaded ? [this.loaded.extension] : [];
  }

  /**
   * The icon of each file path and of each folder path, open and closed, and how to draw those
   * icons in `webview`.
   */
  iconsFor(
    paths: readonly string[],
    webview: vscode.Webview,
    folders: readonly string[] = [],
  ): ThemeIcons {
    const byPath = new Map<string, string>();
    const byFolder: Record<string, FolderIcons> = {};
    const icons: Record<string, FileIcon> = {};
    if (!this.loaded) return { byPath, byFolder, icons: { icons, fonts: [] } };
    const { theme, folder } = this.loaded;
    const uri = (path: string) =>
      webview.asWebviewUri(vscode.Uri.joinPath(folder, path)).toString();
    /** Adds the icon to `icons`; false when the theme can't draw it. */
    const use = (id: string | undefined): id is string => {
      const definition = id === undefined ? undefined : theme.definitions.get(id);
      if (id === undefined || !definition) return false;
      const { iconPath, fontCharacter, fontColor, fontSize, fontId } = definition;
      if (iconPath) icons[id] ??= { image: uri(iconPath), mask: theme.usesCurrentColor };
      else if (fontCharacter) {
        const font = theme.fonts.find((one) => !fontId || one.id === fontId);
        const size = fontSize ?? font?.size;
        icons[id] ??= {
          character: iconCharacter(fontCharacter),
          ...(font && { font: fontName(font.id) }),
          ...(fontColor && { color: fontColor }),
          ...(size && { size }),
        };
      } else return false;
      return true;
    };
    for (const path of paths) {
      if (!this.found.has(path)) {
        this.found.set(path, iconFor(theme, path, languageIdForPath(path), colors()));
      }
      const id = this.found.get(path);
      if (use(id)) byPath.set(path, id);
    }
    for (const path of folders) {
      const closed = folderIconFor(theme, path, false, colors());
      const open = folderIconFor(theme, path, true, colors());
      const its: FolderIcons = {
        ...(use(closed) && { closed }),
        ...(use(open) && { open }),
      };
      if (its.closed !== undefined || its.open !== undefined) byFolder[path] = its;
    }
    const fonts = theme.fonts.map((font) => ({
      name: fontName(font.id),
      source: font.src
        .map(({ path, format }) => `url("${uri(path)}") format("${format}")`)
        .join(', '),
      weight: font.weight ?? 'normal',
      style: font.style ?? 'normal',
    }));
    const hidesArrows = theme.hidesExplorerArrows;
    return { byPath, byFolder, icons: { icons, fonts, ...(hidesArrows && { hidesArrows }) } };
  }

  private forget(): void {
    this.found.clear();
    this.changed.fire();
  }

  private async read(name: string): Promise<LoadedTheme | undefined> {
    for (const extension of vscode.extensions.all) {
      const themes: unknown = extension.packageJSON?.contributes?.iconThemes;
      if (!Array.isArray(themes)) continue;
      const path: unknown = themes.find((theme) => theme?.id === name)?.path;
      if (typeof path !== 'string') continue;
      const file = vscode.Uri.joinPath(extension.extensionUri, path);
      try {
        const theme = parseIconTheme(
          new TextDecoder().decode(await vscode.workspace.fs.readFile(file)),
        );
        if (!theme) throw new Error('it has no icon definitions');
        return {
          theme,
          folder: vscode.Uri.joinPath(file, '..'),
          extension: extension.extensionUri,
        };
      } catch (error) {
        this.log(`Couldn’t read the file icon theme ${name}: ${String(error)}`);
        return undefined;
      }
    }
    this.log(`Couldn’t find the file icon theme ${name} among installed extensions.`);
    return undefined;
  }
}

/** The font's name in the page, which has fonts of its own. */
function fontName(id: string): string {
  return `file-icons-${id}`;
}

function colors(): IconColors {
  switch (vscode.window.activeColorTheme.kind) {
    case vscode.ColorThemeKind.Light:
      return 'light';
    case vscode.ColorThemeKind.HighContrast:
    case vscode.ColorThemeKind.HighContrastLight:
      return 'highContrast';
    default:
      return 'dark';
  }
}
