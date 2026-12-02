import { describe, expect, it } from 'vitest';
import type { ChangedFile } from '../../../src/extension/git/commits';
import {
  mergeEntries,
  mergeLabels,
  parentName,
  validView,
} from '../../../src/extension/revisions/merge-view';

const sha = '39e989e65424d1ace8930cac179dd7c730c3ff89';
const parents = [
  'd3d6163aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  '1839341bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
];
const againstFirst: ChangedFile[] = [{ status: 'M', path: 'config.py', added: 3, deleted: 0 }];
const againstSecond: ChangedFile[] = [
  { status: 'M', path: 'config.py', added: 3, deleted: 0 },
  { status: 'A', path: 'payments.py', added: 10, deleted: 0 },
];

describe('mergeEntries', () => {
  it('compares with one parent and marks the resolved files', () => {
    const entries = mergeEntries(sha, parents, 1, [undefined, againstSecond], ['config.py']);
    expect(
      entries.map((entry) => [entry.file.path, entry.file.resolved, entry.parentIndex]),
    ).toEqual([
      ['config.py', true, 1],
      ['payments.py', undefined, 1],
    ]);
  });

  it('lists each resolved file once per parent', () => {
    const entries = mergeEntries(
      sha,
      parents,
      'resolutions',
      [againstFirst, againstSecond],
      ['config.py'],
    );
    expect(entries.map((entry) => entry.parentIndex)).toEqual([0, 1]);
    expect(entries[1]?.file).toMatchObject({
      path: 'config.py',
      resolved: true,
      against: 'second parent',
      againstDetail: 'Compared with the second parent, 1839341',
      beforeLabel: '39e989e^2',
    });
  });

  it('skips a parent the resolved file is the same in', () => {
    const entries = mergeEntries(sha, parents, 'resolutions', [[], againstSecond], ['config.py']);
    expect(entries.map((entry) => entry.parentIndex)).toEqual([1]);
  });
});

describe('merge view helpers', () => {
  it('names parents', () => {
    expect([0, 1, 5].map(parentName)).toEqual(['first parent', 'second parent', 'parent 6']);
  });

  it('falls back to the first parent for a parent the merge lacks', () => {
    expect(validView(1, 2)).toBe(1);
    expect(validView(2, 2)).toBe(0);
    expect(validView(-1, 2)).toBe(0);
    expect(validView('resolutions', 2)).toBe('resolutions');
  });

  it('labels the two sides', () => {
    expect(mergeLabels(sha, 1)).toEqual({ before: '39e989e^2', after: '39e989e' });
    expect(mergeLabels(sha, 'resolutions')).toEqual({ before: 'each parent', after: '39e989e' });
  });
});
