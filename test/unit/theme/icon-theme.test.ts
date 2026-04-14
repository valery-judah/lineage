import { describe, expect, it } from 'vitest';
import {
  type IconColors,
  iconCharacter,
  iconFor,
  parseIconTheme,
} from '../../../src/extension/theme/icon-theme';

const theme = parseIconTheme(`{
  // Themes can have comments.
  "fonts": [{ "id": "seti", "src": [{ "path": "./seti.woff", "format": "woff" }], "size": "150%" }],
  "iconDefinitions": {
    "file": { "fontCharacter": "\\\\E001" },
    "ts": { "iconPath": "./ts.svg" },
    "ts-light": { "iconPath": "./ts-light.svg" },
    "types": { "iconPath": "./types.svg" },
    "npm": { "iconPath": "./npm.svg" },
    "bot": { "iconPath": "./bot.svg" },
    "python": { "iconPath": "./python.svg" },
  },
  "file": "file",
  "fileNames": { "Package.json": "npm", ".github/dependabot.yml": "bot" },
  "fileExtensions": { "ts": "ts", "d.ts": "types", "lost": "not-defined" },
  "languageIds": { "python": "python" },
  "light": { "fileExtensions": { "ts": "ts-light" } },
}`);

const icon = (path: string, language = 'plaintext', colors: IconColors = 'dark') =>
  theme && iconFor(theme, path, language, colors);

describe('iconFor', () => {
  it('goes by the name, then the longest extension, then the language', () => {
    expect(icon('web/package.json', 'json')).toBe('npm');
    expect(icon('src/api.d.ts', 'typescript')).toBe('types');
    expect(icon('src/api.test.ts', 'typescript')).toBe('ts');
    expect(icon('tools/build', 'python')).toBe('python');
    expect(icon('LICENSE')).toBe('file');
  });

  it('matches a name with its folder', () => {
    expect(icon('.github/dependabot.yml')).toBe('bot');
    expect(icon('dependabot.yml')).toBe('file');
  });

  it('prefers the icons for the kind of colors', () => {
    expect(icon('a.ts', 'typescript', 'light')).toBe('ts-light');
    expect(icon('a.d.ts', 'typescript', 'light')).toBe('types');
    expect(icon('a.ts', 'typescript', 'highContrast')).toBe('ts');
  });

  it('skips icons the theme doesn’t define', () => {
    expect(icon('a.lost')).toBe('file');
  });
});

describe('parseIconTheme', () => {
  it('reads the fonts, and rejects what isn’t an icon theme', () => {
    expect(theme?.fonts).toEqual([
      { id: 'seti', src: [{ path: './seti.woff', format: 'woff' }], size: '150%' },
    ]);
    expect(theme?.usesCurrentColor).toBe(false);
    expect(parseIconTheme('[]')).toBeUndefined();
    expect(parseIconTheme('{ "file": "x" }')).toBeUndefined();
  });
});

describe('iconCharacter', () => {
  it('reads the code of a font’s character', () => {
    expect(iconCharacter('\\E001')).toBe('\u{E001}');
    expect(iconCharacter('A')).toBe('A');
  });
});
