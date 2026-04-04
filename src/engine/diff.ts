import type { Parser } from 'web-tree-sitter';
import { fillAlignmentGaps } from './align';
import type { Change, DiffOptions, DiffResult, FallbackReason } from './api';
import type { LanguageConfig } from './languages/config';
import { lineModeChanges } from './line/line-mode';
import { extractChanges } from './match/changes';
import { matchTrees } from './match/gumtree';
import { importOrder } from './match/imports';
import { outlineChanges } from './match/outline-changes';
import { compareKey } from './options';
import { definitionsOf } from './parse/outline';
import { buildSyntaxTree, SubtreeHasher } from './parse/syntax-tree';
import { detectLineEnding, lineIndexer, splitLines } from './text';

/** Above these sizes (both sides together) the structure diff is skipped for the line diff. */
export const MAX_STRUCTURE_CHARS = 2_000_000;
export const MAX_STRUCTURE_NODES = 400_000;

export interface Syntax {
  /** A parser already set to the language's grammar. */
  parser: Parser;
  language: LanguageConfig;
}

/**
 * Compares two texts. Without `syntax` (no grammar for the language) it uses the line diff.
 * `prose` says the text is written in sentences, such as Markdown (see lineModeChanges).
 */
export function diffTexts(
  before: string,
  after: string,
  syntax: Syntax | undefined,
  options: DiffOptions = {},
  prose = false,
): Omit<DiffResult, 'durationMs'> {
  const key = compareKey(options);
  const beforeEnding = detectLineEnding(before);
  const afterEnding = detectLineEnding(after);
  // Only worth a note when both sides have line endings: an empty or one-line file has none.
  const endingsDiffer =
    beforeEnding !== afterEnding && beforeEnding !== 'none' && afterEnding !== 'none';
  const extra = endingsDiffer ? { lineEndings: { before: beforeEnding, after: afterEnding } } : {};

  const lineMode = (reason: FallbackReason) => ({
    mode: 'line' as const,
    fallbackReason: reason,
    ...lineModeChanges(before, after, key, options.ignoreBlankLines ?? false, prose),
    ...extra,
  });

  if (!syntax) return lineMode('unsupported-language');
  if (before.length + after.length > MAX_STRUCTURE_CHARS) return lineMode('too-large');
  if (before === after) {
    const alignment = splitLines(before).lines.map((_, line): [number, number] => [line, line]);
    return { mode: 'structure', changes: [], alignment, outline: [], ...extra };
  }

  const tree1 = syntax.parser.parse(before);
  const tree2 = syntax.parser.parse(after);
  try {
    // No outline either: with syntax errors, definitions can be missing or cut short.
    if (!tree1 || !tree2 || tree1.rootNode.hasError || tree2.rootNode.hasError) {
      return lineMode('syntax-errors');
    }
    if (tree1.rootNode.descendantCount + tree2.rootNode.descendantCount > MAX_STRUCTURE_NODES) {
      return lineMode('too-large');
    }
    const hasher = new SubtreeHasher();
    const beforeTree = buildSyntaxTree(tree1, before, syntax.language, hasher, key);
    const afterTree = buildSyntaxTree(tree2, after, syntax.language, hasher, key);
    const imports = importOrder(syntax.language);
    const mapping = matchTrees(beforeTree, afterTree, kindsOf(syntax.language), imports);
    const { changes, alignment } = extractChanges(mapping, syntax.language, key, imports);
    const lines = { before: splitLines(before).lines, after: splitLines(after).lines };
    const filled = fillAlignmentGaps(alignment, lines.before, lines.after, {
      before: changedLines(changes, 'before', before),
      after: changedLines(changes, 'after', after),
    });
    return {
      mode: 'structure',
      changes,
      alignment: filled,
      outline: outlineChanges(
        { text: before, definitions: definitionsOf(tree1.rootNode, syntax.language.outline) },
        { text: after, definitions: definitionsOf(tree2.rootNode, syntax.language.outline) },
        changes,
        filled,
        mapping,
      ),
      ...extra,
    };
  } finally {
    tree1?.delete();
    tree2?.delete();
  }
}

/** The lines (0-based) that hold part of a change on one side, moves left out. */
function changedLines(changes: readonly Change[], side: 'before' | 'after', text: string) {
  const lineOf = lineIndexer(text);
  const lines = new Set<number>();
  for (const change of changes) {
    const range = change[side];
    if (!range || change.kind === 'moved') continue;
    const last = lineOf(Math.max(range.start, range.end - 1));
    for (let line = lineOf(range.start); line <= last; line++) lines.add(line);
  }
  return lines;
}

/** The type the matcher compares nodes by: each group of interchangeable types maps to its first. */
function kindsOf(language: LanguageConfig): (type: string) => string {
  const kinds = new Map<string, string>();
  for (const group of language.interchangeableTypes ?? []) {
    for (const type of group) kinds.set(type, group[0] ?? type);
  }
  return (type) => kinds.get(type) ?? type;
}
