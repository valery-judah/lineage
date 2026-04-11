import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GraphCommitDetails,
  GraphFilters,
  GraphRef,
  GraphViewData,
  GraphViewSettings,
  PaneSizes,
} from '../../protocol/messages';
import {
  GRAPH_MESSAGE_MIN,
  type GraphColumn,
  type GraphPanel,
  graphColumnSizes,
  graphPanelWidth,
} from '../../protocol/pane-sizes';
import { Button } from '../shared/buttons';
import { Notice } from '../shared/Notice';
import { MenuCheck, MenuTitle, PopupMenu } from '../shared/PopupMenu';
import { Sash, usePaneSizes } from '../shared/Sash';
import { Icon, IconButton } from '../shared/toolbar';
import { onMessage, postMessage } from '../shared/vscode-api';
import { BranchesPanel } from './BranchesPanel';
import { GraphDetails } from './GraphDetails';
import { CommitRow, LANE_WIDTH, ROW_HEIGHT } from './GraphRow';
import { layoutLanes } from './lanes';
import { useGraphSettings } from './settings';

/** Rows drawn above and below the visible ones, so fast scrolling doesn't show gaps. */
const OVERSCAN = 20;
/** Lanes shown before the graph column stops growing, until its width is dragged. */
const MAX_LANES = 16;
/** Wait this long after typing before filtering. */
const FILTER_DELAY_MS = 400;

const DATE_CHOICES = [
  { label: 'Date', since: '' },
  { label: 'Last 24 hours', since: '24 hours ago' },
  { label: 'Last 7 days', since: '7 days ago' },
  { label: 'Last 30 days', since: '30 days ago' },
  { label: 'Last year', since: '1 year ago' },
];

/** The width of a number of lanes, with a gap before the message. */
const lanesWidth = (lanes: number) => lanes * LANE_WIDTH + 4;

