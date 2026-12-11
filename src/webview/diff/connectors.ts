// The strip between the two sides of a side by side diff (and between the merge tool's panes),
// with a shape for each changed block that joins its lines on the left to its lines on the right,
// as in PyCharm. Also scrolls the panes together when they aren't padded to line up: the panes
// then have different heights, so a position in one is found in the others through the lines
// that match (`mapLine`).
import type { EditorView } from '@codemirror/view';
import { PaneMover, type PaneSync, type SyncedPane } from '../shared/scroll-together';
import type { Side } from './layout';
import { type LineRange, mapLine } from './lines';

/** Height in the document of a position in lines (2.5 is the middle of the third line). */
export function heightAtLine(view: EditorView, line: number): number {
  const { doc } = view.state;
  if (line >= doc.lines) return view.lineBlockAt(doc.length).bottom;
  const block = view.lineBlockAt(doc.line(Math.max(0, Math.floor(line)) + 1).from);
  // A hidden block of unchanged code is one block for several lines.
  const first = doc.lineAt(block.from).number - 1;
  const end = doc.lineAt(block.to).number;
  return block.top + ((Math.max(line, first) - first) / (end - first)) * block.height;
}

/** The position in lines at a height in the document. */
export function lineAtHeight(view: EditorView, height: number): number {
  const { doc } = view.state;
  const block = view.lineBlockAtHeight(height);
  const first = doc.lineAt(block.from).number - 1;
  const end = doc.lineAt(block.to).number;
  const share = block.height > 0 ? (height - block.top) / block.height : 0;
  return first + Math.min(1, Math.max(0, share)) * (end - first);
}

/** An editor as a pane that scrolls with others. Its blank space is padding (see styles.css). */
export function editorPane(view: EditorView): SyncedPane {
  let blank = 0;
  return {
    scroller: view.scrollDOM,
    textHeight: () => view.contentHeight - blank,
    setBlank: (above, below, scrollTop) => {
      blank = above + below;
      const { style } = view.scrollDOM;
      style.setProperty('--blank-above', `${above}px`);
      style.setProperty('--blank-below', `${below}px`);
      view.scrollDOM.scrollTop = scrollTop;
      // Reading a line's place has CodeMirror measure its padding now and not in the next frame,
      // so heights read from here on count the new space.
      view.requestMeasure();
      view.lineBlockAtHeight(0);
    },
  };
}

/**
 * Keeps the two sides at matching places while either scrolls (see `syncPanesByLines`), through
 * `points`: where the sides line up (see `syncPoints`). When lines change height, such as when
 * long lines wrap at a new width, the side the user scrolled last stays where it is and the other
 * side moves; until the user scrolls, the new side stays.
 */
export function syncByLines(
  views: Record<Side, EditorView>,
  points: readonly [number, number][],
): PaneSync {
  return syncPanesByLines(
    [views.before, views.after],
    (pane, line) => (pane === 0 ? mapLine(points, 'before', line) : line),
    (pane, line) => (pane === 0 ? mapLine(points, 'after', line) : line),
    1,
  );
}

/**
 * Keeps panes at matching places while any of them scrolls. The place compared is at the same
 * share of each viewport as the scroll position is of the scroll range: the top at the top, the
 * bottom at the bottom, and the middle in between, so the panes reach their ends together.
 * Positions are matched through one of the panes: `toShared` turns a position in lines in pane
 * `pane` into a position in that one, and `fromShared` turns it back. With `leader`, the panes
 * are also matched when their lines change height without scrolling: the others move to match
 * the pane that scrolled last, at first pane `leader`. A pane's shift (see `PaneSync`) moves it
 * that far from the place that matches.
 */
