import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ChangesApp } from './changes/ChangesApp';
import { DiffApp } from './diff/DiffApp';
import { GraphApp } from './graph/GraphApp';
import { HistoryChartApp } from './history-chart/HistoryChartApp';
import { ConflictsApp } from './merge/ConflictsApp';
import { MergeApp } from './merge/MergeApp';
import '@vscode/codicons/dist/codicon.css';
import './styles.css';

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
    ) : view === 'conflicts' ? (
      <ConflictsApp />
    ) : view === 'merge' ? (
      <MergeApp />
    ) : view === 'graph' ? (
      <GraphApp />
    ) : view === 'historyChart' ? (
      <HistoryChartApp />
    ) : (
      <p className="status">Unknown view: {view}</p>
    )}
  </StrictMode>,
);
