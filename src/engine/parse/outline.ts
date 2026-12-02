// Functions, methods, and classes of a file, from its tree-sitter tree.
import type { Node } from 'web-tree-sitter';
import type { OutlineItem } from '../api';
import type { OutlineConfig } from '../languages/config';

/**
 * The last line a node covers: the line of its last token. In Scala 3's indentation syntax a
 * body ends where the next line of code starts, so the node itself also covers the blank lines
 * after its code. A token that ends at the start of a line doesn't cover that line.
 */
function lastLine(node: Node): number {
  let last = node;
  while (last.lastChild) last = last.lastChild;
  const end = last.endPosition;
  return end.column === 0 && end.row > node.startPosition.row ? end.row - 1 : end.row;
}

/** The definition with the nodes around it that belong to it, such as decorators and `export`. */
function withWrappers(node: Node, config: OutlineConfig): Node {
  let outer = node;
  while (outer.parent && config.wrappers.includes(outer.parent.type)) outer = outer.parent;
  return outer;
}

/** What `node` defines, if it's a function or class: its kind and name. */
function definitionOf(
  node: Node,
  config: OutlineConfig,
): { kind: 'function' | 'class'; name: string } | undefined {
  const kind = config.definitions[node.type];
  if (kind) {
    const name = node.childForFieldName('name')?.text;
    return name ? { kind, name } : undefined;
  }
  if (config.namedValues?.includes(node.type)) {
    const value = node.childForFieldName('value');
    // Scala's `val f = …` keeps the name in a `pattern` field, which can also be a pattern such as
    // `(a, b)`: only a plain name counts.
    const pattern = node.childForFieldName('pattern');
    const name = (
      node.childForFieldName('name') ?? (pattern?.type === 'identifier' ? pattern : null)
    )?.text;
    if (value && name && config.functionValues?.includes(value.type)) {
      return { kind: 'function', name };
    }
  }
  return undefined;
}

/** A function, method, or class, with where it is in the text. */
export interface Definition extends OutlineItem {
  /** Offsets of the definition with what belongs to it (decorators, `export`), end exclusive. */
  start: number;
  end: number;
  /** The definition's own node, without the nodes around it: its type and offsets. */
  node: { type: string; start: number; end: number };
  /** Index of the class it's in, when it's in one. */
  parent?: number;
}

/**
 * Top-level functions and classes, and what's inside classes, in the order of the text. Functions
 * inside functions aren't listed.
 */
export function definitionsOf(root: Node, config: OutlineConfig): Definition[] {
  const items: Definition[] = [];
  const visit = (node: Node, parent: number | undefined): void => {
    for (const child of node.namedChildren) {
      const definition = definitionOf(child, config);
      if (definition) {
        const outer = withWrappers(child, config);
        const index = items.length;
        items.push({
          kind: definition.kind === 'function' && parent !== undefined ? 'method' : definition.kind,
          name: definition.name,
          startLine: outer.startPosition.row,
          endLine: lastLine(outer),
          start: outer.startIndex,
          end: outer.endIndex,
          node: { type: child.type, start: child.startIndex, end: child.endIndex },
          ...(parent !== undefined && { parent }),
        });
        // Methods of classes are listed; functions inside functions aren't.
        if (definition.kind === 'class') visit(child, index);
        continue;
      }
      if (config.scopes.includes(child.type)) continue;
      visit(child, parent);
    }
  };
  visit(root, undefined);
  return items;
}

export function outlineOf(root: Node, config: OutlineConfig): OutlineItem[] {
  return definitionsOf(root, config)
    .map(({ kind, name, startLine, endLine }) => ({ kind, name, startLine, endLine }))
    .sort((a, b) => a.startLine - b.startLine);
}
