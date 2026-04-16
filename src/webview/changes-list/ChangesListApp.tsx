import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangesListData, CommitDraft, FileIcons } from '../../protocol/messages';
import { Button } from '../shared/buttons';
import { Notice } from '../shared/Notice';
import { pageLog, pageState } from '../shared/page-log';
import { getState, onMessage, postMessage, setState } from '../shared/vscode-api';
import { CommitBox, type CommitBoxHandle } from './CommitBox';
import { FileList } from './FileList';
import { folderRowIds, isFolderRowId, keepListed, listRows, NO_SELECTION } from './rows';

interface PageState {
  /** The closed groups and folders, as the rows' IDs. */
  collapsed: string[];
}

/** The fonts of the file icon theme that the page has. */
const loadedFonts = new Set<string>();

/**
 * The sidebar's Changes view, arranged as VS Code's Source Control view: the message box, the
 * commit button, and the staged and unstaged files.
 */
export function ChangesListApp() {
  /** Null when no repository is open. */
  const [data, setData] = useState<ChangesListData | null>();
  /** Why the files couldn't be listed. */
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<CommitDraft>({ message: '', amend: false });
  const [selection, setSelection] = useState(NO_SELECTION);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(getState<PageState>()?.collapsed),
  );
  const box = useRef<CommitBoxHandle>(null);
  const view = useRef<HTMLDivElement>(null);
  const files = data?.files;
  const viewMode = data?.viewMode;
  const rows = useMemo(
    () => listRows(files ?? [], collapsed, viewMode),
    [files, collapsed, viewMode],
  );
  // For the message handler, which is set once.
  const latest = useRef({ rows, draft, root: data?.root, collapsed });
  latest.current = { rows, draft, root: data?.root, collapsed };

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showChangesError') setError(message.message);
      if (message.type === 'showNoRepository') {
        setError(undefined);
        setData(null);
      }
      if (message.type !== 'showChangesList') return;
      const { rows: before, draft: old, root, collapsed: closed } = latest.current;
      const { files: listed, viewMode: mode } = message.data;
      loadFonts(message.data.icons);
      setError(undefined);
      setData(message.data);
      setSelection((now) =>
        message.data.root === root
          ? keepListed(now, before, listRows(listed, closed, mode), listed)
          : NO_SELECTION,
      );
      if (!message.draft) return;
      setDraft(message.draft);
      // Amend was chosen in the menu: its message is the next thing to look at.
      if (message.draft.amend && !old.amend && root !== undefined) box.current?.focus();
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  // For the Debug log level: what the page shows, and how much room it has.
  useEffect(() => {
    if (data === undefined) return;
    const height = view.current?.clientHeight;
    pageLog(
      data === null
        ? `shows "no repository": ${pageState()}`
        : `shows ${data.files.length} files in ${height ?? 0} px of height: ${pageState()}`,
    );
  }, [data]);

  // Focusing the view, such as with its Focus on Changes View command, goes to the message.
  useEffect(() => {
    const onFocus = () =>
      setTimeout(() => {
        if (document.activeElement === document.body) box.current?.focus();
      });
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  if (error !== undefined) {
    return (
      <div className="notice-frame">
        <Notice
          kind="error"
          actions={<Button onClick={() => postMessage({ type: 'showOutput' })}>Show Output</Button>}
        >
          Couldn’t list the changes: {error}
        </Notice>
      </div>
    );
  }
  if (data === null) {
    return (
      <div className="changes-welcome">
        <p>Open a folder with a Git repository first.</p>
        <Button primary onClick={() => postMessage({ type: 'openFolder' })}>
          Open Folder
        </Button>
      </div>
    );
  }
  if (!data) return null;
  const { root } = data;
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (!next.delete(id)) next.add(id);
    setCollapsed(next);
    // Folders that are gone are forgotten.
    const folders = folderRowIds(data.files);
    const kept = [...next].filter((one) => !isFolderRowId(one) || folders.has(one));
    setState({ collapsed: kept } satisfies PageState);
  };

  return (
    <div ref={view} className="changes-view">
      {data.commitBox && (
        <CommitBox
          ref={box}
          data={data}
          draft={draft}
          selected={selection.selected}
          onChange={(next) => {
            setDraft(next);
            postMessage({ type: 'commitDraft', root, draft: next });
          }}
        />
      )}
      <FileList
        data={data}
        rows={rows}
        selection={selection}
        amend={data.commitBox && draft.amend}
        onSelect={setSelection}
        onToggle={toggle}
      />
    </div>
  );
}

/** Without a font, its icons are missing, but the names still say what the files are. */
function loadFonts({ fonts }: FileIcons): void {
  for (const { name, source, weight, style } of fonts) {
    if (loadedFonts.has(source)) continue;
    loadedFonts.add(source);
    const failed = (error: unknown) => console.warn(`Couldn’t load the font ${name}`, error);
    try {
      const font = new FontFace(name, source, { weight, style });
      document.fonts.add(font);
      font.load().catch(failed);
    } catch (error) {
      // A source that isn't a valid CSS src.
      failed(error);
    }
  }
}