/** The commit graph: branches │ commits with their lines │ the selected commit. */
export function GraphApp() {
  const [data, setData] = useState<GraphViewData>();
  const [details, setDetails] = useState<GraphCommitDetails>();
  const [selected, setSelected] = useState<string>();
  const [settings, changeSettings] = useGraphSettings();
  const [text, setText] = useState('');
  const [path, setPath] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewHeight, setViewHeight] = useState(400);
  const list = useRef<HTMLDivElement>(null);
  const loadingMore = useRef(false);
  const pendingScroll = useRef<string | undefined>(undefined);
  usePaneSizes();

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showGraph') {
        loadingMore.current = false;
        setData(message.data);
        setText((current) => (current === '' ? (message.data.filters.text ?? '') : current));
      } else if (message.type === 'graphDetails') {
        setDetails(message.details);
      } else if (message.type === 'graphSelect') {
        setSelected(message.sha);
        pendingScroll.current = message.sha;
      }
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  const filters = data?.filters ?? {};
  const changeFilters = useCallback(
    (change: Partial<GraphFilters>) => {
      const next: GraphFilters = { ...filters, ...change };
      for (const key of Object.keys(next) as (keyof GraphFilters)[]) {
        const value = next[key];
        if (value === '' || value === false || value === undefined) delete next[key];
      }
      postMessage({ type: 'graphFilter', filters: next });
    },
    [filters],
  );

  // The text and path filters apply a moment after typing stops.
  const changeRef = useRef(changeFilters);
  changeRef.current = changeFilters;
  useEffect(() => {
    if (!data || text === (data.filters.text ?? '')) return;
    const timer = setTimeout(() => changeRef.current({ text }), FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, data]);
  useEffect(() => {
    if (!data || path === (data.filters.path ?? '')) return;
    const timer = setTimeout(() => changeRef.current({ path }), FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [path, data]);

  const rows = useMemo(() => (data?.lines ? layoutLanes(data.commits) : undefined), [data]);
  const lanes = useMemo(() => (rows ? Math.max(1, ...rows.map((row) => row.width)) : 1), [rows]);
  const refsBySha = useMemo(() => {
    const map = new Map<string, GraphRef[]>();
    const order = { branch: 0, remote: 1, tag: 2 };
    for (const ref of data?.refs ?? []) {
      const list = map.get(ref.sha) ?? [];
      list.push(ref);
      map.set(ref.sha, list);
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          Number(Boolean(b.current)) - Number(Boolean(a.current)) || order[a.kind] - order[b.kind],
      );
    }
    return map;
  }, [data]);
  const inHead = useMemo(() => new Set(data?.inHead ?? []), [data]);
  const indexBySha = useMemo(
    () => new Map((data?.commits ?? []).map((commit, index) => [commit.sha, index])),
    [data],
  );

  // The list is on the page only while there are commits to show. A new one starts at the top.
  const hasList = Boolean(data && !data.error && data.commits.length > 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when the list appears.
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    setScrollTop(element.scrollTop);
    const observer = new ResizeObserver(() => setViewHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasList]);

  const select = useCallback((sha: string | undefined) => {
    setSelected(sha);
    postMessage({ type: 'graphSelectCommit', sha });
  }, []);

  const scrollToIndex = useCallback((index: number) => {
    const element = list.current;
    if (!element) return;
    const top = index * ROW_HEIGHT;
    if (top < element.scrollTop) element.scrollTop = top;
    else if (top + ROW_HEIGHT > element.scrollTop + element.clientHeight)
      element.scrollTop = top + ROW_HEIGHT - element.clientHeight;
  }, []);

  // Scroll to a commit selected from outside (Show in Commit Graph) once it's in the list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs again when a selection arrives.
  useEffect(() => {
    const sha = pendingScroll.current;
    if (!sha) return;
    const index = indexBySha.get(sha);
    if (index === undefined) return;
    pendingScroll.current = undefined;
    const element = list.current;
    if (element) element.scrollTop = Math.max(0, index * ROW_HEIGHT - element.clientHeight / 3);
  }, [indexBySha, selected]);

  const onScroll = () => {
    const element = list.current;
    if (!element || !data) return;
    setScrollTop(element.scrollTop);
    const nearEnd =
      element.scrollTop + element.clientHeight > data.commits.length * ROW_HEIGHT - 10 * ROW_HEIGHT;
    if (nearEnd && data.hasMore && !loadingMore.current) {
      loadingMore.current = true;
      postMessage({ type: 'graphLoadMore' });
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!data || data.commits.length === 0) return;
    const index = selected ? (indexBySha.get(selected) ?? -1) : -1;
    let next = index;
    if (event.key === 'ArrowDown') next = Math.min(data.commits.length - 1, index + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = data.commits.length - 1;
    else if (event.key === 'Enter' && selected) {
      postMessage({ type: 'graphOpenCommit', sha: selected });
      return;
    } else return;
    event.preventDefault();
    const commit = data.commits[next];
    if (commit) {
      select(commit.sha);
      scrollToIndex(next);
    }
  };

  if (!data) return <p className="status">Loading…</p>;

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(
    data.commits.length,
    Math.ceil((scrollTop + viewHeight) / ROW_HEIGHT) + OVERSCAN,
  );
  const userEmail = data.userEmail?.toLowerCase();
  // The message keeps its smallest width; the other columns give way first when the view is narrow.
  // The lanes take the room they need, up to the width set by dragging. The variables are set by
  // dragging the lines between the columns, which the named lines place (see styles.css).
  const columns = [
    `min(${lanesWidth(lanes)}px, var(--graph-lanes-width, ${lanesWidth(MAX_LANES)}px), 100% - ${GRAPH_MESSAGE_MIN}px)`,
    `[message] minmax(${GRAPH_MESSAGE_MIN}px, 1fr)`,
    settings.showAuthorColumn && '[author] minmax(0, var(--graph-author-width, 130px))',
    settings.showDateColumn && '[date] minmax(0, var(--graph-date-width, 165px))',
    settings.showHashColumn && '[hash] minmax(0, var(--graph-hash-width, 72px))',
  ].filter(Boolean);
  // The named lines place the lines to drag (see styles.css).
  const layout = [
    settings.showBranchesPanel && 'var(--graph-branches-column)',
    '[commits] minmax(0, 1fr)',
    settings.showCommitDetails && '[details] var(--graph-details-column)',
  ].filter(Boolean);
  const refNames = (kind: GraphRef['kind']) =>
    data.refs.filter((ref) => ref.kind === kind).map((ref) => ref.name);

  return (
    <div
      className="graph-app"
      style={
        {
          gridTemplateColumns: layout.join(' '),
          '--graph-columns': columns.join(' '),
        } as React.CSSProperties
      }
    >
      {settings.showBranchesPanel && (
        <BranchesPanel
          refs={data.refs}
          root={data.root}
          selected={filters.ref}
          onSelect={(ref) => changeFilters({ ref })}
        />
      )}
      {settings.showBranchesPanel && (
        <Sash
          className="graph-branches-sash"
          size="graphBranchesWidth"
          label="Branches panel width"
          measure={(x, sash) => panelWidth(sash, 'graphBranchesWidth', x)}
        />
      )}
      {settings.showCommitDetails && (
        <Sash
          className="graph-details-sash"
          size="graphDetailsWidth"
          label="Commit details width"
          measure={(x, sash) => panelWidth(sash, 'graphDetailsWidth', x)}
        />
      )}
      <section className="graph-log" aria-label={`Commits of ${data.repository}`}>
        <header className="toolbar graph-toolbar">
          <span className="graph-search">
            <input
              className="graph-input"
              type="search"
              placeholder="Text or hash"
              title="Words in the commit message, or the start of a commit’s hash"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <IconButton
              icon="regex"
              title="Regular expression"
              pressed={Boolean(filters.regex)}
              onClick={() => changeFilters({ regex: !filters.regex })}
            />
            <IconButton
              icon="case-sensitive"
              title="Match case"
              pressed={Boolean(filters.matchCase)}
              onClick={() => changeFilters({ matchCase: !filters.matchCase })}
            />
          </span>
          <select
            className={`graph-select${filters.ref ? ' active' : ''}`}
            title="Show the commits of one branch or tag"
            value={filters.ref ?? ''}
            onChange={(event) => changeFilters({ ref: event.target.value })}
          >
            <option value="">Branch</option>
            <option value="HEAD">HEAD (current branch)</option>
            {(['branch', 'remote', 'tag'] as const).map((kind) => {
              const names = refNames(kind);
              return names.length === 0 ? null : (
                <optgroup
                  key={kind}
                  label={kind === 'branch' ? 'Local' : kind === 'remote' ? 'Remote' : 'Tags'}
                >
                  {names.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              );
            })}
          </select>
          <select
            className={`graph-select${filters.author ? ' active' : ''}`}
            title="Show the commits of one author"
            value={filters.author ?? ''}
            onChange={(event) => changeFilters({ author: event.target.value })}
          >
            <option value="">User</option>
            {[...new Set([...data.authors, ...(filters.author ? [filters.author] : [])])].map(
              (author) => (
                <option key={author} value={author}>
                  {author}
                </option>
              ),
            )}
          </select>
          <select
            className={`graph-select${filters.since ? ' active' : ''}`}
            title="Show the commits made since a date"
            value={filters.since ?? ''}
            onChange={(event) => changeFilters({ since: event.target.value })}
          >
            {DATE_CHOICES.map((choice) => (
              <option key={choice.label} value={choice.since}>
                {choice.label}
              </option>
            ))}
          </select>
          <input
            className={`graph-input path${filters.path ? ' active' : ''}`}
            type="search"
            placeholder="Paths"
            title="Show the commits that changed a file or folder (relative to the repository)"
            value={path}
            onChange={(event) => setPath(event.target.value)}
          />
          <span className="grow" />
          <IconButton
            icon="refresh"
            title="Reload the commits"
            onClick={() => postMessage({ type: 'graphRefresh' })}
          />
          <ViewMenu settings={settings} onChange={changeSettings} />
        </header>
        {data.error ? (
          <div className="notice-frame">
            <Notice
              kind="error"
              actions={
                <Button onClick={() => postMessage({ type: 'showOutput' })}>Show Output</Button>
              }
            >
              Couldn’t read the commits: {data.error}
            </Notice>
          </div>
        ) : data.commits.length === 0 ? (
          <p className="status">No commits match the filters.</p>
        ) : (
          <div
            className="graph-list"
            ref={list}
            role="listbox"
            aria-label="Commits"
            tabIndex={0}
            onScroll={onScroll}
            onKeyDown={onKeyDown}
          >
            <div className="graph-rows" style={{ height: data.commits.length * ROW_HEIGHT }}>
              {data.commits.slice(first, last).map((commit, offset) => {
                const index = first + offset;
                return (
                  <CommitRow
                    key={commit.sha}
                    commit={commit}
                    index={index}
                    row={rows?.[index]}
                    refs={refsBySha.get(commit.sha) ?? []}
                    root={data.root}
                    selected={commit.sha === selected}
                    head={commit.sha === data.head}
                    inHead={inHead.has(commit.sha)}
                    mine={Boolean(userEmail) && commit.authorEmail.toLowerCase() === userEmail}
                    settings={settings}
                    onSelect={select}
                    onOpen={(sha) => postMessage({ type: 'graphOpenCommit', sha })}
                  />
                );
              })}
              <div className="graph-column-sashes">
                {rows && <ColumnSash column="graphLanesWidth" label="Graph width" />}
                {settings.showAuthorColumn && (
                  <ColumnSash column="graphAuthorWidth" label="Author column width" />
                )}
                {settings.showDateColumn && (
                  <ColumnSash column="graphDateWidth" label="Date column width" />
                )}
                {settings.showHashColumn && (
                  <ColumnSash column="graphHashWidth" label="Hash column width" />
                )}
              </div>
            </div>
          </div>
        )}
        {!data.lines && data.commits.length > 0 && (
          <p className="graph-note muted">
            Lines between commits are hidden while a text, user, or path filter leaves commits out.
          </p>
        )}
      </section>
      {settings.showCommitDetails && (
        <GraphDetails
          details={details?.sha === selected ? details : undefined}
          refs={(selected && refsBySha.get(selected)) || []}
          root={data.root}
        />
      )}
    </div>
  );
}

/**
 * The width of one of the side panels for a drag of the line next to it to `x`. The commits keep
 * room between the two panels.
 */
function panelWidth(sash: HTMLElement, panel: GraphPanel, x: number): number {
  const app = sash.parentElement;
  if (!app) return x;
  const box = app.getBoundingClientRect();
  const other = app.querySelector(
    panel === 'graphBranchesWidth' ? '.graph-details' : '.graph-branches',
  );
  const room = box.width - (other?.getBoundingClientRect().width ?? 0);
  const width = panel === 'graphBranchesWidth' ? x - box.left : box.right - x;
  return graphPanelWidth(panel, width, room);
}

/** Each column's cell in a row, and the line to drag at the column's inner edge. */
const COLUMN_PARTS: Record<GraphColumn, { cell: string; sash: string }> = {
  graphLanesWidth: { cell: '.graph-lanes', sash: 'graph-lanes-sash' },
  graphAuthorWidth: { cell: '.graph-author', sash: 'graph-author-sash' },
  graphDateWidth: { cell: '.graph-date', sash: 'graph-date-sash' },
  graphHashWidth: { cell: '.graph-hash', sash: 'graph-hash-sash' },
};

/**
 * The line between the message's side of a column and the column: after the lanes, and before the
 * author, date, and hash. Dragging it changes that column, and the message takes the rest.
 */
function ColumnSash({ column, label }: { column: GraphColumn; label: string }) {
  return (
    <Sash
      className={COLUMN_PARTS[column].sash}
      size={column}
      label={label}
      measure={(x, sash) => columnSizes(sash, column, x)}
    />
  );
}

/** The sizes for a drag of a column's line to `x`, from the widths of the cells on screen. */
function columnSizes(sash: HTMLElement, column: GraphColumn, x: number): PaneSizes {
  const row = sash.closest('.graph-rows')?.querySelector('.graph-row');
  const box = (cell: string) => row?.querySelector(cell)?.getBoundingClientRect();
  const dragged = box(COLUMN_PARTS[column].cell);
  const message = box('.graph-subject');
  if (!dragged || !message) return {};
  const width = column === 'graphLanesWidth' ? x - dragged.left : dragged.right - x;
  const shown: Parameters<typeof graphColumnSizes>[2] = { message: message.width };
  for (const key of Object.keys(COLUMN_PARTS) as GraphColumn[]) {
    shown[key] = box(COLUMN_PARTS[key].cell)?.width;
  }
  return graphColumnSizes(column, width, shown);
}

function ViewMenu({
  settings,
  onChange,
}: {
  settings: GraphViewSettings;
  onChange(changes: Partial<GraphViewSettings>): void;
}) {
  const item = (label: string, key: keyof GraphViewSettings) => (
    <MenuCheck
      label={label}
      title={`Setting: lineage.graph.${key}`}
      checked={settings[key]}
      onChange={(checked) => onChange({ [key]: checked })}
    />
  );
  return (
    <PopupMenu label={<Icon name="eye" />} title="View options" className="tool-button">
      <MenuTitle>Show</MenuTitle>
      {item('Branches Panel', 'showBranchesPanel')}
      {item('Commit Details', 'showCommitDetails')}
      {item('Tag Names', 'showTagNames')}
      {item('References on the Left', 'referencesOnLeft')}
      <MenuTitle>Columns</MenuTitle>
      {item('Author', 'showAuthorColumn')}
      {item('Date', 'showDateColumn')}
      {item('Hash', 'showHashColumn')}
      <MenuTitle>Highlight</MenuTitle>
      {item('My Commits', 'highlightMyCommits')}
      {item('Merge Commits (dimmed)', 'dimMergeCommits')}
      {item('Current Branch', 'highlightCurrentBranch')}
    </PopupMenu>
  );
}
