import { describe, expect, it } from 'vitest';
import {
  diffSplit,
  fileListWidth,
  graphDetailsSplit,
  graphPanelWidth,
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

describe('graphDetailsSplit', () => {
  it('is the pointer’s share of the height, between 15% and 85%', () => {
    expect(graphDetailsSplit(120, 400)).toBe(0.3);
    expect(graphDetailsSplit(5, 400)).toBe(0.15);
    expect(graphDetailsSplit(395, 400)).toBe(0.85);
  });
});

describe('graphPanelWidth', () => {
  it('follows the pointer', () => {
    expect(graphPanelWidth('graphBranchesWidth', 250.6, 1000)).toBe(251);
  });

  it('keeps each panel at its smallest width and leaves 240px for the commits', () => {
    expect(graphPanelWidth('graphBranchesWidth', 20, 1000)).toBe(100);
    expect(graphPanelWidth('graphDetailsWidth', 20, 1000)).toBe(160);
    expect(graphPanelWidth('graphDetailsWidth', 900, 1000)).toBe(760);
  });
});

describe('validPaneSizes', () => {
  it('keeps sizes within the limits', () => {
    expect(
      validPaneSizes({
        fileListWidth: 320,
        diffSplit: 0.6,
        graphBranchesWidth: 210.4,
        graphDetailsWidth: 400,
        graphDetailsSplit: 0.3,
      }),
    ).toEqual({
      fileListWidth: 320,
      diffSplit: 0.6,
      graphBranchesWidth: 210,
      graphDetailsWidth: 400,
      graphDetailsSplit: 0.3,
    });
  });

  it('leaves out sizes that are missing, of the wrong type, or out of the limits', () => {
    expect(validPaneSizes(undefined)).toEqual({});
    expect(validPaneSizes({ fileListWidth: '300', diffSplit: 0.95 })).toEqual({});
    expect(validPaneSizes({ fileListWidth: 50, diffSplit: Number.NaN })).toEqual({});
    expect(
      validPaneSizes({ graphBranchesWidth: 90, graphDetailsWidth: 150, graphDetailsSplit: 0.9 }),
    ).toEqual({});
  });
});

describe('paneSizeStyles', () => {
  it('turns the sizes into CSS values, and leaves the default ones undefined', () => {
    expect(
      paneSizeStyles({
        fileListWidth: 300,
        diffSplit: 0.4,
        graphBranchesWidth: 200,
        graphDetailsWidth: 350,
        graphDetailsSplit: 0.25,
      }),
    ).toEqual({
      '--file-list-width': '300px',
      '--diff-split': '40%',
      '--graph-branches-width': '200px',
      '--graph-details-width': '350px',
      '--graph-details-split': '25%',
    });
    expect(paneSizeStyles({})).toEqual({
      '--file-list-width': undefined,
      '--diff-split': undefined,
      '--graph-branches-width': undefined,
      '--graph-details-width': undefined,
      '--graph-details-split': undefined,
    });
  });
});
