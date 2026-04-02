import { describe, expect, it } from 'vitest';
import { committedLines } from '../../../src/extension/views/committed-lines';

const committed = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

describe('committedLines', () => {
  it('maps lines of an unchanged file to themselves', () => {
    expect(committedLines(committed, committed, { start: 2, end: 5 })).toEqual({
      range: { start: 2, end: 5 },
      uncommitted: false,
    });
  });

  it('follows lines moved down by new lines above them', () => {
    const edited = ['new 1', 'new 2', ...committed];
    expect(committedLines(committed, edited, { start: 4, end: 6 })).toEqual({
      range: { start: 2, end: 4 },
      uncommitted: false,
    });
  });

  it('leaves new lines out, and says the selection has uncommitted changes', () => {
    const edited = ['a', 'b', 'c', 'new', 'd', 'e', 'f', 'g', 'h'];
    expect(committedLines(committed, edited, { start: 2, end: 5 })).toEqual({
      range: { start: 2, end: 4 },
      uncommitted: true,
    });
    expect(committedLines(committed, edited, { start: 3, end: 4 })).toEqual({
      uncommitted: true,
    });
  });

  it('maps a changed line to the line it replaced', () => {
    const edited = ['a', 'b', 'C', 'd', 'e', 'f', 'g', 'h'];
    expect(committedLines(committed, edited, { start: 2, end: 3 })).toEqual({
      range: { start: 2, end: 3 },
      uncommitted: true,
    });
  });

  it('counts lines removed between selected lines, but not next to them', () => {
    const edited = ['a', 'b', 'c', 'f', 'g', 'h'];
    // d and e were removed between c and f: c and f cover them; f and g don't.
    expect(committedLines(committed, edited, { start: 2, end: 4 })).toEqual({
      range: { start: 2, end: 6 },
      uncommitted: true,
    });
    expect(committedLines(committed, edited, { start: 3, end: 5 })).toEqual({
      range: { start: 5, end: 7 },
      uncommitted: false,
    });
  });
});
