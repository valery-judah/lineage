// Three-way merge of a file's versions: the common ancestor (base), ours, and theirs. Finds the
// places where one side, the other, or both changed the base, and merges conflicts word by word
// or as import lists when the two sides' edits don't overlap.
// No VS Code imports, so it can be tested on its own.
import { diffLines, type LineHunk } from '../../engine/line/histogram';
import { lcs } from '../../engine/match/sequences';
import { splitKeepingEndings } from '../staging/apply-lines';

/**
 * Who changed the base in a chunk: one side, both in the same way, or both differently (a
 * conflict).
 */
export type ChunkKind = 'ours' | 'theirs' | 'both' | 'conflict';

/** Items `start` to `end` (exclusive) of a sequence: lines, tokens, or characters. */
export interface Span {
  start: number;
  end: number;
}

export interface SequenceChunk {
  kind: ChunkKind;
  base: Span;
  ours: Span;
  theirs: Span;
}

type Side = 'ours' | 'theirs';

interface SideHunk extends LineHunk {
  side: Side;
}

/**
 * Splits three versions into chunks where ours, theirs, or both changed the base, in order.
 * Unchanged items between chunks are the same in all three.
 *
 * With `touching`, changes that only touch (one ends where the other starts) are one chunk, as
 * Git does for lines. Without it, only changes that overlap are, plus insertions at the same
 * place: word-level merging uses that.
 */
export function mergeSequences(
  base: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
  diff: (a: readonly string[], b: readonly string[]) => LineHunk[],
  touching: boolean,
): SequenceChunk[] {
  const hunks: SideHunk[] = [
    ...diff(base, ours).map((hunk) => ({ ...hunk, side: 'ours' as const })),
    ...diff(base, theirs).map((hunk) => ({ ...hunk, side: 'theirs' as const })),
  ].sort((a, b) => a.beforeStart - b.beforeStart || a.beforeEnd - b.beforeEnd);

  const chunks: SequenceChunk[] = [];
  // Position in the side minus position in the base, after the chunks so far.
  const delta: Record<Side, number> = { ours: 0, theirs: 0 };
  let index = 0;
  while (index < hunks.length) {
    const first = hunks[index] as SideHunk;
    const group = [first];
    const start = first.beforeStart;
    let end = first.beforeEnd;
    index++;
    for (; index < hunks.length; index++) {
      const next = hunks[index] as SideHunk;
      if (!joins(next, group, end, touching)) break;
      group.push(next);
      end = Math.max(end, next.beforeEnd);
    }
    const span = (side: Side): Span => {
      const own = group.filter((hunk) => hunk.side === side);
      const head = own[0];
      const tail = own.at(-1);
      if (!head || !tail) return { start: start + delta[side], end: end + delta[side] };
      return {
        start: head.afterStart - (head.beforeStart - start),
        end: tail.afterEnd + (end - tail.beforeEnd),
      };
    };
    const oursSpan = span('ours');
    const theirsSpan = span('theirs');
    delta.ours = oursSpan.end - end;
    delta.theirs = theirsSpan.end - end;
    const sides = new Set(group.map((hunk) => hunk.side));
    const kind: ChunkKind =
      sides.size === 2
        ? sameItems(ours, oursSpan, theirs, theirsSpan)
          ? 'both'
          : 'conflict'
        : sides.has('ours')
          ? 'ours'
          : 'theirs';
    chunks.push({ kind, base: { start, end }, ours: oursSpan, theirs: theirsSpan });
  }
  return chunks;
}

/** True when `next` belongs to the chunk made of `group`, which ends at `end` in the base. */
function joins(
  next: SideHunk,
  group: readonly SideHunk[],
  end: number,
  touching: boolean,
): boolean {
  if (touching) return next.beforeStart <= end;
  if (next.beforeStart < end) return true;
  // Two insertions at the same place: which goes first is a conflict.
  return (
    next.beforeStart === next.beforeEnd &&
    group.some(
      (hunk) =>
        hunk.side !== next.side &&
        hunk.beforeStart === hunk.beforeEnd &&
        hunk.beforeStart === next.beforeStart,
    )
  );
}

