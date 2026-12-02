// The functions, classes, and methods a diff changed: both versions' definitions, paired, with
// the changes inside each one.

import type { Change, OutlineChange, TextRange } from '../api';
import type { Definition } from '../parse/outline';
import type { SyntaxNode } from '../parse/syntax-tree';
import { lineIndexer } from '../text';
import type { Mapping } from './mapping';

export interface OutlineVersion {
  text: string;
  definitions: Definition[];
}

/** A definition of one version or both, while the list is built. */
interface Entry {
  before?: Definition;
  after?: Definition;
  /** Index in its version's definitions, to keep the text's order on ties. */
  order: number;
  /** Where it goes in the list: its first line in the new version (or where it would be). */
  line: number;
  children: Entry[];
  item?: Omit<OutlineChange, 'depth'>;
}

/**
 * Lists the definitions that changed, in the order of the new version. Definitions are paired by
 * the node mapping when there is one, so a renamed function stays one function, and then by name
 * inside the same class. Removed definitions go where they would be in the new version.
 */
export function outlineChanges(
  before: OutlineVersion,
  after: OutlineVersion,
  changes: readonly Change[],
  alignment: readonly [number, number][],
  mapping?: Mapping,
): OutlineChange[] {
  const pairs = pairDefinitions(before.definitions, after.definitions, mapping);
  const lineOf = { before: lineIndexer(before.text), after: lineIndexer(after.text) };
  const afterLineOf = (line: number) => newVersionLine(alignment, line);

  // One entry per definition, or per pair.
  const beforeEntries = new Map<number, Entry>();
  const afterEntries = new Map<number, Entry>();
  for (const [index, definition] of after.definitions.entries()) {
    afterEntries.set(index, {
      after: definition,
      order: index,
      line: definition.startLine,
      children: [],
    });
  }
  for (const [index, definition] of before.definitions.entries()) {
    const partner = pairs.get(index);
    const paired = partner === undefined ? undefined : afterEntries.get(partner);
    if (paired) paired.before = definition;
    beforeEntries.set(
      index,
      paired ?? {
        before: definition,
        order: index,
        line: afterLineOf(definition.startLine),
        children: [],
      },
    );
  }

  // Nested as in the new version; a removed definition stays in its old class.
  const roots: Entry[] = [];
  const add = (entry: Entry, parent: Entry | undefined) => (parent?.children ?? roots).push(entry);
  for (const [index, entry] of afterEntries) {
    const parent = after.definitions[index]?.parent;
    add(entry, parent === undefined ? undefined : afterEntries.get(parent));
  }
  for (const [index, entry] of beforeEntries) {
    if (entry.after) continue;
    const parent = before.definitions[index]?.parent;
    add(entry, parent === undefined ? undefined : beforeEntries.get(parent));
  }

  for (const entry of new Set([...afterEntries.values(), ...beforeEntries.values()])) {
    entry.item = describe(entry, before, changes, lineOf, afterLineOf);
  }

  const list: OutlineChange[] = [];
  const visit = (entries: Entry[], depth: number) => {
    entries.sort((x, y) => x.line - y.line || x.order - y.order);
    for (const entry of entries) {
      const item = entry.item;
      if (item) list.push({ ...item, depth });
      visit(entry.children, item ? depth + 1 : depth);
    }
  };
  visit(roots, 0);
  return list;
}

/** Before-side index → after-side index. */
function pairDefinitions(
  before: readonly Definition[],
  after: readonly Definition[],
  mapping: Mapping | undefined,
): Map<number, number> {
  const pairs = new Map<number, number>();
  const pairedAfter = new Set<number>();
  const pair = (b: number, a: number) => {
    pairs.set(b, a);
    pairedAfter.add(a);
  };

  // The definitions the matcher paired.
  if (mapping) {
    const afterByRange = new Map(after.map((d, index) => [`${d.node.start}:${d.node.end}`, index]));
    for (const [index, definition] of before.entries()) {
      const node = findNode(mapping.before.root, definition.node);
      const partner = node && mapping.afterOf(node);
      const match = partner && afterByRange.get(`${partner.start}:${partner.end}`);
      if (match !== undefined && !pairedAfter.has(match)) pair(index, match);
    }
  }

  // Then by name, kind, and class: definitions the matcher didn't pair, such as a function
  // rewritten so much that little of it matched. Classes come before their methods, so a
  // method's class is already paired.
  const keyOf = (definition: Definition, parent: string) =>
    `${parent}\u0000${definition.kind === 'class' ? 'class' : 'function'}\u0000${definition.name}`;
  const waiting = new Map<string, number[]>();
  for (const [index, definition] of after.entries()) {
    if (pairedAfter.has(index)) continue;
    const key = keyOf(definition, String(definition.parent ?? ''));
    waiting.set(key, [...(waiting.get(key) ?? []), index]);
  }
  for (const [index, definition] of before.entries()) {
    if (pairs.has(index)) continue;
    const parent = definition.parent;
    const parentKey = parent === undefined ? '' : String(pairs.get(parent) ?? `old ${parent}`);
    const match = waiting.get(keyOf(definition, parentKey))?.shift();
    if (match !== undefined) pair(index, match);
  }
  return pairs;
}

