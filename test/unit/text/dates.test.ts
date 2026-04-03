import { describe, expect, it } from 'vitest';
import {
  absoluteDate,
  formatDate,
  relativeTime,
  shownTime,
} from '../../../src/extension/text/dates';

const now = Date.parse('2026-12-01T12:00:00Z');
const minute = 60_000;
const day = 24 * 60 * minute;

describe('relativeTime', () => {
  it.each([
    [now - 20_000, 'now'],
    [now - 5 * minute, '5 minutes ago'],
    [now - 3 * 60 * minute, '3 hours ago'],
    [now - day, 'yesterday'],
    [now - 3 * day, '3 days ago'],
    [now - 11 * day, '2 weeks ago'],
    [now - 15 * day, '2 weeks ago'],
    [now - 27 * day, 'last month'],
    [now - 70 * day, '2 months ago'],
    [now - 340 * day, 'last year'],
    [now - 694 * day, '2 years ago'],
    [now - 800 * day, '2 years ago'],
  ])('%d → %s', (time, expected) => {
    expect(relativeTime(time, now, 'en')).toBe(expected);
  });
});

describe('formatDate', () => {
  // Built from local time parts, so the test passes in any time zone.
  const time = new Date(2026, 10, 4, 9, 5, 7).getTime(); // Wednesday, Nov 4, 2026, 09:05:07

  it('writes numbers', () => {
    expect(formatDate(time, 'YYYY-MM-DD HH:mm:ss', 'en')).toBe('2026-11-04 09:05:07');
    expect(formatDate(time, 'D.M.YY H:m:s', 'en')).toBe('4.11.26 9:5:7');
  });

  it('writes 12-hour times', () => {
    expect(formatDate(time, 'h:mm A', 'en')).toBe('9:05 AM');
    expect(formatDate(new Date(2026, 10, 4, 0, 30).getTime(), 'hh:mm a', 'en')).toBe('12:30 am');
    expect(formatDate(new Date(2026, 10, 4, 15, 0).getTime(), 'h A', 'en')).toBe('3 PM');
  });

  it('writes month and weekday names in the locale', () => {
    expect(formatDate(time, 'dddd, MMMM D', 'en')).toBe('Wednesday, November 4');
    expect(formatDate(time, 'ddd D MMM', 'en')).toBe('Wed 4 Nov');
    expect(formatDate(time, 'dddd D MMMM', 'de')).toBe('Mittwoch 4 November');
  });

  it('keeps text in brackets and other characters', () => {
    expect(formatDate(time, 'D MMM [at] HH:mm', 'en')).toBe('4 Nov at 09:05');
    expect(formatDate(time, 'YYYY/MM/DD', 'en')).toBe('2026/11/04');
  });

  it('writes the time zone offset', () => {
    expect(formatDate(time, 'Z', 'en')).toMatch(/^[+-]\d\d:\d\d$/);
  });

  it('is used by absoluteDate when a pattern is set', () => {
    expect(absoluteDate(time, 'en', 'YYYY-MM-DD')).toBe('2026-11-04');
    expect(absoluteDate(time, 'en', '')).toBe('Nov 4, 2026, 9:05 AM');
  });
});

describe('shownTime', () => {
  it('picks the date the setting asks for', () => {
    const commit = { authorTime: now - 3 * day, committerTime: now - day };
    expect(shownTime(commit)).toBe(commit.authorTime);
    expect(shownTime(commit, 'committed')).toBe(commit.committerTime);
    expect(shownTime({ authorTime: 5, committerTime: 0 }, 'committed')).toBe(5);
  });
});