function sameItems(a: readonly string[], aSpan: Span, b: readonly string[], bSpan: Span): boolean {
  if (aSpan.end - aSpan.start !== bSpan.end - bSpan.start) return false;
  for (let i = 0; i < aSpan.end - aSpan.start; i++) {
    if (a[aSpan.start + i] !== b[bSpan.start + i]) return false;
  }
  return true;
}

/**
 * The merged items, or undefined when a chunk is a conflict. Unchanged items come from the base;
 * changed ones from the side that changed them.
 */
function assemble(
  base: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
  chunks: readonly SequenceChunk[],
): string[] | undefined {
  const result: string[] = [];
  let position = 0;
  for (const chunk of chunks) {
    if (chunk.kind === 'conflict') return undefined;
    result.push(...base.slice(position, chunk.base.start));
    if (chunk.kind === 'theirs') result.push(...theirs.slice(chunk.theirs.start, chunk.theirs.end));
    else result.push(...ours.slice(chunk.ours.start, chunk.ours.end));
    position = chunk.base.end;
  }
  result.push(...base.slice(position));
  return result;
}

// ---------------------------------------------------------------------------------------------
// Lines

/** A chunk of a file, as offsets in each version's text. */
export interface MergeChunk {
  kind: ChunkKind;
  base: Span;
  ours: Span;
  theirs: Span;
}

/** Offsets where each line starts, plus the text's length. */
function lineOffsets(lines: readonly string[]): number[] {
  const offsets = [0];
  for (const line of lines) offsets.push((offsets.at(-1) as number) + line.length);
  return offsets;
}

/**
 * The chunks of a file where ours, theirs, or both changed the base, compared line by line, as
 * text offsets. Lines keep their line endings, so a line that only gained a final line break
 * counts as changed.
 */
export function mergeChunks(base: string, ours: string, theirs: string): MergeChunk[] {
  const lines = {
    base: splitKeepingEndings(base),
    ours: splitKeepingEndings(ours),
    theirs: splitKeepingEndings(theirs),
  };
  const offsets = {
    base: lineOffsets(lines.base),
    ours: lineOffsets(lines.ours),
    theirs: lineOffsets(lines.theirs),
  };
  const toText = (span: Span, version: keyof typeof offsets): Span => ({
    start: offsets[version][span.start] as number,
    end: offsets[version][span.end] as number,
  });
  return mergeSequences(lines.base, lines.ours, lines.theirs, diffLines, true).map((chunk) => ({
    kind: chunk.kind,
    base: toText(chunk.base, 'base'),
    ours: toText(chunk.ours, 'ours'),
    theirs: toText(chunk.theirs, 'theirs'),
  }));
}

/** The text of a span. */
export function spanText(text: string, span: Span): string {
  return text.slice(span.start, span.end);
}

// ---------------------------------------------------------------------------------------------
// Words

/** Words, runs of whitespace, and single other characters; together they give the text back. */
const TOKEN = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;

/** Above this many tokens in a version of a conflict, it isn't merged word by word. */
const MAX_WORD_MERGE_TOKENS = 3_000;

function tokens(text: string): string[] {
  return text.match(TOKEN) ?? [];
}

/** The shortest token diff (longest common subsequence), as hunks. */
function diffTokenLists(a: readonly string[], b: readonly string[]): LineHunk[] {
  const pairs = lcs(
    a.map((_, i) => i),
    b.map((_, j) => j),
    (i, j) => a[i] === b[j],
  );
  const hunks: LineHunk[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    if (x > i || y > j) hunks.push({ beforeStart: i, beforeEnd: x, afterStart: j, afterEnd: y });
    i = x + 1;
    j = y + 1;
  }
  return hunks;
}

/**
 * Merges a conflict word by word: when the two sides changed different words of the same
 * lines, the result has both changes. Undefined when they changed the same words, inserted
 * different words at the same place, or the conflict is too large.
 */
export function mergeWords(base: string, ours: string, theirs: string): string | undefined {
  const lists = { base: tokens(base), ours: tokens(ours), theirs: tokens(theirs) };
  if (Object.values(lists).some((list) => list.length > MAX_WORD_MERGE_TOKENS)) return undefined;
  const chunks = mergeSequences(lists.base, lists.ours, lists.theirs, diffTokenLists, false);
  return assemble(lists.base, lists.ours, lists.theirs, chunks)?.join('');
}

