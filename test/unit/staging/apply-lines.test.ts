import { describe, expect, it } from 'vitest';
import { applyLines, splitKeepingEndings } from '../../../src/extension/staging/apply-lines';

const all = (count: number) => Array.from({ length: count }, (_, i) => i);

// index:   a b c d e      working copy:   a B c x d     (b → B, x added, e removed)
const index = 'a\nb\nc\nd\ne\n';
const working = 'a\nB\nc\nx\nd\n';

describe('splitKeepingEndings', () => {
  it('keeps each line ending, so joining gives the text back', () => {
    expect(splitKeepingEndings('a\r\nb\nc')).toEqual(['a\r\n', 'b\n', 'c']);
    expect(splitKeepingEndings('a\n\n')).toEqual(['a\n', '\n']);
    expect(splitKeepingEndings('')).toEqual([]);
  });
});

describe('applyLines forward (staging)', () => {
  it('applies nothing when nothing is picked', () => {
    expect(applyLines(index, working, { before: [], after: [] }, 'forward')).toBe(index);
  });

  it('applies everything when every line is picked', () => {
    expect(applyLines(index, working, { before: all(5), after: all(5) }, 'forward')).toBe(working);
  });

  it('stages one modified line (its old and new version)', () => {
    expect(applyLines(index, working, { before: [1], after: [1] }, 'forward')).toBe(
      'a\nB\nc\nd\ne\n',
    );
  });

  it('stages only an added line', () => {
    expect(applyLines(index, working, { before: [], after: [3] }, 'forward')).toBe(
      'a\nb\nc\nx\nd\ne\n',
    );
  });

  it('stages only a removed line', () => {
    expect(applyLines(index, working, { before: [4], after: [] }, 'forward')).toBe('a\nb\nc\nd\n');
  });

  it('stages the new line without removing the old one when only the new one is picked', () => {
    expect(applyLines(index, working, { before: [], after: [1] }, 'forward')).toBe(
      'a\nb\nB\nc\nd\ne\n',
    );
  });

  it('ignores picked lines that are unchanged', () => {
    expect(applyLines(index, working, { before: [0, 2], after: [0, 2] }, 'forward')).toBe(index);
  });
});

describe('applyLines reverse (discarding, unstaging)', () => {
  it('keeps everything when nothing is picked', () => {
    expect(applyLines(index, working, { before: [], after: [] }, 'reverse')).toBe(working);
  });

  it('undoes everything when every line is picked', () => {
    expect(applyLines(index, working, { before: all(5), after: all(5) }, 'reverse')).toBe(index);
  });

  it('undoes one modified line', () => {
    expect(applyLines(index, working, { before: [1], after: [1] }, 'reverse')).toBe(
      'a\nb\nc\nx\nd\n',
    );
  });

  it('brings back a removed line', () => {
    expect(applyLines(index, working, { before: [4], after: [] }, 'reverse')).toBe(
      'a\nB\nc\nx\nd\ne\n',
    );
  });
});

describe('line endings', () => {
  it('keeps each side’s line endings for unchanged lines', () => {
    // The index has LF; the working copy has CRLF (as with core.autocrlf). Only line 1 changed.
    const crlf = 'a\r\nB\r\nc\r\n';
    expect(applyLines('a\nb\nc\n', crlf, { before: [1], after: [1] }, 'forward')).toBe(
      'a\nB\r\nc\n',
    );
    expect(applyLines('a\nb\nc\n', crlf, { before: [1], after: [1] }, 'reverse')).toBe(
      'a\r\nb\nc\r\n',
    );
  });

  it('adds a line ending to an old last line when lines are added after it', () => {
    expect(applyLines('a\nb', 'a\nb\nc', { before: [], after: [2] }, 'forward')).toBe('a\nb\nc');
  });

  it('handles empty files', () => {
    expect(applyLines('', 'a\nb\n', { before: [], after: [0] }, 'forward')).toBe('a\n');
    expect(applyLines('a\n', '', { before: [0], after: [] }, 'forward')).toBe('');
  });
});
