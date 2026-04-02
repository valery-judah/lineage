// The graph's view options (the View menu). The extension keeps them in the lineage.graph.*
// settings. The webview's state keeps a copy, so the graph shows them as soon as it loads, before
// the extension sends them.
import { useCallback, useEffect, useState } from 'react';
import { validGraphSettings } from '../../protocol/graph-settings';
import type { GraphViewSettings } from '../../protocol/messages';
import { getState, onMessage, postMessage, setState } from '../shared/vscode-api';

function loadCopy(): GraphViewSettings {
  const saved = getState<{ graphSettings?: Partial<GraphViewSettings> }>()?.graphSettings;
  return validGraphSettings((key) => saved?.[key]);
}

function saveCopy(settings: GraphViewSettings): void {
  setState({ ...(getState<object>() ?? {}), graphSettings: settings });
}

/** The current view options, and a function that changes them (here at once, and in VS Code). */
export function useGraphSettings(): [
  GraphViewSettings,
  (changes: Partial<GraphViewSettings>) => void,
] {
  const [settings, setSettings] = useState(loadCopy);
  useEffect(
    () =>
      onMessage((message) => {
        if (message.type !== 'graphSettings') return;
        setSettings(message.settings);
        saveCopy(message.settings);
      }),
    [],
  );
  const change = useCallback((changes: Partial<GraphViewSettings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...changes };
      saveCopy(next);
      return next;
    });
    postMessage({ type: 'changeGraphSettings', settings: changes });
  }, []);
  return [settings, change];
}
