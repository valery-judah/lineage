// Dragging a pane up or down with the right mouse button moves that pane on its own, so the user
// can line up code that the panes scroll past at different speeds, such as a block next to a
// long hidden block on the other side. It also moves past the top and bottom of its text, so a
// short file can be dragged as far as a long one. The panes keep the new distance while they
// scroll together (see `PaneSync`). A right-click without dragging lines them up again, and
// opens the right-click menu.
import type { PaneSync } from '../shared/scroll-together';

/** What `dragPanes` needs of a pane's scroll element. */
export interface DragScroller extends EventTarget {
  classList: { toggle(token: string, force?: boolean): boolean };
  setPointerCapture?(pointerId: number): void;
}

/** How far the pointer moves before a right-click counts as a drag, in pixels. */
const DRAG_START = 3;

const RIGHT_BUTTON = 2;

/** What `dragPanes` reads of a pointer event. */
interface Pointer {
  button: number;
  clientX: number;
  clientY: number;
  pointerId: number;
  pointerType: string;
}

/**
 * Lets the user drag each of `scrollers` (in the order of `sync`'s panes) with the right mouse
 * button. The other panes stay where they are. `openMenu` opens the right-click menu at a point
 * in a pane, for a right-click whose menu had to wait for the button to come up. Returns a
 * function that stops it.
 */
export function dragPanes(
  scrollers: readonly DragScroller[],
  sync: Pick<PaneSync, 'shifts' | 'drag' | 'realign'>,
  openMenu: (pane: number, x: number, y: number) => void,
): () => void {
  let drag: { pane: number; y: number; shift: number; moved: boolean } | undefined;
  /**
   * Set after a drag. On macOS the right-click menu opens when the button goes down, during the
   * drag; on Windows and Linux it opens after the button goes up, so it's stopped then.
   */
  let draggedLast = false;
  /**
   * Set when the menu was stopped while the button was down, as on macOS. When the button comes
   * up without a drag, the menu opens then, as it does on Windows and Linux.
   */
  let menuHeld = false;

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
      menuHeld = false;
      drag = { pane, y: pointer.clientY, shift: sync.shifts[pane] ?? 0, moved: false };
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
      sync.drag(pane, drag.shift - distance);
    };
    const up = (event: Event) => {
      const pointer = event as Event & Pointer;
      if (pointer.button !== RIGHT_BUTTON || drag?.pane !== pane) return;
      const reopen = menuHeld && !drag.moved;
      menuHeld = false;
      end();
      if (reopen) openMenu(pane, pointer.clientX, pointer.clientY);
    };
    const menu = (event: Event) => {
      if (drag || draggedLast) event.preventDefault();
      if (drag) menuHeld = true;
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
