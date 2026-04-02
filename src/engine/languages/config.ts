import type { SyntaxNode } from '../parse/syntax-tree';

export interface LanguageConfig {
  /** Grammar name, used in results and logs. */
  name: string;
  /** File name inside the grammar folder. */
  grammarFile: string;
  /** Node types that hold comments. */
  commentNodeTypes: readonly string[];
  /** Node types that hold import statements. Imports that only changed order count as formatting. */
  importNodeTypes: readonly string[];
  /**
   * Rewrites a token so that spellings with the same meaning compare equal, such as 'x' and "x".
   * The diff still reports the difference, marked as formatting.
   */
  normalizeToken?(type: string, text: string): { type: string; label: string };
  /**
   * True when adding or removing this token or node doesn't change the code, such as an optional
   * semicolon or a Scala 3 `end` marker.
   */
  isFormattingToken?(node: SyntaxNode): boolean;
  /**
   * Groups of node types that can stand in for each other, such as a function expression and an
   * arrow function. The matcher pairs them as if they had the same type, so the code inside a
   * function that became an arrow function stays paired.
   */
  interchangeableTypes?: readonly (readonly string[])[];
  outline: OutlineConfig;
}

/** Node types the outline (functions and classes) is made of. */
export interface OutlineConfig {
  /** Definitions with a `name` field: node type → what it defines. */
  definitions: Readonly<Record<string, 'function' | 'class'>>;
  /**
   * Nodes that give a function value a name (`const f = () => {}`, a class field `f = () => {}`),
   * with the value in their `value` field and the name in their `name` field (or, in Scala, a
   * `pattern` field that holds only a name). They count as functions when the value is one of
   * `functionValues`.
   */
  namedValues?: readonly string[];
  functionValues?: readonly string[];
  /** Nodes around a definition that belong to it: decorators, `export`, `const`. */
  wrappers: readonly string[];
  /** Code inside these isn't searched, so functions nested in functions aren't listed. */
  scopes: readonly string[];
}

const closingBrackets = new Set([')', ']', '}', '>']);

/** A comma right before a closing bracket, or at the end of a list. */
export function isTrailingComma(node: SyntaxNode): boolean {
  if (node.type !== ',' || !node.parent) return false;
  const next = node.parent.children[node.childIndex + 1];
  return next === undefined || closingBrackets.has(next.type);
}
