import { useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryChartCommit, HistoryChartData } from '../../protocol/messages';
import { laneColor } from '../graph/GraphRow';
import { onMessage, postMessage } from '../shared/vscode-api';
import {
  authorRows,
  barHeight,
  clampRange,
  dotRadius,
  isWhole,
  panRange,
  rangeShowing,
  type TimeRange,
  timeTicks,
  wholeRange,
  zoomRange,
} from './chart-layout';

/** Width of the author names column: a fifth of the view, within these limits. */
const MIN_LABEL_WIDTH = 110;
const MAX_LABEL_WIDTH = 168;
const BARS_HEIGHT = 48;
const AXIS_HEIGHT = 20;
const MIN_ROW_HEIGHT = 22;
const MAX_ROW_HEIGHT = 40;
/** Room at both ends of the time axis, so the largest dots fit. */
const EDGE = 16;
const MIN_DOT = 3;
const MAX_DOT = 12;
/** Pixels between dates on the time axis, at least. */
const TICK_SPACING = 96;
/** A press that moves fewer pixels than this is a click, not a drag. */
const DRAG_THRESHOLD = 3;
/** How much one pixel of mouse wheel zooms. */
const WHEEL_ZOOM = 0.002;

interface Hover {
  sha: string;
  x: number;
  y: number;
}

/** The File History Chart: the active file's commits by author over time. */
export function HistoryChartApp() {
  const [data, setData] = useState<HistoryChartData>();

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showHistoryChart') setData(message.data);
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  if (!data) return <p className="status">Loading…</p>;
  if (data.message || !data.path || data.commits.length === 0) {
    return <p className="status">{data.message ?? 'No history to show.'}</p>;
  }
  // A new file starts with the whole history and no selection.
  return <Chart key={`${data.root}:${data.path}`} data={data} path={data.path} />;
}

function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

