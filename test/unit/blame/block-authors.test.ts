import { describe, expect, it } from 'vitest';
import {
  blockAuthors,
  blockAuthorsTitle,
  blockAuthorsTooltip,
} from '../../../src/extension/blame/block-authors';
import type { BlameCommit, BlameLine } from '../../../src/extension/git/blame';

function commit(sha: string, author: string, email: string, time: number): BlameCommit {
  return {
    sha,
    uncommitted: false,
    author,
    authorEmail: email,
    authorTime: time,
    committer: author,
    committerEmail: email,
    committerTime: time,
    summary: sha,
    path: 'a.py',
  };
}

const alice1 = commit('a1', 'Alice Ng', 'alice@example.com', 100);
const alice2 = commit('a2', 'Alice N.', 'Alice@Example.com', 300);
const bob = commit('b1', 'Bob Okafor', 'bob@example.com', 200);
const carol = commit('c1', 'Carol Diaz', 'carol@example.com', 400);
const uncommitted: BlameCommit = { ...commit('0'.repeat(40), '', '', 500), uncommitted: true };

const blame = (commits: BlameCommit[]): BlameLine[] =>
  commits.map((c, index) => ({ commit: c, originalLine: index + 1 }));

const noBlankLines = () => false;

describe('blockAuthors', () => {
  it('counts lines per person by email, most lines first, with their latest name', () => {
    const lines = blame([alice1, bob, alice2, alice1, bob, carol]);
    const block = blockAuthors(lines, 0, 5, noBlankLines, undefined);
    expect(block.authors).toEqual([
      { name: 'Alice N.', lines: 3, you: false },
      { name: 'Bob Okafor', lines: 2, you: false },
      { name: 'Carol Diaz', lines: 1, you: false },
    ]);
    expect(blockAuthorsTitle(block)).toBe('Alice N. +2');
  });

  it('only counts the block, skips blank lines, and puts the more recent person first on a tie', () => {
    const lines = blame([carol, alice1, bob, bob, alice1, carol]);
    const block = blockAuthors(lines, 1, 4, (line) => line === 3, undefined);
    expect(block.authors.map((a) => [a.name, a.lines])).toEqual([
      ['Alice Ng', 2],
      ['Bob Okafor', 1],
    ]);
    const tie = blockAuthors(blame([alice1, bob]), 0, 1, noBlankLines, undefined);
    expect(tie.authors.map((a) => a.name)).toEqual(['Bob Okafor', 'Alice Ng']);
  });

  it('marks uncommitted lines with "*" without counting them for anyone', () => {
    const block = blockAuthors(blame([bob, uncommitted, bob]), 0, 2, noBlankLines, undefined);
    expect(block).toMatchObject({ uncommitted: 1, authors: [{ name: 'Bob Okafor', lines: 2 }] });
    expect(blockAuthorsTitle(block)).toBe('Bob Okafor · edited');
    expect(blockAuthorsTooltip(block)).toBe(
      'Last changed by Bob Okafor (2 lines).\nUncommitted changes in 1 line.\nClick to show file blame.',
    );
  });

  it('says "You" for the user\'s own lines and for code that is all new', () => {
    const mine = blockAuthors(blame([bob, bob]), 0, 1, noBlankLines, 'BOB@example.com');
    expect(blockAuthorsTitle(mine)).toBe('You');
    const fresh = blockAuthors(blame([uncommitted, uncommitted]), 0, 1, noBlankLines, undefined);
    expect(blockAuthorsTitle(fresh)).toBe('You · edited');
  });

  it('has no title for a block without lines', () => {
    const block = blockAuthors(blame([bob]), 3, 5, noBlankLines, undefined);
    expect(blockAuthorsTitle(block)).toBeUndefined();
  });
});
