import { describe, expect, it } from 'vitest';
import {
  diffSplit,
  fileListWidth,
  paneSizeStyles,
  validPaneSizes,
} from '../../../src/protocol/pane-sizes';

describe('fileListWidth', () => {
  it('follows the pointer', () => {
    expect(fileListWidth(300.4, 1200)).toBe(300);
  });

  it('keeps the file list at least 120px wide and leaves 240px for the diffs', () => {
    expect(fileListWidth(40, 1200)).toBe(120);
    expect(fileListWidth(1100, 1200)).toBe(960);
  });
});

describe('diffSplit', () => {
  it('is the pointer’s share of the width', () => {
    expect(diffSplit(400, 1000)).toBe(0.4);
  });

  it('keeps each side at least 15% of the width', () => {
    expect(diffSplit(10, 1000)).toBe(0.15);
    expect(diffSplit(990, 1000)).toBe(0.85);
  });

  it('is half when the diff has no width', () => {
    expect(diffSplit(10, 0)).toBe(0.5);
  });
});

describe('validPaneSizes', () => {
  it('keeps sizes within the limits', () => {
    expect(validPaneSizes({ fileListWidth: 320, diffSplit: 0.6 })).toEqual({
      fileListWidth: 320,
      diffSplit: 0.6,
    });
  });

  it('leaves out sizes that are missing, of the wrong type, or out of the limits', () => {
    expect(validPaneSizes(undefined)).toEqual({});
    expect(validPaneSizes({ fileListWidth: '300', diffSplit: 0.95 })).toEqual({});
    expect(validPaneSizes({ fileListWidth: 50, diffSplit: Number.NaN })).toEqual({});
  });
});

describe('paneSizeStyles', () => {
  it('turns the sizes into CSS values, and leaves the default ones undefined', () => {
    expect(paneSizeStyles({ fileListWidth: 300, diffSplit: 0.4 })).toEqual({
      '--file-list-width': '300px',
      '--diff-split': '40%',
    });
    expect(paneSizeStyles({})).toEqual({
      '--file-list-width': undefined,
      '--diff-split': undefined,
    });
  });
});