function Chart({ data, path }: { data: HistoryChartData; path: string }) {
  const { commits, locale, root, shownSha } = data;
  /** The time range shown; undefined: the whole history, also after new commits. */
  const [range, setRange] = useState<TimeRange>();
  const [selected, setSelected] = useState<string | undefined>(shownSha);
  const [hover, setHover] = useState<Hover>();
  const [hoverAuthor, setHoverAuthor] = useState<string>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const lanes = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; range: TimeRange; moved: boolean } | undefined>(undefined);

  useEffect(() => {
    const element = lanes.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(() => authorRows(commits), [commits]);
  const rowOf = useMemo(() => new Map(rows.map((row, index) => [row.name, index])), [rows]);
  const byTime = useMemo(() => [...commits].sort((a, b) => a.time - b.time), [commits]);
  const bySha = useMemo(() => new Map(commits.map((commit) => [commit.sha, commit])), [commits]);
  const whole = useMemo(() => wholeRange(commits.map((commit) => commit.time)), [commits]);
  const maxLines = useMemo(
    () => commits.reduce((max, commit) => Math.max(max, commit.added + commit.deleted), 0),
    [commits],
  );
  const totals = useMemo(
    () =>
      commits.reduce(
        (sum, commit) => ({
          added: sum.added + commit.added,
          deleted: sum.deleted + commit.deleted,
        }),
        { added: 0, deleted: 0 },
      ),
    [commits],
  );

  // Opening an older version of the file selects its commit and moves the zoomed range to it.
  useEffect(() => {
    if (!shownSha) return;
    setSelected(shownSha);
    const time = bySha.get(shownSha)?.time;
    if (time === undefined) return;
    setRange((current) => {
      if (!current) return current;
      const clamped = clampRange(current, whole);
      const next = rangeShowing(clamped, whole, time);
      return next === clamped ? current : next;
    });
  }, [shownSha, bySha, whole]);

  const shown = range ? clampRange(range, whole) : whole;
  const length = shown[1] - shown[0];
  const labelWidth = Math.min(
    MAX_LABEL_WIDTH,
    Math.max(MIN_LABEL_WIDTH, Math.round(size.width / 5)),
  );
  const plotWidth = Math.max(80, size.width - labelWidth);
  const inner = plotWidth - 2 * EDGE;
  const rowHeight = Math.min(
    MAX_ROW_HEIGHT,
    Math.max(MIN_ROW_HEIGHT, Math.floor(size.height / Math.max(1, rows.length))),
  );
  const lanesHeight = rows.length * rowHeight;
  // The grid fills the space below the last row.
  const plotHeight = Math.max(lanesHeight, size.height);
  const maxDot = Math.min(MAX_DOT, rowHeight / 2 - 2);
  const xOf = (time: number) => EDGE + ((time - shown[0]) / length) * inner;
  const yOf = (commit: HistoryChartCommit) =>
    (rowOf.get(commit.author) ?? 0) * rowHeight + rowHeight / 2;

  // Commits inside the range, and those just outside whose dots still show at the edges.
  const margin = (EDGE / inner) * length;
  const visible = byTime.filter(
    (commit) => commit.time >= shown[0] - margin && commit.time <= shown[1] + margin,
  );
  // Bars are scaled to the commits shown, so zooming in on small commits makes them readable.
  const barMax = visible.reduce((max, commit) => Math.max(max, commit.added, commit.deleted), 0);
  const barWidth = Math.min(6, Math.max(2, (inner / Math.max(1, visible.length)) * 0.5));
  const ticks = size.width > 0 ? timeTicks(shown, Math.floor(inner / TICK_SPACING), locale) : [];
  // Big dots first, so small ones stay on top and can be pointed at.
  const dotOrder = [...visible].sort(
    (a, b) => b.added + b.deleted - (a.added + a.deleted) || a.time - b.time,
  );

  // The wheel handler is added once, so it reads the current values from here.
  const latest = useRef({ shown, whole, inner });
  latest.current = { shown, whole, inner };

  const showRange = (next: TimeRange, wholeNow: TimeRange) =>
    setRange(isWhole(next, wholeNow) ? undefined : next);

  // Scrolling over the chart zooms; scrolling sideways (or with Shift) moves along the time axis.
  // React's wheel listener can't prevent scrolling, so this one is added by hand.
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      const plot = (event.target as Element | null)?.closest('.hc-plot');
      if (!plot) return;
      event.preventDefault();
      const { shown, whole, inner } = latest.current;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const dx = event.deltaX * scale;
      const dy = event.deltaY * scale;
      const length = shown[1] - shown[0];
      let next: TimeRange;
      if (Math.abs(dx) > Math.abs(dy)) {
        next = panRange(shown, whole, (dx / inner) * length);
      } else {
        const offset = event.clientX - plot.getBoundingClientRect().left;
        const anchor = shown[0] + ((offset - EDGE) / inner) * length;
        next = zoomRange(shown, whole, anchor, Math.exp(dy * WHEEL_ZOOM));
      }
      setRange(isWhole(next, whole) ? undefined : next);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  const plotEvents = {
    onPointerDown: (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0) return;
      drag.current = { x: event.clientX, range: shown, moved: false };
    },
    onPointerMove: (event: React.PointerEvent<SVGSVGElement>) => {
      const current = drag.current;
      if (!current) return;
      const dx = event.clientX - current.x;
      if (!current.moved) {
        if (Math.abs(dx) < DRAG_THRESHOLD) return;
        // Capturing only once the press moves keeps clicks on the dots working.
        current.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        setHover(undefined);
      }
      const span = current.range[1] - current.range[0];
      showRange(panRange(current.range, whole, (-dx / inner) * span), whole);
    },
    onPointerUp: () => {
      drag.current = undefined;
      setDragging(false);
    },
    onPointerCancel: () => {
      drag.current = undefined;
      setDragging(false);
    },
    onDoubleClick: () => setRange(undefined),
  };

  const open = (sha: string) => {
    setSelected(sha);
    postMessage({ type: 'historyChartOpen', sha });
  };

  const select = (commit: HistoryChartCommit | undefined) => {
    if (!commit) return;
    setSelected(commit.sha);
    const next = rangeShowing(shown, whole, commit.time);
    if (next !== shown) showRange(next, whole);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const index = byTime.findIndex((commit) => commit.sha === selected);
    const last = byTime.length - 1;
    const middle = selected
      ? (bySha.get(selected)?.time ?? (shown[0] + shown[1]) / 2)
      : (shown[0] + shown[1]) / 2;
    if (event.key === 'ArrowLeft') select(byTime[index < 0 ? last : Math.max(0, index - 1)]);
    else if (event.key === 'ArrowRight')
      select(byTime[index < 0 ? last : Math.min(last, index + 1)]);
    else if (event.key === 'Home') select(byTime[0]);
    else if (event.key === 'End') select(byTime[last]);
    else if (event.key === 'Enter' && selected) open(selected);
    else if (event.key === 'Escape') setSelected(undefined);
    else if (event.key === '+' || event.key === '=')
      showRange(zoomRange(shown, whole, middle, 0.5), whole);
    else if (event.key === '-') showRange(zoomRange(shown, whole, middle, 2), whole);
    else if (event.key === '0') setRange(undefined);
    else return;
    event.preventDefault();
  };

  const hoverEvents = (sha: string) => ({
    onPointerEnter: (event: React.PointerEvent) => {
      if (!drag.current?.moved) setHover({ sha, x: event.clientX, y: event.clientY });
    },
    onPointerMove: (event: React.PointerEvent) => {
      if (!drag.current?.moved) setHover({ sha, x: event.clientX, y: event.clientY });
    },
    onPointerLeave: () => setHover(undefined),
    onClick: () => open(sha),
    onDoubleClick: (event: React.MouseEvent) => event.stopPropagation(),
  });

  const menuContext = (sha: string) =>
    JSON.stringify({ webviewSection: 'commit', root, sha, preventDefaultContextMenuItems: true });

  const dims = (commit: HistoryChartCommit) =>
    hoverAuthor !== undefined && commit.author !== hoverAuthor;

  const selectedCommit = selected ? bySha.get(selected) : undefined;
  const hoverCommit = hover ? bySha.get(hover.sha) : undefined;
  const markers = [
    ...(hoverCommit && hoverCommit.sha !== selected
      ? [{ commit: hoverCommit, kind: 'hover' }]
      : []),
    ...(selectedCommit ? [{ commit: selectedCommit, kind: 'selected' }] : []),
  ];
  const slash = path.lastIndexOf('/');
  const authorsText = rows.length === 1 ? '1 author' : `${rows.length} authors`;
  const commitsText = commits.length === 1 ? '1 commit' : `${commits.length} commits`;

  return (
    // A list box of commits: the arrow keys move the selection, which screen readers announce.
    <div
      className={`hc-app${dragging ? ' dragging' : ''}${range ? ' zoomed' : ''}`}
      ref={container}
      role="listbox"
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label={`History of ${path}: ${commitsText} by ${authorsText}`}
      aria-activedescendant={selectedCommit ? `hc-${selectedCommit.sha}` : undefined}
    >
      <div className="hc-header">
        <span className="hc-file" title={path}>
          {path.slice(slash + 1)}
          {slash > 0 && <span className="muted"> {path.slice(0, slash)}</span>}
        </span>
        <span className="muted">
          {commitsText} · {authorsText} ·{' '}
        </span>
        <span className="hc-added">+{totals.added}</span>
        <span className="hc-deleted">−{totals.deleted}</span>
        <span className="hc-selection" title={selectedCommit?.summary}>
          {selectedCommit && (
            <>
              <span className="hc-sha">{shortSha(selectedCommit.sha)}</span>{' '}
              {selectedCommit.summary || '(no message)'}
            </>
          )}
        </span>
        {range ? (
          <button type="button" className="hc-button" onClick={() => setRange(undefined)}>
            Show All
          </button>
        ) : (
          <span className="muted hc-hint">Scroll to zoom</span>
        )}
      </div>

      <div className="hc-lanes" ref={lanes}>
        {size.width > 0 && (
          <div className="hc-rows" style={{ height: plotHeight }}>
            <div className="hc-labels" style={{ width: labelWidth }}>
              {rows.map((row, index) => (
                <div
                  key={row.name}
                  className={`hc-label${hoverAuthor !== undefined && hoverAuthor !== row.name ? ' dim' : ''}`}
                  style={{ height: rowHeight }}
                  title={`${row.name} <${row.email}>\n${row.commits === 1 ? '1 commit' : `${row.commits} commits`} · +${row.added} −${row.deleted}`}
                  onPointerEnter={() => setHoverAuthor(row.name)}
                  onPointerLeave={() => setHoverAuthor(undefined)}
                >
                  <span className="hc-swatch" style={{ background: laneColor(index) }} />
                  <span className="hc-name">{row.name}</span>
                  <span className="hc-count">{row.commits}</span>
                </div>
              ))}
            </div>
            <svg
              className="hc-plot"
              width={plotWidth}
              height={plotHeight}
              role="presentation"
              {...plotEvents}
            >
              {ticks.map((tick) => (
                <line
                  key={tick.time}
                  className="hc-grid"
                  x1={xOf(tick.time)}
                  x2={xOf(tick.time)}
                  y1={0}
                  y2={plotHeight}
                />
              ))}
              {rows.map((row, index) => (
                <line
                  key={row.name}
                  className="hc-lane"
                  x1={0}
                  x2={plotWidth}
                  y1={index * rowHeight + rowHeight / 2}
                  y2={index * rowHeight + rowHeight / 2}
                />
              ))}
              {markers.map(({ commit, kind }) => (
                <line
                  key={kind}
                  className={`hc-marker ${kind}`}
                  x1={xOf(commit.time)}
                  x2={xOf(commit.time)}
                  y1={0}
                  y2={plotHeight}
                />
              ))}
              {dotOrder.map((commit) => {
                const radius = dotRadius(commit.added + commit.deleted, maxLines, MIN_DOT, maxDot);
                const row = rowOf.get(commit.author) ?? 0;
                return (
                  <circle
                    key={commit.sha}
                    id={`hc-${commit.sha}`}
                    role="option"
                    aria-selected={commit.sha === selected}
                    aria-label={`${commit.summary || '(no message)'}, ${commit.author}, ${commit.date}, ${commit.added} added, ${commit.deleted} deleted`}
                    className={`hc-dot${commit.binary ? ' binary' : ''}${dims(commit) ? ' dim' : ''}${commit.sha === shownSha ? ' shown' : ''}`}
                    cx={xOf(commit.time)}
                    cy={yOf(commit)}
                    r={radius}
                    style={{ '--dot-color': laneColor(row) } as React.CSSProperties}
                    data-vscode-context={menuContext(commit.sha)}
                    {...hoverEvents(commit.sha)}
                  />
                );
              })}
              {selectedCommit && (
                <circle
                  className="hc-ring"
                  cx={xOf(selectedCommit.time)}
                  cy={yOf(selectedCommit)}
                  r={
                    dotRadius(
                      selectedCommit.added + selectedCommit.deleted,
                      maxLines,
                      MIN_DOT,
                      maxDot,
                    ) + 3
                  }
                />
              )}
            </svg>
          </div>
        )}
      </div>

      {size.width > 0 && (
        <div className="hc-bars">
          <div className="hc-bars-label" style={{ width: labelWidth }}>
            <span className="hc-added">+ added</span>
            <span className="hc-deleted">− deleted</span>
          </div>
          <svg
            className="hc-plot"
            width={plotWidth}
            height={BARS_HEIGHT + AXIS_HEIGHT}
            role="img"
            aria-label="Lines added and deleted by each commit"
            {...plotEvents}
          >
            {ticks.map((tick) => (
              <g key={tick.time}>
                <line
                  className="hc-grid"
                  x1={xOf(tick.time)}
                  x2={xOf(tick.time)}
                  y1={0}
                  y2={BARS_HEIGHT + 4}
                />
                {xOf(tick.time) < plotWidth - 40 && (
                  <text className="hc-tick" x={xOf(tick.time) + 3} y={BARS_HEIGHT + 14}>
                    {tick.label}
                  </text>
                )}
              </g>
            ))}
            <line
              className="hc-baseline"
              x1={0}
              x2={plotWidth}
              y1={BARS_HEIGHT / 2}
              y2={BARS_HEIGHT / 2}
            />
            {markers.map(({ commit, kind }) => (
              <line
                key={kind}
                className={`hc-marker ${kind}`}
                x1={xOf(commit.time)}
                x2={xOf(commit.time)}
                y1={0}
                y2={BARS_HEIGHT}
              />
            ))}
            {visible.map((commit) => {
              const x = xOf(commit.time);
              const half = BARS_HEIGHT / 2 - 2;
              const up = barHeight(commit.added, barMax, half);
              const down = barHeight(commit.deleted, barMax, half);
              const hit = Math.max(barWidth, 8);
              return (
                <g
                  key={commit.sha}
                  className={`hc-bar${dims(commit) ? ' dim' : ''}`}
                  data-vscode-context={menuContext(commit.sha)}
                  {...hoverEvents(commit.sha)}
                >
                  <rect className="hc-hit" x={x - hit / 2} y={0} width={hit} height={BARS_HEIGHT} />
                  {up > 0 && (
                    <rect
                      className="hc-added-bar"
                      x={x - barWidth / 2}
                      y={BARS_HEIGHT / 2 - up}
                      width={barWidth}
                      height={up}
                    />
                  )}
                  {down > 0 && (
                    <rect
                      className="hc-deleted-bar"
                      x={x - barWidth / 2}
                      y={BARS_HEIGHT / 2}
                      width={barWidth}
                      height={down}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {hover && hoverCommit && (
        <Tooltip
          commit={hoverCommit}
          x={hover.x}
          y={hover.y}
          shown={hoverCommit.sha === shownSha}
        />
      )}
    </div>
  );
}

function Tooltip({
  commit,
  x,
  y,
  shown,
}: {
  commit: HistoryChartCommit;
  x: number;
  y: number;
  shown: boolean;
}) {
  // Opens away from the nearest edges of the view.
  const style: React.CSSProperties =
    x > window.innerWidth - 320 ? { right: window.innerWidth - x + 12 } : { left: x + 12 };
  if (y > window.innerHeight / 2) style.bottom = window.innerHeight - y + 12;
  else style.top = y + 12;
  const notes = [
    commit.status === 'A' && 'Added the file',
    commit.renamedFrom && `Renamed from ${commit.renamedFrom}`,
    shown && 'Shown in the editor',
  ].filter(Boolean);
  return (
    <div className="hc-tooltip" style={style}>
      <div className="hc-tooltip-summary">{commit.summary || '(no message)'}</div>
      <div className="muted">
        <span className="hc-sha">{shortSha(commit.sha)}</span> · {commit.author} · {commit.date}
      </div>
      <div>
        {commit.binary ? (
          <span className="muted">Binary file</span>
        ) : (
          <>
            <span className="hc-added">+{commit.added}</span>{' '}
            <span className="hc-deleted">−{commit.deleted}</span>
          </>
        )}
        {notes.length > 0 && <span className="muted"> · {notes.join(' · ')}</span>}
      </div>
    </div>
  );
}