/** The node with these offsets and type, found by going down from `root`. */
function findNode(
  root: SyntaxNode,
  target: { type: string; start: number; end: number },
): SyntaxNode | undefined {
  let node: SyntaxNode | undefined = root;
  while (node) {
    if (node.start === target.start && node.end === target.end && node.type === target.type) {
      return node;
    }
    node = childAround(node.children, target);
  }
  return undefined;
}

/** The child that holds `target`. Children are in text order and don't overlap. */
function childAround(
  children: readonly SyntaxNode[],
  target: { start: number; end: number },
): SyntaxNode | undefined {
  // The last child that starts at or before the target; an empty child at the same place may
  // come before the one that holds it, so look back from there.
  let lo = 0;
  let hi = children.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((children[mid] as SyntaxNode).start <= target.start) {
      last = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  for (let index = last; index >= 0; index--) {
    const child = children[index] as SyntaxNode;
    if (child.end < target.start) break;
    if (child.start <= target.start && target.end <= child.end) return child;
  }
  return undefined;
}

/** The line of the new version that `line` of the old version is next to (x.5: between lines). */
function newVersionLine(alignment: readonly [number, number][], line: number): number {
  let lo = 0;
  let hi = alignment.length - 1;
  let found: [number, number] | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const pair = alignment[mid] as [number, number];
    if (pair[0] <= line) {
      found = pair;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (!found) return -0.5;
  return found[0] === line ? found[1] : found[1] + 0.5;
}

const overlaps = (range: TextRange, definition: Definition) =>
  range.start === range.end
    ? definition.start <= range.start && range.start < definition.end
    : range.start < definition.end && definition.start < range.end;

const contains = (range: TextRange, node: { start: number; end: number }) =>
  range.start <= node.start && node.end <= range.end;

/** The entry's status, counts, and the line to show, or undefined when nothing in it changed. */
function describe(
  entry: Entry,
  before: OutlineVersion,
  changes: readonly Change[],
  lineOf: { before: (offset: number) => number; after: (offset: number) => number },
  afterLineOf: (line: number) => number,
): Omit<OutlineChange, 'depth'> | undefined {
  const { before: old, after: current } = entry;
  const definition = (current ?? old) as Definition;
  const oldParent = old?.parent === undefined ? undefined : before.definitions[old.parent];

  const counts = { changes: 0, formatting: 0 };
  let moved = false;
  /** The first change inside it, formatting changes apart: [place in the new version, target]. */
  const first: Record<'code' | 'formatting', [number, OutlineChange['target']] | undefined> = {
    code: undefined,
    formatting: undefined,
  };

  for (const change of changes) {
    const inBefore = old && change.before && overlaps(change.before, old);
    const inAfter = current && change.after && overlaps(change.after, current);
    if (!inBefore && !inAfter) continue;
    if (
      change.kind === 'moved' &&
      old &&
      current &&
      change.before &&
      change.after &&
      contains(change.before, old.node) &&
      contains(change.after, current.node)
    ) {
      // It moved, or the class it's in did (then it moved with the class).
      if (!oldParent || !contains(change.before, oldParent.node)) moved = true;
      continue;
    }
    const kind = change.formatting ? 'formatting' : 'code';
    if (change.formatting) counts.formatting++;
    else counts.changes++;
    let place: [number, OutlineChange['target']];
    if (inAfter && current && change.after) {
      const line = clamp(lineOf.after(change.after.start), current);
      place = [line, { side: 'after', line }];
    } else {
      const line = clamp(lineOf.before((change.before as TextRange).start), old as Definition);
      place = [afterLineOf(line), { side: 'before', line }];
    }
    const best = first[kind];
    if (!best || place[0] < best[0]) first[kind] = place;
  }

  let status: OutlineChange['status'];
  if (!old) status = 'added';
  else if (!current) status = 'removed';
  else if (moved) status = 'moved';
  else if (counts.changes + counts.formatting > 0) status = 'changed';
  else return undefined;

  const start: OutlineChange['target'] = current
    ? { side: 'after', line: current.startLine }
    : { side: 'before', line: (old as Definition).startLine };
  let target = start;
  if (status === 'changed') target = first.code?.[1] ?? first.formatting?.[1] ?? start;
  else if (status === 'moved') target = first.code?.[1] ?? start;
  return {
    kind: definition.kind,
    name: definition.name,
    ...(old && current && old.name !== current.name && { previousName: old.name }),
    status,
    changes: counts.changes,
    formatting: counts.formatting,
    ...(old && { before: { startLine: old.startLine, endLine: old.endLine } }),
    ...(current && { after: { startLine: current.startLine, endLine: current.endLine } }),
    target,
  };
}

const clamp = (line: number, definition: Definition) =>
  Math.min(Math.max(line, definition.startLine), definition.endLine);
