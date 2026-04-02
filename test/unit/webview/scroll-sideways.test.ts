import { describe, expect, it } from 'vitest';
import { syncSideways } from '../../../src/webview/shared/scroll-sideways';

/**
 * A pane that scrolls sideways up to `max`. As in a browser, its scroll events come later
 * (`flush`), and moving it up or down also sends one.
 */
class Pane extends EventTarget {
  private left = 0;
  private pending = false;

  constructor(readonly max: number) {
    super();
  }

  get scrollLeft(): number {
    return this.left;
  }

  set scrollLeft(value: number) {
    const left = Math.min(this.max, Math.max(0, value));
    if (left === this.left) return;
    this.left = left;
    this.pending = true;
  }

  scrollDown(): void {
    this.pending = true;
  }

  flush(): void {
    if (!this.pending) return;
    this.pending = false;
    this.dispatchEvent(new Event('scroll'));
  }
}

function setUp(...maxes: number[]) {
  const panes = maxes.map((max) => new Pane(max));
  const stop = syncSideways(panes);
  const settle = () => {
    for (let round = 0; round < 3; round++) for (const pane of panes) pane.flush();
  };
  return { panes, stop, settle };
}

describe('syncSideways', () => {
  it('moves the other panes to the same place', () => {
    const { panes, settle } = setUp(500, 500, 500);
    const [a, b, c] = panes;
    if (!a || !b || !c) throw new Error('no panes');
    b.scrollLeft = 120;
    settle();
    expect([a.scrollLeft, b.scrollLeft, c.scrollLeft]).toEqual([120, 120, 120]);
  });

  it('lets a pane with shorter lines stop at its end', () => {
    const { panes, settle } = setUp(100, 400);
    const [short, long] = panes;
    if (!short || !long) throw new Error('no panes');
    long.scrollLeft = 300;
    settle();
    expect([short.scrollLeft, long.scrollLeft]).toEqual([100, 300]);
    // Scrolling the shorter pane down doesn't pull the other one back.
    short.scrollDown();
    settle();
    expect(long.scrollLeft).toBe(300);
    short.scrollLeft = 40;
    settle();
    expect(long.scrollLeft).toBe(40);
  });

  it('stops when asked', () => {
    const { panes, stop, settle } = setUp(500, 500);
    const [a, b] = panes;
    if (!a || !b) throw new Error('no panes');
    stop();
    a.scrollLeft = 80;
    settle();
    expect(b.scrollLeft).toBe(0);
  });
});
