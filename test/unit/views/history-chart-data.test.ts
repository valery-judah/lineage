import { describe, expect, it } from 'vitest';
import type { FileRevision } from '../../../src/extension/git/log';
import { chartCommit } from '../../../src/extension/views/history-chart-data';

const revision: FileRevision = {
  sha: 'a'.repeat(40),
  parents: ['b'.repeat(40)],
  author: 'Alice Ng',
  authorEmail: 'alice@example.com',
  authorTime: Date.UTC(2025, 0, 6, 9, 30),
  committer: 'Bob Okafor',
  committerEmail: 'bob@example.com',
  committerTime: Date.UTC(2025, 0, 8, 12, 0),
  summary: 'Rename utils.py to strings.py',
  status: 'R',
  path: 'src/strings.py',
  previousPath: 'src/utils.py',
};

describe('chartCommit', () => {
  it('uses the author date, the line counts, and the path before a rename', () => {
    const commit = chartCommit(
      revision,
      { added: 3, deleted: 1 },
      { locale: 'en-US', source: 'authored', format: 'YYYY-MM-DD' },
    );
    expect(commit).toEqual({
      sha: revision.sha,
      author: 'Alice Ng',
      authorEmail: 'alice@example.com',
      time: revision.authorTime,
      date: expect.stringMatching(/^2025-01-0[56]$/),
      summary: 'Rename utils.py to strings.py',
      added: 3,
      deleted: 1,
      status: 'R',
      renamedFrom: 'src/utils.py',
    });
  });

  it('uses the commit date when asked, and marks binary files', () => {
    const commit = chartCommit(
      { ...revision, status: 'M', previousPath: 'src/strings.py' },
      { added: 0, deleted: 0, binary: true },
      { locale: 'en-US', source: 'committed', format: '' },
    );
    expect(commit.time).toBe(revision.committerTime);
    expect(commit.binary).toBe(true);
    expect(commit.renamedFrom).toBeUndefined();
  });

  it('counts no lines for a commit git did not count', () => {
    const commit = chartCommit(revision, undefined, {
      locale: 'en-US',
      source: 'authored',
      format: '',
    });
    expect([commit.added, commit.deleted, commit.binary]).toEqual([0, 0, undefined]);
  });
});
