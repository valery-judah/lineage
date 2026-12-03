import { describe, expect, it } from 'vitest';
import { blameTokens, formatTemplate } from '../../../src/extension/blame/format';
import { type BlameCommit, UNCOMMITTED_SHA } from '../../../src/extension/git/blame';

const now = Date.parse('2026-12-01T12:00:00Z');
const minute = 60_000;
const day = 24 * 60 * minute;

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

  it('${ago} and ${date} follow the date source', () => {
    // The test commit was written 3 days ago by Bob and committed 1 day ago by Carol.
    const context = { now, locale: 'en', userEmail: undefined };
    expect(blameTokens(commit, context).ago).toBe('3 days ago');
    expect(blameTokens(commit, { ...context, dateSource: 'committed' }).ago).toBe('yesterday');
  });
});
