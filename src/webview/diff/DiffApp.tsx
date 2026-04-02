import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  DiffViewData,
  FileListPosition,
  HistoryPosition,
  LineSelection,
  StagingAction,
  StagingInfo,
  SyntaxTheme,
} from '../../protocol/messages';
import { onMessage, postMessage } from '../shared/vscode-api';
import { FileDiff, type FileDiffHandle } from './FileDiff';
import { type Direction, stepPastEnd } from './file-steps';
import {
  CollapseToggle,
  DiffSettingsMenu,
  isLayoutKey,
  LayoutToggle,
  otherLayout,
  useDiffSettings,
} from './settings';
import type { StagingControls } from './staging-ui';
import { lineEndingNote, modeLabel, modeTooltip, summarize } from './summary';

/** The diff viewer for one file. */
export function DiffApp() {
  const [data, setData] = useState<DiffViewData>();
  const [theme, setTheme] = useState<SyntaxTheme | null>();
  const [settings, changeSettings] = useDiffSettings();
  const fileDiff = useRef<FileDiffHandle>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** Lines picked with a text selection, for the "… Lines" buttons. */
  const [picked, setPicked] = useState<LineSelection>();
  const stagingInfo = data?.staging;
  const staging = useMemo<StagingControls | undefined>(
    () =>
      stagingInfo && {
        kind: stagingInfo.kind,
        run: (action, selection) => runStaging(stagingInfo, action, selection),
        onSelect: setPicked,
      },
    [stagingInfo],
  );
  /** Shown after F7 found no more changes: what a second press does. */
  const [note, setNote] = useState<{ direction: Direction; text: string }>();
  // A new diff (such as after staging) starts with nothing picked and no note.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the diff changes.
  useEffect(() => {
    setPicked(undefined);
    setNote(undefined);
  }, [data]);

  /** Next (1) or previous (-1) change; past the last one, the next file of the list. */
  const stepRef = useRef<(direction: Direction) => void>(() => {});
  stepRef.current = (direction) => {
    if (fileDiff.current?.goToChange(direction)) {
      setNote(undefined);
      return;
    }
    const step = stepPastEnd(
      data?.fileList,
      direction,
      note?.direction,
      settings.continueToNextFile,
    );
    if (step.kind === 'open') {
      setNote(undefined);
      postMessage({ type: 'openListFile', direction, start: direction === 1 ? 'first' : 'last' });
    } else if (step.kind === 'note') {
      setNote({ direction, text: step.text });
    }
  };

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showDiff') setData(message.data);
      else if (message.type === 'theme') setTheme(message.theme);
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'F7') {
        // F7 / Shift+F7: next / previous change, as in VS Code's diff editor.
        event.preventDefault();
        stepRef.current(event.shiftKey ? -1 : 1);
      } else if (isLayoutKey(event)) {
        event.preventDefault();
        changeSettings({ layout: otherLayout(settingsRef.current) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeSettings]);

  if (!data) return <p className="status">Loading…</p>;
  const { result } = data;
  const endingNote = lineEndingNote(result, settings);

  return (
    <div className={`diff-app${settings.showFormatting ? '' : ' hide-formatting'}`}>
      <header className="toolbar">
        <span className="change-steps">
          <button
            type="button"
            title="Previous change (Shift+F7)"
            onClick={() => stepRef.current(-1)}
          >
            ↑
          </button>
          <button type="button" title="Next change (F7)" onClick={() => stepRef.current(1)}>
            ↓
          </button>
        </span>
        {data.fileList && <FileListControls list={data.fileList} />}
        <CollapseToggle settings={settings} onChange={changeSettings} />
        <span className="path">{data.path}</span>
        <span className="badge" title={modeTooltip(result)}>
          {modeLabel(result)}
        </span>
        <span className="grow" />
        <span className="muted">{summarize(data, settings)}</span>
        {endingNote && <span className="muted">{endingNote}</span>}
        {data.history && <HistoryControls history={data.history} />}
        {data.staging && <StagingButtons staging={data.staging} picked={picked} />}
        <span className="view-controls">
          <LayoutToggle settings={settings} onChange={changeSettings} />
          <DiffSettingsMenu settings={settings} onChange={changeSettings} />
        </span>
        {note && (
          <span className="step-note" role="status">
            {note.text}
          </span>
        )}
      </header>
      {settings.layout === 'inline' ? (
        <div className="side-headers single">
          <div>
            {data.before.label} → {data.after.label}
          </div>
        </div>
      ) : (
        <div className="side-headers">
          <div>{data.before.label}</div>
          <div>{data.after.label}</div>
        </div>
      )}
      <FileDiff
        ref={fileDiff}
        data={data}
        settings={settings}
        theme={theme}
        fill
        staging={staging}
      />
    </div>
  );
}

