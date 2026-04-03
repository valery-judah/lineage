import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EDITOR_SETTING_GROUPS, isChecked } from '../../../src/extension/editor-settings';

interface Property {
  type?: string;
  enum?: string[];
  default?: unknown;
}

const manifest = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../package.json'), 'utf8'),
) as {
  contributes: {
    configuration: { properties: Record<string, Property> };
    submenus: { id: string; icon?: string }[];
    menus: Record<string, { command?: string; submenu?: string; when?: string }[]>;
  };
};

const entries = EDITOR_SETTING_GROUPS.flatMap((group) => group.settings);

describe('editor settings menu', () => {
  it('lists each setting once', () => {
    const names = entries.map((entry) => entry.setting);
    expect(new Set(names).size).toBe(names.length);
  });

  it('only lists settings that package.json declares, with values they accept', () => {
    const properties = manifest.contributes.configuration.properties;
    for (const entry of entries) {
      const property = properties[entry.setting];
      expect(property, entry.setting).toBeDefined();
      expect(entry.checked, entry.setting).not.toBe(entry.cleared);
      for (const value of [entry.checked, entry.cleared]) {
        if (property?.enum) expect(property.enum, entry.setting).toContain(value);
        else expect(typeof value, entry.setting).toBe(property?.type);
      }
      expect([entry.checked, entry.cleared], entry.setting).toContain(property?.default);
    }
  });

  it('leaves the authors above functions off by default', () => {
    const properties = manifest.contributes.configuration.properties;
    expect(properties['lineage.codeLens.authors.enabled']?.default).toBe(false);
  });

  it('labels file blame with initials by default, and the full style with a narrow column', () => {
    const properties = manifest.contributes.configuration.properties;
    expect(properties['lineage.blame.gutter.style']?.default).toBe('compact');
    expect(properties['lineage.blame.gutter.format']?.default).not.toMatch(/message/);
    expect(properties['lineage.blame.gutter.width']?.default).toBe(30);
  });

  it('checks a box only for its checked value', () => {
    const style = entries.find((entry) => entry.setting === 'lineage.blame.gutter.style');
    expect(style && isChecked(style, 'compact')).toBe(true);
    expect(style && isChecked(style, 'full')).toBe(false);
    expect(style && isChecked(style, undefined)).toBe(false);
  });

  it('is in the gear menu of the editor title, with file blame and the previous revision', () => {
    const { submenus, menus } = manifest.contributes;
    expect(submenus.find((submenu) => submenu.id === 'lineage.editorMenu')?.icon).toBe(
      '$(settings-gear)',
    );
    const gear = menus['editor/title']?.find((item) => item.submenu === 'lineage.editorMenu');
    expect(gear?.when).toContain('resourceScheme == file');
    const inMenu = (menus['lineage.editorMenu'] ?? []).map((item) => item.command);
    expect(inMenu).toEqual(
      expect.arrayContaining([
        'lineage.showFileBlame',
        'lineage.hideFileBlame',
        'lineage.openPreviousRevision',
        'lineage.showSettings',
      ]),
    );
  });

  it('shows the file blame and ← buttons on working tree files only when asked', () => {
    const titleItems = manifest.contributes.menus['editor/title'] ?? [];
    for (const command of ['lineage.toggleFileBlame', 'lineage.hideFileBlame']) {
      const item = titleItems.find((menuItem) => menuItem.command === command);
      expect(item?.when, command).toContain('config.lineage.blame.gutter.showButton');
    }
    const previous = titleItems.find((item) => item.command === 'lineage.openPreviousRevision');
    expect(previous?.when).toContain(
      'config.lineage.revisions.showButton && resourceScheme == file',
    );
  });
});
