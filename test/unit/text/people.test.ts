import { describe, expect, it } from 'vitest';
import {
  committedSeparately,
  initials,
  isYourEmail,
  otherCommitter,
  separateCommitNote,
} from '../../../src/extension/text/people';

const now = Date.parse('2026-12-01T12:00:00Z');
const day = 24 * 60 * 60_000;

// Written 3 days ago by Bob and committed 1 day ago by Carol.
const commit = {
  author: 'Bob Okafor',
  authorEmail: 'Bob@Example.com',
  authorTime: now - 3 * day,
  committer: 'Carol Diaz',
  committerEmail: 'carol@example.com',
  committerTime: now - 1 * day,
};
const same = { ...commit, committer: 'Bob Okafor', committerEmail: 'bob@example.com' };

describe('isYourEmail', () => {
  it('compares emails without case', () => {
    expect(isYourEmail('Bob@Example.com', 'bob@example.com')).toBe(true);
    expect(isYourEmail('bob@example.com', 'alice@example.com')).toBe(false);
    expect(isYourEmail('bob@example.com', undefined)).toBe(false);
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

describe('otherCommitter and committedSeparately', () => {
  it('otherCommitter: someone else made the commit', () => {
    expect(otherCommitter(commit)).toBe(true);
    expect(otherCommitter(same)).toBe(false);
  });

  it('committedSeparately: another committer, or a later commit time', () => {
    expect(committedSeparately(commit)).toBe(true);
    expect(committedSeparately({ ...same, committerTime: commit.authorTime + 30_000 })).toBe(false);
    expect(committedSeparately({ ...same, committerTime: commit.authorTime + 3_600_000 })).toBe(
      true,
    );
  });
});

describe('separateCommitNote', () => {
  it('names the date that is not shown', () => {
    const options = { locale: 'en', dateFormat: 'YYYY-MM-DD' };
    const committed = new Date(commit.committerTime);
    const authored = new Date(commit.authorTime);
    const date = (value: Date) =>
      `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
    expect(separateCommitNote(commit, options)).toBe(`Committed by Carol Diaz, ${date(committed)}`);
    expect(separateCommitNote(commit, { ...options, withEmail: true })).toBe(
      `Committed by Carol Diaz <carol@example.com>, ${date(committed)}`,
    );
    expect(separateCommitNote(commit, { ...options, source: 'committed' })).toBe(
      `Authored ${date(authored)} · committed by Carol Diaz`,
    );
    expect(
      separateCommitNote({ ...same, committerTime: commit.authorTime }, options),
    ).toBeUndefined();
  });
});