export function syncPanesByLines(
  views: readonly EditorView[],
  toShared: (pane: number, line: number) => number,
  fromShared: (pane: number, line: number) => number,
  leader?: number,
): PaneSync {
  const mover = new PaneMover(views.map(editorPane));
  const { shifts } = mover;
  /** One check per pane after it's drawn (see `match`): a newer request replaces an older one. */
  const checks = views.map(() => ({}));
  let stopped = false;
  /** The height a pane has for text, less the space above the first line and below the last. */
  const room = (pane: number): number => {
    const view = views[pane] as EditorView;
    const padding = view.documentPadding.top + view.documentPadding.bottom;
    return view.scrollDOM.clientHeight - (padding - mover.blankHeight(pane));
  };
  /** The position of pane `to` that matches pane `from`'s. */
  const matchingPosition = (from: number, to: number): number => {
    // Where the source would be without its shift.
    const top = mover.position(from) - (shifts[from] as number);
    const range = mover.range(from);
    const share = range > 0 ? Math.min(1, Math.max(0, top / range)) : 0;
    // The space above the first line and below the last counts in the same share, so the top of
    // one pane matches the top of the other, and the bottom the bottom. Otherwise a pane stops a
    // few pixels short of its end, and the wheel moves the panes back and forth there.
    const place = top + room(from) * share;
    const shared = toShared(from, lineAtHeight(views[from] as EditorView, place));
    return (
      heightAtLine(views[to] as EditorView, fromShared(to, shared)) -
      room(to) * share +
      (shifts[to] as number)
    );
  };
  /** Moves the other panes to match pane `from`. */
  const match = (from: number) => {
    for (const [to, target] of views.entries()) {
      if (to === from || !mover.moveTo(to, matchingPosition(from, to))) continue;
      // The lines that came into view have the heights CodeMirror estimated, and wrapped lines
      // are seldom as tall as estimated. Once it has drawn and measured them, match again.
      target.requestMeasure({
        key: checks[to],
        read: () => matchingPosition(from, to),
        write: (position) => {
          if (!stopped) mover.moveTo(to, position);
        },
      });
    }
  };
  /** The pane the user scrolled last, which the others follow when heights change. */
  let last = leader;
  const follow = (from: number) => () => {
    if (mover.movedHere(from)) return;
    last = from;
    match(from);
  };
  // A pane's content changes size when its lines change height.
  const resized =
    leader === undefined
      ? undefined
      : new ResizeObserver(() => {
          if (last !== undefined) match(last);
        });
  for (const view of views) resized?.observe(view.contentDOM);
  const listeners = views.map((_view, index) => follow(index));
  views.forEach((view, index) => {
    view.scrollDOM.addEventListener('scroll', listeners[index] as () => void);
  });
  return {
    shifts,
    drag: (pane, shift) => mover.drag(pane, shift),
    realign: (from) => {
      mover.clearShifts();
      last = from;
      match(from);
    },
    stop: () => {
      stopped = true;
      resized?.disconnect();
      views.forEach((view, index) => {
        view.scrollDOM.removeEventListener('scroll', listeners[index] as () => void);
      });
    },
  };
}

/**
 * A pane with no vertical scrollbar, next to a pane whose scrollbar serves both, so line number
 * columns can sit next to each other: turning the wheel over `from` scrolls `to`, which `from`
 * follows. When `to` can't scroll that way (it fits, such as the empty new side of a deleted
 * file), the wheel scrolls `from` itself. Sideways scrolling scrolls `from` itself, and
 * `syncSideways` moves the others with it. With `passAtEnds` (a diff in a box on a scrolling
 * page), turning the wheel when neither can scroll that way scrolls the page. Returns a function
 * that stops it.
 */
export function forwardWheel(
  from: HTMLElement,
  to: HTMLElement,
  { passAtEnds = false }: { passAtEnds?: boolean } = {},
): () => void {
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const target = [to, from].find((element) => canScroll(element, event.deltaY));
    if (!target && passAtEnds) return;
    event.preventDefault();
    if (!target) return;
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 20
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? target.clientHeight
          : 1;
    target.scrollTop += event.deltaY * unit;
  };
  from.addEventListener('wheel', onWheel, { passive: false });
  return () => from.removeEventListener('wheel', onWheel);
}

/** True when `element` can scroll up (`deltaY` < 0) or down. */
function canScroll(element: HTMLElement, deltaY: number): boolean {
  // Scroll positions can be fractions of a pixel.
  if (deltaY < 0) return element.scrollTop >= 1;
  return deltaY > 0 && element.scrollTop + element.clientHeight < element.scrollHeight - 1;
}

const SVG = 'http://www.w3.org/2000/svg';

/** Half the width of a shape's edge, which styles.css makes 1px. */
const HALF_EDGE = 0.5;

/** Where a block meets the strip on one side, in the strip's coordinates. */
interface Place {
  /** Where the block's line colors start and end. */
  top: number;
  bottom: number;
  /**
   * Where the shape's edges meet this side: just inside the block, so they cover the same pixels
   * as its first and last rows, or on the thin line drawn where the block has no lines.
   */
  edgeTop: number;
  edgeBottom: number;
}

