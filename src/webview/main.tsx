import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ChangesApp } from './changes/ChangesApp';
import { ChangesListApp } from './changes-list/ChangesListApp';
import { DiffApp } from './diff/DiffApp';
import { GraphApp } from './graph/GraphApp';
import { HistoryChartApp } from './history-chart/HistoryChartApp';
import { ConflictsApp } from './merge/ConflictsApp';
import { MergeApp } from './merge/MergeApp';
import '@vscode/codicons/dist/codicon.css';
import './styles.css';

// The page of shared parts is only for the preview, so it's in a file of its own that VS Code
// never loads.
const PartsApp = lazy(() =>
  import('./parts/PartsApp').then((module) => ({ default: module.PartsApp })),
);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

// The extension host sets data-view on <body> (see src/extension/webviews/html.ts).
const view = document.body.dataset.view;

createRoot(root).render(
  <StrictMode>
    {view === 'diff' ? (
      <DiffApp />
    ) : view === 'changes' ? (
      <ChangesApp />
    ) : view === 'changesList' ? (
      <ChangesListApp />
    ) : view === 'conflicts' ? (
      <ConflictsApp />
    ) : view === 'merge' ? (
      <MergeApp />
    ) : view === 'graph' ? (
      <GraphApp />
    ) : view === 'historyChart' ? (
      <HistoryChartApp />
    ) : view === 'parts' ? (
      <Suspense>
        <PartsApp />
      </Suspense>
    ) : (
      <p className="status">Unknown view: {view}</p>
    )}
  </StrictMode>,
);
