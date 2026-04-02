import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadThemeFile, withCustomizations } from '../../../src/extension/theme/theme-file';

const themesDir = resolve(import.meta.dirname, '../../fixtures/themes');
const access = {
  read: (location: string) => readFile(location, 'utf8'),
  resolve: (from: string, relative: string) => join(dirname(from), relative),
};
const load = (name: string) => loadThemeFile(join(themesDir, name), access);

describe('loadThemeFile', () => {
  it('reads comments and trailing commas, and skips entries that are not rules', async () => {
    const theme = await load('base.json');
    expect(theme.colors).toEqual({
      'editor.background': '#101010',
      'editor.foreground': '#eeeeee',
    });
    expect(theme.tokenColors.map((rule) => rule.scope)).toEqual([
      'comment',
      ['string', 'string.quoted'],
    ]);
    expect(theme.warnings).toEqual([]);
  });

  it('follows "include": the included file comes first, and this file wins', async () => {
    const theme = await load('child.json');
    expect(theme.colors).toEqual({
      'editor.background': '#202020',
      'editor.foreground': '#eeeeee',
    });
    expect(theme.tokenColors.map((rule) => rule.scope)).toEqual([
      'comment',
      ['string', 'string.quoted'],
      'keyword',
    ]);
  });

  it('warns about token colors in a .tmTheme file and keeps the rest', async () => {
    const theme = await load('tmtheme.json');
    expect(theme.colors).toEqual({ 'editor.background': '#303030' });
    expect(theme.tokenColors).toEqual([]);
    expect(theme.warnings).toEqual([expect.stringContaining('.tmTheme')]);
  });

  it('stops on include loops', async () => {
    const theme = await load('loop-a.json');
    expect(theme.warnings).toEqual([expect.stringContaining('deeper than')]);
  });
});

describe('withCustomizations', () => {
  const base = [{ scope: 'comment', settings: { foreground: '#111111' } }];

  it('adds global rules, then rules for this theme', () => {
    const rules = withCustomizations(
      base,
      {
        textMateRules: [{ scope: 'string', settings: { foreground: '#222222' } }],
        '[Child]': { textMateRules: [{ scope: 'keyword', settings: { foreground: '#333333' } }] },
        '[Other]': { textMateRules: [{ scope: 'number', settings: { foreground: '#444444' } }] },
      },
      'Child',
    );
    expect(rules.map((rule) => rule.scope)).toEqual(['comment', 'string', 'keyword']);
  });

  it('ignores settings that are not objects', () => {
    expect(withCustomizations(base, undefined, 'Child')).toEqual(base);
    expect(withCustomizations(base, 'nonsense', 'Child')).toEqual(base);
  });
});
