import { Parser } from 'web-tree-sitter';
import type { DiffOptions, DiffResult, EngineOptions, OutlineItem, ParseSummary } from './api';
import { diffTexts } from './diff';
import { isProse, languageForId } from './languages';
import { GrammarLoader, initTreeSitter } from './parse/grammars';
import { outlineOf } from './parse/outline';

export type {
  Change,
  DiffOptions,
  DiffResult,
  EngineOptions,
  OutlineItem,
  ParseSummary,
  TextRange,
} from './api';

export interface Engine {
  supports(languageId: string): boolean;
  /** Returns undefined when the language has no grammar. */
  parse(languageId: string, text: string): Promise<ParseSummary | undefined>;
  /** Compares two versions of a file. Uses the line diff when the language has no grammar. */
  diff(
    languageId: string,
    before: string,
    after: string,
    options?: DiffOptions,
  ): Promise<DiffResult>;
  /** Functions, methods, and classes. Returns undefined when the language has no grammar. */
  outline(languageId: string, text: string): Promise<OutlineItem[] | undefined>;
}

export async function createEngine(options: EngineOptions): Promise<Engine> {
  await initTreeSitter(options.runtimeWasmPath);
  const grammars = new GrammarLoader(options.grammarDir);
  const parser = new Parser();

  return {
    supports: (languageId) => languageForId(languageId) !== undefined,

    async parse(languageId, text) {
      const config = languageForId(languageId);
      if (!config) return undefined;

      parser.setLanguage(await grammars.load(config));
      const start = performance.now();
      const tree = parser.parse(text);
      const durationMs = performance.now() - start;
      if (!tree) throw new Error(`tree-sitter returned no tree for ${config.name}`);

      try {
        return {
          grammar: config.name,
          nodeCount: tree.rootNode.descendantCount,
          hasErrors: tree.rootNode.hasError,
          durationMs,
        };
      } finally {
        tree.delete();
      }
    },

    async diff(languageId, before, after, options) {
      const config = languageForId(languageId);
      const grammar = config && (await grammars.load(config));
      const start = performance.now();
      if (grammar) parser.setLanguage(grammar);
      const syntax = config && { parser, language: config };
      const result = diffTexts(before, after, syntax, options, isProse(languageId));
      return { ...result, durationMs: performance.now() - start };
    },

    async outline(languageId, text) {
      const config = languageForId(languageId);
      if (!config) return undefined;
      parser.setLanguage(await grammars.load(config));
      const tree = parser.parse(text);
      if (!tree) throw new Error(`tree-sitter returned no tree for ${config.name}`);
      try {
        return outlineOf(tree.rootNode, config.outline);
      } finally {
        tree.delete();
      }
    },
  };
}
