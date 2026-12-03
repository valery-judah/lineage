import { describe, expect, it } from 'vitest';
import { matchingLine } from '../../../src/engine/line/matching-line';

const before = ['import os', '', 'def a():', '    return 1', '', 'def b():', '    return 2'];

describe('matchingLine', () => {
  it('keeps the line when nothing changed', () => {
    expect(matchingLine(before, before, 3)).toBe(3);
  });

  it('moves an unchanged line down by the lines added above it', () => {
    const after = ['import os', 'import sys', 'import re', ...before.slice(1)];
    expect(matchingLine(before, after, 5)).toBe(7);
    expect(matchingLine(before, after, 0)).toBe(0);
  });

  it('moves an unchanged line up by the lines removed above it', () => {
    const after = before.slice(2);
    expect(matchingLine(before, after, 5)).toBe(3);
  });

  it('keeps the place of a line inside a changed block', () => {
    const after = [...before.slice(0, 2), 'def a(x):', '    return x', ...before.slice(4)];
    expect(matchingLine(before, after, 2)).toBe(2);
    expect(matchingLine(before, after, 3)).toBe(3);
  });

  it('goes to the last new line of a block that got shorter', () => {
    const after = [...before.slice(0, 2), 'a = lambda: 1', ...before.slice(4)];
    expect(matchingLine(before, after, 3)).toBe(2);
    expect(matchingLine(before, after, 5)).toBe(4);
  });

  it('goes to the line after a removed block', () => {
    const after = [...before.slice(0, 2), ...before.slice(5)];
    expect(matchingLine(before, after, 3)).toBe(2);
  });

  it('stays inside the new version', () => {
    expect(matchingLine(before, ['import os'], 6)).toBe(0);
    expect(matchingLine(before, [], 3)).toBe(0);
    expect(matchingLine(before, before, 40)).toBe(6);
  });
});
