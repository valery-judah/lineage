// Limits for the sizes set by dragging the lines between columns (see PaneSizes), used by the
// webviews while dragging and by the extension when it reads the saved sizes.
import type { PaneSizes } from './messages';

/** The file list is never narrower than this. */
const FILE_LIST_MIN = 120;
/** Room a side panel leaves next to it: for the diffs next to the file list, or the graph's commits. */
const MAIN_MIN = 240;
/**
 * Each side of a side by side diff keeps at least this share of the width, and the files and the
 * message of the commit graph's details this share of the height.
 */
const SIDE_MIN = 0.15;
/** The commit graph's side panels are never narrower than these (as in styles.css). */
const GRAPH_PANEL_MIN = { graphBranchesWidth: 100, graphDetailsWidth: 160 };

/** The commit graph's columns that can be dragged are never set narrower than these. */
const GRAPH_COLUMN_MIN = {
  graphLanesWidth: 18,
  graphAuthorWidth: 40,
  graphDateWidth: 40,
  graphHashWidth: 40,
};
/** The commit message's column, which takes the room the other columns leave, keeps this width. */
export const GRAPH_MESSAGE_MIN = 160;

export type GraphPanel = keyof typeof GRAPH_PANEL_MIN;
export type GraphColumn = keyof typeof GRAPH_COLUMN_MIN;

/** The file list's width for a pointer `x` pixels from the page's left edge. */
export function fileListWidth(x: number, pageWidth: number): number {
  return Math.round(Math.max(FILE_LIST_MIN, Math.min(x, pageWidth - MAIN_MIN)));
}

/**
 * The width of one of the commit graph's side panels for a drag to `width` pixels. `room` is the
 * graph's width less the other side panel's, and the commits keep 240px of it.
 */
export function graphPanelWidth(panel: GraphPanel, width: number, room: number): number {
  return Math.round(Math.max(GRAPH_PANEL_MIN[panel], Math.min(width, room - MAIN_MIN)));
}

/**
 * The sizes to change when one of the commit graph's columns is dragged to `width` pixels. `shown`
 * has the widths on screen. The message gives or takes the room, down to its smallest width.
 *
 * In a narrow view, the message has its smallest width and the other columns are cut. A column
 * made narrower then gives its room to the message: the others keep the widths on screen.
 * Otherwise they would take the room, and the dragged line would move away from the pointer.
 */
export function graphColumnSizes(
  column: GraphColumn,
  width: number,
  shown: { message: number } & { [key in GraphColumn]?: number },
): PaneSizes {
  const now = shown[column] ?? 0;
  const sizes: PaneSizes = {};
  if (shown.message <= GRAPH_MESSAGE_MIN + 1) {
    if (width >= now) return {};
    for (const other of ['graphAuthorWidth', 'graphDateWidth', 'graphHashWidth'] as const) {
      const value = shown[other];
      if (value !== undefined) sizes[other] = columnWidth(other, value);
    }
  }
  sizes[column] = columnWidth(column, Math.min(width, now + shown.message - GRAPH_MESSAGE_MIN));
  return sizes;
}

function columnWidth(column: GraphColumn, width: number): number {
  return Math.round(Math.max(GRAPH_COLUMN_MIN[column], width));
}

/** The left side's share of a side by side diff for a pointer `x` pixels from its left edge. */
export function diffSplit(x: number, width: number): number {
  return shareOf(x, width);
}

/** The changed files' share of the graph's details for a pointer `y` pixels from their top. */
export function graphDetailsSplit(y: number, height: number): number {
  return shareOf(y, height);
}

function shareOf(position: number, size: number): number {
  if (size <= 0) return 0.5;
  const share = Math.max(SIDE_MIN, Math.min(1 - SIDE_MIN, position / size));
  return Math.round(share * 1000) / 1000;
}

/** The saved sizes that are numbers within the limits; others are left out (the default). */
export function validPaneSizes(value: unknown): PaneSizes {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const sizes: PaneSizes = {};
  const width = saved.fileListWidth;
  if (typeof width === 'number' && width >= FILE_LIST_MIN && width <= 5000) {
    sizes.fileListWidth = Math.round(width);
  }
  for (const key of ['diffSplit', 'graphDetailsSplit'] as const) {
    const split = saved[key];
    if (typeof split === 'number' && split >= SIDE_MIN && split <= 1 - SIDE_MIN) {
      sizes[key] = split;
    }
  }
  const smallest = { ...GRAPH_PANEL_MIN, ...GRAPH_COLUMN_MIN };
  for (const key of Object.keys(smallest) as (GraphPanel | GraphColumn)[]) {
    const value = saved[key];
    if (typeof value === 'number' && value >= smallest[key] && value <= 5000) {
      sizes[key] = Math.round(value);
    }
  }
  return sizes;
}

/** The CSS variables that apply the sizes. Undefined removes one, so the default applies. */
export function paneSizeStyles(sizes: PaneSizes): Record<string, string | undefined> {
  return {
    '--file-list-width': pixels(sizes.fileListWidth),
    '--diff-split': percent(sizes.diffSplit),
    '--graph-branches-width': pixels(sizes.graphBranchesWidth),
    '--graph-details-width': pixels(sizes.graphDetailsWidth),
    '--graph-details-split': percent(sizes.graphDetailsSplit),
    '--graph-lanes-width': pixels(sizes.graphLanesWidth),
    '--graph-author-width': pixels(sizes.graphAuthorWidth),
    '--graph-date-width': pixels(sizes.graphDateWidth),
    '--graph-hash-width': pixels(sizes.graphHashWidth),
  };
}

function percent(share: number | undefined): string | undefined {
  return share === undefined ? undefined : `${share * 100}%`;
}

function pixels(size: number | undefined): string | undefined {
  return size === undefined ? undefined : `${size}px`;
}
