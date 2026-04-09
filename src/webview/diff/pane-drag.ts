// Dragging a pane up or down with the right mouse button scrolls that pane on its own, so the user
// can line up code that the panes scroll past at different speeds, such as a block next to a
// long hidden block on the other side. The panes keep the new distance while they scroll
// together (see `PaneSync`). A right-click without dragging lines them up again.
import type { PaneSync } from '../shared/scroll-together';

/** What `dragPanes` needs of a pane's scroll element. */
export interface DragScroller extends EventTarget {
  scrollTop: number;
  classList: { toggle(token: string, force?: boolean): boolean };
  setPointerCapture?(pointerId: number): void;
}

/** How far the pointer moves before a right-click counts as a drag, in pixels. */
const DRAG_START = 3;

const RIGHT_BUTTON = 2;

/** What `dragPanes` reads of a pointer event. */
interface Pointer {
  button: number;
  clientY: number;
  pointerId: number;
  pointerType: string;
}

/**
 * Lets the user drag each of `scrollers` (in the order of `sync`'s panes) with the right mouse
 * button. While a pane moves on its own, its shift in `sync` grows by as much, so the other panes
 * stay where they are. Returns a function that stops it.
 */
export function dragPanes(
  scrollers: readonly DragScroller[],
  sync: Pick<PaneSync, 'shifts' | 'realign'>,
): () => void {
  let drag: { pane: number; y: number; top: number; moved: boolean } | undefined;
  /**
   * Set after a drag. On macOS the right-click menu opens when the button goes down, during the
   * drag; on Windows and Linux it opens after the button goes up, so it's stopped then.
   */
  let draggedLast = false;

  const end = () => {
    if (!drag) return;
    const { pane, moved } = drag;
    drag = undefined;
    scrollers[pane]?.classList.toggle('pane-dragging', false);
    draggedLast = moved;
    if (!moved && sync.shifts.some((shift) => shift !== 0)) sync.realign(pane);
  };

  const listeners = scrollers.map((scroller, pane) => {
    const down = (event: Event) => {
      const pointer = event as Event & Pointer;
      if (pointer.button !== RIGHT_BUTTON || pointer.pointerType === 'touch') return;
      draggedLast = false;
      drag = { pane, y: pointer.clientY, top: scroller.scrollTop, moved: false };
      // Moves outside the pane still drag it.
      scroller.setPointerCapture?.(pointer.pointerId);
    };
    const move = (event: Event) => {
      if (drag?.pane !== pane) return;
      const distance = (event as Event & Pointer).clientY - drag.y;
      if (!drag.moved && Math.abs(distance) < DRAG_START) return;
      if (!drag.moved) scroller.classList.toggle('pane-dragging', true);
      drag.moved = true;
      // The text moves with the pointer, as when dragging a page.
      const before = scroller.scrollTop;
      scroller.scrollTop = drag.top - distance;
      sync.shifts[pane] = (sync.shifts[pane] ?? 0) + scroller.scrollTop - before;
    };
    const up = (event: Event) => {
      if ((event as Event & Pointer).button === RIGHT_BUTTON && drag?.pane === pane) end();
    };
    const menu = (event: Event) => {
      if (drag || draggedLast) event.preventDefault();
      draggedLast = false;
    };
    const handlers: [string, (event: Event) => void][] = [
      ['pointerdown', down],
      ['pointermove', move],
      ['pointerup', up],
      ['lostpointercapture', end],
      ['contextmenu', menu],
    ];
    for (const [type, handler] of handlers) scroller.addEventListener(type, handler);
    return handlers;
  });

  return () => {
    scrollers.forEach((scroller, index) => {
      for (const [type, handler] of listeners[index] ?? []) {
        scroller.removeEventListener(type, handler);
      }
    });
  };
}
