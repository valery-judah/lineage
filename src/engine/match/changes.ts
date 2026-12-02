// Turns a node mapping into the list of changes the viewer shows.

import { monotoneLinePairs } from '../align';
import type { Change, TextRange } from '../api';
import type { LanguageConfig } from '../languages/config';
import { diffTokens } from '../line/tokens';
import { type CompareKey, endsLine } from '../options';
import type { SyntaxNode, SyntaxTree } from '../parse/syntax-tree';
import { lineIndexer } from '../text';
import { type ImportLines, type ImportOrder, reorderedImportLines } from './imports';
import type { Mapping } from './mapping';
import { findMoves } from './moves';

export interface StructureChanges {
  changes: Change[];
  /** Lines to show side by side (0-based, increasing on both sides). */
  alignment: [number, number][];
}

export function extractChanges(
  mapping: Mapping,
  language: LanguageConfig,
  /** Maps token text to what comparisons see; tokens with equal keys don't count as changed. */
  key: CompareKey = (text) => text,
  /** Finds moves that only reorder imports, which are reported as formatting. */
  imports?: ImportOrder,
): StructureChanges {
  const { before, after } = mapping;
  const changes: Change[] = [];
  const { moved, inOrder } = findMoves(mapping);
  const unmatchedBefore = new UnmatchedCounter(before, (n) => mapping.hasBefore(n));
  const unmatchedAfter = new UnmatchedCounter(after, (n) => mapping.hasAfter(n));
  const isFormatting = (node: SyntaxNode) => language.isFormattingToken?.(node) ?? false;

  const reordered = new Set(moved.filter((node) => imports?.isReorder(mapping, node)));
  for (const node of moved) {
    const partner = mapping.afterOf(node) as SyntaxNode;
    changes.push({
      kind: 'moved',
      before: rangeOf(node),
      after: rangeOf(partner),
      ...(reordered.has(node) && { formatting: true }),
    });
  }

  // Matched tokens whose text changed.
  for (const node of before.nodes) {
    const partner = mapping.afterOf(node);
    if (!partner || node.children.length > 0 || partner.children.length > 0) continue;
    if (node.text === partner.text) continue;
    const sameKey =
      key(node.text, endsLine(before.text, node.end)) ===
      key(partner.text, endsLine(after.text, partner.end));
    if (sameKey) continue;
    const formatting = node.type === partner.type && node.label === partner.label;
    changes.push({
      kind: 'updated',
      before: rangeOf(node),
      after: rangeOf(partner),
      ...(formatting && { formatting }),
    });
  }

  const removed = (node: SyntaxNode) =>
    changes.push({
      kind: 'removed',
      before: rangeOf(node),
      ...(isFormatting(node) && { formatting: true }),
    });
  const added = (node: SyntaxNode) =>
    changes.push({
      kind: 'added',
      after: rangeOf(node),
      ...(isFormatting(node) && { formatting: true }),
    });

  /** Reports the unmatched parts of a node that has some matched descendants. */
  const reportInside = (
    node: SyntaxNode,
    counter: UnmatchedCounter,
    isMatched: (n: SyntaxNode) => boolean,
    report: (n: SyntaxNode) => void,
  ) => {
    for (const child of node.children) {
      if (isMatched(child)) continue;
      if (counter.isFullyUnmatched(child)) report(child);
      else reportInside(child, counter, isMatched, report);
    }
  };
  const reportRemoved = (node: SyntaxNode) =>
    reportInside(node, unmatchedBefore, (n) => mapping.hasBefore(n), removed);
  const reportAdded = (node: SyntaxNode) =>
    reportInside(node, unmatchedAfter, (n) => mapping.hasAfter(n), added);

  // Inside each matched pair, compare the children between the ones that kept their order.
  for (const parent of before.nodes) {
    const partner = mapping.afterOf(parent);
    if (!partner || mapping.isComplete(parent)) continue;
    if (parent.children.length === 0 && partner.children.length === 0) continue;

    const anchors = inOrder.get(parent.id) ?? [];
    let from1 = 0;
    let from2 = 0;
    for (let i = 0; i <= anchors.length; i++) {
      const anchor = anchors[i];
      const to1 = anchor ? anchor.childIndex : parent.children.length;
      const to2 = anchor
        ? (mapping.afterOf(anchor) as SyntaxNode).childIndex
        : partner.children.length;
      const gap1 = parent.children.slice(from1, to1);
      const gap2 = partner.children.slice(from2, to2);
      from1 = to1 + 1;
      from2 = to2 + 1;
      if (gap1.length === 0 && gap2.length === 0) continue;

      const free1 = gap1.every((n) => unmatchedBefore.isFullyUnmatched(n));
      const free2 = gap2.every((n) => unmatchedAfter.isFullyUnmatched(n));
      const formattingOnly = gap1.every(isFormatting) && gap2.every(isFormatting);
      const first1 = gap1[0];
      const first2 = gap2[0];
      if (free1 && free2 && first1 && first2 && !formattingOnly) {
        // Something replaced in place: one change covering both sides. Nothing to show when the
        // text is the same, such as an "=" whose parent changed kind.
        const range1 = { start: first1.start, end: (gap1.at(-1) as SyntaxNode).end };
        const range2 = { start: first2.start, end: (gap2.at(-1) as SyntaxNode).end };
        if (!sameText(before.text, range1, after.text, range2)) {
          changes.push({ kind: 'updated', before: range1, after: range2 });
        }
        continue;
      }
      for (const node of gap1) {
        if (mapping.hasBefore(node)) continue;
        if (unmatchedBefore.isFullyUnmatched(node)) removed(node);
        else reportRemoved(node);
      }
      for (const node of gap2) {
        if (mapping.hasAfter(node)) continue;
        if (unmatchedAfter.isFullyUnmatched(node)) added(node);
        else reportAdded(node);
      }
    }
  }

  const merged = coalesce(changes, before.text, after.text);
  const final = sortChanges(coalesce(pairReplacements(merged, mapping), before.text, after.text));
  return {
    changes: addDetails(final, mapping, key),
    alignment: alignLines(
      mapping,
      moved,
      imports && reorderedImportLines(mapping, [...reordered], imports, final),
    ),
  };
}

