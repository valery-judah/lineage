// The File History Chart's layout: one row per author, the time range shown, the dates on the
// time axis, and the sizes of dots and bars. No React, so it can be tested on its own.
import type { HistoryChartCommit } from '../../protocol/messages';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A time range, in milliseconds since 1970: [start, end]. */
export type TimeRange = readonly [number, number];

/** The shortest time range the chart zooms in to. */
export const MIN_RANGE = HOUR;

export interface AuthorRow {
  name: string;
  /** The first email seen for this name, newest commit first. */
  email: string;
  commits: number;
  added: number;
  deleted: number;
}

/**
 * One row per author name, the author with the most commits first. Commits by the same name with
 * different emails share a row.
 */
export function authorRows(commits: readonly HistoryChartCommit[]): AuthorRow[] {
  const rows = new Map<string, AuthorRow>();
  for (const commit of commits) {
    const row = rows.get(commit.author) ?? {
      name: commit.author,
      email: commit.authorEmail,
      commits: 0,
      added: 0,
      deleted: 0,
    };
    row.commits += 1;
    row.added += commit.added;
    row.deleted += commit.deleted;
    rows.set(commit.author, row);
  }
  return [...rows.values()].sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}

/** All the commits' times, with a little room at both ends; at least a day for a single commit. */
export function wholeRange(times: readonly number[]): TimeRange {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const time of times) {
    if (time < min) min = time;
    if (time > max) max = time;
  }
  if (min > max) return [0, DAY];
  const pad = Math.max((max - min) * 0.02, DAY / 2);
  return [min - pad, max + pad];
}

/** Keeps a range inside the whole range and between MIN_RANGE and the whole range long. */
export function clampRange([start, end]: TimeRange, whole: TimeRange): TimeRange {
  const wholeLength = whole[1] - whole[0];
  const length = Math.min(Math.max(end - start, Math.min(MIN_RANGE, wholeLength)), wholeLength);
  // A range that got longer or shorter keeps its middle.
  const middle = (start + end) / 2;
  const first = Math.min(Math.max(middle - length / 2, whole[0]), whole[1] - length);
  return [first, first + length];
}

/** Zooms in (factor < 1) or out (factor > 1), keeping `anchor` at the same place on screen. */
export function zoomRange(
  range: TimeRange,
  whole: TimeRange,
  anchor: number,
  factor: number,
): TimeRange {
  const [start, end] = range;
  const length = Math.min(
    Math.max((end - start) * factor, Math.min(MIN_RANGE, whole[1] - whole[0])),
    whole[1] - whole[0],
  );
  const share = end > start ? (anchor - start) / (end - start) : 0.5;
  return clampRange([anchor - share * length, anchor + (1 - share) * length], whole);
}

/** Moves the range by `delta` milliseconds, staying inside the whole range. */
export function panRange(range: TimeRange, whole: TimeRange, delta: number): TimeRange {
  const length = range[1] - range[0];
  const first = Math.min(Math.max(range[0] + delta, whole[0]), whole[1] - length);
  return [first, first + length];
}

/** True when the range shows the whole history. */
export function isWhole(range: TimeRange, whole: TimeRange): boolean {
  return range[1] - range[0] >= whole[1] - whole[0] - 1;
}

/** Moves the range as little as possible so it shows `time`, with some room around it. */
export function rangeShowing(range: TimeRange, whole: TimeRange, time: number): TimeRange {
  const length = range[1] - range[0];
  const room = length * 0.1;
  if (time < range[0] + room) return panRange(range, whole, time - room - range[0]);
  if (time > range[1] - room) return panRange(range, whole, time + room - range[1]);
  return range;
}

/** A dot's radius: its area grows with the lines the commit changed. */
export function dotRadius(lines: number, maxLines: number, min: number, max: number): number {
  if (maxLines <= 0 || lines <= 0) return min;
  return min + (max - min) * Math.sqrt(Math.min(lines, maxLines) / maxLines);
}

/** A bar's height in pixels; a bar with any lines is at least 1 pixel. */
export function barHeight(lines: number, maxLines: number, height: number): number {
  if (lines <= 0 || maxLines <= 0) return 0;
  return Math.max(1, (Math.min(lines, maxLines) / maxLines) * height);
}

export interface TimeTick {
  time: number;
  label: string;
}

type Unit = 'hour' | 'day' | 'month' | 'year';

