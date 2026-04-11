import { describe, expect, it } from 'vitest';
import { syncScrollTops } from '../../../src/webview/shared/scroll-together';
import { FakePane, settle } from './fake-pane';

/** A pane that scrolls up and down to `max`, in a box 600 pixels high. */
const pane = (max: number) => new FakePane(max + 600, 600);

describe('syncScrollTops', () => {
  it('moves the other panes to the same position', () => {
    const panes = [pane(500), pane(500)];
    syncScrollTops(panes);
    (panes[1] as FakePane).scrollTop = 120;
    settle(panes);
    expect(panes.map(({ scrollTop }) => scrollTop)).toEqual([120, 120]);
  });

  it("doesn't move a pane back when another can't scroll as far", () => {
    // The old side has a sideways scrollbar, so it can scroll 10px less.
    const panes = [pane(490), pane(500)];
    syncScrollTops(panes);
    const after = panes[1] as FakePane;
    for (const top of [480, 495, 500]) {
      after.scrollTop = top;
      settle(panes);
      expect(after.scrollTop).toBe(top);
    }
    expect((panes[0] as FakePane).scrollTop).toBe(490);
  });

  it('keeps shifts, and drops them on realign', () => {
    const panes = [pane(500), pane(500)];
    const sync = syncScrollTops(panes);
    sync.drag(0, 40);
    settle(panes);
    (panes[1] as FakePane).scrollTop = 100;
    settle(panes);
    expect(panes.map(({ scrollTop }) => scrollTop)).toEqual([140, 100]);
    sync.realign(1);
    settle(panes);
    expect(panes.map(({ scrollTop }) => scrollTop)).toEqual([100, 100]);
    expect(sync.shifts).toEqual([0, 0]);
  });

  it('drags a pane past its ends, and leaves the others where they are', () => {
    // The text fits its box, so the pane can't scroll.
    const panes = [pane(200), new FakePane(500, 600)];
    const [left, right] = panes as [FakePane, FakePane];
    const sync = syncScrollTops(panes);
    left.scrollTop = 50;
    settle(panes);
    for (const [shift, top] of [
      [-300, 300],
      [250, -250],
      [0, 0],
    ] as const) {
      sync.drag(1, shift);
      settle(panes);
      expect(right.textTop).toBe(top);
      expect(left.textTop).toBe(-50);
    }
  });

  it('keeps some text in view, and stops the shift there', () => {
    const panes = [pane(200), pane(200)];
    const right = panes[1] as FakePane;
    const sync = syncScrollTops(panes);
    sync.drag(1, -5000);
    expect(right.textTop).toBe(560);
    expect(sync.shifts).toEqual([0, -560]);
    sync.drag(1, 5000);
    expect(right.textTop).toBe(-760);
    expect(sync.shifts).toEqual([0, 760]);
  });

  it('keeps the distance from the top of the text to its bottom', () => {
    const panes = [pane(400), pane(400)];
    const [left, right] = panes as [FakePane, FakePane];
    const sync = syncScrollTops(panes);
    left.scrollTop = 200;
    settle(panes);
    for (const shift of [-150, 150]) {
      sync.drag(1, shift);
      settle(panes);
      for (const top of [0, 200, 400]) {
        left.scrollTop = top;
        settle(panes);
        expect(left.textTop).toBe(0 - top);
        expect(right.textTop).toBe(0 - top - shift);
      }
    }
  });

  it("doesn't move the others when a pane is dragged at the end of its text", () => {
    const panes = [pane(400), pane(400)];
    const [left, right] = panes as [FakePane, FakePane];
    const sync = syncScrollTops(panes);
    sync.drag(1, -300);
    settle(panes);
    // The left pane stops at its end, and the right one goes on to its own.
    right.scrollTop = 10000;
    settle(panes);
    expect([left.textTop, right.textTop]).toEqual([-400, -400]);
    sync.drag(0, 20);
    settle(panes);
    expect([left.textTop, right.textTop]).toEqual([-420, -400]);
  });

  it('takes the blank space away on realign', () => {
    const panes = [pane(20), pane(20)];
    const [left, right] = panes as [FakePane, FakePane];
    const sync = syncScrollTops(panes);
    sync.drag(1, -300);
    settle(panes);
    sync.realign(0);
    settle(panes);
    expect([left.textTop, right.textTop]).toEqual([0, 0]);
    expect(right.scrollHeight).toBe(620);
  });

  it('stops', () => {
    const panes = [pane(500), pane(500)];
    syncScrollTops(panes).stop();
    (panes[1] as FakePane).scrollTop = 100;
    settle(panes);
    expect((panes[0] as FakePane).scrollTop).toBe(0);
  });
});
