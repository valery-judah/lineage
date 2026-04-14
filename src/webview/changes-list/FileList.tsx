import {
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { ChangesAction, ChangesListData, StagingKind } from '../../protocol/messages';
import { FileIconMark, PathLabel, StatusLetter, statusWord } from '../shared/files';
import { openMenu, setMenuContext } from '../shared/native-menu';
import { Icon, IconButton } from '../shared/toolbar';
import { postMessage } from '../shared/vscode-api';
import { filesOf, type ListRow, type ListSelection, selectFile } from './rows';

/** --height-row in styles.css. */
const ROW_HEIGHT = 22;
/** Where a group's arrow starts: --space-1 in styles.css. */
const GROUP_START = 2;
/**
 * Each level of the tree is indented by the width of a folder's arrow and the gap after it, as in
 * the Commit Graph's branches: a file in a group starts where the group's name does.
 */
const LEVEL = 18;
/** Rows drawn above and below the visible ones, so fast scrolling doesn't show gaps. */
const OVERSCAN = 10;

/** VS Code's names for the groups. */
const GROUP_NAMES: Record<StagingKind, string> = { staged: 'Staged Changes', unstaged: 'Changes' };

type RowButton = [action: ChangesAction, icon: string, title: string];

const FILE_BUTTONS: Record<StagingKind, RowButton[]> = {
  staged: [
    ['openFile', 'go-to-file', 'Open File'],
    ['unstage', 'remove', 'Unstage'],
  ],
  unstaged: [
    ['openFile', 'go-to-file', 'Open File'],
    ['discard', 'discard', 'Discard Changes'],
    ['stage', 'add', 'Stage'],
  ],
};

const GROUP_BUTTONS: Record<StagingKind, RowButton[]> = {
  staged: [['unstage', 'remove', 'Unstage All']],
  unstaged: [
    ['discard', 'discard', 'Discard All Changes'],
    ['stage', 'add', 'Stage All'],
  ],
};

const FOLDER_BUTTONS: Record<StagingKind, RowButton[]> = {
  staged: [['unstage', 'remove', 'Unstage']],
  unstaged: [
    ['discard', 'discard', 'Discard Changes'],
    ['stage', 'add', 'Stage'],
  ],
};

const IS_MAC = /mac/i.test(navigator.platform);

/**
 * The staged and unstaged files, in a list or in a tree of folders. Only the rows in view are
 * drawn: there can be thousands.
 */
export function FileList({
  data,
  rows,
  selection,
  amend,
  onSelect,
  onToggle,
}: {
  data: ChangesListData;
  rows: readonly ListRow[];
  selection: ListSelection;
  amend: boolean;
  onSelect(selection: ListSelection): void;
  /** Opens or closes a group or a folder. */
  onToggle(id: string): void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(0);
  const { root, folderIcons } = data;
  const { selected, active } = selection;
  const activeIndex = rows.findIndex((row) => row.id === active);
  // As VS Code's Source Control view: without folder icons, a file's icon is where its folder's
  // arrow is; with them, where the folder's icon is. A theme can hide the folders' arrows.
  const withFolderIcons = data.viewMode === 'tree' && Object.keys(folderIcons).length > 0;
  const folderArrows = !(withFolderIcons && data.icons.hidesArrows);
  const fileShift = withFolderIcons && folderArrows ? LEVEL : 0;

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The row the keyboard is on stays in view.
  useEffect(() => {
    const element = list.current;
    if (!element || activeIndex < 0) return;
    const top = activeIndex * ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
    }
  }, [activeIndex]);

  const act = (action: ChangesAction, row: ListRow) =>
    postMessage({ type: 'changesAction', action, root, files: filesOf(row, selected, data.files) });
  const open = (row: ListRow) => {
    if (row.kind !== 'file') onToggle(row.id);
    else postMessage({ type: 'changesAction', action: 'open', root, files: [row.id] });
  };
  const menuContext = (row: ListRow) => ({
    webviewSection:
      row.kind === 'group'
        ? `${row.group}Group`
        : row.kind === 'folder'
          ? `${row.group}Folder`
          : `${row.file.kind}File`,
    root,
    files: filesOf(row, selected, data.files),
    lineageAmend: amend,
  });

  const onRowClick = (event: MouseEvent, row: ListRow) => {
    if (event.target instanceof Element && event.target.closest('.list-row-buttons')) return;
    if (row.kind !== 'file') {
      onSelect({ ...selection, active: row.id });
      onToggle(row.id);
    } else if (IS_MAC ? event.metaKey : event.ctrlKey) {
      onSelect(selectFile(rows, selection, row.id, 'toggle'));
    } else if (event.shiftKey) {
      onSelect(selectFile(rows, selection, row.id, 'range'));
    } else {
      onSelect(selectFile(rows, selection, row.id, 'one'));
      open(row);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A button of a row has the focus: Enter and Space press it.
    if (event.target !== event.currentTarget) return;
    const row = rows[activeIndex];
    const moveTo = (index: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
      if (!next) return;
      if (event.shiftKey && next.kind === 'file') {
        onSelect(selectFile(rows, selection, next.id, 'range'));
      } else onSelect({ ...selection, active: next.id });
    };
    const page = Math.max(1, Math.floor(height / ROW_HEIGHT) - 1);
    const command = IS_MAC ? event.metaKey : event.ctrlKey;
    if (event.key === 'ArrowDown') moveTo(activeIndex + 1);
    else if (event.key === 'ArrowUp') moveTo(activeIndex < 0 ? 0 : activeIndex - 1);
    else if (event.key === 'PageDown') moveTo(activeIndex + page);
    else if (event.key === 'PageUp') moveTo(activeIndex - page);
    else if (event.key === 'Home') moveTo(0);
    else if (event.key === 'End') moveTo(rows.length - 1);
    else if ((event.key === 'Enter' || event.key === ' ') && row) {
      if (row.kind === 'file') onSelect(selectFile(rows, selection, row.id, 'one'));
      open(row);
    } else if (event.key === 'ArrowLeft' && row) {
      // Closes a group or a folder, or goes to the one it's in.
      if (row.kind !== 'file' && !row.collapsed) onToggle(row.id);
      else if (row.kind !== 'group') onSelect({ ...selection, active: row.parent });
    } else if (event.key === 'ArrowRight' && row && row.kind !== 'file') {
      // Opens a group or a folder, or goes to its first row.
      const next = rows[activeIndex + 1];
      if (row.collapsed) onToggle(row.id);
      else if (next && next.kind !== 'group' && next.parent === row.id) {
        onSelect({ ...selection, active: next.id });
      }
    } else if (event.key.toLowerCase() === 'a' && command) {
      const ids = rows.filter((one) => one.kind === 'file').map((one) => one.id);
      onSelect({ ...selection, selected: new Set(ids) });
    } else if (event.key === 'Escape' && selected.size > 0) {
      onSelect({ ...selection, selected: new Set(), anchor: undefined });
    } else if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && row) {
      const element = event.currentTarget;
      const { left, top } = element.getBoundingClientRect();
      const bottom = top + (activeIndex + 1) * ROW_HEIGHT - element.scrollTop;
      openMenu(element, menuContext(row), left + ROW_HEIGHT, bottom);
    } else return;
    event.preventDefault();
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((scrollTop + height) / ROW_HEIGHT) + OVERSCAN);
  return (
    <div
      ref={list}
      className="changes-list"
      role="tree"
      aria-label="Changes"
      aria-multiselectable="true"
      aria-activedescendant={activeIndex < 0 ? undefined : rowId(activeIndex)}
      tabIndex={0}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      onKeyDown={onKeyDown}
      onFocus={() => {
        if (activeIndex < 0 && rows[0]) onSelect({ ...selection, active: rows[0].id });
      }}
    >
      <div
        className="changes-rows"
        role="presentation"
        style={{ height: rows.length * ROW_HEIGHT }}
      >
        {rows.slice(first, last).map((row, offset) => {
          const index = first + offset;
          const isSelected = selected.has(row.id);
          const common = {
            id: rowId(index),
            style: { top: index * ROW_HEIGHT },
            onMouseDown: (event: MouseEvent) => {
              // The list keeps the focus, and Shift+click doesn't select text.
              if (event.target instanceof Element && event.target.closest('button')) return;
              event.preventDefault();
              list.current?.focus({ preventScroll: true });
            },
            onClick: (event: MouseEvent) => onRowClick(event, row),
            onContextMenu: (event: MouseEvent<HTMLElement>) => {
              setMenuContext(event.currentTarget, menuContext(row));
              onSelect({ ...selection, active: row.id });
            },
          };
          const state = `${isSelected ? ' selected' : ''}${index === activeIndex ? ' active' : ''}`;
          if (row.kind === 'group') {
            const count = row.files.length;
            return (
              <div
                key={row.id}
                role="treeitem"
                tabIndex={-1}
                {...common}
                className={`list-row list-group${state}`}
                aria-level={1}
                aria-expanded={!row.collapsed}
                aria-label={`${GROUP_NAMES[row.group]}, ${count}`}
              >
                <Icon name={row.collapsed ? 'chevron-right' : 'chevron-down'} />
                <span className="list-group-name">{GROUP_NAMES[row.group]}</span>
                {count > 0 && <RowButtons row={row} buttons={GROUP_BUTTONS[row.group]} act={act} />}
                <span className="count-badge">{count}</span>
              </div>
            );
          }
          if (row.kind === 'folder') {
            const icons = folderIcons[row.path];
            const icon = row.collapsed ? icons?.closed : (icons?.open ?? icons?.closed);
            return (
              <div
                key={row.id}
                role="treeitem"
                tabIndex={-1}
                {...common}
                style={{ ...common.style, paddingLeft: rowStart(row.depth) }}
                className={`list-row list-folder${state}`}
                aria-level={row.depth + 2}
                aria-expanded={!row.collapsed}
                aria-label={row.names.join('/')}
              >
                {folderArrows && <Icon name={row.collapsed ? 'chevron-right' : 'chevron-down'} />}
                {withFolderIcons && (
                  <FileIconMark icon={icon === undefined ? undefined : data.icons.icons[icon]} />
                )}
                <span className="list-folder-name" title={row.path}>
                  {row.names.flatMap((name, at) =>
                    at === 0
                      ? [name]
                      : [
                          <span
                            key={row.names.slice(0, at).join('/')}
                            className="list-folder-separator"
                          >
                            /
                          </span>,
                          name,
                        ],
                  )}
                </span>
                <RowButtons row={row} buttons={FOLDER_BUTTONS[row.group]} act={act} />
              </div>
            );
          }
          const { file } = row;
          const renamed = file.previousPath !== undefined && file.previousPath !== file.path;
          const what = file.kind === 'staged' ? 'staged' : 'not staged';
          return (
            <div
              key={row.id}
              role="treeitem"
              tabIndex={-1}
              {...common}
              style={{ ...common.style, paddingLeft: rowStart(row.depth) + fileShift }}
              className={`list-row list-file${state}`}
              aria-level={row.depth + 2}
              aria-selected={isSelected}
            >
              <FileIconMark
                icon={file.icon === undefined ? undefined : data.icons.icons[file.icon]}
              />
              <span className={`list-file-name status-${file.status}`}>
                <PathLabel
                  path={file.path}
                  previousPath={file.previousPath}
                  withFolder={data.viewMode === 'list'}
                  title={[
                    file.path,
                    renamed && `Renamed from ${file.previousPath}`,
                    `${statusWord(file.status)}, ${what}`,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                />
              </span>
              <RowButtons row={row} buttons={FILE_BUTTONS[file.kind]} act={act} />
              <StatusLetter status={file.status} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function rowId(index: number): string {
  return `changes-row-${index}`;
}

/** Where the content of a folder's or a file's row starts, `depth` levels below its group. */
function rowStart(depth: number): number {
  return GROUP_START + (depth + 1) * LEVEL;
}

/** The buttons at the end of a row, which show while the mouse or the keyboard is on it. */
function RowButtons({
  row,
  buttons,
  act,
}: {
  row: ListRow;
  buttons: readonly RowButton[];
  act(action: ChangesAction, row: ListRow): void;
}) {
  return (
    <span className="list-row-buttons">
      {buttons.map(([action, icon, title]) => (
        <IconButton key={action} icon={icon} title={title} onClick={() => act(action, row)} />
      ))}
    </span>
  );
}
