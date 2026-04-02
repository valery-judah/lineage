import type { SyntaxNode, SyntaxTree } from '../parse/syntax-tree';

/** Pairs of matched nodes between the "before" tree and the "after" tree. One partner per node. */
export class Mapping {
  private readonly toAfter: Int32Array;
  private readonly toBefore: Int32Array;
  /** Before-side nodes matched as part of a whole identical subtree; nothing left to match inside. */
  private readonly complete: Uint8Array;

  constructor(
    readonly before: SyntaxTree,
    readonly after: SyntaxTree,
    /** The type nodes are matched by: types that can stand in for each other share one. */
    readonly kindOf: (type: string) => string = (type) => type,
  ) {
    this.toAfter = new Int32Array(before.nodes.length).fill(-1);
    this.toBefore = new Int32Array(after.nodes.length).fill(-1);
    this.complete = new Uint8Array(before.nodes.length);
  }

  /** True when the two nodes have the same type, or types that can stand in for each other. */
  sameKind(a: SyntaxNode, b: SyntaxNode): boolean {
    return a.type === b.type || this.kindOf(a.type) === this.kindOf(b.type);
  }

  afterOf(node: SyntaxNode): SyntaxNode | undefined {
    const id = this.toAfter[node.id] ?? -1;
    return id < 0 ? undefined : this.after.nodes[id];
  }

  beforeOf(node: SyntaxNode): SyntaxNode | undefined {
    const id = this.toBefore[node.id] ?? -1;
    return id < 0 ? undefined : this.before.nodes[id];
  }

  /** Partner id of a before-side node id, or -1. */
  afterIdOf(beforeId: number): number {
    return this.toAfter[beforeId] ?? -1;
  }

  hasBefore(node: SyntaxNode): boolean {
    return (this.toAfter[node.id] ?? -1) >= 0;
  }

  hasAfter(node: SyntaxNode): boolean {
    return (this.toBefore[node.id] ?? -1) >= 0;
  }

  isComplete(beforeNode: SyntaxNode): boolean {
    return this.complete[beforeNode.id] === 1;
  }

  link(a: SyntaxNode, b: SyntaxNode): void {
    this.toAfter[a.id] = b.id;
    this.toBefore[b.id] = a.id;
  }

  /** Links two identical subtrees node by node. Pre-order positions line up because the trees are equal. */
  linkSubtrees(a: SyntaxNode, b: SyntaxNode): void {
    for (let offset = 0; offset < a.size; offset++) {
      this.toAfter[a.id + offset] = b.id + offset;
      this.toBefore[b.id + offset] = a.id + offset;
      this.complete[a.id + offset] = 1;
    }
  }

  /** Removes the link of one node (not its descendants). */
  unlink(a: SyntaxNode): void {
    const partner = this.toAfter[a.id] ?? -1;
    if (partner >= 0) this.toBefore[partner] = -1;
    this.toAfter[a.id] = -1;
    this.complete[a.id] = 0;
  }

  /** Removes the links of a subtree on the before side. */
  unlinkSubtree(a: SyntaxNode): void {
    for (let id = a.id; id < a.id + a.size; id++) {
      const partner = this.toAfter[id] ?? -1;
      if (partner >= 0) this.toBefore[partner] = -1;
      this.toAfter[id] = -1;
      this.complete[id] = 0;
    }
  }

  /**
   * Dice similarity of two subtrees: 2 × (descendants of `a` matched into `b`) / (descendants of both).
   * 1 means everything below matches; 0 means nothing does.
   */
  dice(a: SyntaxNode, b: SyntaxNode): number {
    const total = a.size - 1 + (b.size - 1);
    if (total === 0) return 0;
    let common = 0;
    const bEnd = b.id + b.size;
    for (let id = a.id + 1; id < a.id + a.size; id++) {
      const partner = this.toAfter[id] ?? -1;
      if (partner > b.id && partner < bEnd) common++;
    }
    return (2 * common) / total;
  }
}
