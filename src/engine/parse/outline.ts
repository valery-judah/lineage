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

export function outlineOf(root: Node, config: OutlineConfig): OutlineItem[] {
  const items: OutlineItem[] = [];
  const visit = (node: Node, inClass: boolean): void => {
    for (const child of node.namedChildren) {
      const definition = definitionOf(child, config);
      if (definition) {
        const outer = withWrappers(child, config);
        items.push({
          kind: definition.kind === 'function' && inClass ? 'method' : definition.kind,
          name: definition.name,
          startLine: outer.startPosition.row,
          endLine: lastLine(outer),
        });
        // Methods of classes are listed; functions inside functions aren't.
        if (definition.kind === 'class') visit(child, true);
        continue;
      }
      if (config.scopes.includes(child.type)) continue;
      visit(child, inClass);
    }
  };
  visit(root, false);
  return items.sort((a, b) => a.startLine - b.startLine);
}