/**
 * Adds the words that differ inside each update (see Change.parts), and the place on the other
 * side of each added or removed piece of code (see Change.anchor).
 */
function addDetails(changes: Change[], mapping: Mapping, key: CompareKey): Change[] {
  const { before, after } = mapping;
  const leaves = {
    before: before.nodes.filter((n) => n.children.length === 0),
    after: after.nodes.filter((n) => n.children.length === 0),
  };
  /** The place in the other text of a range on one side: just after its closest matched token. */
  const otherPlace = (range: TextRange, side: 'before' | 'after'): number | undefined => {
    const partnerOf = (node: SyntaxNode) =>
      side === 'before' ? mapping.afterOf(node) : mapping.beforeOf(node);
    const { previous, next } = neighbours(range, leaves[side], (n) => partnerOf(n) !== undefined);
    if (previous) return (partnerOf(previous) as SyntaxNode).end;
    if (next) return (partnerOf(next) as SyntaxNode).start;
    return undefined;
  };
  return changes.map((change) => {
    if (change.kind === 'updated' && !change.formatting && change.before && change.after) {
      const parts = wordParts(change.before, change.after, before.text, after.text, key);
      return parts ? { ...change, parts } : change;
    }
    const range = change.kind === 'added' ? change.after : change.before;
    if ((change.kind === 'added' || change.kind === 'removed') && range) {
      const anchor = otherPlace(range, change.kind === 'added' ? 'after' : 'before');
      return anchor === undefined ? change : { ...change, anchor };
    }
    return change;
  });
}

/**
 * The words that differ between two ranges, as changes in whole-text offsets. Undefined when
 * the ranges have no words in common, so the whole update is what changed.
 */
