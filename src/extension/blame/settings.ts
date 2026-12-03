import * as vscode from 'vscode';
import type { DateSource } from '../text/dates';

export type GutterStyle = 'full' | 'compact';

export interface BlameSettings {
  currentLine: { enabled: boolean; format: string };
  statusBar: { enabled: boolean; format: string };
  hover: { enabled: boolean };
  gutter: {
    enabled: boolean;
    /** "full": the `format` text. "compact": only the author's initials. */
    style: GutterStyle;
    format: string;
    width: number;
    ageColors: boolean;
    openCommitOnClick: boolean;
  };
  useIgnoreRevsFile: boolean;
  maxLines: number;
}

/** The `lineage.blame.*` settings. Defaults match package.json. */
export function blameSettings(): BlameSettings {
  const config = vscode.workspace.getConfiguration('lineage.blame');
  return {
    currentLine: {
      enabled: config.get('currentLine.enabled', true),
      format: config.get('currentLine.format', '${author}, ${ago} • ${message}'),
    },
    statusBar: {
      enabled: config.get('statusBar.enabled', true),
      format: config.get('statusBar.format', '${author}, ${ago}'),
    },
    hover: { enabled: config.get('hover.enabled', true) },
    gutter: {
      enabled: config.get('gutter.enabled', true),
      style: config.get('gutter.style') === 'compact' ? 'compact' : 'full',
      format: config.get('gutter.format', '${author}, ${ago} • ${message}'),
      width: Math.max(10, config.get('gutter.width', 40)),
      ageColors: config.get('gutter.ageColors', true),
      openCommitOnClick: config.get('gutter.openCommitOnClick', true),
    },
    useIgnoreRevsFile: config.get('useIgnoreRevsFile', true),
    maxLines: config.get('maxLines', 20000),
  };
}

/** The `lineage.dates.format` setting: a pattern for formatDate, or empty for the locale's format. */
export function dateFormat(): string {
  return vscode.workspace.getConfiguration('lineage.dates').get('format', '');
}

/** The `lineage.dates.source` setting: show when changes were written or when they were committed. */
export function dateSource(): DateSource {
  return vscode.workspace.getConfiguration('lineage.dates').get('source') === 'committed'
    ? 'committed'
    : 'authored';
}

/** True when the change affects which dates are shown or how they're written. */
export function affectsDates(event: vscode.ConfigurationChangeEvent): boolean {
  return event.affectsConfiguration('lineage.dates');
}
