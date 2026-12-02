// Reads a VS Code color theme file, following its "include" chain. No VS Code imports, so tests
// and the viewer preview can use it with plain files.
import { type ParseError, parse } from 'jsonc-parser';

/** A TextMate token color rule, as in a theme's "tokenColors". */
export interface TokenColorRule {
  name?: string;
  scope?: string | string[];
  settings: { foreground?: string; background?: string; fontStyle?: string };
}

export interface ThemeFile {
  colors: Record<string, string>;
  tokenColors: TokenColorRule[];
  /** Problems found while reading, such as token colors in an old .tmTheme file. */
  warnings: string[];
}

export interface ThemeFileAccess {
  read(location: string): Promise<string>;
  /** Location of `relative` next to the file at `from`. */
  resolve(from: string, relative: string): string;
}

/** Theme files can include other theme files; deeper chains are almost certainly a loop. */
const MAX_INCLUDE_DEPTH = 10;

export async function loadThemeFile(location: string, access: ThemeFileAccess): Promise<ThemeFile> {
  const result: ThemeFile = { colors: {}, tokenColors: [], warnings: [] };
  await loadInto(result, location, access, 0);
  return result;
}

async function loadInto(
  result: ThemeFile,
  location: string,
  access: ThemeFileAccess,
  depth: number,
): Promise<void> {
  if (depth > MAX_INCLUDE_DEPTH) {
    result.warnings.push(`Theme includes go deeper than ${MAX_INCLUDE_DEPTH} files: ${location}`);
    return;
  }

  const errors: ParseError[] = [];
  const json: unknown = parse(await access.read(location), errors, { allowTrailingComma: true });
  if (!isObject(json)) {
    result.warnings.push(`Not a theme file: ${location}`);
    return;
  }
  if (errors.length > 0)
    result.warnings.push(`Syntax errors in ${location}; read what could be read.`);

  // The included file is the base; this file's settings come after and win.
  if (typeof json.include === 'string') {
    await loadInto(result, access.resolve(location, json.include), access, depth + 1);
  }

  if (isObject(json.colors)) {
    for (const [key, value] of Object.entries(json.colors)) {
      if (typeof value === 'string') result.colors[key] = value;
    }
  }

  if (Array.isArray(json.tokenColors)) {
    result.tokenColors.push(...json.tokenColors.filter(isTokenColorRule));
  } else if (typeof json.tokenColors === 'string') {
    result.warnings.push(
      `Token colors in a .tmTheme file are not supported yet: ${json.tokenColors}`,
    );
  }
}

/** Adds the user's `editor.tokenColorCustomizations` text mate rules for this theme. */
export function withCustomizations(
  tokenColors: TokenColorRule[],
  customizations: unknown,
  themeLabel: string,
): TokenColorRule[] {
  if (!isObject(customizations)) return tokenColors;
  const rules = (section: unknown) =>
    isObject(section) && Array.isArray(section.textMateRules)
      ? section.textMateRules.filter(isTokenColorRule)
      : [];
  return [...tokenColors, ...rules(customizations), ...rules(customizations[`[${themeLabel}]`])];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTokenColorRule(value: unknown): value is TokenColorRule {
  return isObject(value) && isObject(value.settings);
}
