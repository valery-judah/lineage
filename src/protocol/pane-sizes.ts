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

export type GraphPanel = keyof typeof GRAPH_PANEL_MIN;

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
  for (const panel of Object.keys(GRAPH_PANEL_MIN) as GraphPanel[]) {
    const value = saved[panel];
    if (typeof value === 'number' && value >= GRAPH_PANEL_MIN[panel] && value <= 5000) {
      sizes[panel] = Math.round(value);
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
  };
}

function percent(share: number | undefined): string | undefined {
  return share === undefined ? undefined : `${share * 100}%`;
}

function pixels(size: number | undefined): string | undefined {
  return size === undefined ? undefined : `${size}px`;
}
