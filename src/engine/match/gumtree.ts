// Matches the nodes of two syntax trees, following the GumTree algorithm
// (Falleri et al., "Fine-grained and accurate source code differencing", 2014), with two additions:
// declarations with the same name are matched to each other, and matched parents get their
// children matched by position and type ("recovery") before the similarity-based phase.
//
// Phases:
//   1. Top-down: match identical subtrees, largest first.
//   2. Recovery from the root: inside each matched pair, match the remaining children.
//   3. Bottom-up: match remaining inner nodes to the candidate whose descendants match best.
//   4. Clean-up: undo tiny moves, which are usually coincidences rather than real moves.
import { declarationName, type SyntaxNode, type SyntaxTree } from '../parse/syntax-tree';
import type { ImportOrder } from './imports';
import { Mapping } from './mapping';
import { findMoves } from './moves';
import { lcs, longestIncreasing } from './sequences';

/** Identical subtrees smaller than this are matched later, by position, not anywhere in the file. */
const MIN_HEIGHT = 2;
/** Bottom-up phase: minimum share of matched descendants to match two inner nodes. */
const MIN_DICE = 0.5;
/** Recovery: subtrees above this size need some matched descendants to be matched by position. */
const SIMILARITY_CHECK_SIZE = 40;
const MIN_RECOVERY_DICE = 0.1;
/** Above this many candidate pairs for one subtree shape, pair them in order instead of scoring all. */
const MAX_AMBIGUOUS_PAIRS = 400;
/** Recovery: above this many pairs of children in a gap, children are paired in order only. */
const MAX_WEIGHTED_PAIRS = 2500;
/** Moved subtrees with fewer nodes than this are reported as removed and added instead. */
const MIN_MOVE_SIZE = 4;
/**
 * Recovery: weight of shared characters when children compete for a partner. Small enough to
 * decide only between candidates that pair the same descendants and tokens.
 */
const TEXT_WEIGHT = 0.001;
/** Subtrees above this size don't compare characters. */
const MAX_TEXT_SIMILARITY_SIZE = 200;

export function matchTrees(
  before: SyntaxTree,
  after: SyntaxTree,
  /** The type nodes are matched by (see Mapping.kindOf). */
  kindOf?: (type: string) => string,
  /** Finds moves that only reorder imports; they're kept however small they are. */
  imports?: ImportOrder,
): Mapping {
  const mapping = new Mapping(before, after, kindOf);
  topDown(mapping);
  if (!mapping.hasBefore(before.root)) mapping.link(before.root, after.root);
  recover(mapping, before.root, after.root);
  bottomUp(mapping);
  undoSmallMoves(mapping, imports);
  return mapping;
}

function topDown(mapping: Mapping): void {
  const byHeight1 = groupByHeight(mapping.before.nodes);
  const byHeight2 = groupByHeight(mapping.after.nodes);
  const count1 = mapping.before.nodes.length;
  const count2 = mapping.after.nodes.length;

  for (
    let height = Math.min(byHeight1.length, byHeight2.length) - 1;
    height >= MIN_HEIGHT;
    height--
  ) {
    const groups1 = groupByHash((byHeight1[height] ?? []).filter((n) => !mapping.hasBefore(n)));
    const groups2 = groupByHash((byHeight2[height] ?? []).filter((n) => !mapping.hasAfter(n)));
    const ambiguous: { a: SyntaxNode; b: SyntaxNode; score: number; distance: number }[] = [];

    for (const [hash, list1] of groups1) {
      const list2 = groups2.get(hash);
      if (!list2) continue;
      const [only1] = list1;
      const [only2] = list2;
      if (list1.length === 1 && list2.length === 1 && only1 && only2) {
        mapping.linkSubtrees(only1, only2);
      } else if (list1.length * list2.length <= MAX_AMBIGUOUS_PAIRS) {
        for (const a of list1) {
          for (const b of list2) {
            const score = a.parent && b.parent ? mapping.dice(a.parent, b.parent) : 0;
            const distance = Math.abs(a.id / count1 - b.id / count2);
            ambiguous.push({ a, b, score, distance });
          }
        }
      } else {
        for (let i = 0; i < Math.min(list1.length, list2.length); i++) {
          mapping.linkSubtrees(list1[i] as SyntaxNode, list2[i] as SyntaxNode);
        }
      }
    }

    // Several identical subtrees: prefer pairs whose parents are most alike, then pairs at similar positions.
    ambiguous.sort((x, y) => y.score - x.score || x.distance - y.distance);
    for (const { a, b } of ambiguous) {
      if (!mapping.hasBefore(a) && !mapping.hasAfter(b)) mapping.linkSubtrees(a, b);
    }
  }
}

