import { describe, expect, it } from 'vitest';
import { mergeViewChunks } from '../../../src/extension/merge/merge-data';
import type { MergeViewData } from '../../../src/protocol/messages';
import {
  acceptChange,
  ignoreChange,
  isResolved,
  lineCount,
  mergeProgress,
  progressText,
  resolveChunk,
  startResult,
} from '../../../src/webview/merge/merge-model';

const base = 'a\nb\nc\nd\n';
const ours = 'a\nB1\nc\nd\n';
const theirs = 'a\nB2\nc\nD\n';

async function viewData(applyNonConflicting: boolean): Promise<MergeViewData> {
  const versions = { base, ours, theirs };
  return {
    path: 'x.txt',
    languageId: 'plaintext',
    ours: { version: { kind: 'branch', name: 'main' }, detail: 'main' },
    theirs: { version: { kind: 'branch', name: 'feature' }, detail: 'feature' },
    base,
    oursText: ours,
    theirsText: theirs,
    chunks: await mergeViewChunks(versions, 'plaintext'),
    applyNonConflicting,
    resolveImports: true,
  };
}

describe('startResult', () => {
  it('starts from the base, with block positions', async () => {
    const data = await viewData(false);
    const start = startResult(data);
    expect(start.text).toBe(base);
    expect(start.chunks.map(({ from, to }) => base.slice(from, to))).toEqual(['b\n', 'd\n']);
    expect(start.chunks.map(isResolved)).toEqual([false, false]);
  });

  it('applies changes only one side made when the setting is on', async () => {
    const data = await viewData(true);
    const start = startResult(data);
    expect(start.text).toBe('a\nb\nc\nD\n');
    expect(start.chunks[1]).toMatchObject({ ours: 'none', theirs: 'applied' });
    expect(mergeProgress(data, start.chunks)).toEqual({ conflicts: 1, changes: 0, simple: 0 });
  });
});

describe('acceptChange', () => {
  it('replaces the block, then adds the other side after it', async () => {
    const data = await viewData(false);
    const conflict = data.chunks[0];
    if (!conflict) throw new Error('no conflict');
    const start = startResult(data).chunks[0];
    if (!start) throw new Error('no block');
    const first = acceptChange(data, conflict, start, 'b\n', 'theirs');
    expect(first.text).toBe('B2\n');
    expect(isResolved(first.flags)).toBe(false);
    const second = acceptChange(data, conflict, first.flags, first.text, 'ours');
    expect(second.text).toBe('B2\nB1\n');
    expect(isResolved(second.flags)).toBe(true);
  });

  it('resolves a conflict when one side is applied and the other ignored', async () => {
    const data = await viewData(false);
    const conflict = data.chunks[0];
    const start = startResult(data).chunks[0];
    if (!conflict || !start) throw new Error('no conflict');
    const flags = ignoreChange(
      conflict,
      acceptChange(data, conflict, start, 'b\n', 'ours').flags,
      'theirs',
    );
    expect(flags).toMatchObject({ ours: 'applied', theirs: 'ignored' });
    expect(isResolved(flags)).toBe(true);
  });
});

describe('resolveChunk', () => {
  it('uses the word-by-word merge', async () => {
    const versions = { base: 'f(a, b)\n', ours: 'f(x, b)\n', theirs: 'f(a, y)\n' };
    const [chunk] = await mergeViewChunks(versions, 'plaintext');
    expect(chunk?.resolution).toEqual({ text: 'f(x, y)\n', method: 'words' });
    expect(chunk && resolveChunk(chunk)?.text).toBe('f(x, y)\n');
  });
});

describe('mergeViewChunks', () => {
  it('drops a merge that adds syntax errors', async () => {
    const versions = { base: 'f(a, b)\n', ours: 'f(x, b)\n', theirs: 'f(a, y)\n' };
    const check = async (text: string) => text.includes('y'); // "errors" in any text with y
    const [chunk] = await mergeViewChunks(versions, 'plaintext', check);
    expect(chunk?.resolution).toBeUndefined();
  });
});

describe('lineCount and progressText', () => {
  it('counts lines of a block', () => {
    expect(lineCount('')).toBe(0);
    expect(lineCount('a\nb\n')).toBe(2);
    expect(lineCount('a')).toBe(1);
  });

  it('says what is left', () => {
    expect(progressText({ conflicts: 2, changes: 1, simple: 0 })).toBe(
      '2 conflicts and 1 change left',
    );
    expect(progressText({ conflicts: 0, changes: 0, simple: 0 })).toBe('All changes are handled');
  });
});
