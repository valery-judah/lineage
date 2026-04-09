import { describe, expect, it } from 'vitest';
import type { OutlineChange } from '../../../src/protocol/messages';
import { outlineTag, outlineTitle, visibleOutline } from '../../../src/webview/diff/outline-items';

const item = (fields: Partial<OutlineChange> & Pick<OutlineChange, 'name'>): OutlineChange => ({
  kind: 'function',
  status: 'changed',
  changes: 1,
  formatting: 0,
  after: { startLine: 0, endLine: 3 },
  target: { side: 'after', line: 0 },
  depth: 0,
  ...fields,
});

describe('visibleOutline', () => {
  const outline = [
    item({ name: 'Shape', kind: 'class', changes: 0, formatting: 1 }),
    item({ name: 'area', kind: 'method', depth: 1, changes: 0, formatting: 1 }),
    item({ name: 'Order', kind: 'class', changes: 1 }),
    item({ name: 'total', kind: 'method', depth: 1, status: 'moved', changes: 0 }),
    item({ name: 'helper', status: 'added' }),
  ];

  it('leaves out definitions with only formatting changes while formatting is hidden', () => {
    expect(visibleOutline(outline, false).map((i) => i.name)).toEqual(['Order', 'total', 'helper']);
    expect(visibleOutline(outline, true).map((i) => i.name)).toEqual([
      'Shape',
      'area',
      'Order',
      'total',
      'helper',
    ]);
  });

  it('keeps the class of a listed method', () => {
    const nested = [
      item({ name: 'Shape', kind: 'class', changes: 0 }),
      item({ name: 'area', kind: 'method', depth: 1, status: 'added' }),
    ];
    expect(visibleOutline(nested, false).map((i) => i.name)).toEqual(['Shape', 'area']);
  });
});

describe('outline labels', () => {
  it('tags what happened', () => {
    expect(outlineTag(item({ name: 'f' }))).toBe('modified');
    expect(outlineTag(item({ name: 'f', status: 'removed' }))).toBe('removed');
    expect(outlineTag(item({ name: 'g', previousName: 'f' }))).toBe('renamed');
    expect(outlineTag(item({ name: 'f', changes: 0, formatting: 2 }))).toBe('formatting');
  });

  it('has no tag for a class listed only for its methods', () => {
    expect(outlineTag(item({ name: 'Shape', kind: 'class', changes: 0 }))).toBeUndefined();
  });

  it('describes the item in its tooltip', () => {
    expect(outlineTitle(item({ name: 'total', kind: 'method', changes: 2 }))).toBe(
      'Method total: 2 changes, lines 1–4',
    );
    expect(
      outlineTitle(
        item({
          name: 'area',
          status: 'moved',
          changes: 0,
          before: { startLine: 9, endLine: 9 },
          after: { startLine: 2, endLine: 2 },
        }),
      ),
    ).toBe('Function area: moved, line 3 (was line 10)');
    expect(
      outlineTitle(
        item({
          name: 'old',
          status: 'removed',
          after: undefined,
          before: { startLine: 4, endLine: 8 },
        }),
      ),
    ).toBe('Function old: removed, lines 5–9');
  });
});
