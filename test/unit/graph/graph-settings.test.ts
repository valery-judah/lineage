import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_GRAPH_SETTINGS, validGraphSettings } from '../../../src/protocol/graph-settings';

const manifest = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../package.json'), 'utf8'),
) as {
  contributes: { configuration: { properties: Record<string, { default?: unknown }> } };
};

describe('graph view settings', () => {
  it('has a lineage.graph.* setting with the same default for each option', () => {
    const properties = manifest.contributes.configuration.properties;
    for (const [key, value] of Object.entries(DEFAULT_GRAPH_SETTINGS)) {
      expect(properties[`lineage.graph.${key}`]?.default, key).toBe(value);
    }
  });

  it('keeps true and false and uses the defaults for anything else', () => {
    const read: Record<string, unknown> = {
      showBranchesPanel: false,
      showHashColumn: true,
      showTagNames: 'yes',
      dimMergeCommits: undefined,
    };
    expect(validGraphSettings((key) => read[key])).toEqual({
      ...DEFAULT_GRAPH_SETTINGS,
      showBranchesPanel: false,
      showHashColumn: true,
    });
  });
});
