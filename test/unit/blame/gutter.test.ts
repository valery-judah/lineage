import { describe, expect, it } from 'vitest';
import {
  AGE_COLORS,
  ageBucket,
  clickedLabelLine,
  fitText,
  groupLines,
} from '../../../src/extension/blame/gutter';
import type { BlameCommit, BlameLine } from '../../../src/extension/git/blame';

const now = Date.parse('2026-12-01T12:00:00Z');
const day = 24 * 3600 * 1000;

function commit(sha: string, ageDays: number, uncommitted = false): BlameCommit {
  return {
    sha: sha.padEnd(40, '0'),
    uncommitted,
    author: 'Alice Ng',
    authorEmail: 'alice@example.com',
    authorTime: now - ageDays * day,
    committer: 'Alice Ng',
    committerEmail: 'alice@example.com',
    committerTime: now - ageDays * day,
    summary: `commit ${sha}`,
    path: 'a.py',
  };
}

describe('groupLines', () => {
  it('groups consecutive lines from the same commit', () => {
    const a = commit('a', 1);
    const b = commit('b', 2);
    const line = (c: BlameCommit, n: number): BlameLine => ({ commit: c, originalLine: n });
    const groups = groupLines([
      line(a, 1),
      line(a, 2),
      line(b, 1),
      line(a, 3),
      undefined,
      line(a, 4),
    ]);
    expect(groups.map((g) => [g.startLine, g.endLine, g.commit.sha[0]])).toEqual([
      [0, 1, 'a'],
      [2, 2, 'b'],
      [3, 3, 'a'],
      [5, 5, 'a'],
    ]);
  });
});

describe('ageBucket', () => {
  it.each([
    [0.5, 0],
    [3, 1],
    [20, 2],
    [60, 3],
    [120, 4],
    [300, 5],
    [500, 6],
    [1000, 7],
  ])('%d days old → bucket %d', (ageDays, bucket) => {
    expect(ageBucket(commit('a', ageDays), now)).toBe(bucket);
  });

  it('counts uncommitted lines as newest', () => {
    expect(ageBucket(commit('0', 1000, true), now)).toBe(0);
  });

  it('has a color for every bucket', () => {
    expect(AGE_COLORS).toHaveLength(ageBucket(commit('a', 10_000), now) + 1);
  });
});

describe('fitText', () => {
  it('pads short text to the width with no-break spaces', () => {
    expect(fitText('abc', 6)).toBe('abc   ');
  });

  it('cuts long text and ends it with "…"', () => {
    expect(fitText('abcdefgh', 5)).toBe('abcd…');
  });

  it('counts characters, not UTF-16 units', () => {
    expect([...fitText('日本語のテキスト', 4)]).toHaveLength(4);
  });
});

describe('ageBucket and the date source', () => {
  it('uses the commit date when asked', () => {
    const old = { ...commit('a', 400), committerTime: now - 2 * day };
    expect(ageBucket(old, now)).toBeGreaterThan(ageBucket(old, now, 'committed'));
  });
});

describe('clickedLabelLine', () => {
  const labels = new Set([0, 4, 7]);
  const lengths = [10, 3, 3, 3, 0, 5, 5, 8];
  const length = (line: number) => lengths[line] ?? 0;
  const at = (line: number, character: number, endCharacter = character) => ({
    start: { line, character },
    end: { line, character: endCharacter },
  });

  it('finds a click at the start of a label line', () => {
    expect(clickedLabelLine([at(7, 0)], labels, length)).toBe(7);
  });

  it('ignores clicks inside the code, selections, and several cursors', () => {
    expect(clickedLabelLine([at(7, 2)], labels, length)).toBeUndefined();
    expect(clickedLabelLine([at(7, 0, 3)], labels, length)).toBeUndefined();
    expect(clickedLabelLine([at(0, 0), at(7, 0)], labels, length)).toBeUndefined();
  });

  it('ignores lines without a label, and empty lines', () => {
    expect(clickedLabelLine([at(5, 0)], labels, length)).toBeUndefined();
    expect(clickedLabelLine([at(4, 0)], labels, length)).toBeUndefined();
  });
});