/** Matches the children of matched pairs, then their children, and so on down the tree. */
function recover(mapping: Mapping, root1: SyntaxNode, root2: SyntaxNode): void {
  const stack: [SyntaxNode, SyntaxNode][] = [[root1, root2]];
  for (let pair = stack.pop(); pair; pair = stack.pop()) {
    const [a, b] = pair;
    if (mapping.isComplete(a)) continue;
    matchChildren(mapping, a, b);
    for (const child of a.children) {
      const partner = mapping.afterOf(child);
      if (partner && partner.parent === b && !mapping.isComplete(child))
        stack.push([child, partner]);
    }
  }
}

function matchChildren(mapping: Mapping, a: SyntaxNode, b: SyntaxNode): void {
  const unmatched1 = () => a.children.filter((n) => !mapping.hasBefore(n));
  const unmatched2 = () => b.children.filter((n) => !mapping.hasAfter(n));
  unwrap(mapping, a, b);
  preferSiblings(mapping, a, b, unmatched2());
  if (unmatched1().length === 0 || unmatched2().length === 0) return;

  // The two steps below that pair children in order work first in each gap between children
  // that are already matched to each other in order, then on what is left anywhere. Otherwise,
  // with an argument added in the middle of a call, each "," after it pairs with the "," one
  // argument earlier, and the last argument pairs with the added one.
  const inOrder = (
    equal: (x: SyntaxNode, y: SyntaxNode) => boolean,
    link: (x: SyntaxNode, y: SyntaxNode) => void,
    weight?: (x: SyntaxNode, y: SyntaxNode) => number,
  ) => {
    for (const [gap1, gap2] of gaps(mapping, a, b)) {
      const weighted = weight && gap1.length * gap2.length <= MAX_WEIGHTED_PAIRS;
      for (const [x, y] of lcs(gap1, gap2, equal, weighted ? weight : undefined)) link(x, y);
    }
    for (const [x, y] of lcs(unmatched1(), unmatched2(), equal)) link(x, y);
  };

  // Identical subtrees (catches small ones that the top-down phase skips). Single tokens are
  // left to the step after next, which pairs them together with the other children.
  inOrder(
    (x, y) => x.hash === y.hash && x.children.length > 0,
    (x, y) => mapping.linkSubtrees(x, y),
  );

  // Declarations with the same type and name, such as a function that moved within the file.
  matchUnique(mapping, unmatched1(), unmatched2(), (n) => {
    const name = declarationName(n);
    return name === undefined ? undefined : `${mapping.kindOf(n.type)}\u0001${name}`;
  });

  // Same type and label: tokens like "(" and ",", and statements of the same kind. In a gap,
  // when a child could pair with several, the one whose descendants are already paired with its
  // own wins, then the one with more tokens in common, then the one with more characters in
  // common. So an `elif` branch whose body is already paired keeps its partner when a shorter
  // `elif` is added after it; with an argument added right before a renamed one, the renamed one
  // pairs with its old version; and `("created", …)` pairs with `("created_at", …)` rather than
  // with a new `("phone", …)` above it.
  const tokens = new Map<SyntaxNode, TokenCounts>();
  const characters = new Map<SyntaxNode, Map<string, number>>();
  inOrder(
    (x, y) => mapping.sameKind(x, y) && x.label === y.label && similarEnough(mapping, x, y),
    (x, y) => mapping.link(x, y),
    (x, y) =>
      2 * mapping.dice(x, y) +
      tokenSimilarity(tokens, x, y) +
      TEXT_WEIGHT * textSimilarity(characters, mapping, x, y),
  );

  // The only remaining node of its type on both sides, such as a renamed identifier.
  matchUnique(mapping, unmatched1(), unmatched2(), (n) => mapping.kindOf(n.type), true);

  // Code that new code wraps, such as `orders` → `orders.filter(…)`: pair it with its copy inside
  // the new code, so only `.filter(…)` shows as added. The same the other way around, for code
  // taken out of a wrapper. The top-down phase skips single tokens, so nothing else pairs them.
  for (const [gap1, gap2] of gaps(mapping, a, b)) {
    for (const x of gap1) {
      for (const y of gap2) {
        if (mapping.hasBefore(x) || mapping.hasAfter(y)) continue;
        const inside2 = findUnmatched(y, x.hash, mapping.after.nodes, (n) => mapping.hasAfter(n));
        if (inside2) {
          mapping.linkSubtrees(x, inside2);
          break;
        }
        const inside1 = findUnmatched(x, y.hash, mapping.before.nodes, (n) => mapping.hasBefore(n));
        if (inside1) {
          mapping.linkSubtrees(inside1, y);
          break;
        }
      }
    }
  }
}

