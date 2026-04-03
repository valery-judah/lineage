import { describe, expect, it } from 'vitest';
import { otherCommitter } from '../../../src/extension/text/people';
import { commitDescription } from '../../../src/extension/views/describe';

const bob = { author: 'Bob Okafor', authorEmail: 'bob@example.com' };

describe('commit descriptions', () => {
  it('starts with the tags', () => {
    const commit = { ...bob, committer: 'Bob Okafor', committerEmail: 'bob@example.com' };
    expect(commitDescription(commit, ['v1.0.0', 'v1.0.1'], 'last year')).toBe(
      'v1.0.0, v1.0.1 · Bob Okafor, last year',
    );
    expect(commitDescription(commit, [], 'last year')).toBe('Bob Okafor, last year');
  });

  it('marks commits someone else made', () => {
    const picked = { ...bob, committer: 'Carol Diaz', committerEmail: 'carol@example.com' };
    expect(otherCommitter(picked)).toBe(true);
    expect(commitDescription(picked, [], '10 months ago')).toBe('Bob Okafor*, 10 months ago');
  });

  it('does not mark the same person with a differently written email', () => {
    const same = { ...bob, committer: 'Bob Okafor', committerEmail: 'Bob@Example.com' };
    expect(otherCommitter(same)).toBe(false);
    expect(otherCommitter({ ...bob, committer: '', committerEmail: '' })).toBe(false);
  });
});
