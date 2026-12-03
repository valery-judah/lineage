// The change outline: which functions, classes, and methods to list, and how to describe them.
import type { OutlineChange } from '../../protocol/messages';
import { plural } from '../../protocol/text';

/**
 * The items to list: those with changes that are shown. Formatting changes count only when they're
 * shown. A class stays listed while one of its methods is.
 */
export function visibleOutline(
  items: readonly OutlineChange[],
  showFormatting: boolean,
): OutlineChange[] {
  const keep = items.map(
    (item) =>
      item.status !== 'changed' || item.changes > 0 || (showFormatting && item.formatting > 0),
  );
  for (let index = items.length - 1; index >= 0; index--) {
    if (!keep[index]) continue;
    // The items it's inside come before it, each with a smaller depth.
    let depth = (items[index] as OutlineChange).depth;
    for (let above = index - 1; above >= 0 && depth > 0; above--) {
      const item = items[above] as OutlineChange;
      if (item.depth < depth) {
        keep[above] = true;
        depth = item.depth;
      }
    }
  }
  return items.filter((_, index) => keep[index]);
}

const KIND_NAMES: Record<OutlineChange['kind'], string> = {
  function: 'Function',
  method: 'Method',
  class: 'Class',
};

/** A short word after the name: what happened to it, when it's more than edits inside. */
export function outlineTag(item: OutlineChange): string | undefined {
  if (item.status !== 'changed') return item.status;
  if (item.previousName !== undefined) return 'renamed';
  if (item.changes === 0 && item.formatting > 0) return 'formatting';
  return undefined;
}

/** Such as "Method total: 2 changes, lines 12–20 (were 10–18)". */
export function outlineTitle(item: OutlineChange): string {
  const name = item.previousName ? `${item.previousName} → ${item.name}` : item.name;
  const counts = [
    item.changes > 0 && plural(item.changes, 'change'),
    item.formatting > 0 && `${item.formatting} formatting`,
  ].filter(Boolean);
  const what =
    item.status === 'added'
      ? 'added'
      : item.status === 'removed'
        ? 'removed'
        : item.status === 'moved'
          ? counts.length > 0
            ? `moved, with ${counts.join(' and ')} inside`
            : 'moved'
          : counts.join(', ');
  const span = item.after ?? item.before;
  const lines = span ? `, ${lineSpan(span.startLine, span.endLine)}` : '';
  const old =
    item.status === 'moved' && item.before
      ? ` (was ${lineSpan(item.before.startLine, item.before.endLine)})`
      : '';
  return `${KIND_NAMES[item.kind]} ${name}: ${what}${lines}${old}`;
}

const lineSpan = (start: number, end: number) =>
  start === end ? `line ${start + 1}` : `lines ${start + 1}–${end + 1}`;

/** Tells items apart in a list. */
export function outlineKey(item: OutlineChange): string {
  return `${item.depth}:${item.name}:${item.before?.startLine ?? ''}:${item.after?.startLine ?? ''}`;
}
