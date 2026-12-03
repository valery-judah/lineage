// The commits that changed one function, method, or class, following it back through older
// versions of the file when it moves or its name changes. No VS Code imports, so it can be tested
// on its own.
import type { DiffResult, OutlineItem } from '../../engine/api';
import { splitLines } from '../../engine/text';
import type { LineRange } from '../../protocol/messages';
import type { FileRevision, LineRevision } from '../git/log';

/** A definition in one version of a file, named with the classes it's in: ["Cache", "get"]. */
export interface NamedDefinition {
  names: string[];
  kind: OutlineItem['kind'];
  lines: LineRange;
}

/** A commit that changed the definition. */
export interface FunctionRevision extends LineRevision {
  /** Set when the commit changed its name, or moved it into another class: its old names. */
  previousNames?: string[];
}

/** One version of the file: its text, lines, and definitions. */
export interface FileVersion {
  text: string;
  lines: string[];
  definitions: NamedDefinition[];
}

/** What the search reads: versions of the file, and the structure diff of two of them. */
export interface FunctionHistorySource {
  /** The file at a commit; undefined when it isn't there. */
  version(sha: string, path: string): Promise<FileVersion | undefined>;
  diff(before: FileVersion, after: FileVersion): Promise<DiffResult>;
}

export interface FunctionHistoryOptions {
  /** Called before each commit is read, with how many were read before it. */
  onProgress?(read: number): void;
  /** True stops the search; it returns what it found so far. */
  cancelled?(): boolean;
}

/** The definitions of an outline, each with the names of the classes it's in. */
export function namedDefinitions(items: readonly OutlineItem[]): NamedDefinition[] {
  const result: NamedDefinition[] = [];
  // The classes around the current item, outermost first.
  const classes: { endLine: number; names: string[] }[] = [];
  for (const item of items) {
    while (classes.length > 0 && (classes.at(-1)?.endLine ?? 0) < item.endLine) classes.pop();
    const names = [...(classes.at(-1)?.names ?? []), item.name];
    result.push({
      names,
      kind: item.kind,
      lines: { start: item.startLine, end: item.endLine + 1 },
    });
    if (item.kind === 'class') classes.push({ endLine: item.endLine, names });
  }
  return result;
}

/** The innermost definition at line `line` (0-based): a method rather than its class. */
export function definitionAt(
  definitions: readonly NamedDefinition[],
  line: number,
): NamedDefinition | undefined {
  let found: NamedDefinition | undefined;
  for (const definition of definitions) {
    const { start, end } = definition.lines;
    if (start <= line && line < end && (!found || definition.names.length >= found.names.length))
      found = definition;
  }
  return found;
}

/** "Cache.get" for a method, "load" for a function. */
export function definitionLabel(names: readonly string[]): string {
  return names.join('.');
}

function named(
  definitions: readonly NamedDefinition[],
  names: readonly string[],
): NamedDefinition | undefined {
  const label = definitionLabel(names);
  return definitions.find((definition) => definitionLabel(definition.names) === label);
}

function textOf(version: FileVersion, definition: NamedDefinition): string {
  return version.lines.slice(definition.lines.start, definition.lines.end).join('\n');
}

/**
 * The definition in `before` that `definition` (in `after`) was: the one with the same name, or,
 * when no definition has that name, the one the structure diff pairs it with (a new name, or a
 * move into another class). Undefined when `after` added it.
 */
export async function olderDefinition(
  source: FunctionHistorySource,
  before: FileVersion,
  after: FileVersion,
  definition: NamedDefinition,
): Promise<NamedDefinition | undefined> {
  const same = named(before.definitions, definition.names);
  if (same) return same;
  const result = await source.diff(before, after);
  const change = result.outline?.find(
    (item) => item.after?.startLine === definition.lines.start && item.before,
  );
  const start = change?.before?.startLine;
  return before.definitions.find(
    (other) => other.lines.start === start && other.kind === definition.kind,
  );
}

/** True when the definition's text is the same in both versions. */
export function sameText(
  before: FileVersion,
  old: NamedDefinition,
  after: FileVersion,
  definition: NamedDefinition,
): boolean {
  return textOf(before, old) === textOf(after, definition);
}

/**
 * The commits of `history` (the file's history, newest first) that changed the definition named
 * `names`, newest first, each with the definition's lines in its parent's version and its own.
 * The commit that added the definition is the last one. A commit that only moved it isn't listed.
 */
export async function functionHistory(
  source: FunctionHistorySource,
  history: readonly FileRevision[],
  names: readonly string[],
  options: FunctionHistoryOptions = {},
): Promise<FunctionRevision[]> {
  const found: FunctionRevision[] = [];
  let current = names;
  for (const [index, revision] of history.entries()) {
    if (options.cancelled?.()) break;
    options.onProgress?.(index);
    const after = await source.version(revision.sha, revision.path);
    const definition = after && named(after.definitions, current);
    // Not in this version under this name, such as in a commit on another branch.
    if (!after || !definition) continue;
    const parent = revision.parents[0];
    const before =
      parent && revision.previousPath
        ? await source.version(parent, revision.previousPath)
        : undefined;
    const old = before && (await olderDefinition(source, before, after, definition));
    if (before && old && sameText(before, old, after, definition)) continue;
    found.push({
      ...revision,
      // An added definition has no lines in the parent's version.
      lines: { before: old?.lines ?? { start: 0, end: 0 }, after: definition.lines },
      ...(old &&
        definitionLabel(old.names) !== definitionLabel(definition.names) && {
          previousNames: old.names,
        }),
    });
    if (!old) break;
    current = old.names;
  }
  return found;
}

/** Reads file versions once each: a commit's version is usually the next commit's parent's. */
export function cachedVersions(
  read: (sha: string, path: string) => Promise<string | undefined>,
  outline: (text: string) => Promise<readonly OutlineItem[] | null>,
): (sha: string, path: string) => Promise<FileVersion | undefined> {
  const versions = new Map<string, Promise<FileVersion | undefined>>();
  return (sha, path) => {
    const key = `${sha}:${path}`;
    let version = versions.get(key);
    if (!version) {
      version = (async () => {
        const text = await read(sha, path);
        if (text === undefined) return undefined;
        const definitions = versionDefinitions(await outline(text));
        return { text, lines: splitLines(text).lines, definitions };
      })();
      versions.set(key, version);
    }
    return version;
  };
}

function versionDefinitions(items: readonly OutlineItem[] | null): NamedDefinition[] {
  return items ? namedDefinitions(items) : [];
}
