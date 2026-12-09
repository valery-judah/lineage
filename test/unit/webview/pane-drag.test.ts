import { describe, expect, it } from 'vitest';
import { dragPanes } from '../../../src/webview/diff/pane-drag';

/** A pane that scrolls up and down between 0 and `max`. */
class Pane extends EventTarget {
  private top = 0;
  readonly classes = new Set<string>();
  readonly classList = {
    toggle: (token: string, force?: boolean) => {
      const on = force ?? !this.classes.has(token);
      if (on) this.classes.add(token);
      else this.classes.delete(token);
      return on;
    },
  };

  constructor(readonly max: number) {
    super();
  }

  get scrollTop(): number {
    return this.top;
  }

  set scrollTop(value: number) {
    this.top = Math.min(this.max, Math.max(0, value));
  }

  pointer(type: string, clientY: number, button = 2): void {
    const event = new Event(type);
    Object.assign(event, { clientY, button, pointerId: 1, pointerType: 'mouse' });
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
  const panes = [new Pane(1000), new Pane(1000)];
  const realigned: number[] = [];
  const sync = {
    shifts: [0, 0],
    realign: (from: number) => {
      realigned.push(from);
      sync.shifts.fill(0);
    },
  };
  const stop = dragPanes(panes, sync);
  return { panes, sync, realigned, stop };
}

describe('dragPanes', () => {
  it('scrolls the dragged pane with the pointer and adds the distance to its shift', () => {
    const { panes, sync } = setUp();
    const [left, right] = panes as [Pane, Pane];
    left.scrollTop = 200;
    left.pointer('pointerdown', 300);
    left.pointer('pointermove', 260);
    expect(left.scrollTop).toBe(240);
    expect(left.classes.has('pane-dragging')).toBe(true);
    left.pointer('pointermove', 350);
    left.pointer('pointerup', 350);
    expect(left.scrollTop).toBe(150);
    expect(sync.shifts).toEqual([-50, 0]);
    expect(right.scrollTop).toBe(0);
    expect(left.classes.has('pane-dragging')).toBe(false);
  });

  it('counts only how far the pane could move at its ends', () => {
    const { panes, sync } = setUp();
    const left = panes[0] as Pane;
    left.scrollTop = 20;
    left.pointer('pointerdown', 100);
    left.pointer('pointermove', 200);
    left.pointer('pointerup', 200);
    expect(left.scrollTop).toBe(0);
    expect(sync.shifts).toEqual([-20, 0]);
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
    const { panes } = setUp();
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
