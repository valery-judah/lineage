import { describe, expect, it } from 'vitest';
import {
  absoluteDate,
  blameTokens,
  committedSeparately,
  formatDate,
  formatTemplate,
  initials,
  relativeTime,
  separateCommitNote,
  shownTime,
} from '../../../src/extension/blame/format';
import { type BlameCommit, UNCOMMITTED_SHA } from '../../../src/extension/git/blame';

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

const commit: BlameCommit = {
  sha: 'abcdef1234567890abcdef1234567890abcdef12',
  uncommitted: false,
  author: 'Bob Okafor',
  authorEmail: 'Bob@Example.com',
  authorTime: now - 3 * day,
  committer: 'Carol Diaz',
  committerEmail: 'carol@example.com',
  committerTime: now - 1 * day,
  summary: 'Speed up word counting',
  path: 'src/strings.py',
};
const context = { now, locale: 'en', userEmail: 'alice@example.com' };

describe('blameTokens and formatTemplate', () => {
  it('fills the default template', () => {
    const tokens = blameTokens(commit, context);
    expect(formatTemplate('${author}, ${ago} • ${message}', tokens)).toBe(
      'Bob Okafor, 3 days ago • Speed up word counting',
    );
    expect(formatTemplate('${sha} ${unknown}', tokens)).toBe('abcdef1 ${unknown}');
  });

  it('shows your own commits as "You" (email compared without case)', () => {
    const tokens = blameTokens(commit, { ...context, userEmail: 'bob@example.com' });
    expect(tokens.author).toBe('You');
  });

  it('shows uncommitted lines as yours, without a SHA', () => {
    const tokens = blameTokens(
      // Git sets the time blame ran; it should still read "now" minutes later.
      {
        ...commit,
        sha: UNCOMMITTED_SHA,
        uncommitted: true,
        authorTime: now - 5 * minute,
        summary: 'stdin',
      },
      context,
    );
    expect(formatTemplate('${author}, ${ago} • ${message}', tokens)).toBe(
      'You, now • Uncommitted changes',
    );
    expect(tokens.sha).toBe('');
  });

  it('fills ${initials}, with "You" for your own and uncommitted lines', () => {
    expect(formatTemplate('${initials}', blameTokens(commit, context))).toBe('BO');
    expect(blameTokens(commit, { ...context, userEmail: 'bob@example.com' }).initials).toBe('You');
    expect(blameTokens({ ...commit, uncommitted: true }, context).initials).toBe('You');
  });

  it('shortens long commit messages', () => {
    const tokens = blameTokens({ ...commit, summary: 'x'.repeat(100) }, context);
    expect(tokens.message).toHaveLength(60);
    expect(tokens.message.endsWith('…')).toBe(true);
  });
});

describe('initials', () => {
  it.each([
    ['Alice Ng', 'AN'],
    ['alice ng', 'AN'],
    ['Jean-Luc Picard', 'JP'],
    ['Mary Ann van der Berg', 'MB'],
    ['aliceNg', 'AN'],
    ['alice', 'A'],
    ['alice.ng@example.com', 'AN'],
    ['dependabot[bot]', 'DB'],
    ['Émile Zola', 'ÉZ'],
    ['李小龙', '李'],
    ['  ', ''],
  ])('%s → %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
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

  it('is used for ${date} when a pattern is set', () => {
    expect(absoluteDate(time, 'en', 'YYYY-MM-DD')).toBe('2026-11-04');
    expect(absoluteDate(time, 'en', '')).toBe('Nov 4, 2026, 9:05 AM');
  });
});

describe('authored and committed dates', () => {
  // The test commit was written 3 days ago by Bob and committed 1 day ago by Carol.
  it('shownTime picks the date the setting asks for', () => {
    expect(shownTime(commit)).toBe(commit.authorTime);
    expect(shownTime(commit, 'committed')).toBe(commit.committerTime);
    expect(shownTime({ authorTime: 5, committerTime: 0 }, 'committed')).toBe(5);
  });

  it('${ago} and ${date} follow the date source', () => {
    const context = { now, locale: 'en', userEmail: undefined };
    expect(blameTokens(commit, context).ago).toBe('3 days ago');
    expect(blameTokens(commit, { ...context, dateSource: 'committed' }).ago).toBe('yesterday');
  });

  it('committedSeparately: another committer, or a later commit time', () => {
    expect(committedSeparately(commit)).toBe(true);
    const same = { ...commit, committer: 'Bob Okafor', committerEmail: 'bob@example.com' };
    expect(committedSeparately({ ...same, committerTime: commit.authorTime + 30_000 })).toBe(false);
    expect(committedSeparately({ ...same, committerTime: commit.authorTime + 3_600_000 })).toBe(
      true,
    );
  });

  it('separateCommitNote names the date that is not shown', () => {
    const options = { locale: 'en', dateFormat: 'YYYY-MM-DD' };
    const committed = new Date(commit.committerTime);
    const authored = new Date(commit.authorTime);
    const day = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    expect(separateCommitNote(commit, options)).toBe(`Committed by Carol Diaz, ${day(committed)}`);
    expect(separateCommitNote(commit, { ...options, withEmail: true })).toBe(
      `Committed by Carol Diaz <carol@example.com>, ${day(committed)}`,
    );
    expect(separateCommitNote(commit, { ...options, source: 'committed' })).toBe(
      `Authored ${day(authored)} · committed by Carol Diaz`,
    );
    const same = { ...commit, committer: 'Bob Okafor', committerEmail: 'bob@example.com' };
    expect(
      separateCommitNote({ ...same, committerTime: commit.authorTime }, options),
    ).toBeUndefined();
  });
});
