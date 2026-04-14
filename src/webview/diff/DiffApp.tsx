import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DiffSide,
  DiffViewData,
  EditorTarget,
  FileListPosition,
  HistoryPosition,
  LineSelection,
  StagingAction,
  StagingInfo,
  SyntaxTheme,
  TextEdit,
} from '../../protocol/messages';
import { joinFacts, plural, shortSha, versionLabel, versionName } from '../../protocol/text';
import { PathLabel } from '../shared/files';
import { VersionLabel } from '../shared/names';
import { usePaneSizes } from '../shared/Sash';
import { StateTag } from '../shared/states';
import { IconButton, TextButton, ToolGroup, ToolSeparator } from '../shared/toolbar';
import { onMessage, postMessage } from '../shared/vscode-api';
import { runCodeCommand } from './code-features';
import { type CodeOptions, FileDiff, type FileDiffHandle } from './FileDiff';
import { type Direction, stepPastEnd } from './file-steps';
import { OutlineMenu } from './OutlineList';
import {
  CollapseToggle,
  DiffSettingsMenu,
  isLayoutKey,
  isWrapKey,
  LayoutToggle,
  otherLayout,
  otherWrap,
  useDiffSettings,
} from './settings';
import type { StagingControls } from './staging-ui';
import { ChangeSteps, FileSteps } from './step-buttons';
import { lineEndingNote, modeLabel, modeTooltip, summarize } from './summary';
import { wrapsLines } from './wrap';

/** The viewer's code has VS Code's language features. */
const CODE: CodeOptions = {};