/** A curve across the strip from height `from` on one side to `to` on the other side. */
function across(width: number, from: number, to: number, leftToRight: boolean): string {
  const middle = width / 2;
  return leftToRight
    ? `C${middle} ${from} ${middle} ${to} ${width} ${to}`
    : `C${middle} ${from} ${middle} ${to} 0 ${to}`;
}

/**
 * A block for the shapes: its lines on each side (an empty range on a side where it has none),
 * and its kind, which is also the shapes' class (such as "changed", see `DiffBlock`).
 */
export interface ConnectorBlock {
  kind: string;
  before: LineRange;
  after: LineRange;
}

/**
 * Draws the shapes in `strip`, again whenever `schedule` is called (on scrolling, and when the
 * editors' heights change) or the blocks change (`update`). Only the shapes in view are drawn.
 */
export class ConnectorStrip {
  readonly svg = document.createElementNS(SVG, 'svg');
  private frame = 0;
  private readonly observer = new ResizeObserver(() => this.schedule());

  constructor(
    readonly strip: HTMLElement,
    readonly views: Record<Side, EditorView>,
    private blocks: readonly ConnectorBlock[],
    /** True when blank lines pad the sides, so each block is a straight band. */
    private aligned: boolean,
  ) {
    this.svg.setAttribute('class', 'diff-connectors');
    this.svg.setAttribute('aria-hidden', 'true');
    strip.replaceChildren(this.svg);
    this.observer.observe(strip);
    this.schedule();
  }

  /** Draws other blocks, such as after the merge tool's result changed. */
  update(blocks: readonly ConnectorBlock[], aligned: boolean): void {
    this.blocks = blocks;
    this.aligned = aligned;
    this.schedule();
  }

  schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const box = this.strip.getBoundingClientRect();
    const width = box.width;
    const ratio = window.devicePixelRatio || 1;
    // The browser draws the editor's lines on whole screen pixels, and lines can be 19.5px
    // high: the shapes snap to the same pixels, so their edges meet the lines.
    const y = (side: Side, line: number) => {
      const view = this.views[side];
      return Math.round((view.documentTop + heightAtLine(view, line)) * ratio) / ratio - box.top;
    };
    const place = (side: Side, range: LineRange): Place => {
      const top = y(side, range.start);
      if (range.start < range.end) {
        const bottom = y(side, range.end);
        return { top, bottom, edgeTop: top + HALF_EDGE, edgeBottom: bottom - HALF_EDGE };
      }
      // The thin line is the top pixel row of the line below, or the bottom row of the last line.
      const end = range.start >= this.views[side].state.doc.lines;
      const line = end ? top - HALF_EDGE : top + HALF_EDGE;
      return { top: line, bottom: line, edgeTop: line, edgeBottom: line };
    };
    const shapes: Element[] = [];
    for (const block of this.blocks) {
      const left = place('before', block.before);
      const right = place('after', block.after);
      if (this.aligned) {
        // Both sides of a block start on the same row, and the shorter one ends in blank lines:
        // the band covers both.
        const top = Math.min(left.top, right.top);
        const bottom = Math.max(left.bottom, right.bottom);
        left.top = right.top = top;
        left.bottom = right.bottom = bottom;
      }
      if (Math.max(left.bottom, right.bottom) < 0 || Math.min(left.top, right.top) > box.height) {
        continue;
      }
      const fill = document.createElementNS(SVG, 'path');
      fill.setAttribute(
        'd',
        `M0 ${left.top} ${across(width, left.top, right.top, true)} L${width} ${right.bottom} ` +
          `${across(width, right.bottom, left.bottom, false)} Z`,
      );
      fill.setAttribute('class', `diff-connector ${block.kind}`);
      shapes.push(fill);
      // A block at the same height on both sides is a plain band, like the lines next to it.
      if (Math.abs(left.top - right.top) < 0.5 && Math.abs(left.bottom - right.bottom) < 0.5) {
        continue;
      }
      const edges = document.createElementNS(SVG, 'path');
      edges.setAttribute(
        'd',
        `M0 ${left.edgeTop} ${across(width, left.edgeTop, right.edgeTop, true)} ` +
          `M${width} ${right.edgeBottom} ${across(width, right.edgeBottom, left.edgeBottom, false)}`,
      );
      edges.setAttribute('class', `diff-connector-edge ${block.kind}`);
      shapes.push(edges);
    }
    this.svg.replaceChildren(...shapes);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.svg.remove();
  }
}
