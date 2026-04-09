import { describe, expect, it } from 'vitest';
import { syncScrollTops } from '../../../src/webview/shared/scroll-together';

/**
 * A pane that scrolls up and down to `max`. As in a browser, its scroll events come later
 * (`flush`), and setting it where it is sends none.
 */
class Pane extends EventTarget {
  private top = 0;
  private pending = false;

  constructor(readonly max: number) {
    super();
  }

  get scrollTop(): number {
    return this.top;
  }

  set scrollTop(value: number) {
    const top = Math.min(this.max, Math.max(0, value));
    if (top === this.top) return;
    this.top = top;
    this.pending = true;
  }

  flush(): void {
    if (!this.pending) return;
    this.pending = false;
    this.dispatchEvent(new Event('scroll'));
  }
}

/** Sends the pending scroll events, as frames go by, until there are none. */
function settle(panes: Pane[]): void {
  for (let frame = 0; frame < 10; frame++) for (const pane of panes) pane.flush();
}

describe('syncScrollTops', () => {
  it('moves the other panes to the same position', () => {
    const panes = [new Pane(500), new Pane(500)];
    syncScrollTops(panes);
    (panes[1] as Pane).scrollTop = 120;
    settle(panes);
    expect(panes.map((pane) => pane.scrollTop)).toEqual([120, 120]);
  });

  it("doesn't move a pane back when another can't scroll as far", () => {
    // The old side has a sideways scrollbar, so it can scroll 10px less.
    const panes = [new Pane(490), new Pane(500)];
    syncScrollTops(panes);
    const after = panes[1] as Pane;
    for (const top of [480, 495, 500]) {
      after.scrollTop = top;
      settle(panes);
      expect(after.scrollTop).toBe(top);
    }
    expect((panes[0] as Pane).scrollTop).toBe(490);
  });

  it('keeps shifts, and drops them on realign', () => {
    const panes = [new Pane(500), new Pane(500)];
    const sync = syncScrollTops(panes);
    sync.shifts[0] = 40;
    (panes[1] as Pane).scrollTop = 100;
    settle(panes);
    expect(panes.map((pane) => pane.scrollTop)).toEqual([140, 100]);
    sync.realign(1);
    settle(panes);
    expect(panes.map((pane) => pane.scrollTop)).toEqual([100, 100]);
    expect(sync.shifts).toEqual([0, 0]);
  });

  it('stops', () => {
    const panes = [new Pane(500), new Pane(500)];
    syncScrollTops(panes).stop();
    (panes[1] as Pane).scrollTop = 100;
    settle(panes);
    expect((panes[0] as Pane).scrollTop).toBe(0);
  });
});
