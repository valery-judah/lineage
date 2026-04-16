// Scrolling panes up and down together. `syncPanesByLines` (in diff/connectors.ts) matches panes
// that aren't padded to line up through the lines that match; `syncScrollTops` here keeps padded
// panes at the same scroll position. Both move the panes through `PaneMover`, which also lets the
// user drag one pane on its own.

/**
 * Panes that scroll together. `shifts` has one number per pane: how far the user dragged that pane
 * on its own (see `dragPanes`), in pixels. The panes keep these shifts while they scroll together.
 */
export interface PaneSync {
  readonly shifts: readonly number[];
  /**
   * Moves pane `pane` on its own until its shift is `shift`, as far as it goes; the other panes
   * stay where they are.
   */
  drag(pane: number, shift: number): void;
  /** Sets the shifts to 0 and moves the other panes to match pane `from`. */
  realign(from: number): void;
  /**
   * Moves the other panes to match pane `from` now, for a pane scrolled by code that wants the
   * others in place in the same frame, before its scroll event comes.
   */
  follow(from: number): void;
  stop(): void;
}

/** What scrolling panes together needs of a pane's scroll element. */
export interface VerticalScroller extends EventTarget {
  scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/** A pane that scrolls with others (see `editorPane`). */
export interface SyncedPane {
  readonly scroller: VerticalScroller;
  /** Height of the text and its padding, without the blank space. */
  textHeight(): number;
  /** Sets the height of the blank space above and below the text, and scrolls to `scrollTop`. */
  setBlank(above: number, below: number, scrollTop: number): void;
}

/** How much of its text a dragged pane keeps in view, in pixels: about two lines. */
const KEPT_IN_VIEW = 40;

/**
 * Moves panes that scroll together. A pane's position is how far its text is scrolled up. A short
 * file, or one with its unchanged code hidden, scrolls only a few pixels or not at all, so a pane
 * that's dragged gets blank space past its ends: below 0, the blank space above the text shows.
 */
export class PaneMover {
  readonly shifts: number[];
  private readonly blanks: { above: number; below: number }[];
  /** Where this code scrolled each pane last, so the scroll event that follows is ignored. */
  private readonly setTo: number[];

  constructor(private readonly panes: readonly SyncedPane[]) {
    this.shifts = panes.map(() => 0);
    this.blanks = panes.map(() => ({ above: 0, below: 0 }));
    this.setTo = panes.map(() => Number.NaN);
  }

  position(pane: number): number {
    return this.scroller(pane).scrollTop - this.blank(pane).above;
  }

  /** How far the pane scrolls without its blank space. */
  range(pane: number): number {
    const { scrollHeight, clientHeight } = this.scroller(pane);
    return Math.max(0, scrollHeight - clientHeight - this.blankHeight(pane));
  }

  /** Height of the pane's blank space, above and below its text. */
  blankHeight(pane: number): number {
    const { above, below } = this.blank(pane);
    return above + below;
  }

  /** Scrolls a pane to a position; false when it's there already. */
  moveTo(pane: number, position: number): boolean {
    const scroller = this.scroller(pane);
    const top = position + this.blank(pane).above;
    if (Math.abs(scroller.scrollTop - top) < 1) return false;
    this.ignoringScroll(pane, () => {
      scroller.scrollTop = top;
    });
    return true;
  }

  /** True for the scroll event that follows a move made here, not by the user. */
  movedHere(pane: number): boolean {
    // `setTo` is NaN when no such event is due, which is never less than 1.
    const here = Math.abs(this.scroller(pane).scrollTop - (this.setTo[pane] as number)) < 1;
    if (here) this.setTo[pane] = Number.NaN;
    return here;
  }

  /** See `PaneSync.drag`. */
  drag(pane: number, wanted: number): void {
    const height = this.scroller(pane).clientHeight;
    const text = (this.panes[pane] as SyncedPane).textHeight();
    const kept = Math.min(KEPT_IN_VIEW, height, text);
    const before = this.shifts[pane] as number;
    const from = this.position(pane);
    const position = Math.min(text - kept, Math.max(kept - height, from + wanted - before));
    const shift = before + position - from;
    // Room for where the pane is now, and for the shift to stay the same from the top of the
    // file to its bottom while the panes scroll together.
    const above = Math.ceil(Math.max(0, -position, -shift));
    const range = Math.max(0, text - height);
    const lowest = Math.max(position, shift > 0 ? range + shift : 0);
    const below = lowest > range ? Math.ceil(lowest + height - text) : 0;
    this.shifts[pane] = shift;
    this.setBlank(pane, above, below, position);
    // The browser rounds scroll positions to its own pixels.
    this.shifts[pane] = shift + this.position(pane) - position;
  }

  /** Sets the shifts to 0 and takes the blank space away. */
  clearShifts(): void {
    for (const pane of this.panes.keys()) {
      this.shifts[pane] = 0;
      if (this.blankHeight(pane) > 0) this.setBlank(pane, 0, 0, this.position(pane));
    }
  }

  private setBlank(pane: number, above: number, below: number, position: number): void {
    this.blanks[pane] = { above, below };
    this.ignoringScroll(pane, () => {
      (this.panes[pane] as SyncedPane).setBlank(above, below, position + above);
    });
  }

  /** Runs `move`, and has `movedHere` know the scroll event it causes, if any. */
  private ignoringScroll(pane: number, move: () => void): void {
    const scroller = this.scroller(pane);
    const before = scroller.scrollTop;
    move();
    if (scroller.scrollTop !== before) this.setTo[pane] = scroller.scrollTop;
  }

  private scroller(pane: number): VerticalScroller {
    return (this.panes[pane] as SyncedPane).scroller;
  }

  private blank(pane: number): { above: number; below: number } {
    return this.blanks[pane] as { above: number; below: number };
  }
}

/**
 * Keeps the vertical scroll positions of panes that are padded to line up equal, apart from their
 * shifts (see `PaneSync`). A pane can stop short of the others when it can't scroll as far, such
 * as when it has a sideways scrollbar and the others don't. The scroll event that follows each
 * move made here is ignored, so such a pane doesn't move the others back.
 */
export function syncScrollTops(panes: readonly SyncedPane[]): PaneSync {
  const mover = new PaneMover(panes);
  const { shifts } = mover;
  const match = (from: number) => {
    const position = mover.position(from) - (shifts[from] as number);
    for (const to of panes.keys()) {
      if (to !== from) mover.moveTo(to, position + (shifts[to] as number));
    }
  };
  const listeners = panes.map((_pane, from) => () => {
    if (!mover.movedHere(from)) match(from);
  });
  panes.forEach(({ scroller }, index) => {
    scroller.addEventListener('scroll', listeners[index] as () => void);
  });
  return {
    shifts,
    drag: (pane, shift) => mover.drag(pane, shift),
    realign: (from) => {
      mover.clearShifts();
      match(from);
    },
    follow: match,
    stop: () => {
      panes.forEach(({ scroller }, index) => {
        scroller.removeEventListener('scroll', listeners[index] as () => void);
      });
    },
  };
}
