// Limits for the sizes set by dragging the lines between columns (see PaneSizes), used by the
// webview while dragging and by the extension when it reads the saved sizes.
import type { PaneSizes } from './messages';

/** The file list is never narrower than this. */
const FILE_LIST_MIN = 120;
/** Room the file list leaves for the diffs next to it. */
const MAIN_MIN = 240;
/** Each side of a side by side diff keeps at least this share of the width. */
const SIDE_MIN = 0.15;

/** The file list's width for a pointer `x` pixels from the page's left edge. */
export function fileListWidth(x: number, pageWidth: number): number {
  return Math.round(Math.max(FILE_LIST_MIN, Math.min(x, pageWidth - MAIN_MIN)));
}

/** The left side's share of a side by side diff for a pointer `x` pixels from its left edge. */
export function diffSplit(x: number, width: number): number {
  if (width <= 0) return 0.5;
  const share = Math.max(SIDE_MIN, Math.min(1 - SIDE_MIN, x / width));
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
  const split = saved.diffSplit;
  if (typeof split === 'number' && split >= SIDE_MIN && split <= 1 - SIDE_MIN) {
    sizes.diffSplit = split;
  }
  return sizes;
}

/** The CSS variables that apply the sizes. Undefined removes one, so the default applies. */
export function paneSizeStyles(sizes: PaneSizes): Record<string, string | undefined> {
  return {
    '--file-list-width': sizes.fileListWidth === undefined ? undefined : `${sizes.fileListWidth}px`,
    '--diff-split': sizes.diffSplit === undefined ? undefined : `${sizes.diffSplit * 100}%`,
  };
}
