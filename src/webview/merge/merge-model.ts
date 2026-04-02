// The merge tool's rules: what each block's buttons do to the result, and which blocks are
// still open. No CodeMirror, so it can be tested on its own.
import type { MergeViewChunk, MergeViewData, TextRangeData } from '../../protocol/messages';

export type MergeSide = 'ours' | 'theirs';

/**
 * One side of a block: `none` when that side didn't change it, `pending` until its change is
 * applied or ignored.
 */
export type SideState = 'none' | 'pending' | 'applied' | 'ignored';

export interface ChunkFlags {
  ours: SideState;
  theirs: SideState;
  /** The block's text in the result was edited by hand, which resolves it. */
  edited: boolean;
}

/** A block of the result: where it is (offsets in the result) and how far it's resolved. */
export interface ResultChunk extends ChunkFlags {
  from: number;
  to: number;
}

export function otherSide(side: MergeSide): MergeSide {
  return side === 'ours' ? 'theirs' : 'ours';
}

export function isResolved(flags: ChunkFlags): boolean {
  return flags.edited || (flags.ours !== 'pending' && flags.theirs !== 'pending');
}

/** The block's text in one version. */
export function chunkText(
  data: MergeViewData,
  chunk: MergeViewChunk,
  version: 'base' | MergeSide,
): string {
  const text =
    version === 'base' ? data.base : version === 'ours' ? data.oursText : data.theirsText;
  const range: TextRangeData = chunk[version];
  return text.slice(range.start, range.end);
}

function startFlags(chunk: MergeViewChunk): ChunkFlags {
  return {
    ours: chunk.kind === 'theirs' ? 'none' : 'pending',
    theirs: chunk.kind === 'ours' ? 'none' : 'pending',
    edited: false,
  };
}

const APPLIED: ChunkFlags = { ours: 'applied', theirs: 'applied', edited: false };

/**
 * Applies one side's change to a block: the block's new text in the result, and its new flags.
 * The first side applied replaces the block's text (the common ancestor's); in a conflict, the
 * second side applied goes after the first. A change both sides made is applied once.
 */
export function acceptChange(
  data: MergeViewData,
  chunk: MergeViewChunk,
  flags: ChunkFlags,
  current: string,
  side: MergeSide,
): { text: string; flags: ChunkFlags } {
  const text = chunkText(data, chunk, side);
  if (chunk.kind === 'both')
    return { text, flags: { ...flags, ours: 'applied', theirs: 'applied' } };
  const appended =
    chunk.kind === 'conflict' && flags[otherSide(side)] === 'applied'
      ? joinBlocks(current, text)
      : text;
  return { text: appended, flags: { ...flags, [side]: 'applied' } };
}

/** `first` then `second`, with a line break between them when `first` has none at its end. */
function joinBlocks(first: string, second: string): string {
  return first === '' || first.endsWith('\n') || second === ''
    ? first + second
    : `${first}\n${second}`;
}

/** Leaves one side's change out of the result. A change both sides made is left out for both. */
export function ignoreChange(
  chunk: MergeViewChunk,
  flags: ChunkFlags,
  side: MergeSide,
): ChunkFlags {
  if (chunk.kind === 'both') return { ...flags, ours: 'ignored', theirs: 'ignored' };
  return { ...flags, [side]: 'ignored' };
}

/** Merges a conflict the way Lineage found (word by word, or as import lists). */
export function resolveChunk(
  chunk: MergeViewChunk,
): { text: string; flags: ChunkFlags } | undefined {
  return chunk.resolution && { text: chunk.resolution.text, flags: { ...APPLIED } };
}

/**
 * The result when the tool opens: the common ancestor, with the changes the settings apply
 * right away (blocks one side changed, and conflicts in import lists).
 */
export function startResult(data: MergeViewData): { text: string; chunks: ResultChunk[] } {
  let text = '';
  let position = 0;
  const chunks: ResultChunk[] = [];
  for (const chunk of data.chunks) {
    text += data.base.slice(position, chunk.base.start);
    let flags = startFlags(chunk);
    let blockText = chunkText(data, chunk, 'base');
    if (chunk.kind !== 'conflict' && data.applyNonConflicting) {
      blockText = chunkText(data, chunk, chunk.kind === 'theirs' ? 'theirs' : 'ours');
      flags = {
        ...flags,
        ...(flags.ours === 'pending' && { ours: 'applied' as const }),
        ...(flags.theirs === 'pending' && { theirs: 'applied' as const }),
      };
    } else if (chunk.resolution?.method === 'imports' && data.resolveImports) {
      blockText = chunk.resolution.text;
      flags = { ...APPLIED };
    }
    chunks.push({ ...flags, from: text.length, to: text.length + blockText.length });
    text += blockText;
    position = chunk.base.end;
  }
  return { text: text + data.base.slice(position), chunks };
}

/** Lines a block takes up: "a\nb\n" is 2, "" is 0, and "a" (at the end of a file) is 1. */
export function lineCount(text: string): number {
  if (text === '') return 0;
  let count = 0;
  for (const character of text) if (character === '\n') count++;
  return text.endsWith('\n') ? count : count + 1;
}

/** What's left to do, for the toolbar and for Apply. */
export interface MergeProgress {
  /** Conflicts not resolved yet. */
  conflicts: number;
  /** Changes of one side (or the same change of both) not applied or ignored yet. */
  changes: number;
  /** Open conflicts Lineage can merge. */
  simple: number;
}

export function mergeProgress(data: MergeViewData, flags: readonly ChunkFlags[]): MergeProgress {
  const progress: MergeProgress = { conflicts: 0, changes: 0, simple: 0 };
  for (const [index, chunk] of data.chunks.entries()) {
    const chunkFlags = flags[index];
    if (!chunkFlags || isResolved(chunkFlags)) continue;
    if (chunk.kind === 'conflict') {
      progress.conflicts++;
      if (chunk.resolution) progress.simple++;
    } else {
      progress.changes++;
    }
  }
  return progress;
}

/** "2 conflicts and 1 change left", "All changes are handled". */
export function progressText(progress: MergeProgress): string {
  const parts = [
    progress.conflicts > 0 &&
      (progress.conflicts === 1 ? '1 conflict' : `${progress.conflicts} conflicts`),
    progress.changes > 0 && (progress.changes === 1 ? '1 change' : `${progress.changes} changes`),
  ].filter(Boolean);
  return parts.length === 0 ? 'All changes are handled' : `${parts.join(' and ')} left`;
}
