import type { LanguageConfig } from './config';
import { python } from './python';
import { scala } from './scala';
import { tsx, typescript } from './typescript';

export type { LanguageConfig } from './config';

/** VS Code language ID → language config. */
const byLanguageId: Readonly<Record<string, LanguageConfig>> = {
  typescript,
  typescriptreact: tsx,
  javascript: tsx,
  javascriptreact: tsx,
  python,
  scala,
};

export function languageForId(languageId: string): LanguageConfig | undefined {
  return byLanguageId[languageId];
}

/** VS Code language IDs of text written in sentences, whose word changes are joined (joinNearbyEdits). */
const PROSE = new Set(['markdown', 'plaintext', 'restructuredtext', 'asciidoc', 'latex']);

export function isProse(languageId: string): boolean {
  return PROSE.has(languageId);
}
