// Reads the diff fixtures in test/fixtures/diff (see the README there).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { Engine } from '../../../src/engine';
import type { DiffResult } from '../../../src/engine/api';

export const projectRoot = resolve(import.meta.dirname, '../../..');
export const fixturesDir = join(projectRoot, 'test/fixtures/diff');

const languageIds: Record<string, string> = {
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.scala': 'scala',
};

/** Cases where the file was renamed: the two differently named files are compared with each other. */
const renamedCases = new Set(['python/rename-file']);

export interface FileDiff {
  name: string;
  before: string;
  after: string;
  result: DiffResult;
}

/** All cases, as "language/case". */
export function caseNames(): string[] {
  return ['javascript', 'python', 'scala', 'typescript'].flatMap((language) =>
    readdirSync(join(fixturesDir, language), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${language}/${entry.name}`)
      .sort(),
  );
}

/** One side of a case: file name → text, with ".crlf." files converted to CRLF line endings. */
function readSide(caseName: string, side: 'before' | 'after'): Map<string, string> {
  const dir = join(fixturesDir, caseName, side);
  const files = new Map<string, string>();
  if (!existsSync(dir)) return files;
  for (const file of readdirSync(dir).sort()) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (file.includes('.crlf.'))
      files.set(file.replace('.crlf.', '.'), text.replace(/\r?\n/g, '\r\n'));
    else files.set(file, text);
  }
  return files;
}

export async function diffCase(engine: Engine, caseName: string): Promise<FileDiff[]> {
  const before = readSide(caseName, 'before');
  const after = readSide(caseName, 'after');

  const pairs: [name: string, before: string, after: string][] = [];
  if (renamedCases.has(caseName)) {
    const [beforeName = '', beforeText = ''] = [...before][0] ?? [];
    const [afterName = '', afterText = ''] = [...after][0] ?? [];
    pairs.push([`${beforeName} → ${afterName}`, beforeText, afterText]);
  } else {
    for (const name of [...new Set([...before.keys(), ...after.keys()])].sort()) {
      pairs.push([name, before.get(name) ?? '', after.get(name) ?? '']);
    }
  }

  const diffs: FileDiff[] = [];
  for (const [name, beforeText, afterText] of pairs) {
    const languageId = languageIds[extname(name)] ?? 'plaintext';
    const result = await engine.diff(languageId, beforeText, afterText);
    diffs.push({ name, before: beforeText, after: afterText, result });
  }
  return diffs;
}
