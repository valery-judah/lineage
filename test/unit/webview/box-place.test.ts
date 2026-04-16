import { describe, expect, it } from 'vitest';
import { leadFor, pageFor } from '../../../src/webview/diff/box-place';

/** A box whose track starts at 1000 on the page, with a side that scrolls 500 pixels. */
const place = { start: 1000, range: 500 };

describe('leadFor', () => {
  it('shows the top of the side until the page reaches the track', () => {
    expect(leadFor(0, place)).toBe(0);
    expect(leadFor(1000, place)).toBe(0);
  });

  it('scrolls the side a pixel for each pixel the page scrolls in the track', () => {
    expect(leadFor(1001, place)).toBe(1);
    expect(leadFor(1320, place)).toBe(320);
  });

  it('shows the bottom of the side once the page has passed the track', () => {
    expect(leadFor(1500, place)).toBe(500);
    expect(leadFor(9000, place)).toBe(500);
  });
});

describe('pageFor', () => {
  it('moves the page to the one place that goes with a side in its range', () => {
    expect(pageFor(320, 0, place)).toBe(1320);
    expect(pageFor(320, 5000, place)).toBe(1320);
  });

  it('leaves the page before the track while the side is at its top', () => {
    expect(pageFor(0, 400, place)).toBe(400);
    expect(pageFor(0, 1200, place)).toBe(1000);
  });

  it('leaves the page after the track while the side is at its bottom', () => {
    expect(pageFor(500, 4000, place)).toBe(4000);
    expect(pageFor(500, 1200, place)).toBe(1500);
  });

  it('counts a fraction of a pixel from either end as the end', () => {
    expect(pageFor(0.5, 400, place)).toBe(400);
    expect(pageFor(499.5, 4000, place)).toBe(4000);
  });

  it('goes back to the same page position as leadFor', () => {
    for (const page of [1000, 1001, 1250, 1499, 1500]) {
      expect(pageFor(leadFor(page, place), page, place)).toBe(page);
    }
  });
});
