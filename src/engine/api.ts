// Types shared by the engine and its callers. No runtime code, so the extension host can import it freely.

export interface EngineOptions {
  /** Folder that holds the grammar .wasm files. */
  grammarDir: string;
  /** Path to web-tree-sitter.wasm. Defaults to the copy inside the web-tree-sitter package. */
  runtimeWasmPath?: string;
}

export interface ParseSummary {
  /** Grammar used, such as "typescript", "tsx", or "python". */
  grammar: string;
  nodeCount: number;
  hasErrors: boolean;
  durationMs: number;
}

/** A span of text: offsets in UTF-16 code units (JavaScript string indices), end exclusive. */
export interface TextRange {
  start: number;
  end: number;
}

export type ChangeKind = 'added' | 'removed' | 'updated' | 'moved';

/**
 * One difference between the two texts.
 * - added: `after` only. removed: `before` only.
 * - updated: text replaced in place; both ranges.
 * - moved: code that moved; `before` is where it was, `after` is where it is. Edits inside moved
 *   code are reported as separate changes whose ranges fall inside these two ranges.
 */
export interface Change {
  kind: ChangeKind;
  before?: TextRange;
  after?: TextRange;
  /** True when the change doesn't affect the code: quote style, trailing commas, optional semicolons. */
  formatting?: boolean;
  /**
   * Added and removed changes: the offset in the other text where the code would be. The viewer
   * marks that place when the change is inside a changed line.
   */
  anchor?: number;
  /**
   * Updated changes: the words that differ, when the two sides have words in common, as
   * changes of their own ("ttl" → "ttl=60" has one part: "=60" added). The viewer highlights
   * the parts; the change still counts as one.
   */
  parts?: Change[];
}

export type LineEnding = 'LF' | 'CRLF' | 'mixed' | 'none';

export type FallbackReason = 'unsupported-language' | 'syntax-errors' | 'too-large';

export interface DiffResult {
  /** "structure": compared syntax trees. "line": compared lines, then words inside changed lines. */
  mode: 'structure' | 'line';
  /** Why the line diff was used. */
  fallbackReason?: FallbackReason;
  changes: Change[];
  /**
   * Pairs of 0-based line numbers [before, after] that the viewer shows side by side, increasing
   * on both sides. Lines between pairs are padded so the pairs line up.
   */
  alignment: [number, number][];
  /** Set when the two texts use different line endings. Line endings never count as changes. */
  lineEndings?: { before: LineEnding; after: LineEnding };
  durationMs: number;
}

/** Differences to leave out of the comparison. */
export interface DiffOptions {
  /**
   * "trailing": spaces and tabs at the end of a line don't count. "all": no spaces or tabs
   * count, so "a + b" equals "a+b". Line breaks still separate lines either way.
   */
  ignoreWhitespace?: 'none' | 'trailing' | 'all';
  /** Uppercase and lowercase letters compare equal. */
  ignoreCase?: boolean;
  /** Blank lines that were added or removed don't count. */
  ignoreBlankLines?: boolean;
}

/** A function, method, or class in a file. */
export interface OutlineItem {
  kind: 'function' | 'method' | 'class';
  name: string;
  /**
   * 0-based lines, inclusive. The start includes what belongs to the definition before it:
   * decorators, `export`, and `const f =` for functions assigned to a name.
   */
  startLine: number;
  endLine: number;
}

/** Methods the engine worker answers: method name → parameters and result. */
export interface EngineMethods {
  parse: {
    /** languageId uses VS Code's language IDs, such as "typescript" or "python". */
    params: { languageId: string; text: string };
    /** null when the language has no grammar. */
    result: ParseSummary | null;
  };
  diff: {
    params: { languageId: string; before: string; after: string; options?: DiffOptions };
    result: DiffResult;
  };
  /**
   * Top-level functions and classes, and the methods of classes. Functions inside functions
   * aren't listed. null when the language has no grammar.
   */
  outline: {
    params: { languageId: string; text: string };
    result: OutlineItem[] | null;
  };
}

export type EngineRequest = {
  [M in keyof EngineMethods]: { id: number; method: M; params: EngineMethods[M]['params'] };
}[keyof EngineMethods];

export type EngineResponse = { id: number; result: unknown } | { id: number; error: string };
