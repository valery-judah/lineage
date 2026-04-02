import { describe, expect, it } from 'vitest';
import type { HistoryChartCommit } from '../../../src/protocol/messages';
import {
  authorRows,
  barHeight,
  clampRange,
  dotRadius,
  isWhole,
  MIN_RANGE,
  panRange,
  rangeShowing,
  type TimeRange,
  timeTicks,
  wholeRange,
  zoomRange,
} from '../../../src/webview/history-chart/chart-layout';

const DAY = 24 * 60 * 60 * 1000;

function commit(author: string, time: number, added = 1, deleted = 0): HistoryChartCommit {
  return {
    sha: `${author}-${time}`,
    author,
    authorEmail: `${author.toLowerCase()}@example.com`,
    time,
    date: '',
    summary: '',
    added,
    deleted,
    status: 'M',
  };
}

describe('authorRows', () => {
  it('puts the author with the most commits first, then sorts by name', () => {
    const rows = authorRows([
      commit('Carol', 1),
      commit('Bob', 2, 5, 2),
      commit('Alice', 3),
      commit('Bob', 4, 1, 1),
    ]);
    expect(rows.map((row) => [row.name, row.commits, row.added, row.deleted])).toEqual([
      ['Bob', 2, 6, 3],
      ['Alice', 1, 1, 0],
      ['Carol', 1, 1, 0],
    ]);
  });
});

describe('time ranges', () => {
  const whole: TimeRange = [0, 100 * DAY];

  it('adds room at both ends, and a day around a single commit', () => {
    expect(wholeRange([10 * DAY, 60 * DAY])).toEqual([9 * DAY, 61 * DAY]);
    expect(wholeRange([5 * DAY])).toEqual([4.5 * DAY, 5.5 * DAY]);
  });

  it('keeps a range inside the whole range and no shorter than an hour', () => {
    expect(clampRange([-10 * DAY, 20 * DAY], whole)).toEqual([0, 30 * DAY]);
    expect(clampRange([-10 * DAY, 200 * DAY], whole)).toEqual(whole);
    const short = clampRange([DAY, DAY + 1000], whole);
    expect(short[1] - short[0]).toBe(MIN_RANGE);
  });

  it('zooms around the anchor', () => {
    const zoomed = zoomRange([0, 100 * DAY], whole, 25 * DAY, 0.5);
    expect(zoomed).toEqual([12.5 * DAY, 62.5 * DAY]);
    expect(isWhole(zoomed, whole)).toBe(false);
    expect(isWhole(zoomRange(zoomed, whole, 25 * DAY, 4), whole)).toBe(true);
  });

  it('pans without leaving the whole range', () => {
    expect(panRange([10 * DAY, 30 * DAY], whole, 5 * DAY)).toEqual([15 * DAY, 35 * DAY]);
    expect(panRange([10 * DAY, 30 * DAY], whole, -50 * DAY)).toEqual([0, 20 * DAY]);
    expect(panRange([10 * DAY, 30 * DAY], whole, 500 * DAY)).toEqual([80 * DAY, 100 * DAY]);
  });

  it('moves the range only when a time is outside it or near its edges', () => {
    const range: TimeRange = [20 * DAY, 40 * DAY];
    expect(rangeShowing(range, whole, 30 * DAY)).toBe(range);
    expect(rangeShowing(range, whole, 50 * DAY)).toEqual([32 * DAY, 52 * DAY]);
    expect(rangeShowing(range, whole, 5 * DAY)).toEqual([3 * DAY, 23 * DAY]);
  });
});

describe('sizes', () => {
  it('grows a dot’s area with the lines changed', () => {
    expect(dotRadius(0, 100, 3, 12)).toBe(3);
    expect(dotRadius(100, 100, 3, 12)).toBe(12);
    expect(dotRadius(25, 100, 3, 12)).toBe(7.5);
    expect(dotRadius(5, 0, 3, 12)).toBe(3);
  });

  it('gives a bar with any lines at least one pixel', () => {
    expect(barHeight(0, 50, 20)).toBe(0);
    expect(barHeight(1, 1000, 20)).toBe(1);
    expect(barHeight(25, 50, 20)).toBe(10);
  });
});

describe('timeTicks', () => {
  const at = (...parts: [number, number, number?, number?]) => new Date(...parts).getTime();

  it('uses months over a year, naming the year on the first tick and in January', () => {
    const ticks = timeTicks([at(2024, 10, 15), at(2025, 4, 20)], 12, 'en-US');
    expect(ticks.map((tick) => tick.time)).toEqual([
      at(2024, 11, 1),
      at(2025, 0, 1),
      at(2025, 1, 1),
      at(2025, 2, 1),
      at(2025, 3, 1),
      at(2025, 4, 1),
    ]);
    expect(ticks.map((tick) => tick.label)).toEqual([
      'Dec 2024',
      'Jan 2025',
      'Feb',
      'Mar',
      'Apr',
      'May',
    ]);
  });

  it('uses years for a long history', () => {
    const ticks = timeTicks([at(2015, 5, 1), at(2025, 5, 1)], 6, 'en-US');
    expect(ticks.map((tick) => tick.label)).toEqual(['2016', '2018', '2020', '2022', '2024']);
  });

  it('skips the 31st with ticks every other day', () => {
    const ticks = timeTicks([at(2024, 7, 26), at(2024, 8, 4)], 8, 'en-US');
    expect(ticks.map((tick) => tick.label)).toEqual(['Aug 27, 2024', 'Aug 29', 'Sep 1', 'Sep 3']);
  });

  it('shows the times of day within a day, with the day on the first tick', () => {
    const ticks = timeTicks([at(2024, 7, 26, 7), at(2024, 7, 26, 20)], 5, 'en-US');
    // Newer ICU versions put a narrow space before AM and PM.
    expect(ticks.map((tick) => tick.label.replace(/\s/g, ' '))).toEqual([
      'Aug 26, 9:00 AM',
      '12:00 PM',
      '3:00 PM',
      '6:00 PM',
    ]);
  });
});
