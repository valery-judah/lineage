// Moving between changes (F7 / Shift+F7) inside one scrolling diff.
import { EditorView } from '@codemirror/view';

/** A place navigation can go to: a position in one of the diff's editors. */
export interface Target {
  view: EditorView;
  position: number;
}

interface Stop extends Target {
  /** Height from the top of the document. All editors of one diff have the same height. */
  top: number;
}

export interface NavigationState {
  /** The change navigation last went to, and the scroll position it left. */
  lastStop?: { index: number; scrollTop: number };
}

/** Targets in display order. Targets a few lines apart count as one stop. */
function stopsOf(targets: readonly Target[]): Stop[] {
  const stops = targets.map((target) => ({
    ...target,
    // After an edit, until the diff is computed again, a target may be past the end.
    top: target.view.lineBlockAt(Math.min(target.position, target.view.state.doc.length)).top,
  }));
  stops.sort((x, y) => x.top - y.top);
  const lineHeight = targets[0]?.view.defaultLineHeight ?? 18;
  return stops.filter(
    (stop, i) => i === 0 || stop.top - (stops[i - 1] as Stop).top > 3 * lineHeight,
  );
}

/** Screen positions (y) of the stops, top to bottom, for navigation across several diffs. */
export function stopPositions(targets: readonly Target[]): number[] {
  return stopsOf(targets).map((stop) => stop.view.documentTop + stop.top);
}

/**
 * Scrolls the editor of stop `index` (an index into `stopPositions`) so the top of the stop is in
 * the middle, as far as the editor can scroll. Unlike `scrollIntoView`, it leaves the page around
 * the editor where it is.
 */
export function centerStop(targets: readonly Target[], index: number): void {
  const stop = stopsOf(targets)[index];
  if (stop) centerPosition(stop.view, stop.position);
}

/**
 * Scrolls `view` so the top of the line at `position` is in the middle, as far as the editor can
 * scroll. Leaves the page around the editor where it is.
 */
export function centerPosition(view: EditorView, position: number): void {
  const scroller = view.scrollDOM;
  scroller.scrollTop =
    view.documentPadding.top +
    view.lineBlockAt(Math.min(position, view.state.doc.length)).top -
    scroller.clientHeight / 2;
}

/**
 * Scrolls `view` to its lines `from` to `to` (0-based, inclusive): to the middle when they fit,
 * else with the first of them near the top.
 */
export function scrollToLines(view: EditorView, from: number, to: number): void {
  const doc = view.state.doc;
  const start = (line: number) => doc.line(Math.max(1, Math.min(line + 1, doc.lines))).from;
  const top = view.lineBlockAt(start(from)).top;
  const bottom = view.lineBlockAt(start(to)).bottom;
  const room = view.scrollDOM.clientHeight;
  const margin = 2 * view.defaultLineHeight;
  view.scrollDOM.scrollTop =
    view.documentPadding.top +
    (bottom - top + 2 * margin <= room ? (top + bottom - room) / 2 : top - margin);
}

/** The change navigation last went to, while `scroller` hasn't scrolled since. */
export function currentStop(
  state: NavigationState,
  targets: readonly Target[],
  scroller: HTMLElement,
): Target | undefined {
  const last = state.lastStop;
  // scrollTop is NaN for a moment after the jump, until CodeMirror has scrolled.
  if (!last || Math.abs(scroller.scrollTop - last.scrollTop) >= 2) return undefined;
  return stopsOf(targets)[last.index];
}

/**
 * Scrolls `scroller` so the next (1), previous (-1), first, or last change is in the middle.
 * Returns false when there's no change in that direction.
 */
export function goToChange(
  state: NavigationState,
  targets: readonly Target[],
  scroller: HTMLElement,
  direction: 1 | -1 | 'first' | 'last',
): boolean {
  const stops = stopsOf(targets);
  const lineHeight = targets[0]?.view.defaultLineHeight ?? 18;

  let index: number;
  const last = state.lastStop;
  if (direction === 'first') {
    index = 0;
  } else if (direction === 'last') {
    index = stops.length - 1;
  } else if (last && Math.abs(scroller.scrollTop - last.scrollTop) < 2) {
    // Not scrolled since the last jump: step from that change. (Near the end of the file the
    // last change can't be scrolled to the middle, so the middle isn't a reliable reference.)
    index = last.index + direction;
  } else {
    const middle = scroller.scrollTop + scroller.clientHeight / 2;
    index =
      direction === 1
        ? stops.findIndex((stop) => stop.top > middle + lineHeight)
        : stops.findLastIndex((stop) => stop.top < middle - lineHeight);
  }
  const target = stops[index];
  if (!target) return false;

  target.view.dispatch({
    effects: EditorView.scrollIntoView(target.position, { y: 'center' }),
  });
  const stop = { index, scrollTop: Number.NaN };
  state.lastStop = stop;
  // CodeMirror scrolls on its next measure; record where it ended up.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      stop.scrollTop = scroller.scrollTop;
    }),
  );
  return true;
}