/**
 * The first node inside `root` (not `root` itself) with the given hash and nothing matched in
 * its subtree. `nodes` is the tree's node list.
 */
function findUnmatched(
  root: SyntaxNode,
  hash: number,
  nodes: readonly SyntaxNode[],
  isMatched: (node: SyntaxNode) => boolean,
): SyntaxNode | undefined {
  for (let id = root.id + 1; id < root.id + root.size; id++) {
    const node = nodes[id] as SyntaxNode;
    if (node.hash !== hash) continue;
    let free = true;
    for (let inner = id; free && inner < id + node.size; inner++) {
      if (isMatched(nodes[inner] as SyntaxNode)) free = false;
    }
    if (free) return node;
  }
  return undefined;
}

/**
 * The unmatched children of `a` and `b` between each two neighboring children that are matched
 * to each other and kept their order (the longest such run, preferring large children), as
 * pairs of lists: the children before the first such pair, between the first and the second,
 * and so on.
 */
function gaps(mapping: Mapping, a: SyntaxNode, b: SyntaxNode): [SyntaxNode[], SyntaxNode[]][] {
  const paired = a.children.filter((child) => mapping.afterOf(child)?.parent === b);
  const kept = longestIncreasing(
    paired.map((child) => (mapping.afterOf(child) as SyntaxNode).childIndex),
    paired.map((child) => child.size),
  ).map((index) => paired[index] as SyntaxNode);

  const result: [SyntaxNode[], SyntaxNode[]][] = [];
  let from1 = 0;
  let from2 = 0;
  for (let i = 0; i <= kept.length; i++) {
    const anchor = kept[i];
    const to1 = anchor ? anchor.childIndex : a.children.length;
    const to2 = anchor ? (mapping.afterOf(anchor) as SyntaxNode).childIndex : b.children.length;
    const gap1 = a.children.slice(from1, to1).filter((n) => !mapping.hasBefore(n));
    const gap2 = b.children.slice(from2, to2).filter((n) => !mapping.hasAfter(n));
    if (gap1.length > 0 && gap2.length > 0) result.push([gap1, gap2]);
    from1 = to1 + 1;
    from2 = to2 + 1;
  }
  return result;
}

/**
 * The share of tokens that two subtrees have in common, from 0 to 1 (Dice coefficient over
 * their token texts). `cache` keeps each subtree's token counts.
 */
function tokenSimilarity(
  cache: Map<SyntaxNode, TokenCounts>,
  x: SyntaxNode,
  y: SyntaxNode,
): number {
  const tokens1 = tokenCounts(cache, x);
  const tokens2 = tokenCounts(cache, y);
  let common = 0;
  for (const [label, count] of tokens1.counts) {
    common += Math.min(count, tokens2.counts.get(label) ?? 0);
  }
  return (2 * common) / (tokens1.total + tokens2.total);
}

