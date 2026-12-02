import type { LanguageConfig } from './config';
import { python } from './python';
import { tsx, typescript } from './typescript';

export type { LanguageConfig } from './config';

/** VS Code language ID → language config. */
const byLanguageId: Readonly<Record<string, LanguageConfig>> = {
  typescript,
  typescriptreact: tsx,
  javascript: tsx,
  javascriptreact: tsx,
  python,
};

export function languageForId(languageId: string): LanguageConfig | undefined {
  return byLanguageId[languageId];
}
