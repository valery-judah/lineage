// How much of each file's uncommitted change is staged, from three `git diff -U0` outputs:
// HEAD → working tree (the blocks), HEAD → index (staged), and index → working tree (unstaged).
// No VS Code imports, so it can be tested on its own.
import type { StagedCount } from '../../protocol/messages';
import { unquotePath } from '../git/blame';

/** One hunk of a diff without context lines: "@@ -oldStart,oldCount +newStart,newCount @@". */
export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

/** "a/src/x.py" or "\"b/sp\\303\\244ce.py\"" → the path without its "a/" or "b/". */
function diffPath(value: string): string | undefined {
  if (value === '/dev/null') return undefined;
  const path = unquotePath(value);
  return /^[ab]\//.test(path) ? path.slice(2) : path;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * The hunks of each file in a `git diff -U0 --src-prefix=a/ --dst-prefix=b/` output, by path (the
 * new path; the old one for a deleted file). Binary files have no hunks and aren't listed.
 */
export function parseDiffHunks(output: string): Map<string, Hunk[]> {
  const files = new Map<string, Hunk[]>();
  const lines = output.split('\n');
  let oldPath: string | undefined;
  let hunks: Hunk[] | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (line.startsWith('diff --git ')) {
      oldPath = undefined;
      hunks = undefined;
    } else if (line.startsWith('--- ') && !hunks) {
      oldPath = diffPath(line.slice(4));
    } else if (line.startsWith('+++ ') && !hunks) {
      const path = diffPath(line.slice(4)) ?? oldPath;
      if (path !== undefined) {
        hunks = [];
        files.set(path, hunks);
      }
    } else if (hunks) {
      const match = HUNK_HEADER.exec(line);
      if (!match) continue;
      const hunk = {
        oldStart: Number(match[1]),
        oldCount: match[2] === undefined ? 1 : Number(match[2]),
        newStart: Number(match[3]),
        newCount: match[4] === undefined ? 1 : Number(match[4]),
      };
      hunks.push(hunk);
      // Skip the hunk's lines, so a removed line such as "-- x" isn't read as a header.
      let remaining = hunk.oldCount + hunk.newCount;
      while (remaining > 0 && i + 1 < lines.length) {
        const next = lines[i + 1] as string;
        if (next.startsWith('-') || next.startsWith('+')) remaining--;
        else if (!next.startsWith('\\')) break;
        i++;
      }
    }
  }
  return files;
}

/**
 * Lines `start`, `count` of a hunk header as a span of line boundaries: lines 3–4 ("3,2") are
 * 2..4, and an insertion after line 4 ("4,0") is the empty span 4..4.
 */
function span(start: number, count: number): { from: number; to: number } {
  const from = count > 0 ? start - 1 : start;
  return { from, to: from + count };
}

function overlaps(a: { from: number; to: number }, b: { from: number; to: number }): boolean {
  if (a.from === a.to) return b.from <= a.from && a.from <= b.to;
  if (b.from === b.to) return a.from <= b.from && b.from <= a.to;
  return a.from < b.to && b.from < a.to;
}

/**
 * Sorts the file's blocks (HEAD → working tree hunks) by where their changes are: a block is
 * staged when the index has all of it (a staged hunk touches its lines in HEAD, and no unstaged
 * hunk touches its lines in the working tree), and partly staged when both kinds touch it.
 */
export function stagedCount(
  blocks: readonly Hunk[],
  staged: readonly Hunk[],
  unstaged: readonly Hunk[],
): StagedCount {
  let fully = 0;
  let partly = 0;
  for (const block of blocks) {
    const inHead = span(block.oldStart, block.oldCount);
    const inWorkingTree = span(block.newStart, block.newCount);
    const hasStaged = staged.some((hunk) => overlaps(inHead, span(hunk.oldStart, hunk.oldCount)));
    const hasUnstaged = unstaged.some((hunk) =>
      overlaps(inWorkingTree, span(hunk.newStart, hunk.newCount)),
    );
    if (hasStaged && hasUnstaged) partly++;
    else if (hasStaged) fully++;
  }
  return { blocks: blocks.length, staged: fully, partly };
}

/** The staged counts of every file with uncommitted changes, by path. */
export function stagedCounts(
  headToWorkingTree: string,
  headToIndex: string,
  indexToWorkingTree: string,
): Map<string, StagedCount> {
  const blocks = parseDiffHunks(headToWorkingTree);
  const staged = parseDiffHunks(headToIndex);
  const unstaged = parseDiffHunks(indexToWorkingTree);
  const counts = new Map<string, StagedCount>();
  for (const [path, fileBlocks] of blocks) {
    if (fileBlocks.length === 0) continue;
    counts.set(path, stagedCount(fileBlocks, staged.get(path) ?? [], unstaged.get(path) ?? []));
  }
  return counts;
}
