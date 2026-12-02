// Our own copy of a tree-sitter tree: plain objects, so matching doesn't call into WebAssembly
// for every node, and the tree-sitter tree can be freed right after parsing.

import type { Tree } from 'web-tree-sitter';
import type { LanguageConfig } from '../languages/config';
import { type CompareKey, endsLine } from '../options';

export interface SyntaxNode {
  /** Position in pre-order. A subtree is the id range [id, id + size). */
  id: number;
  /** Node type after normalization, such as "identifier", "(", or "function_definition". */
  type: string;
  /** Normalized token text for leaves; empty for inner nodes. */
  label: string;
  /** Token text as written, for leaves; empty for inner nodes. */
  text: string;
  /** Offsets into the source text, in UTF-16 code units (JavaScript string indices). */
  start: number;
  end: number;
  /** Named nodes come from grammar rules; unnamed ones are punctuation and keywords. */
  named: boolean;
  /** Field name in the parent, such as "name" or "body". */
  field: string | null;
  parent: SyntaxNode | null;
  children: SyntaxNode[];
  childIndex: number;
  /** Equal hashes mean equal subtrees (same types and labels, ignoring positions). */
  hash: number;
  /** 1 for leaves. */
  height: number;
  /** Number of nodes in the subtree, including this one. */
  size: number;
}

export interface SyntaxTree {
  root: SyntaxNode;
  /** All nodes in pre-order; nodes[id] is the node with that id. */
  nodes: SyntaxNode[];
  text: string;
}

/** Hashes subtrees by interning a key per distinct subtree. Share one between the two trees of a diff. */
export class SubtreeHasher {
  private readonly ids = new Map<string, number>();

  hash(type: string, label: string, children: readonly SyntaxNode[]): number {
    let key = `${type}\u0001${label}`;
    for (const child of children) key += `\u0001${child.hash}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.ids.size;
      this.ids.set(key, id);
    }
    return id;
  }
}

/** Type of the leaves added for text that tree-sitter keeps in no node of its own. */
export const TEXT_NODE_TYPE = '#text';

interface RawNode {
  type: string;
  start: number;
  end: number;
  named: boolean;
  field: string | null;
  children: RawNode[];
}

export function buildSyntaxTree(
  tree: Tree,
  text: string,
  language: LanguageConfig,
  hasher: SubtreeHasher,
  /** Maps token text to what comparisons see (see compareKey). */
  key: CompareKey = (text) => text,
): SyntaxTree {
  // Pass 1: copy the tree-sitter tree.
  const cursor = tree.walk();
  const read = (field: string | null): RawNode => {
    const raw: RawNode = {
      type: cursor.nodeType,
      start: cursor.startIndex,
      end: cursor.endIndex,
      named: cursor.nodeIsNamed,
      field,
      children: [],
    };
    if (cursor.gotoFirstChild()) {
      do raw.children.push(read(cursor.currentFieldName));
      while (cursor.gotoNextSibling());
      cursor.gotoParent();
    }
    return raw;
  };
  const rawRoot = read(null);
  cursor.delete();

  // Pass 2: number the nodes in pre-order and compute sizes, heights, and hashes.
  const nodes: SyntaxNode[] = [];
  const build = (raw: RawNode, parent: SyntaxNode | null, childIndex: number): SyntaxNode => {
    const node: SyntaxNode = {
      id: nodes.length,
      type: raw.type,
      label: '',
      text: '',
      start: raw.start,
      end: raw.end,
      named: raw.named,
      field: raw.field,
      parent,
      children: [],
      childIndex,
      hash: 0,
      height: 1,
      size: 1,
    };
    nodes.push(node);

    for (const child of withTextLeaves(raw, text)) {
      node.children.push(build(child, node, node.children.length));
    }

    if (node.children.length === 0) {
      node.text = text.slice(node.start, node.end);
      const normalized = language.normalizeToken?.(node.type, node.text);
      node.type = normalized?.type ?? node.type;
      node.label = key(normalized?.label ?? node.text, endsLine(text, node.end));
    } else {
      for (const child of node.children) {
        node.size += child.size;
        node.height = Math.max(node.height, child.height + 1);
      }
    }
    node.hash = hasher.hash(node.type, node.label, node.children);
    return node;
  };

  const root = build(rawRoot, null, 0);
  return { root, nodes, text };
}

/**
 * Children of an inner node, plus a leaf for any non-whitespace text between them. Some grammars
 * keep text in no node of its own, such as the `.2f` in the Python f-string `{x:.2f}`.
 */
function withTextLeaves(raw: RawNode, text: string): RawNode[] {
  if (raw.children.length === 0) return [];
  const result: RawNode[] = [];
  const addText = (from: number, to: number) => {
    const gap = text.slice(from, to);
    const trimmed = gap.trim();
    if (!trimmed) return;
    const start = from + gap.indexOf(trimmed);
    result.push({
      type: TEXT_NODE_TYPE,
      start,
      end: start + trimmed.length,
      named: false,
      field: null,
      children: [],
    });
  };
  let position = raw.start;
  for (const child of raw.children) {
    addText(position, child.start);
    result.push(child);
    position = Math.max(position, child.end);
  }
  addText(position, raw.end);
  return result;
}

/** True when `node` is `ancestor` or inside it. */
export function isInside(node: SyntaxNode, ancestor: SyntaxNode): boolean {
  return node.id >= ancestor.id && node.id < ancestor.id + ancestor.size;
}

/**
 * The name a declaration is known by: the text of its single "name" field, looking through
 * wrappers such as `export ...`, decorators, and `const x = ...`.
 */
export function declarationName(node: SyntaxNode): string | undefined {
  let nameNode: SyntaxNode | undefined;
  for (const child of node.children) {
    if (child.field !== 'name') continue;
    if (nameNode || child.children.length > 0) return undefined;
    nameNode = child;
  }
  if (nameNode) return nameNode.label;

  const wrapped = node.children.find(
    (child) => child.field === 'definition' || child.field === 'declaration',
  );
  if (wrapped) return declarationName(wrapped);

  if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') {
    const declarators = node.children.filter((child) => child.type === 'variable_declarator');
    if (declarators.length === 1 && declarators[0]) return declarationName(declarators[0]);
  }
  return undefined;
}