function wordParts(
  beforeRange: TextRange,
  afterRange: TextRange,
  beforeText: string,
  afterText: string,
  key: CompareKey,
): Change[] | undefined {
  const edits = diffTokens(
    beforeText.slice(beforeRange.start, beforeRange.end),
    afterText.slice(afterRange.start, afterRange.end),
    key,
  );
  const [only] = edits;
  const whole =
    edits.length === 1 &&
    only?.kind === 'updated' &&
    only.before?.start === 0 &&
    only.before.end === beforeRange.end - beforeRange.start &&
    only.after?.start === 0 &&
    only.after.end === afterRange.end - afterRange.start;
  if (edits.length === 0 || whole) return undefined;
  const shift = (range: TextRange | undefined, by: number) =>
    range && { start: range.start + by, end: range.end + by };
  return edits.map((edit) => {
    const part: Change = { kind: edit.kind };
    const partBefore = shift(edit.before, beforeRange.start);
    const partAfter = shift(edit.after, afterRange.start);
    if (partBefore) part.before = partBefore;
    if (partAfter) part.after = partAfter;
    if (edit.anchor !== undefined) {
      part.anchor = edit.anchor + (edit.kind === 'added' ? beforeRange.start : afterRange.start);
    }
    return part;
  });
}

/** The closest tokens before and after a range that pass `isMatched`. */
function neighbours(
  range: TextRange,
  leaves: SyntaxNode[],
  isMatched: (n: SyntaxNode) => boolean,
): { previous: SyntaxNode | undefined; next: SyntaxNode | undefined } {
  let first = 0;
  let hi = leaves.length;
  while (first < hi) {
    const mid = (first + hi) >> 1;
    if ((leaves[mid] as SyntaxNode).start < range.start) first = mid + 1;
    else hi = mid;
  }
  let next = first;
  while (next < leaves.length && (leaves[next] as SyntaxNode).end <= range.end) next++;
  while (next < leaves.length && !isMatched(leaves[next] as SyntaxNode)) next++;
  let previous = first - 1;
  while (previous >= 0 && !isMatched(leaves[previous] as SyntaxNode)) previous--;
  return { previous: leaves[previous], next: leaves[next] };
}

/**
 * Lines that hold matched tokens are shown side by side, except tokens inside moved code: a
 * moved function can't sit next to both its old and its new place. Imports whose order changed
 * are paired as `reorderedImportLines` says instead.
 */
function alignLines(
  mapping: Mapping,
  moved: SyntaxNode[],
  imports: ImportLines = { statements: [], pairs: [] },
): [number, number][] {
  const { before, after } = mapping;
  /** Before-side tokens whose lines aren't paired by their partner's line. */
  const skip = new Uint8Array(before.nodes.length);
  for (const node of [...moved, ...imports.statements]) skip.fill(1, node.id, node.id + node.size);

  const beforeLine = lineIndexer(before.text);
  const afterLine = lineIndexer(after.text);
  const pairs: [number, number][] = [...imports.pairs];
  for (const node of before.nodes) {
    const partner = mapping.afterOf(node);
    // Tokens only: an empty file's root has no children, but it isn't a token.
    if (!partner || node.children.length > 0 || partner.children.length > 0 || skip[node.id]) {
      continue;
    }
    pairs.push([beforeLine(node.start), afterLine(partner.start)]);
    // Tokens over several lines (strings, comments) also pair their last lines.
    if (node.text.includes('\n')) pairs.push([beforeLine(node.end), afterLine(partner.end)]);
  }
  return monotoneLinePairs(pairs);
}

/**
 * A removed piece and an added piece between the same unchanged tokens are one replacement,
 * such as `const f =` → `function f`. Reports them as one update, or as nothing when the two
 * texts are the same, such as the "=" of `implicit val x = …` → `given x = …`.
 */
