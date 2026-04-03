import { useEffect, useRef, useState } from 'react';
import type { MergeViewData, SyntaxTheme } from '../../protocol/messages';
import { conflictsHeading, sideName } from '../../protocol/text';
import { useDiffSettings } from '../diff/settings';
import { MenuCheck, PopupMenu } from '../shared/PopupMenu';
import { Icon, IconButton, ToolGroup, ToolSeparator } from '../shared/toolbar';
import { onMessage, postMessage } from '../shared/vscode-api';
import { MergeEditor } from './merge-editor';
import { type MergeProgress, progressText } from './merge-model';

/** The merge tool for one conflicted file: yours │ result │ theirs. */
export function MergeApp() {
  const [data, setData] = useState<MergeViewData>();
  const [theme, setTheme] = useState<SyntaxTheme | null>();
  const [progress, setProgress] = useState<MergeProgress>();
  const [settings, changeSettings] = useDiffSettings();
  const editor = useRef<MergeEditor | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const alignedRef = useRef(settings.alignChanges);
  alignedRef.current = settings.alignChanges;
  const panes = {
    ours: useRef<HTMLDivElement>(null),
    result: useRef<HTMLDivElement>(null),
    theirs: useRef<HTMLDivElement>(null),
  };
  const leftGap = useRef<HTMLDivElement>(null);
  const rightGap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showMerge') setData(message.data);
      else if (message.type === 'theme') setTheme(message.theme);
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the refs are stable.
  useEffect(() => {
    const ours = panes.ours.current;
    const result = panes.result.current;
    const theirs = panes.theirs.current;
    const left = leftGap.current;
    const right = rightGap.current;
    if (!data || !ours || !result || !theirs || !left || !right) return;
    const created = new MergeEditor({
      data,
      parents: { ours, result, theirs },
      gaps: { left, right },
      aligned: alignedRef.current,
      onProgress: setProgress,
    });
    editor.current = created;
    if (themeRef.current !== undefined) created.setTheme(themeRef.current);
    created.goToFirst();
    return () => {
      created.destroy();
      editor.current = null;
    };
  }, [data]);

  useEffect(() => {
    if (theme !== undefined) editor.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    editor.current?.setAligned(settings.alignChanges);
  }, [settings.alignChanges]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'F7') return;
      event.preventDefault();
      editor.current?.goTo(event.shiftKey ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const apply = () => {
    const current = editor.current;
    if (!current) return;
    const left = current.progress();
    postMessage({
      type: 'applyMerge',
      text: current.text(),
      conflicts: left.conflicts,
      changes: left.changes,
    });
  };

  return (
    <div className="merge-app">
      {data ? (
        <header className="toolbar">
          <ToolGroup>
            <IconButton
              icon="arrow-up"
              title="Previous open change (Shift+F7)"
              onClick={() => editor.current?.goTo(-1)}
            />
            <IconButton
              icon="arrow-down"
              title="Next open change (F7)"
              onClick={() => editor.current?.goTo(1)}
            />
          </ToolGroup>
          <ToolSeparator />
          <span className="merge-apply-group">
            <span className="muted">Apply non-conflicting changes:</span>
            <button
              type="button"
              title={`Apply every change only ${sideName(data.ours)} made`}
              onClick={() => editor.current?.applyNonConflicting('ours')}
            >
              Left
            </button>
            <button
              type="button"
              title="Apply every change only one side made"
              onClick={() => editor.current?.applyNonConflicting('all')}
            >
              All
            </button>
            <button
              type="button"
              title={`Apply every change only ${sideName(data.theirs)} made`}
              onClick={() => editor.current?.applyNonConflicting('theirs')}
            >
              Right
            </button>
          </span>
          <button
            type="button"
            disabled={!progress || progress.simple === 0}
            title="Merge the conflicts where the two sides changed different words, or different imports, and apply the other changes"
            onClick={() => editor.current?.resolveSimple()}
          >
            ✦ Resolve Simple Conflicts
            {progress && progress.simple > 0 ? ` (${progress.simple})` : ''}
          </button>
          <span className="grow" />
          <span className="muted" title={data.path}>
            {conflictsHeading(data, 1)}
          </span>
          {progress && <span>{progressText(progress)}</span>}
          <PopupMenu
            label={<Icon name="settings-gear" />}
            title="Merge tool settings"
            className="tool-button"
          >
            <MenuCheck
              label="Align changes"
              title="Pad the panes with blank lines so each block sits side by side in all three, instead of joining them with shapes"
              checked={settings.alignChanges}
              onChange={(checked) => changeSettings({ alignChanges: checked })}
            />
          </PopupMenu>
        </header>
      ) : (
        <p className="status">Loading…</p>
      )}
      {data && (
        <div className="merge-headers">
          <div className="merge-header" title={data.ours.detail}>
            Changes from <strong>{sideName(data.ours)}</strong>
            <span className="muted"> · {data.ours.detail}</span>
          </div>
          <div />
          <div className="merge-header">
            Result <span className="muted">· starts from the common ancestor; you can edit it</span>
          </div>
          <div />
          <div className="merge-header" title={data.theirs.detail}>
            Changes from <strong>{sideName(data.theirs)}</strong>
            <span className="muted"> · {data.theirs.detail}</span>
          </div>
        </div>
      )}
      <div className="merge-panes">
        <div className="code-pane" ref={panes.ours} />
        <div className="merge-gap" ref={leftGap} />
        <div className="code-pane" ref={panes.result} />
        <div className="merge-gap" ref={rightGap} />
        <div className="code-pane" ref={panes.theirs} />
      </div>
      {data && (
        <footer className="merge-footer">
          <button
            type="button"
            className="page-button"
            title={`Resolve the whole file with ${data.ours.detail}`}
            onClick={() => postMessage({ type: 'acceptSide', path: data.path, side: 'ours' })}
          >
            Accept Left
          </button>
          <button
            type="button"
            className="page-button"
            title={`Resolve the whole file with ${data.theirs.detail}`}
            onClick={() => postMessage({ type: 'acceptSide', path: data.path, side: 'theirs' })}
          >
            Accept Right
          </button>
          <span className="grow" />
          <button
            type="button"
            className="page-button"
            title="Close without changing the file"
            onClick={() => postMessage({ type: 'closeMerge' })}
          >
            Cancel
          </button>
          <button
            type="button"
            className="page-button primary"
            title="Save the result to the file and mark it resolved"
            onClick={apply}
          >
            Apply
          </button>
        </footer>
      )}
    </div>
  );
}
