import { describe, expect, it } from 'vitest';
import { dragPanes } from '../../../src/webview/diff/pane-drag';
import { syncScrollTops } from '../../../src/webview/shared/scroll-together';
import { FakePane } from './fake-pane';

/** A pane with 1600 pixels of text in a box 600 high, that gets pointer events. */
class Pane extends FakePane {
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (token: string, force?: boolean) => {
      const on = force ?? !this.classes.has(token);
      if (on) this.classes.add(token);
      else this.classes.delete(token);
      return on;
    },
  };

  pointer(type: string, clientY: number, button = 2, clientX = 40): void {
    const event = new Event(type);
    Object.assign(event, { clientX, clientY, button, pointerId: 1, pointerType: 'mouse' });
    this.dispatchEvent(event);
  }

  /** Sends a right-click menu event; true when it was stopped. */
  menu(): boolean {
    const event = new Event('contextmenu', { cancelable: true });
    this.dispatchEvent(event);
    return event.defaultPrevented;
  }
}

function setUp() {
  const panes = [new Pane(1600, 600), new Pane(1600, 600)];
  const realigned: number[] = [];
  /** The menus opened after the button came up: the pane and the pointer's place. */
  const opened: [number, number, number][] = [];
  const synced = syncScrollTops(panes);
  const sync = {
    ...synced,
    realign: (from: number) => {
      realigned.push(from);
      synced.realign(from);
    },
  };
  const stop = dragPanes(panes, sync, (pane, x, y) => {
    opened.push([pane, x, y]);
  });
  return { panes, sync, realigned, opened, stop };
}

describe('dragPanes', () => {
  it('scrolls the dragged pane with the pointer and adds the distance to its shift', () => {
    const { panes, sync } = setUp();
    const [left, right] = panes as [Pane, Pane];
    left.scrollTop = 200;
    left.pointer('pointerdown', 300);
    left.pointer('pointermove', 260);
    expect(left.textTop).toBe(-240);
    expect(left.classes.has('pane-dragging')).toBe(true);
    left.pointer('pointermove', 350);
    left.pointer('pointerup', 350);
    expect(left.textTop).toBe(-150);
    expect(sync.shifts).toEqual([-50, 0]);
    expect(right.scrollTop).toBe(0);
    expect(left.classes.has('pane-dragging')).toBe(false);
  });

  it('moves the pane past the top of its text, and back with the pointer', () => {
    const { panes, sync } = setUp();
    const left = panes[0] as Pane;
    left.scrollTop = 20;
    left.pointer('pointerdown', 100);
    left.pointer('pointermove', 200);
    expect(left.textTop).toBe(80);
    expect(sync.shifts).toEqual([-100, 0]);
    left.pointer('pointermove', 130);
    left.pointer('pointerup', 130);
    expect(left.textTop).toBe(10);
    expect(sync.shifts).toEqual([-30, 0]);
  });

  it('ignores small moves and other buttons', () => {
    const { panes, sync } = setUp();
    const left = panes[0] as Pane;
    left.scrollTop = 100;
    left.pointer('pointerdown', 100, 0);
    left.pointer('pointermove', 50, 0);
    expect(left.scrollTop).toBe(100);
    left.pointer('pointerdown', 100);
    left.pointer('pointermove', 98);
    expect(left.scrollTop).toBe(100);
    expect(sync.shifts).toEqual([0, 0]);
  });

  it('stops the right-click menu during and after a drag', () => {
    const { panes, opened } = setUp();
    const left = panes[0] as Pane;
    left.scrollTop = 100;
    left.pointer('pointerdown', 100);
    // macOS: the menu opens when the button goes down.
    expect(left.menu()).toBe(true);
    left.pointer('pointermove', 150);
    left.pointer('pointerup', 150);
    // Windows and Linux: the menu opens after the button goes up.
    expect(left.menu()).toBe(true);
    // A right-click with no drag, after the button is up, shows the menu.
    left.pointer('pointerdown', 100);
    left.pointer('pointerup', 100);
    expect(left.menu()).toBe(false);
    expect(opened).toEqual([]);
  });

  it('opens the menu when the button comes up without a drag, if it was stopped when it went down', () => {
    const { panes, opened } = setUp();
    const right = panes[1] as Pane;
    // macOS: the menu event comes when the button goes down, so it waits for the button to come up.
    right.pointer('pointerdown', 100, 2, 70);
    expect(right.menu()).toBe(true);
    right.pointer('pointerup', 101, 2, 71);
    expect(opened).toEqual([[1, 71, 101]]);
    // The menu it opens isn't stopped.
    expect(right.menu()).toBe(false);
    // After a drag, it doesn't open.
    right.pointer('pointerdown', 100);
    expect(right.menu()).toBe(true);
    right.pointer('pointermove', 150);
    right.pointer('pointerup', 150);
    expect(opened).toHaveLength(1);
  });

  it('lines the panes up again on a right-click without a drag, keeping the clicked pane', () => {
    const { panes, sync, realigned } = setUp();
    const [left, right] = panes as [Pane, Pane];
    right.scrollTop = 100;
    right.pointer('pointerdown', 100);
    right.pointer('pointermove', 140);
    right.pointer('pointerup', 140);
    expect(sync.shifts).toEqual([0, -40]);
    expect(realigned).toEqual([]);
    left.pointer('pointerdown', 100);
    left.pointer('pointerup', 100);
    expect(realigned).toEqual([0]);
    expect(sync.shifts).toEqual([0, 0]);
    // Nothing to line up.
    left.pointer('pointerdown', 100);
    left.pointer('pointerup', 100);
    expect(realigned).toEqual([0]);
  });

  it('stops listening', () => {
    const { panes, sync, stop } = setUp();
    const left = panes[0] as Pane;
    left.scrollTop = 100;
    stop();
    left.pointer('pointerdown', 100);
    left.pointer('pointermove', 150);
    expect(left.scrollTop).toBe(100);
    expect(sync.shifts).toEqual([0, 0]);
  });
});
