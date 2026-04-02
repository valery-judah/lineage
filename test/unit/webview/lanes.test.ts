import { describe, expect, it } from 'vitest';
import { layoutLanes } from '../../../src/webview/graph/lanes';

describe('layoutLanes', () => {
  it('keeps a straight history in one lane', () => {
    const rows = layoutLanes([
      { sha: 'c', parents: ['b'] },
      { sha: 'b', parents: ['a'] },
      { sha: 'a', parents: [] },
    ]);
    expect(rows.map((row) => row.lane)).toEqual([0, 0, 0]);
    expect(rows[1]).toMatchObject({
      top: [{ from: 0, to: 0 }],
      bottom: [{ from: 0, to: 0 }],
      width: 1,
    });
    expect(rows[2]?.bottom).toEqual([]);
  });

  it('opens a lane for a merge’s second parent and closes it at the fork', () => {
    // m merges f into b; f and b both come from a.
    const rows = layoutLanes([
      { sha: 'm', parents: ['b', 'f'] },
      { sha: 'f', parents: ['a'] },
      { sha: 'b', parents: ['a'] },
      { sha: 'a', parents: [] },
    ]);
    expect(rows.map((row) => row.lane)).toEqual([0, 1, 0, 0]);
    expect(rows[0]?.bottom).toEqual([
      { from: 0, to: 0, color: 0 },
      { from: 0, to: 1, color: 1 },
    ]);
    expect(rows[1]?.bottom).toContainEqual({ from: 1, to: 1, color: 1 });
    // At b, f's line moves into b's lane, so a is drawn in lane 0 with one line.
    expect(rows[2]?.bottom).toEqual([
      { from: 1, to: 0, color: 1 },
      { from: 0, to: 0, color: 0 },
    ]);
    expect(rows[3]?.top).toEqual([{ from: 0, to: 0, color: 0 }]);
    expect(rows[3]?.width).toBe(1);
  });

  it('starts a new lane for a branch tip and keeps colors per line', () => {
    const rows = layoutLanes([
      { sha: 'x', parents: ['a'] },
      { sha: 'y', parents: ['a'] },
      { sha: 'a', parents: [] },
    ]);
    expect(rows.map((row) => row.lane)).toEqual([0, 1, 0]);
    expect(rows[1]?.color).not.toBe(rows[0]?.color);
    // y's parent is already waited for in lane 0: y's line joins it.
    expect(rows[1]?.bottom).toContainEqual({ from: 1, to: 0, color: 0 });
  });

  it('keeps the lane of a parent cut off by the limit', () => {
    const rows = layoutLanes([{ sha: 'b', parents: ['a'] }]);
    expect(rows[0]?.bottom).toEqual([{ from: 0, to: 0, color: 0 }]);
  });
});
