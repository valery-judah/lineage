import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Language, Parser } from 'web-tree-sitter';
import type { LanguageConfig } from '../languages';

let runtimeReady: Promise<void> | undefined;

/** Loads the tree-sitter runtime. Safe to call more than once. */
export function initTreeSitter(runtimeWasmPath?: string): Promise<void> {
  runtimeReady ??= Parser.init(runtimeWasmPath ? { locateFile: () => runtimeWasmPath } : undefined);
  return runtimeReady;
}

/** Loads grammar .wasm files on first use and keeps them in memory. */
export class GrammarLoader {
  private readonly loaded = new Map<string, Promise<Language>>();

  constructor(private readonly grammarDir: string) {}

  load(config: LanguageConfig): Promise<Language> {
    let language = this.loaded.get(config.grammarFile);
    if (!language) {
      language = readFile(join(this.grammarDir, config.grammarFile)).then((bytes) =>
        Language.load(bytes),
      );
      this.loaded.set(config.grammarFile, language);
    }
    return language;
  }
}