// ---------------------------------------------------------------------------------------------
// Imports

/** One import statement: its lines, and the text that identifies it (whitespace collapsed). */
interface ImportStatement {
  text: string;
  key: string;
}

const PYTHON_IMPORT = /^(?:import\s|from\s+\S+\s+import\b)/;
const SCRIPT_IMPORT = /^(?:import\b|export\s+(?:type\s+)?(?:\*|\{)[\s\S]*\bfrom\b)/;
const SCRIPT_LANGUAGES = new Set([
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
]);

/**
 * Splits text into import statements, or undefined when it has anything else (blank lines are
 * left out). Python statements may continue in parentheses or after a backslash; TypeScript and
 * JavaScript ones run until the line with `from '…'` or the module name.
 */
export function importStatements(text: string, languageId: string): ImportStatement[] | undefined {
  const python = languageId === 'python';
  if (!python && !SCRIPT_LANGUAGES.has(languageId)) return undefined;
  const lines = splitKeepingEndings(text);
  const statements: ImportStatement[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as string;
    const trimmed = line.trim();
    index++;
    if (trimmed === '') continue;
    if (!(python ? PYTHON_IMPORT : SCRIPT_IMPORT).test(trimmed)) return undefined;
    let statement = line;
    const complete = python ? pythonComplete : scriptComplete;
    while (!complete(statement) && index < lines.length) {
      statement += lines[index] as string;
      index++;
    }
    if (!complete(statement)) return undefined;
    statements.push({ text: statement, key: statement.replace(/\s+/g, ' ').trim() });
  }
  return statements;
}

function pythonComplete(statement: string): boolean {
  const open = (statement.match(/\(/g) ?? []).length;
  const close = (statement.match(/\)/g) ?? []).length;
  return open === close && !/\\\s*$/.test(statement);
}

function scriptComplete(statement: string): boolean {
  const trimmed = statement.trim();
  // `import x from 'm'`, `import { a } from "m";`, or `import 'm';`.
  return /(?:\bfrom\s*|^import\s*)(['"])[^'"]*\1\s*;?$/.test(trimmed);
}

/**
 * Merges a conflict made only of import statements: the result keeps ours's statements, drops
 * the ones theirs removed, and adds the ones theirs added, after ours's. Undefined when a
 * version has anything but imports and blank lines.
 */
export function mergeImports(
  base: string,
  ours: string,
  theirs: string,
  languageId: string,
): string | undefined {
  const lists = {
    base: importStatements(base, languageId),
    ours: importStatements(ours, languageId),
    theirs: importStatements(theirs, languageId),
  };
  if (!lists.base || !lists.ours || !lists.theirs) return undefined;
  if (lists.ours.length === 0 && lists.theirs.length === 0) return undefined;
  const keys = (list: ImportStatement[]) => new Set(list.map((statement) => statement.key));
  const inBase = keys(lists.base);
  const inOurs = keys(lists.ours);
  const inTheirs = keys(lists.theirs);
  const removedByTheirs = (key: string) => inBase.has(key) && !inTheirs.has(key);
  const kept = lists.ours.filter((statement) => !removedByTheirs(statement.key));
  const added = lists.theirs.filter(
    (statement) => !inBase.has(statement.key) && !inOurs.has(statement.key),
  );
  const ending = (ours.match(/\r\n|\n/) ?? theirs.match(/\r\n|\n/) ?? ['\n'])[0];
  const withEnding = (text: string) => (/[\r\n]$/.test(text) ? text : text + ending);
  const merged = [...kept, ...added].map((statement) => withEnding(statement.text)).join('');
  // Keep the blank lines that ours has after its imports.
  const oursLines = splitKeepingEndings(ours);
  let blank = oursLines.length;
  while (blank > 0 && (oursLines[blank - 1] as string).trim() === '') blank--;
  const trailing = oursLines.slice(blank).join('');
  const result = merged + trailing;
  // At the end of a file without a final line break, the last statement has none either.
  return ours === '' || /[\r\n]$/.test(ours) ? result : result.replace(/(?:\r\n|\n)$/, '');
}
