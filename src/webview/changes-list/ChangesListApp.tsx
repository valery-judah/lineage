import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangesListData, CommitDraft, FileIcons, StagingKind } from '../../protocol/messages';
import { Button } from '../shared/buttons';
import { getState, onMessage, postMessage, setState } from '../shared/vscode-api';
import { CommitBox, type CommitBoxHandle } from './CommitBox';
import { FileList } from './FileList';
import { keepListed, listRows, NO_SELECTION } from './rows';

interface PageState {
  collapsed: StagingKind[];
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
  const [draft, setDraft] = useState<CommitDraft>({ message: '', amend: false });
  const [selection, setSelection] = useState(NO_SELECTION);
  const [collapsed, setCollapsed] = useState<ReadonlySet<StagingKind>>(
    () => new Set(getState<PageState>()?.collapsed),
  );
  const box = useRef<CommitBoxHandle>(null);
  const files = data?.files;
  const rows = useMemo(() => listRows(files ?? [], collapsed), [files, collapsed]);
  // For the message handler, which is set once.
  const latest = useRef({ rows, draft, root: data?.root });
  latest.current = { rows, draft, root: data?.root };

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showNoRepository') setData(null);
      if (message.type !== 'showChangesList') return;
      const { rows: before, draft: old, root } = latest.current;
      loadFonts(message.data.icons);
      setData(message.data);
      setSelection((now) =>
        message.data.root === root ? keepListed(now, before, message.data.files) : NO_SELECTION,
      );
      if (!message.draft) return;
      setDraft(message.draft);
      // Amend was chosen in the menu: its message is the next thing to look at.
      if (message.draft.amend && !old.amend && root !== undefined) box.current?.focus();
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  // Focusing the view, such as with its Focus on Changes View command, goes to the message.
  useEffect(() => {
    const onFocus = () =>
      setTimeout(() => {
        if (document.activeElement === document.body) box.current?.focus();
      });
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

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
  const toggle = (group: StagingKind) => {
    const next = new Set(collapsed);
    if (!next.delete(group)) next.add(group);
    setCollapsed(next);
    setState({ collapsed: [...next] } satisfies PageState);
  };

  return (
    <div className="changes-view">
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

function loadFonts({ fonts }: FileIcons): void {
  for (const { name, source, weight, style } of fonts) {
    if (loadedFonts.has(source)) continue;
    loadedFonts.add(source);
    const font = new FontFace(name, source, { weight, style });
    document.fonts.add(font);
    // Without the font, the names still say what the files are.
    font.load().catch((error: unknown) => console.warn(`Couldn’t load the font ${name}`, error));
  }
}
