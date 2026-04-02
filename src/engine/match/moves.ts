import type { SyntaxNode } from '../parse/syntax-tree';
import type { Mapping } from './mapping';
import { longestIncreasing } from './sequences';

export interface Moves {
  /** Before-side nodes that moved. Only the top of a moved subtree is listed. */
  moved: SyntaxNode[];
  /**
   * For each matched parent (by before-side id): the children that kept their order, in order.
   * Changes between these children are reported as edits in place.
   */
  inOrder: Map<number, SyntaxNode[]>;
}

/**
 * A matched node moved when:
 * - its closest matched ancestors don't correspond: it went to another place in the tree
 *   (code wrapped in a new block, such as a `try`, has not moved: the closest matched
 *   ancestor is the same on both sides), or
 * - it changed order among its matched siblings. The siblings that stay put are the longest
 *   run that kept its order, preferring to keep large siblings in place. Punctuation and
 *   keywords don't move this way: when two arguments swap, the "," between them changed order
 *   only because they did.
 */
export function findMoves(mapping: Mapping): Moves {
  const { before } = mapping;
  const moved: SyntaxNode[] = [];
  const movedIds = new Set<number>();
  const inOrder = new Map<number, SyntaxNode[]>();

  for (const node of before.nodes) {
    const partner = mapping.afterOf(node);
    if (!partner || node === before.root) continue;
    const ancestor1 = closestMatchedAncestor(node, (n) => mapping.hasBefore(n));
    const ancestor2 = closestMatchedAncestor(partner, (n) => mapping.hasAfter(n));
    if (!ancestor1 || !ancestor2 || mapping.afterOf(ancestor1) !== ancestor2) {
      moved.push(node);
      movedIds.add(node.id);
    }
  }

  for (const parent of before.nodes) {
    const partner = mapping.afterOf(parent);
    if (!partner || parent.children.length === 0) continue;
    const siblings = parent.children.filter((child) => {
      const childPartner = mapping.afterOf(child);
      return childPartner?.parent === partner;
    });
    if (mapping.isComplete(parent)) {
      inOrder.set(parent.id, siblings);
      continue;
    }
    const positions = siblings.map((child) => (mapping.afterOf(child) as SyntaxNode).childIndex);
    const keep = new Set(
      longestIncreasing(
        positions,
        siblings.map((child) => child.size),
      ),
    );
    const kept: SyntaxNode[] = [];
    siblings.forEach((child, index) => {
      if (keep.has(index)) kept.push(child);
      else if (!child.named && child.children.length === 0) {
        // A "," or ")" out of order: it stays paired, and its gap reports the changes around it.
      } else if (!movedIds.has(child.id)) {
        moved.push(child);
        movedIds.add(child.id);
      }
    });
    inOrder.set(parent.id, kept);
  }

  return { moved, inOrder };
}

function closestMatchedAncestor(
  node: SyntaxNode,
  isMatched: (n: SyntaxNode) => boolean,
): SyntaxNode | undefined {
  let ancestor = node.parent;
  while (ancestor && !isMatched(ancestor)) ancestor = ancestor.parent;
  return ancestor ?? undefined;
}
