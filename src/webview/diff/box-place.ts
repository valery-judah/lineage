// Which scroll position of a page goes with which of a box's leading side, for a diff's box that
// the page's scrollbar scrolls (see page-box.ts).

/** Where a box's track is on its page, and how far the box's leading side scrolls. */
export interface BoxPlace {
  /** The page's scroll position where the box starts to stick: its track's top, less the header. */
  start: number;
  /** How far the leading side scrolls. */
  range: number;
}

/** The leading side's scroll position that goes with the page's: the box shows its top until the
 * page reaches the track, and its bottom once the page has passed it. */
export function leadFor(page: number, { start, range }: BoxPlace): number {
  return Math.min(range, Math.max(0, page - start));
}

/**
 * The page's scroll position that goes with the leading side's, nearest to `page`. Inside the
 * range, each position of the side has one of the page. At the side's top, any position before
 * the track goes with it; at its bottom, any position after.
 */
export function pageFor(lead: number, page: number, { start, range }: BoxPlace): number {
  // Scroll positions can be fractions of a pixel.
  const low = lead > 0.5 ? start + lead : Number.NEGATIVE_INFINITY;
  const high = lead < range - 0.5 ? start + lead : Number.POSITIVE_INFINITY;
  return Math.min(high, Math.max(low, page));
}
