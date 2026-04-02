// The blocks of a conflicted file for the merge tool and the conflicts page: what each side
// changed, and the conflicts Lineage can merge by itself. No VS Code imports, so it can be
// tested on its own.
import type { MergeViewChunk } from '../../protocol/messages';
import type { ConflictVersions } from './conflict-state';
import { mergeChunks, mergeImports, mergeWords, spanText } from './three-way';

/**
 * Tells whether a text has syntax errors; undefined when the language has no parser. Used to
 * drop a merged conflict that breaks the code.
 */
export type SyntaxCheck = (text: string) => Promise<boolean | undefined>;

/** The versions with "\n" line breaks, and whether the file used "\r\n". */
export function withUnixEndings(versions: ConflictVersions): {
  versions: ConflictVersions;
  crlf: boolean;
} {
  const crlf = /\r\n/.test(versions.ours || versions.theirs || versions.base);
  const unix = (text: string) => text.replace(/\r\n/g, '\n');
  return {
    versions: {
      base: unix(versions.base),
      ours: unix(versions.ours),
      theirs: unix(versions.theirs),
    },
    crlf,
  };
}

/** True when a version has a NUL character, as binary files do. */
export function isBinary(versions: ConflictVersions): boolean {
  return [versions.base, versions.ours, versions.theirs].some((text) => text.includes('\0'));
}

/**
 * The blocks of the file. Conflicts that can be merged word by word, or as import lists, get
 * that merge, unless `check` finds that it adds syntax errors ours doesn't have.
 */
export async function mergeViewChunks(
  versions: ConflictVersions,
  languageId: string,
  check?: SyntaxCheck,
): Promise<MergeViewChunk[]> {
  const { base, ours, theirs } = versions;
  const chunks: MergeViewChunk[] = mergeChunks(base, ours, theirs);
  const oursHasErrors = check ? await check(ours) : undefined;
  for (const chunk of chunks) {
    if (chunk.kind !== 'conflict') continue;
    const parts = [
      spanText(base, chunk.base),
      spanText(ours, chunk.ours),
      spanText(theirs, chunk.theirs),
    ] as const;
    const imports = mergeImports(...parts, languageId);
    const words = imports === undefined ? mergeWords(...parts) : undefined;
    const text = imports ?? words;
    if (text === undefined) continue;
    if (check && oursHasErrors === false) {
      const merged = ours.slice(0, chunk.ours.start) + text + ours.slice(chunk.ours.end);
      if (await check(merged)) continue;
    }
    chunk.resolution = { text, method: imports !== undefined ? 'imports' : 'words' };
  }
  return chunks;
}

/** How many blocks each kind of the page counts. */
export function chunkCounts(chunks: readonly MergeViewChunk[]): {
  conflicts: number;
  changes: number;
  simple: number;
} {
  const conflicts = chunks.filter((chunk) => chunk.kind === 'conflict');
  return {
    conflicts: conflicts.length,
    changes: chunks.length - conflicts.length,
    simple: conflicts.filter((chunk) => chunk.resolution).length,
  };
}

/**
 * The file with every block merged: the changes of each side, and conflicts merged by Lineage.
 * Undefined when a conflict needs a person.
 */
export function mergeAll(
  versions: ConflictVersions,
  chunks: readonly MergeViewChunk[],
): string | undefined {
  let result = '';
  let position = 0;
  for (const chunk of chunks) {
    result += versions.base.slice(position, chunk.base.start);
    if (chunk.kind === 'conflict') {
      if (!chunk.resolution) return undefined;
      result += chunk.resolution.text;
    } else if (chunk.kind === 'theirs') {
      result += spanText(versions.theirs, chunk.theirs);
    } else {
      result += spanText(versions.ours, chunk.ours);
    }
    position = chunk.base.end;
  }
  return result + versions.base.slice(position);
}