interface TokenCounts {
  /** Token text → how many times it occurs. */
  counts: Map<string, number>;
  total: number;
}

/**
 * The share of characters that two subtrees' texts have in common, from 0 to 1 (Dice coefficient
 * over pairs of neighboring characters, so `created` is close to `created_at`). 0 for large
 * subtrees. `cache` keeps each subtree's character pairs.
 */
function textSimilarity(
  cache: Map<SyntaxNode, Map<string, number>>,
  mapping: Mapping,
  x: SyntaxNode,
  y: SyntaxNode,
): number {
  if (Math.max(x.size, y.size) > MAX_TEXT_SIMILARITY_SIZE) return 0;
  const pairs1 = characterPairs(cache, mapping.before.text, x);
  const pairs2 = characterPairs(cache, mapping.after.text, y);
  let total = 0;
  let common = 0;
  for (const count of pairs1.values()) total += count;
  for (const [pair, count] of pairs2) {
    total += count;
    common += Math.min(count, pairs1.get(pair) ?? 0);
  }
  return total === 0 ? 0 : (2 * common) / total;
}

function characterPairs(
  cache: Map<SyntaxNode, Map<string, number>>,
  text: string,
  node: SyntaxNode,
): Map<string, number> {
  let pairs = cache.get(node);
  if (!pairs) {
    pairs = new Map();
    for (let i = node.start; i + 1 < node.end; i++) {
      const pair = text.slice(i, i + 2);
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
    cache.set(node, pairs);
  }
  return pairs;
}

function tokenCounts(cache: Map<SyntaxNode, TokenCounts>, node: SyntaxNode): TokenCounts {
  let tokens = cache.get(node);
  if (!tokens) {
    tokens = { counts: new Map(), total: 0 };
    const stack = [node];
    for (let next = stack.pop(); next; next = stack.pop()) {
      if (next.children.length > 0) {
        for (const child of next.children) stack.push(child);
        continue;
      }
      tokens.counts.set(next.label, (tokens.counts.get(next.label) ?? 0) + 1);
      tokens.total++;
    }
    cache.set(node, tokens);
  }
  return tokens;
}

/**
 * Code wrapped in a new block: the old function body `{ a; b }` is identical to the new inner
 * block in `{ try { a; b } catch ... }`, so the top-down phase pairs it with the inner block.
 * When a child of `a` is paired with a node nested inside an unmatched child of `b` that has the
 * same type, pair the child with that node of `b` instead. Its own children stay paired with
 * the inner block's children, so the wrapper shows as added around unchanged code.
 *
 * Only with a wrapper in between, such as the `try`: when the node sits right inside the new node
 * of its type, the code was extended, such as `'a' | 'b'` → `'a' | 'b' | 'c'` (the grammar nests
 * the old union in the new one), and the old node keeps its identical partner.
 */
function unwrap(mapping: Mapping, a: SyntaxNode, b: SyntaxNode): void {
  for (const child of a.children) {
    const partner = mapping.afterOf(child);
    if (!partner || partner.parent === b) continue;
    let outer = partner.parent;
    while (outer && outer.parent !== b) outer = outer.parent;
    if (!outer || partner.parent === outer) continue;
    if (!mapping.sameKind(outer, child) || mapping.hasAfter(outer)) continue;
    mapping.unlink(child);
    mapping.link(child, outer);
  }
}

/**
 * The top-down phase pairs identical subtrees before it knows which parents correspond, so a
 * child can end up paired with a copy elsewhere. Now that `a` and `b` are matched, re-pair such
 * a child with an identical unmatched child of `b`.
 */
function preferSiblings(
  mapping: Mapping,
  a: SyntaxNode,
  b: SyntaxNode,
  unmatchedChildren2: SyntaxNode[],
): void {
  if (unmatchedChildren2.length === 0) return;
  const available = groupByHash(unmatchedChildren2);
  for (const child of a.children) {
    const partner = mapping.afterOf(child);
    if (!partner || partner.parent === b || !mapping.isComplete(child)) continue;
    const sibling = available.get(child.hash)?.shift();
    if (!sibling) continue;
    mapping.unlinkSubtree(child);
    mapping.linkSubtrees(child, sibling);
  }
}

function matchUnique(
  mapping: Mapping,
  list1: SyntaxNode[],
  list2: SyntaxNode[],
  keyOf: (node: SyntaxNode) => string | undefined,
  checkSimilarity = false,
): void {
  const unique1 = uniqueByKey(list1, keyOf);
  const unique2 = uniqueByKey(list2, keyOf);
  for (const [key, x] of unique1) {
    const y = unique2.get(key);
    if (y && (!checkSimilarity || similarEnough(mapping, x, y))) mapping.link(x, y);
  }
}

/** Small subtrees can be matched by position alone; large ones need some matching content. */
function similarEnough(mapping: Mapping, x: SyntaxNode, y: SyntaxNode): boolean {
  if (Math.min(x.size, y.size) <= SIMILARITY_CHECK_SIZE) return true;
  return mapping.dice(x, y) >= MIN_RECOVERY_DICE;
}

function bottomUp(mapping: Mapping): void {
  const { before, after } = mapping;
  for (let id = before.nodes.length - 1; id >= 0; id--) {
    const node = before.nodes[id] as SyntaxNode;
    if (node.children.length === 0 || mapping.hasBefore(node)) continue;

    // Candidates: unmatched nodes of the same type above the partners of this node's descendants.
    const seen = new Set<number>();
    let best: SyntaxNode | undefined;
    let bestScore = MIN_DICE;
    for (let descendant = id + 1; descendant < id + node.size; descendant++) {
      const partnerId = mapping.afterIdOf(descendant);
      if (partnerId < 0) continue;
      for (
        let candidate = after.nodes[partnerId]?.parent;
        candidate;
        candidate = candidate.parent
      ) {
        if (seen.has(candidate.id)) break;
        seen.add(candidate.id);
        if (!mapping.sameKind(candidate, node) || mapping.hasAfter(candidate)) continue;
        const score = mapping.dice(node, candidate);
        if (score >= bestScore) {
          best = candidate;
          bestScore = score;
        }
      }
    }

    if (best) {
      mapping.link(node, best);
      recover(mapping, node, best);
    }
  }
}

/** A name moved inside an import list, such as `{ b, a }` → `{ a, b }`, is kept. */
function undoSmallMoves(mapping: Mapping, imports?: ImportOrder): void {
  for (const node of findMoves(mapping).moved) {
    if (node.size < MIN_MOVE_SIZE && !imports?.isReorder(mapping, node)) {
      mapping.unlinkSubtree(node);
    }
  }
}

function groupByHeight(nodes: readonly SyntaxNode[]): SyntaxNode[][] {
  const groups: SyntaxNode[][] = [];
  for (const node of nodes) {
    let group = groups[node.height];
    if (!group) {
      group = [];
      groups[node.height] = group;
    }
    group.push(node);
  }
  return groups;
}

function groupByHash(nodes: readonly SyntaxNode[]): Map<number, SyntaxNode[]> {
  const groups = new Map<number, SyntaxNode[]>();
  for (const node of nodes) {
    const group = groups.get(node.hash);
    if (group) group.push(node);
    else groups.set(node.hash, [node]);
  }
  return groups;
}

function uniqueByKey(
  nodes: readonly SyntaxNode[],
  keyOf: (node: SyntaxNode) => string | undefined,
): Map<string, SyntaxNode> {
  const unique = new Map<string, SyntaxNode>();
  const repeated = new Set<string>();
  for (const node of nodes) {
    const key = keyOf(node);
    if (key === undefined || repeated.has(key)) continue;
    if (unique.has(key)) {
      unique.delete(key);
      repeated.add(key);
    } else {
      unique.set(key, node);
    }
  }
  return unique;
}
