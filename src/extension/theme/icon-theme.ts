// Reads a VS Code file icon theme, and finds the icon for a file in it, in the order VS Code uses:
// the file's name, its extension, then its language; and for a folder, by its name. No VS Code
// imports, so tests and the preview can use it with plain files.
import { parse } from 'jsonc-parser';

/** A theme for light and high contrast colors can have icons of its own there. */
export type IconColors = 'dark' | 'light' | 'highContrast';

export interface IconDefinition {
  /** Relative to the theme's file. */
  iconPath?: string;
  fontCharacter?: string;
  fontColor?: string;
  fontSize?: string;
  fontId?: string;
}

export interface IconFont {
  id: string;
  /** Relative to the theme's file. */
  src: { path: string; format: string }[];
  weight?: string;
  style?: string;
  size?: string;
}

interface Associations {
  file?: string;
  fileNames: Map<string, string>;
  fileExtensions: Map<string, string>;
  languageIds: Map<string, string>;
  folder?: string;
  folderExpanded?: string;
  folderNames: Map<string, string>;
  folderNamesExpanded: Map<string, string>;
}

export interface IconTheme {
  definitions: Map<string, IconDefinition>;
  fonts: IconFont[];
  /** The images give only the shape, drawn in the color theme's icon color. */
  usesCurrentColor: boolean;
  /** Trees show folders without arrows. */
  hidesExplorerArrows: boolean;
  /** The associations for each kind of colors, the more specific ones first. */
  associations: Record<IconColors, Associations[]>;
}

/** Reads a theme's JSON, which can have comments. Undefined when it isn't an icon theme. */
export function parseIconTheme(text: string): IconTheme | undefined {
  const json: unknown = parse(text, [], { allowTrailingComma: true });
  if (!isObject(json) || !isObject(json.iconDefinitions)) return undefined;
  const base = associations(json);
  const own = (section: unknown) => (isObject(section) ? [associations(section), base] : [base]);
  return {
    definitions: new Map(
      Object.entries(json.iconDefinitions).filter((entry): entry is [string, IconDefinition] =>
        isObject(entry[1]),
      ),
    ),
    fonts: Array.isArray(json.fonts) ? json.fonts.filter(isFont) : [],
    usesCurrentColor: json.usesCurrentColor === true,
    hidesExplorerArrows: json.hidesExplorerArrows === true,
    associations: { dark: [base], light: own(json.light), highContrast: own(json.highContrast) },
  };
}

/** The key of a file's icon in `definitions`. `path` has forward slashes. */
export function iconFor(
  theme: IconTheme,
  path: string,
  languageId: string,
  colors: IconColors,
): string | undefined {
  const parts = path.toLowerCase().split('/');
  const name = parts.at(-1) ?? '';
  const find = finder(theme, colors);

  // A name can come with its folders, such as ".github/dependabot.yml".
  const icon = findByName(find, parts, (section) => section.fileNames);
  if (icon) return icon;
  // The longest extension first: "d.ts" before "ts".
  for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
    const extension = name.slice(dot + 1);
    const icon = find((section) => section.fileExtensions.get(extension));
    if (icon) return icon;
  }
  return find((section) => section.languageIds.get(languageId)) ?? find((section) => section.file);
}

/**
 * The key of a folder's icon in `definitions`, when it's open or closed. `path` has forward
 * slashes. As in VS Code, an open folder's general icon comes before a closed one's named icon.
 */
export function folderIconFor(
  theme: IconTheme,
  path: string,
  open: boolean,
  colors: IconColors,
): string | undefined {
  const parts = path.toLowerCase().split('/');
  const find = finder(theme, colors);
  const closed = () =>
    findByName(find, parts, (section) => section.folderNames) ?? find((section) => section.folder);
  if (!open) return closed();
  return (
    findByName(find, parts, (section) => section.folderNamesExpanded) ??
    find((section) => section.folderExpanded) ??
    closed()
  );
}

type Find = (get: (section: Associations) => string | undefined) => string | undefined;

/** Looks in the associations for the kind of colors, the more specific ones first. */
function finder(theme: IconTheme, colors: IconColors): Find {
  return (get) => {
    for (const section of theme.associations[colors]) {
      const icon = get(section);
      if (icon !== undefined && theme.definitions.has(icon)) return icon;
    }
    return undefined;
  };
}

/** Looks up a name with its folders first: "src/test" before "test". */
function findByName(
  find: Find,
  parts: readonly string[],
  names: (section: Associations) => Map<string, string>,
): string | undefined {
  for (let from = 0; from < parts.length; from++) {
    const tail = parts.slice(from).join('/');
    const icon = find((section) => names(section).get(tail));
    if (icon) return icon;
  }
  return undefined;
}

/** A font icon's character: themes write its code, such as `\E001`. */
export function iconCharacter(text: string): string {
  const code = /^\\([0-9a-f]+)$/i.exec(text)?.[1];
  return code ? String.fromCodePoint(Number.parseInt(code, 16)) : text;
}

function associations(section: Record<string, unknown>): Associations {
  const map = (value: unknown) =>
    new Map(
      Object.entries(isObject(value) ? value : {}).flatMap(([key, icon]) =>
        typeof icon === 'string' ? [[key.toLowerCase(), icon] as const] : [],
      ),
    );
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  const file = text(section.file);
  const folder = text(section.folder);
  const folderExpanded = text(section.folderExpanded);
  return {
    ...(file && { file }),
    fileNames: map(section.fileNames),
    fileExtensions: map(section.fileExtensions),
    languageIds: map(section.languageIds),
    ...(folder && { folder }),
    ...(folderExpanded && { folderExpanded }),
    folderNames: map(section.folderNames),
    folderNamesExpanded: map(section.folderNamesExpanded),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFont(value: unknown): value is IconFont {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    Array.isArray(value.src) &&
    value.src.every((source) => isObject(source) && typeof source.path === 'string')
  );
}
