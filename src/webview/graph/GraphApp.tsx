import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  GraphCommitDetails,
  GraphFilters,
  GraphRef,
  GraphViewData,
} from '../../protocol/messages';
import { type GraphPanel, graphPanelWidth } from '../../protocol/pane-sizes';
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
import { type GraphOptions, loadOptions, saveOptions } from './options';

/** Rows drawn above and below the visible ones, so fast scrolling doesn't show gaps. */
const OVERSCAN = 20;
/** Lanes shown before the graph column stops growing. */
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

/** The commit graph: branches │ commits with their lines │ the selected commit. */
export function GraphApp() {
  const [data, setData] = useState<GraphViewData>();
  const [details, setDetails] = useState<GraphCommitDetails>();
  const [selected, setSelected] = useState<string>();
  const [options, setOptionsState] = useState<GraphOptions>(loadOptions);
  const [text, setText] = useState('');
  const [path, setPath] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewHeight, setViewHeight] = useState(400);
  const list = useRef<HTMLDivElement>(null);
  const loadingMore = useRef(false);
  const pendingScroll = useRef<string | undefined>(undefined);
  usePaneSizes();

  const setOptions = (change: (options: GraphOptions) => GraphOptions) =>
    setOptionsState((previous) => {
      const next = change(previous);
      saveOptions(next);
      return next;
    });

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
  const graphWidth = useMemo(() => {
    const lanes = rows ? Math.max(1, ...rows.map((row) => row.width)) : 1;
    return Math.min(lanes, MAX_LANES) * LANE_WIDTH + 4;
  }, [rows]);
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

  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setViewHeight(element.clientHeight));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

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
  // The message keeps 160px; the other columns give way first when the view is narrow.
  const columns = [
    'minmax(160px, 1fr)',
    options.columns.author && 'minmax(0, 130px)',
    options.columns.date && 'minmax(0, 165px)',
    options.columns.hash && 'minmax(0, 72px)',
  ].filter(Boolean);
  // The named lines place the lines to drag (see styles.css).
  const layout = [
    options.showBranches && 'var(--graph-branches-column)',
    '[commits] minmax(0, 1fr)',
    options.showDetails && '[details] var(--graph-details-column)',
  ].filter(Boolean);
  const refNames = (kind: GraphRef['kind']) =>
    data.refs.filter((ref) => ref.kind === kind).map((ref) => ref.name);

  return (
    <div
      className="graph-app"
      style={
        {
          gridTemplateColumns: layout.join(' '),
          '--graph-columns': `${graphWidth}px ${columns.join(' ')}`,
        } as React.CSSProperties
      }
    >
      {options.showBranches && (
        <BranchesPanel
          refs={data.refs}
          root={data.root}
          selected={filters.ref}
          onSelect={(ref) => changeFilters({ ref })}
        />
      )}
      {options.showBranches && (
        <Sash
          className="graph-branches-sash"
          size="graphBranchesWidth"
          label="Branches panel width"
          measure={(x, sash) => panelWidth(sash, 'graphBranchesWidth', x)}
        />
      )}
      {options.showDetails && (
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
          <ViewMenu options={options} onChange={setOptions} />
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
            <div style={{ height: data.commits.length * ROW_HEIGHT, position: 'relative' }}>
              {data.commits.slice(first, last).map((commit, offset) => {
                const index = first + offset;
                return (
                  <CommitRow
                    key={commit.sha}
                    commit={commit}
                    index={index}
                    row={rows?.[index]}
                    graphWidth={graphWidth}
                    refs={refsBySha.get(commit.sha) ?? []}
                    root={data.root}
                    selected={commit.sha === selected}
                    head={commit.sha === data.head}
                    inHead={inHead.has(commit.sha)}
                    mine={Boolean(userEmail) && commit.authorEmail.toLowerCase() === userEmail}
                    options={options}
                    onSelect={select}
                    onOpen={(sha) => postMessage({ type: 'graphOpenCommit', sha })}
                  />
                );
              })}
            </div>
          </div>
        )}
        {!data.lines && data.commits.length > 0 && (
          <p className="graph-note muted">
            Lines between commits are hidden while a text, user, or path filter leaves commits out.
          </p>
        )}
      </section>
      {options.showDetails && (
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

function ViewMenu({
  options,
  onChange,
}: {
  options: GraphOptions;
  onChange(change: (options: GraphOptions) => GraphOptions): void;
}) {
  const item = (
    label: string,
    checked: boolean,
    toggle: (options: GraphOptions) => GraphOptions,
  ) => <MenuCheck label={label} checked={checked} onChange={() => onChange(toggle)} />;
  return (
    <PopupMenu label={<Icon name="eye" />} title="View options" className="tool-button">
      <MenuTitle>Show</MenuTitle>
      {item('Branches Panel', options.showBranches, (o) => ({
        ...o,
        showBranches: !o.showBranches,
      }))}
      {item('Commit Details', options.showDetails, (o) => ({ ...o, showDetails: !o.showDetails }))}
      {item('Tag Names', options.tagNames, (o) => ({ ...o, tagNames: !o.tagNames }))}
      {item('References on the Left', options.refsOnLeft, (o) => ({
        ...o,
        refsOnLeft: !o.refsOnLeft,
      }))}
      <MenuTitle>Columns</MenuTitle>
      {item('Author', options.columns.author, (o) => ({
        ...o,
        columns: { ...o.columns, author: !o.columns.author },
      }))}
      {item('Date', options.columns.date, (o) => ({
        ...o,
        columns: { ...o.columns, date: !o.columns.date },
      }))}
      {item('Hash', options.columns.hash, (o) => ({
        ...o,
        columns: { ...o.columns, hash: !o.columns.hash },
      }))}
      <MenuTitle>Highlight</MenuTitle>
      {item('My Commits', options.highlight.mine, (o) => ({
        ...o,
        highlight: { ...o.highlight, mine: !o.highlight.mine },
      }))}
      {item('Merge Commits (dimmed)', options.highlight.merges, (o) => ({
        ...o,
        highlight: { ...o.highlight, merges: !o.highlight.merges },
      }))}
      {item('Current Branch', options.highlight.currentBranch, (o) => ({
        ...o,
        highlight: { ...o.highlight, currentBranch: !o.highlight.currentBranch },
      }))}
    </PopupMenu>
  );
}
