import { describe, expect, it } from 'vitest';
import { blameEditedText } from '../../../src/extension/blame/edited-text';
import {
  type BlameCommit,
  type ParsedBlame,
  UNCOMMITTED_SHA,
} from '../../../src/extension/git/blame';

const now = Date.parse('2026-12-02T12:00:00Z');

function commit(sha: string): BlameCommit {
  return {
    sha: sha.padEnd(40, '0'),
    uncommitted: false,
    author: 'Alice Ng',
    authorEmail: 'alice@example.com',
    authorTime: now,
    committer: 'Alice Ng',
    committerEmail: 'alice@example.com',
    committerTime: now,
    summary: `commit ${sha}`,
    path: 'a.py',
  };
}

/** Blame of a committed file whose lines all come from one commit. */
function committed(text: string[], sha = 'a'): ParsedBlame {
  const blamed = commit(sha);
  return {
    text,
    lines: text.map((_, index) => ({ commit: blamed, originalLine: index + 1 })),
    commits: new Map([[blamed.sha, blamed]]),
  };
}

/** Which lines are uncommitted, as 1-based line numbers. */
function uncommittedLines(blame: { lines: { commit: BlameCommit }[] }): number[] {
  return blame.lines.flatMap((line, index) => (line.commit.uncommitted ? [index + 1] : []));
}

describe('blameEditedText', () => {
  it('marks the same added blank lines as VS Code', () => {
    const before = committed(['def a():', '    return 1', '', '', 'def b():', '    return 2']);
    const text = 'def a():\n    return 1\n\n\n\n\ndef b():\n    return 2\n';
    const blame = blameEditedText(before, text, 'a.py', now);
    // `git blame --contents` marks lines 5 and 6; VS Code's gutter marks lines 4 and 5.
    expect(uncommittedLines(blame)).toEqual([4, 5]);
    expect(blame.lines).toHaveLength(8);
    expect(blame.lines.map((line) => line.originalLine)).toEqual([1, 2, 3, 4, 5, 4, 5, 6]);
  });

  it('keeps the blame of unchanged lines and marks changed ones', () => {
    const first = commit('a');
    const second = commit('b');
    const before: ParsedBlame = {
      text: ['x = 1', 'y = 2', 'z = 3'],
      lines: [
        { commit: first, originalLine: 1 },
        { commit: second, originalLine: 2 },
        { commit: first, originalLine: 3 },
      ],
      commits: new Map([
        [first.sha, first],
        [second.sha, second],
      ]),
    };
    const blame = blameEditedText(before, 'x = 1\ny = 20\nz = 3\nw = 4\n', 'a.py', now);
    expect(blame.lines.map((line) => line.commit.sha)).toEqual([
      first.sha,
      UNCOMMITTED_SHA,
      first.sha,
      UNCOMMITTED_SHA,
    ]);
    expect(blame.lines[1]?.commit).toMatchObject({
      uncommitted: true,
      summary: 'Uncommitted changes',
      authorTime: now,
      path: 'a.py',
    });
    // Only the commits that still name a line.
    expect([...blame.commits.keys()]).toEqual([first.sha, UNCOMMITTED_SHA]);
  });

  it("doesn't count CRLF line endings as changes", () => {
    const before = committed(['a', 'b']);
    expect(uncommittedLines(blameEditedText(before, 'a\r\nb\r\n', 'a.py', now))).toEqual([]);
    expect(uncommittedLines(blameEditedText(before, 'a\r\n\r\nb\r\n', 'a.py', now))).toEqual([2]);
  });

  it('has no line after a final line break, as git blame', () => {
    const before = committed(['a']);
    expect(blameEditedText(before, 'a\n', 'a.py', now).lines).toHaveLength(1);
    expect(blameEditedText(before, 'a', 'a.py', now).lines).toHaveLength(1);
    expect(blameEditedText(before, '', 'a.py', now).lines).toHaveLength(0);
  });
});