/** Tick spacings, shortest first, with their approximate length. */
const STEPS: { unit: Unit; step: number; length: number }[] = [
  { unit: 'hour', step: 1, length: HOUR },
  { unit: 'hour', step: 3, length: 3 * HOUR },
  { unit: 'hour', step: 6, length: 6 * HOUR },
  { unit: 'hour', step: 12, length: 12 * HOUR },
  { unit: 'day', step: 1, length: DAY },
  { unit: 'day', step: 2, length: 2 * DAY },
  { unit: 'day', step: 7, length: 7 * DAY },
  { unit: 'month', step: 1, length: 30 * DAY },
  { unit: 'month', step: 3, length: 91 * DAY },
  { unit: 'month', step: 6, length: 182 * DAY },
  { unit: 'year', step: 1, length: 365 * DAY },
  { unit: 'year', step: 2, length: 730 * DAY },
  { unit: 'year', step: 5, length: 1826 * DAY },
  { unit: 'year', step: 10, length: 3652 * DAY },
  { unit: 'year', step: 50, length: 18262 * DAY },
];

/** The first tick time at or after `time`, in local time. */
function firstTick(time: number, unit: Unit, step: number): Date {
  const date = new Date(time);
  if (unit === 'year') {
    const year = Math.ceil(date.getFullYear() / step) * step;
    const start = new Date(year, 0, 1);
    return start.getTime() < time ? new Date(year + step, 0, 1) : start;
  }
  if (unit === 'month') {
    const start = new Date(date.getFullYear(), date.getMonth(), 1);
    if (start.getTime() < time) start.setMonth(start.getMonth() + 1);
    while (start.getMonth() % step !== 0) start.setMonth(start.getMonth() + 1);
    return start;
  }
  if (unit === 'day') {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    if (start.getTime() < time) start.setDate(start.getDate() + 1);
    while (!isDayTick(start, step)) start.setDate(start.getDate() + 1);
    return start;
  }
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours());
  if (start.getTime() < time) start.setHours(start.getHours() + 1);
  while (start.getHours() % step !== 0) start.setHours(start.getHours() + 1);
  return start;
}

/**
 * Days with a tick: every `step`th day of the month from the 1st, leaving out days too close to
 * the next month's 1st (the 31st for every other day, the 29th and later for weekly ticks).
 */
function isDayTick(date: Date, step: number): boolean {
  const day = date.getDate();
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return (day - 1) % step === 0 && (step === 1 || day + step <= daysInMonth + 1);
}

function nextTick(date: Date, unit: Unit, step: number): Date {
  const next = new Date(date);
  if (unit === 'year') next.setFullYear(next.getFullYear() + step);
  else if (unit === 'month') next.setMonth(next.getMonth() + step);
  else if (unit === 'day') {
    do next.setDate(next.getDate() + 1);
    while (!isDayTick(next, step));
  } else next.setHours(next.getHours() + step);
  return next;
}

/**
 * Dates for the time axis, at whole hours, days, months, or years in local time, at most
 * `maxTicks` of them. The first label names the year (with times of day, the day), and later
 * ones name it where it changes.
 */
export function timeTicks(range: TimeRange, maxTicks: number, locale: string): TimeTick[] {
  const length = range[1] - range[0];
  const choice =
    STEPS.find((candidate) => length / candidate.length <= Math.max(1, maxTicks)) ??
    (STEPS[STEPS.length - 1] as (typeof STEPS)[number]);
  const { unit, step } = choice;
  const formats = {
    year: new Intl.DateTimeFormat(locale, { year: 'numeric' }),
    monthYear: new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }),
    month: new Intl.DateTimeFormat(locale, { month: 'short' }),
    day: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    dayYear: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric' }),
    dayTime: new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }),
    hour: new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }),
  };
  const ticks: TimeTick[] = [];
  for (
    let date = firstTick(range[0], unit, step);
    date.getTime() <= range[1];
    date = nextTick(date, unit, step)
  ) {
    const first = ticks.length === 0;
    let label: string;
    if (unit === 'year') label = formats.year.format(date);
    else if (unit === 'month')
      label = (first || date.getMonth() === 0 ? formats.monthYear : formats.month).format(date);
    else if (unit === 'day') {
      const newYear = date.getMonth() === 0 && date.getDate() === 1;
      label = (first || newYear ? formats.dayYear : formats.day).format(date);
    } else if (date.getHours() === 0) {
      label = (first ? formats.dayYear : formats.day).format(date);
    } else label = (first ? formats.dayTime : formats.hour).format(date);
    ticks.push({ time: date.getTime(), label });
  }
  return ticks;
}