function runStaging(
  staging: StagingInfo,
  action: StagingAction,
  selection: LineSelection | 'file',
): void {
  postMessage({ type: 'staging', action, selection, version: staging.version });
}

const LINE_ACTIONS: Record<StagingInfo['kind'], { action: StagingAction; label: string }[]> = {
  unstaged: [
    { action: 'stage', label: 'Stage' },
    { action: 'discard', label: 'Discard' },
  ],
  staged: [{ action: 'unstage', label: 'Unstage' }],
};

/**
 * Stage / Discard (or Unstage) for the picked lines and for the whole file. Each changed block
 * also has its own buttons, next to its first line.
 */
function StagingButtons({
  staging,
  picked,
}: {
  staging: StagingInfo;
  picked: LineSelection | undefined;
}) {
  const lineCount = picked ? countRows(picked) : 0;
  return (
    <span className="staging">
      {LINE_ACTIONS[staging.kind].map(({ action, label }) => (
        <button
          key={`lines-${action}`}
          type="button"
          disabled={!picked}
          title={
            picked ? `${label} the changes on the selected lines` : 'Select lines in the diff first'
          }
          onClick={() => picked && runStaging(staging, action, picked)}
        >
          {label} {lineCount === 1 ? 'Line' : 'Lines'}
        </button>
      ))}
      {LINE_ACTIONS[staging.kind].map(({ action, label }) => (
        <button
          key={`file-${action}`}
          type="button"
          title={`${label} every change in this file`}
          onClick={() => runStaging(staging, action, 'file')}
        >
          {label} File
        </button>
      ))}
    </span>
  );
}

/** Picked rows: a line and the line next to it count once. */
function countRows(picked: LineSelection): number {
  return Math.max(picked.before.length, picked.after.length);
}

/** ↑ File / ↓ File for the files before and after this one in the list it was opened from. */
function FileListControls({ list }: { list: FileListPosition }) {
  const open = (direction: Direction) =>
    postMessage({ type: 'openListFile', direction, start: 'first' });
  return (
    <span className="file-steps">
      <button
        type="button"
        disabled={list.previousPath === undefined}
        title={list.previousPath ? `Previous file: ${list.previousPath}` : 'This is the first file'}
        onClick={() => open(-1)}
      >
        ↑ File
      </button>
      <span className="muted" title={list.title}>
        File {list.index} of {list.count}
      </span>
      <button
        type="button"
        disabled={list.nextPath === undefined}
        title={list.nextPath ? `Next file: ${list.nextPath}` : 'This is the last file'}
        onClick={() => open(1)}
      >
        ↓ File
      </button>
    </span>
  );
}

/** Older / Newer buttons for stepping through the commits that changed the file. */
function HistoryControls({ history }: { history: HistoryPosition }) {
  const navigate = (direction: 'older' | 'newer') => postMessage({ type: 'navigate', direction });
  return (
    <span className="history">
      <button
        type="button"
        disabled={!history.hasOlder}
        title="The commit before this one that changed the file"
        onClick={() => navigate('older')}
      >
        ← Older
      </button>
      <span
        className="muted"
        title={`${history.sha.slice(0, 7)} · ${history.author} · ${history.summary}`}
      >
        Commit {history.count - history.index + 1} of {history.count}
      </span>
      <button
        type="button"
        disabled={!history.hasNewer}
        title="The commit after this one that changed the file"
        onClick={() => navigate('newer')}
      >
        Newer →
      </button>
    </span>
  );
}
