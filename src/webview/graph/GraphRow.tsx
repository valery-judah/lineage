import type { GraphCommit, GraphRef, GraphViewSettings } from '../../protocol/messages';
import type { GraphRow as LaneRow } from './lanes';

export const ROW_HEIGHT = 22;
export const LANE_WIDTH = 14;
const DOT_RADIUS = 3.5;

/** Line colors, in the order lanes get them. */
const LANE_COLORS = [
  'var(--vscode-charts-blue, #3794ff)',
  'var(--vscode-charts-green, #89d185)',
  'var(--vscode-charts-yellow, #cca700)',
  'var(--vscode-charts-purple, #b180d7)',
  'var(--vscode-charts-orange, #d18616)',
  'var(--vscode-terminal-ansiCyan, #29b8db)',
  'var(--vscode-charts-red, #f14c4c)',
  'var(--vscode-terminal-ansiMagenta, #bc3fbc)',
];

export function laneColor(index: number): string {
  return LANE_COLORS[index % LANE_COLORS.length] as string;
}

const laneX = (lane: number) => lane * LANE_WIDTH + LANE_WIDTH / 2;

/** The lines and the dot of one row. Without `row` (a filtered list), just a dot. */
function Lanes({
  row,
  width,
  head,
  merge,
}: {
  row: LaneRow | undefined;
  width: number;
  head: boolean;
  merge: boolean;
}) {
  const middle = ROW_HEIGHT / 2;
  const lane = row?.lane ?? 0;
  const color = laneColor(row?.color ?? 0);
  return (
    <svg className="graph-lanes" width={width} height={ROW_HEIGHT} aria-hidden="true">
      {row?.top.map((segment) => (
        <line
          key={`t${segment.from}-${segment.to}`}
          x1={laneX(segment.from)}
          y1={0}
          x2={laneX(segment.to)}
          y2={middle}
          style={{ stroke: laneColor(segment.color) }}
        />
      ))}
      {row?.bottom.map((segment) => (
        <line
          key={`b${segment.from}-${segment.to}`}
          x1={laneX(segment.from)}
          y1={middle}
          x2={laneX(segment.to)}
          y2={ROW_HEIGHT}
          style={{ stroke: laneColor(segment.color) }}
        />
      ))}
      {head ? (
        <circle
          className="graph-head"
          cx={laneX(lane)}
          cy={middle}
          r={DOT_RADIUS + 1}
          style={{ stroke: color }}
        />
      ) : (
        <circle
          cx={laneX(lane)}
          cy={middle}
          r={merge ? DOT_RADIUS - 1 : DOT_RADIUS}
          style={{ fill: color }}
        />
      )}
    </svg>
  );
}

/** VS Code's icon for a branch, a remote branch, or a tag. */
const REF_ICONS: Record<GraphRef['kind'], string> = {
  branch: 'git-branch',
  remote: 'cloud',
  tag: 'tag',
};

export function RefIcon({ kind }: { kind: GraphRef['kind'] }) {
  return <span className={`ref-icon codicon codicon-${REF_ICONS[kind]}`} aria-hidden="true" />;
}

/** The branch and tag labels of a commit. */
export function RefLabels({
  refs,
  root,
  color,
  tagNames,
}: {
  refs: readonly GraphRef[];
  root: string;
  color: string;
  tagNames: boolean;
}) {
  return (
    <span className="graph-refs">
      {refs.map((ref) => {
        const showName = ref.kind !== 'tag' || tagNames;
        return (
          <span
            key={`${ref.kind}:${ref.name}`}
            className={`graph-ref ${ref.kind}${ref.current ? ' current' : ''}`}
            style={{ '--ref-color': color } as React.CSSProperties}
            title={`${ref.kind === 'tag' ? 'Tag' : ref.kind === 'remote' ? 'Remote branch' : ref.current ? 'Current branch' : 'Branch'} ${ref.name}`}
            data-vscode-context={JSON.stringify({
              webviewSection: 'ref',
              root,
              ref: ref.name,
              refKind: ref.kind,
              current: Boolean(ref.current),
              preventDefaultContextMenuItems: true,
            })}
          >
            <RefIcon kind={ref.kind} />
            {showName && <span className="graph-ref-name">{ref.name}</span>}
          </span>
        );
      })}
    </span>
  );
}

export interface RowProps {
  commit: GraphCommit;
  index: number;
  row: LaneRow | undefined;
  graphWidth: number;
  refs: readonly GraphRef[];
  root: string;
  selected: boolean;
  head: boolean;
  inHead: boolean;
  mine: boolean;
  settings: GraphViewSettings;
  onSelect(sha: string): void;
  onOpen(sha: string): void;
}

export function CommitRow({
  commit,
  index,
  row,
  graphWidth,
  refs,
  root,
  selected,
  head,
  inHead,
  mine,
  settings,
  onSelect,
  onOpen,
}: RowProps) {
  const merge = commit.parents.length > 1;
  const classes = [
    'graph-row',
    selected && 'selected',
    settings.highlightCurrentBranch && inHead && 'in-head',
    settings.dimMergeCommits && merge && 'merge',
    settings.highlightMyCommits && mine && 'mine',
  ].filter(Boolean);
  const labels = refs.length > 0 && (
    <RefLabels
      refs={refs}
      root={root}
      color={laneColor(row?.color ?? 0)}
      tagNames={settings.showTagNames}
    />
  );
  return (
    <div
      className={classes.join(' ')}
      style={{ top: index * ROW_HEIGHT }}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={() => onSelect(commit.sha)}
      onDoubleClick={() => onOpen(commit.sha)}
      onKeyDown={() => {}}
      data-vscode-context={JSON.stringify({
        webviewSection: 'commit',
        root,
        sha: commit.sha,
        preventDefaultContextMenuItems: true,
      })}
    >
      <Lanes row={row} width={graphWidth} head={head} merge={merge} />
      <div className="graph-subject" title={commit.summary}>
        {settings.referencesOnLeft && labels}
        <span className="graph-summary">{commit.summary || '(no message)'}</span>
        {!settings.referencesOnLeft && labels}
      </div>
      {settings.showAuthorColumn && (
        <div
          className="graph-author"
          title={
            commit.committer
              ? `${commit.author} <${commit.authorEmail}>, committed by ${commit.committer}`
              : `${commit.author} <${commit.authorEmail}>`
          }
        >
          {commit.author}
          {commit.committer ? '*' : ''}
        </div>
      )}
      {settings.showDateColumn && <div className="graph-date">{commit.date}</div>}
      {settings.showHashColumn && <div className="graph-hash">{commit.sha.slice(0, 8)}</div>}
    </div>
  );
}