function pairReplacements(changes: Change[], mapping: Mapping): Change[] {
  const leaves1 = mapping.before.nodes.filter((n) => n.children.length === 0);
  const leaves2 = mapping.after.nodes.filter((n) => n.children.length === 0);

  const addedByKey = new Map<string, Change | null>();
  for (const change of changes) {
    if (change.kind !== 'added' || change.formatting || !change.after) continue;
    const { previous, next } = neighbours(change.after, leaves2, (n) => mapping.hasAfter(n));
    const key = `${previous?.id ?? 'start'}:${next?.id ?? 'end'}`;
    addedByKey.set(key, addedByKey.has(key) ? null : change);
  }

  const paired = new Set<Change>();
  const result: Change[] = [];
  for (const change of changes) {
    if (change.kind === 'removed' && !change.formatting && change.before) {
      const { previous, next } = neighbours(change.before, leaves1, (n) => mapping.hasBefore(n));
      const key = `${previous ? (mapping.afterOf(previous)?.id ?? 'x') : 'start'}:${next ? (mapping.afterOf(next)?.id ?? 'x') : 'end'}`;
      const partner = addedByKey.get(key);
      if (partner?.after && !paired.has(partner)) {
        paired.add(partner);
        if (!sameText(mapping.before.text, change.before, mapping.after.text, partner.after)) {
          result.push({ kind: 'updated', before: change.before, after: partner.after });
        }
        continue;
      }
    }
    result.push(change);
  }
  return result.filter((change) => !paired.has(change));
}

function sameText(text1: string, range1: TextRange, text2: string, range2: TextRange): boolean {
  return text1.slice(range1.start, range1.end) === text2.slice(range2.start, range2.end);
}

function rangeOf(node: SyntaxNode): TextRange {
  return { start: node.start, end: node.end };
}

/** Answers "does this subtree contain no matched node?" in constant time, using prefix sums over pre-order. */
class UnmatchedCounter {
  private readonly matchedBefore: Int32Array;

  constructor(tree: SyntaxTree, isMatched: (n: SyntaxNode) => boolean) {
    this.matchedBefore = new Int32Array(tree.nodes.length + 1);
    tree.nodes.forEach((node, id) => {
      this.matchedBefore[id + 1] = (this.matchedBefore[id] ?? 0) + (isMatched(node) ? 1 : 0);
    });
  }

  isFullyUnmatched(node: SyntaxNode): boolean {
    const matched =
      (this.matchedBefore[node.id + node.size] ?? 0) - (this.matchedBefore[node.id] ?? 0);
    return matched === 0;
  }
}

/** Merges neighbouring changes of the same kind that are separated only by whitespace. */
function coalesce(changes: Change[], beforeText: string, afterText: string): Change[] {
  const result: Change[] = [];
  const touching = (text: string, a: TextRange | undefined, b: TextRange | undefined) =>
    a !== undefined &&
    b !== undefined &&
    a.end <= b.start &&
    text.slice(a.end, b.start).trim() === '';

  for (const kind of ['removed', 'added', 'updated'] as const) {
    const ofKind = changes
      .filter((c) => c.kind === kind)
      .sort(
        (x, y) =>
          (x.before?.start ?? x.after?.start ?? 0) - (y.before?.start ?? y.after?.start ?? 0),
      );
    let current: Change | undefined;
    for (const change of ofKind) {
      const canMerge =
        current !== undefined &&
        Boolean(current.formatting) === Boolean(change.formatting) &&
        (kind === 'added' || touching(beforeText, current.before, change.before)) &&
        (kind === 'removed' || touching(afterText, current.after, change.after));
      if (current && canMerge) {
        if (current.before && change.before)
          current.before = { start: current.before.start, end: change.before.end };
        if (current.after && change.after)
          current.after = { start: current.after.start, end: change.after.end };
      } else {
        current = { ...change };
        result.push(current);
      }
    }
  }
  result.push(...changes.filter((c) => c.kind === 'moved'));
  return result;
}

function sortChanges(changes: Change[]): Change[] {
  const position = (c: Change) => c.after?.start ?? c.before?.start ?? 0;
  return changes.sort(
    (x, y) => position(x) - position(y) || (x.before?.start ?? 0) - (y.before?.start ?? 0),
  );
}
