import { describe, expect, it } from 'vitest';
import {
  filtersHideCommits,
  graphLogArgs,
  parseGraphRefs,
} from '../../../src/extension/graph/graph-git';

describe('graphLogArgs', () => {
  it('reads every branch, remote branch, and tag without filters', () => {
    const args = graphLogArgs({}, 500);
    expect(args).toContain('--date-order');
    expect(args).toContain('--max-count=500');
    expect(args.slice(-5)).toEqual(['--branches', '--remotes', '--tags', 'HEAD', '--']);
  });

  it('turns the filters into git log options', () => {
    const args = graphLogArgs(
      { text: 'fix', author: 'Bob (B)', since: '7 days ago', ref: 'main', path: 'src' },
      100,
    );
    expect(args).toEqual(
      expect.arrayContaining([
        '--grep=fix',
        '--regexp-ignore-case',
        '--fixed-strings',
        '--author=Bob \\(B\\)',
        '--since=7 days ago',
      ]),
    );
    expect(args.slice(-3)).toEqual(['main', '--', 'src']);
  });

  it('uses regular expressions and case when asked', () => {
    const args = graphLogArgs({ text: 'fix.*', regex: true, matchCase: true }, 10);
    expect(args).toContain('--extended-regexp');
    expect(args).not.toContain('--regexp-ignore-case');
  });
});

describe('filtersHideCommits', () => {
  it('is true for filters that leave out commits between the ones shown', () => {
    expect(filtersHideCommits({ ref: 'main', since: '1 day ago' })).toBe(false);
    expect(filtersHideCommits({ text: 'x' })).toBe(true);
    expect(filtersHideCommits({ author: 'Bob' })).toBe(true);
    expect(filtersHideCommits({ path: 'a.py' })).toBe(true);
  });
});

describe('parseGraphRefs', () => {
  it('reads branches, remote branches, and tags, with annotated tags at their commit', () => {
    const output = [
      'aaa\x1f\x1frefs/heads/main',
      'bbb\x1f\x1frefs/heads/feature/x',
      'ccc\x1f\x1frefs/remotes/origin/main',
      'ccc\x1f\x1frefs/remotes/origin/HEAD',
      'ddd\x1feee\x1frefs/tags/v1.0.0',
    ].join('\n');
    expect(parseGraphRefs(output, 'main')).toEqual([
      { name: 'main', kind: 'branch', sha: 'aaa', current: true },
      { name: 'feature/x', kind: 'branch', sha: 'bbb' },
      { name: 'origin/main', kind: 'remote', sha: 'ccc' },
      { name: 'v1.0.0', kind: 'tag', sha: 'eee' },
    ]);
  });
});
