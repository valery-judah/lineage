/** What `syncSideways` needs of a pane, such as an editor's scroll element. */
export interface SidewaysScroller extends EventTarget {
  scrollLeft: number;
}

/**
 * Keeps the horizontal scroll position of the panes equal, as in PyCharm. A pane whose lines are
 * shorter stops at its end while the others scroll on. Returns a function that stops it.
 */
export function syncSideways(scrollers: readonly SidewaysScroller[]): () => void {
  // Each pane's position when last seen. A scroll event that leaves a pane there moved it up or
  // down, or followed a change made here, so it's ignored.
  const seen = new Map(scrollers.map((scroller) => [scroller, scroller.scrollLeft]));
  const listeners = scrollers.map((from) => {
    const listener = () => {
      if (from.scrollLeft === seen.get(from)) return;
      seen.set(from, from.scrollLeft);
      for (const to of scrollers) {
        if (to === from) continue;
        if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
        seen.set(to, to.scrollLeft);
      }
    };
    from.addEventListener('scroll', listener);
    return listener;
  });
  return () => {
    scrollers.forEach((scroller, index) => {
      const listener = listeners[index];
      if (listener) scroller.removeEventListener('scroll', listener);
    });
  };
}
