// Imports that only changed order. Such a move counts as formatting, like a change of quote style.

import type { Change, TextRange } from '../api';
import type { LanguageConfig } from '../languages/config';
import type { SyntaxNode } from '../parse/syntax-tree';
import { lineIndexer } from '../text';
import type { Mapping } from './mapping';
import { longestIncreasing } from './sequences';

export interface ImportOrder {
  /**
   * True when a moved before-side node only changed the order of imports. That's:
   * - an import statement that moved among the import statements next to it (comments between
   *   them are fine), or
   * - a name that moved inside the list of names of its import statement, such as
   *   `{ writeFile, readFile }` → `{ readFile, writeFile }`.
   */
  isReorder(mapping: Mapping, node: SyntaxNode): boolean;
  /**
   * The import statements next to an import statement, itself included: the siblings with only
   * comments between them. Undefined for other nodes.
   */
  runOf(node: SyntaxNode): SyntaxNode[] | undefined;
}

/**
 * Finds moves that only reorder imports. Imports that only run a module, such as
 * `import './setup'`, don't count, and other imports can't move across them: their order can
 * change what the program does. Undefined when the language names no import statements.
 */
export function importOrder(language: LanguageConfig): ImportOrder | undefined {
  const importTypes = new Set(language.importNodeTypes);
  if (importTypes.size === 0) return undefined;
  const commentTypes = new Set(language.commentNodeTypes);
  const isImport = (node: SyntaxNode) =>
    importTypes.has(node.type) && node.children.some((child) => child.named && !isSource(child));

  /** Which run of imports each import statement among a parent's children is in. */
  const runsOf = new Map<SyntaxNode, Map<SyntaxNode, number>>();
  const runs = (parent: SyntaxNode) => {
    let result = runsOf.get(parent);
    if (!result) {
      result = new Map();
      let run = 0;
      for (const child of parent.children) {
        if (isImport(child)) result.set(child, run);
        else if (child.named && !commentTypes.has(child.type)) run++;
      }
      runsOf.set(parent, result);
    }
    return result;
  };

  return {
    isReorder(mapping, node) {
      const partner = mapping.afterOf(node);
      const parent = node.parent;
      const partnerParent = partner?.parent;
      if (!partner || !parent || !partnerParent || mapping.afterOf(parent) !== partnerParent) {
        return false;
      }
      if (isImport(node)) {
        if (!isImport(partner)) return false;
        // Another import of its run on the old side is in its run on the new side.
        const run1 = runs(parent).get(node);
        const run2 = runs(partnerParent).get(partner);
        return parent.children.some((sibling) => {
          if (sibling === node || runs(parent).get(sibling) !== run1) return false;
          const other = mapping.afterOf(sibling);
          return other?.parent === partnerParent && runs(partnerParent).get(other) === run2;
        });
      }
      // A name in a list: a "," next to it on both sides, so `a.b` → `b.a` doesn't count.
      return (
        node.named &&
        node.field === partner.field &&
        insideImport(parent, importTypes) &&
        nextToComma(node) &&
        nextToComma(partner)
      );
    },

    runOf(node) {
      if (!node.parent || !isImport(node)) return undefined;
      const all = runs(node.parent);
      const run = all.get(node);
      return node.parent.children.filter((sibling) => all.get(sibling) === run);
    },
  };
}

/** A string child of an import: the module it imports, as in `import './setup'`. */
function isSource(node: SyntaxNode): boolean {
  return node.type === 'string' || node.field === 'source';
}

function insideImport(node: SyntaxNode | null, importTypes: ReadonlySet<string>): boolean {
  for (let current = node; current; current = current.parent) {
    if (importTypes.has(current.type)) return true;
  }
  return false;
}

function nextToComma(node: SyntaxNode): boolean {
  const siblings = node.parent?.children ?? [];
  return siblings[node.childIndex - 1]?.type === ',' || siblings[node.childIndex + 1]?.type === ',';
}

/** How the lines of reordered imports are shown side by side. */
export interface ImportLines {
  /** Before-side import statements whose lines are paired here, not by their tokens. */
  statements: SyntaxNode[];
  /** Pairs of 0-based line numbers [before, after]. */
  pairs: [number, number][];
}

/**
 * Pairs the lines of each run of imports whose order changed. An import with edits inside stays
 * next to its old version. The others are shown side by side in order, the first with the first,
 * and so on, so that an import added among them is shown on its own: with the change of order
 * hidden, nothing else around it is colored.
 */
export function reorderedImportLines(
  mapping: Mapping,
  reordered: readonly SyntaxNode[],
  imports: ImportOrder,
  changes: readonly Change[],
): ImportLines {
  const beforeLine = lineIndexer(mapping.before.text);
  const afterLine = lineIndexer(mapping.after.text);
  const partnerOf = (node: SyntaxNode) => mapping.afterOf(node) as SyntaxNode;
  const edits = changes.filter((change) => !change.formatting);
  const hasEdits = (statement: SyntaxNode) => {
    const partner = partnerOf(statement);
    return edits.some(
      (change) =>
        (change.before !== undefined && overlaps(change.before, statement)) ||
        (change.after !== undefined && overlaps(change.after, partner)),
    );
  };

  const result: ImportLines = { statements: [], pairs: [] };
  const done = new Set<SyntaxNode>();
  for (const node of reordered) {
    const run = imports.runOf(node);
    const partnerRun = imports.runOf(partnerOf(node));
    if (!run || !partnerRun || done.has(node)) continue;
    // The imports of the run that are in the same run on the new side, in the order of each side.
    const old = run.filter((statement) => {
      const partner = mapping.afterOf(statement);
      return partner !== undefined && partnerRun.includes(partner);
    });
    const current = old.map(partnerOf).sort((x, y) => x.start - y.start);
    for (const statement of old) done.add(statement);
    result.statements.push(...old);

    // Imports with edits that kept their order among themselves stay next to their old versions.
    const edited = old.filter(hasEdits);
    const kept = longestIncreasing(
      edited.map((statement) => partnerOf(statement).start),
      edited.map((statement) => statement.size),
    ).map((index) => edited[index] as SyntaxNode);
    let i = 0;
    let j = 0;
    for (const anchor of [...kept, undefined]) {
      const partner = anchor && partnerOf(anchor);
      const oldGap: SyntaxNode[] = [];
      while (i < old.length && old[i] !== anchor) oldGap.push(old[i++] as SyntaxNode);
      const newGap: SyntaxNode[] = [];
      while (j < current.length && current[j] !== partner) newGap.push(current[j++] as SyntaxNode);
      for (let k = 0; k < Math.min(oldGap.length, newGap.length); k++) {
        const pair = [oldGap[k], newGap[k]] as [SyntaxNode, SyntaxNode];
        result.pairs.push([beforeLine(pair[0].start), afterLine(pair[1].start)]);
      }
      if (anchor && partner) {
        result.pairs.push([beforeLine(anchor.start), afterLine(partner.start)]);
        result.pairs.push([beforeLine(anchor.end), afterLine(partner.end)]);
        i++;
        j++;
      }
    }
  }
  return result;
}

const overlaps = (range: TextRange, node: SyntaxNode) =>
  range.start < node.end && node.start < range.end;
