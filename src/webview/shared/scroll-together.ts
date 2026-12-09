// Scrolling panes up and down together. `syncPanesByLines` (in diff/connectors.ts) matches panes
// that aren't padded to line up through the lines that match; `syncScrollTops` here keeps padded
// panes at the same scroll position.

/**
 * Panes that scroll together. `shifts` has one number per pane: how far the user dragged that pane
 * on its own (see `dragPanes`), in pixels. The panes keep these shifts while they scroll together.
 */
export interface PaneSync {
  readonly shifts: number[];
  /** Sets the shifts to 0 and moves the other panes to match pane `from`. */
  realign(from: number): void;
  stop(): void;
}

/** What `syncScrollTops` needs of a pane's scroll element. */
export interface VerticalScroller extends EventTarget {
  scrollTop: number;
}

/**
 * Keeps the vertical scroll positions of panes that are padded to line up equal, apart from their
 * shifts (see `PaneSync`). A pane can stop short of the others when it can't scroll as far, such
 * as when it has a sideways scrollbar and the others don't. The scroll event that follows each
 * move made here is ignored, so such a pane doesn't move the others back.
 */
export function syncScrollTops(scrollers: readonly VerticalScroller[]): PaneSync {
  const shifts = scrollers.map(() => 0);
  /** Where this code scrolled each pane last, so the scroll event that follows is ignored. */
  const setTo = scrollers.map(() => Number.NaN);
  const match = (from: number) => {
    const source = scrollers[from] as VerticalScroller;
    for (const [to, target] of scrollers.entries()) {
      if (to === from) continue;
      const top = source.scrollTop - (shifts[from] as number) + (shifts[to] as number);
      const before = target.scrollTop;
      if (Math.abs(before - top) < 1) continue;
      target.scrollTop = top;
      if (target.scrollTop !== before) setTo[to] = target.scrollTop;
    }
  };
  const listeners = scrollers.map((scroller, from) => () => {
    if (Math.abs(scroller.scrollTop - (setTo[from] as number)) < 1) {
      setTo[from] = Number.NaN;
      return;
    }
    match(from);
  });
  scrollers.forEach((scroller, index) => {
    scroller.addEventListener('scroll', listeners[index] as () => void);
  });
  return {
    shifts,
    realign: (from) => {
      shifts.fill(0);
      match(from);
    },
    stop: () => {
      scrollers.forEach((scroller, index) => {
        scroller.removeEventListener('scroll', listeners[index] as () => void);
      });
    },
  };
}
