// The graph's view options (the View menu), kept in the webview's state.
import { getState, setState } from '../shared/vscode-api';

export interface GraphOptions {
  /** The branches panel on the left. */
  showBranches: boolean;
  /** The selected commit's files and message on the right. */
  showDetails: boolean;
  /** Tags show their names; otherwise only an icon (the name is in its tooltip). */
  tagNames: boolean;
  /** Branch and tag labels before the message instead of after it. */
  refsOnLeft: boolean;
  columns: { author: boolean; date: boolean; hash: boolean };
  highlight: {
    /** Your commits (user.email) in bold. */
    mine: boolean;
    /** Merge commits dimmed. */
    merges: boolean;
    /** Commits of the current branch with a background. */
    currentBranch: boolean;
  };
}

export const DEFAULT_OPTIONS: GraphOptions = {
  showBranches: true,
  showDetails: true,
  tagNames: false,
  refsOnLeft: false,
  columns: { author: true, date: true, hash: false },
  highlight: { mine: true, merges: true, currentBranch: true },
};

export function loadOptions(): GraphOptions {
  const saved = getState<{ graphOptions?: Partial<GraphOptions> }>()?.graphOptions;
  return {
    ...DEFAULT_OPTIONS,
    ...saved,
    columns: { ...DEFAULT_OPTIONS.columns, ...saved?.columns },
    highlight: { ...DEFAULT_OPTIONS.highlight, ...saved?.highlight },
  };
}

export function saveOptions(options: GraphOptions): void {
  setState({ ...(getState<object>() ?? {}), graphOptions: options });
}