/** The diff viewer for one file. */
export function DiffApp() {
  const [data, setData] = useState<DiffViewData>();
  const dataRef = useRef(data);
  dataRef.current = data;
  /** The last edit of the new side sent to the extension (see `EditableInfo.seq`). */
  const editSeq = useRef(0);
  const sendEdit = useCallback((changes: TextEdit[]) => {
    editSeq.current += 1;
    postMessage({ type: 'edit', seq: editSeq.current, changes });
  }, []);
  const [theme, setTheme] = useState<SyntaxTheme | null>();
  const [settings, changeSettings] = useDiffSettings();
  usePaneSizes();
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

  /** Opens a version of the file in the editor, at the line the diff shows. */
  const openRef = useRef<(target: EditorTarget) => void>(() => {});
  openRef.current = (target) => {
    if (!data?.editorTargets?.[target]) return;
    const lines = fileDiff.current?.currentLines() ?? { before: 0, after: 0 };
    postMessage({ type: 'openInEditor', target, lines });
  };
  const openInEditor = (target: EditorTarget) => openRef.current(target);

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showDiff') {
        const next = message.data;
        // A diff of the text before the latest edits would undo them on screen; the diff with
        // them comes next.
        const outdated =
          next.editable &&
          next.path === dataRef.current?.path &&
          next.editable.seq < editSeq.current;
        if (outdated) return;
        if (next.editable) editSeq.current = Math.max(editSeq.current, next.editable.seq);
        setData(next);
      } else if (message.type === 'theme') setTheme(message.theme);
      // F4, a VS Code keybinding, so it wins over F4's other uses only here.
      else if (message.type === 'requestOpenInEditor') openRef.current(message.target);
      // F12 and the other code commands, from their keybindings or the right-click menu.
      else if (message.type === 'requestCodeCommand')
        runCodeCommand(message.command, message.place);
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
      } else if (isWrapKey(event)) {
        event.preventDefault();
        changeSettings(otherWrap(wrapsLines(settingsRef.current, dataRef.current?.languageId)));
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
        <ToolGroup>
          <ChangeSteps onStep={(direction) => stepRef.current(direction)} />
          {data.fileList && (
            <>
              <ToolSeparator />
              <FileListControls list={data.fileList} />
            </>
          )}
          {data.history && (
            <>
              <ToolSeparator />
              <HistoryControls history={data.history} />
            </>
          )}
          {data.editorTargets && (
            <>
              <ToolSeparator />
              <IconButton
                icon="go-to-file"
                title={
                  data.editorTargets.workingTree
                    ? 'Open the file in the working tree, at this line (F4)'
                    : 'The file isn’t in the working tree'
                }
                disabled={!data.editorTargets.workingTree}
                onClick={() => openInEditor('workingTree')}
              />
            </>
          )}
          <ToolSeparator />
          <CollapseToggle settings={settings} onChange={changeSettings} />
          {result.outline && (
            <>
              <ToolSeparator />
              <OutlineMenu
                outline={result.outline}
                showFormatting={settings.showFormatting}
                onPick={({ target }) => {
                  setNote(undefined);
                  fileDiff.current?.showLine(target.side, target.line);
                }}
              />
            </>
          )}
        </ToolGroup>
        <PathLabel path={data.path} />
        <StateTag title={modeTooltip(result)}>{modeLabel(result)}</StateTag>
        <span className="grow" />
        <span className="muted">{summarize(data, settings)}</span>
        {endingNote && <span className="muted">{endingNote}</span>}
        {data.staging && <StagingButtons staging={data.staging} picked={picked} />}
        <span className="view-controls">
          <LayoutToggle settings={settings} onChange={changeSettings} />
          <DiffSettingsMenu
            settings={settings}
            onChange={changeSettings}
            wraps={wrapsLines(settings, data.languageId)}
          />
        </span>
        {note && (
          <span className="step-note" role="status">
            {note.text}
          </span>
        )}
      </header>
      {settings.layout === 'inline' ? (
        <div className="side-headers single">
          <div title={`${sideText(data.before)} → ${sideText(data.after)}`}>
            <SideLabel side={data.before} />
            {data.editorTargets?.before && (
              <OpenSideButton side={data.before} onClick={() => openInEditor('before')} />
            )}
            <span>→</span>
            <SideLabel side={data.after} />
            {data.editorTargets?.after && (
              <OpenSideButton side={data.after} onClick={() => openInEditor('after')} />
            )}
          </div>
        </div>
      ) : (
        <div className="side-headers">
          <div title={sideText(data.before)}>
            <SideLabel side={data.before} />
            {data.editorTargets?.before && (
              <OpenSideButton side={data.before} onClick={() => openInEditor('before')} />
            )}
          </div>
          <div />
          <div title={sideText(data.after)}>
            <SideLabel side={data.after} />
            {data.editorTargets?.after && (
              <OpenSideButton side={data.after} onClick={() => openInEditor('after')} />
            )}
          </div>
        </div>
      )}
      <FileDiff
        ref={fileDiff}
        data={data}
        settings={settings}
        theme={theme}
        fill
        staging={staging}
        onEdit={sendEdit}
        code={CODE}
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

/** ← 2/5 files → for the files before and after this one in the list it was opened from. */
function FileListControls({ list }: { list: FileListPosition }) {
  return (
    <FileSteps
      index={list.index}
      count={list.count}
      listTitle={list.title}
      previous={{
        title:
          list.previousPath === undefined
            ? 'This is the first file'
            : `Previous file: ${list.previousPath}`,
        enabled: list.previousPath !== undefined,
      }}
      next={{
        title:
          list.nextPath === undefined ? 'This is the last file' : `Next file: ${list.nextPath}`,
        enabled: list.nextPath !== undefined,
      }}
      onStep={(direction) => postMessage({ type: 'openListFile', direction, start: 'first' })}
    />
  );
}

/** A side has no file in a version that exists; "none" versions say that themselves. */
function missingNote(side: DiffSide): string | undefined {
  return side.missing && side.version.kind !== 'none' ? 'no file in this version' : undefined;
}

/** A side's version, the file's path in it when it had another, and a note when it isn't there. */
function sideText(side: DiffSide): string {
  return joinFacts(versionLabel(side.version), side.path, missingNote(side));
}

/** A side's version as pages name it, its path when it had another, and a note when it isn't there. */
function SideLabel({ side }: { side: DiffSide }) {
  const missing = missingNote(side);
  return (
    <span className="side-label">
      <VersionLabel version={side.version} />
      {side.path && <span className="muted"> · {side.path}</span>}
      {missing && <span className="missing-file"> · {missing}</span>}
    </span>
  );
}

/** Opens a side's version in the editor: the file on disk, or a read-only copy at a commit. */
function OpenSideButton({ side, onClick }: { side: DiffSide; onClick(): void }) {
  const { version } = side;
  const title =
    version.kind === 'workingTree'
      ? 'Open the file in the working tree, at this line'
      : `Open the file as it is in ${versionName(version)}, at this line (read-only)`;
  return <IconButton icon="go-to-file" title={title} onClick={onClick} />;
}

/** Older / Newer for stepping through the commits that changed the file, or the followed lines. */
function HistoryControls({ history }: { history: HistoryPosition }) {
  const navigate = (direction: 'older' | 'newer') => postMessage({ type: 'navigate', direction });
  const changed =
    history.of === 'lines'
      ? 'changed these lines'
      : history.of === 'function'
        ? 'changed this function'
        : 'changed the file';
  return (
    <ToolGroup>
      <TextButton
        disabled={!history.hasOlder}
        title={`The commit before this one that ${changed}`}
        onClick={() => navigate('older')}
      >
        Older
      </TextButton>
      <span
        className="count tool-count"
        title={joinFacts(shortSha(history.sha), history.summary, history.author)}
      >
        {history.count - history.index + 1}/{plural(history.count, 'commit')}
      </span>
      <TextButton
        disabled={!history.hasNewer}
        title={`The commit after this one that ${changed}`}
        onClick={() => navigate('newer')}
      >
        Newer
      </TextButton>
    </ToolGroup>
  );
}
