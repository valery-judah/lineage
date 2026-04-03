// The commit graph's view options (lineage.graph.*), shared by the extension, which reads them
// from the settings, and the webview, which starts with them until the extension sends the
// user's.
import type { GraphViewSettings } from './messages';

/** The defaults in package.json. */
export const DEFAULT_GRAPH_SETTINGS: Readonly<GraphViewSettings> = {
  showBranchesPanel: true,
  showCommitDetails: true,
  showTagNames: false,
  referencesOnLeft: false,
  showAuthorColumn: true,
  showDateColumn: true,
  showHashColumn: false,
  highlightMyCommits: true,
  dimMergeCommits: true,
  highlightCurrentBranch: true,
};

export const GRAPH_SETTING_KEYS = Object.keys(
  DEFAULT_GRAPH_SETTINGS,
) as (keyof GraphViewSettings)[];

/**
 * Every view option: the value `read` returns for it when that's true or false, else its default.
 * `read` gets one option, such as from the settings or from a saved copy.
 */
export function validGraphSettings(
  read: (key: keyof GraphViewSettings) => unknown,
): GraphViewSettings {
  const settings = { ...DEFAULT_GRAPH_SETTINGS };
  for (const key of GRAPH_SETTING_KEYS) {
    const value = read(key);
    if (typeof value === 'boolean') settings[key] = value;
  }
  return settings;
}
