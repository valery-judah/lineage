// Gutter parts shared by the side by side and inline views: line numbers, and the block colors
// carried into the gutters, so a changed block reads as one band from side to side.
import { type Extension, RangeSet, StateField, type Text } from '@codemirror/state';
import { GutterMarker, gutter, gutterLineClass } from '@codemirror/view';
import { type Insertion, insertionMark, type LineKind } from './lines';

export class NumberMarker extends GutterMarker {
  constructor(readonly text: string) {
    super();
  }

  override eq(other: NumberMarker): boolean {
    return other.text === this.text;
  }

  override toDOM(): Node {
    return document.createTextNode(this.text);
  }
}

/**
 * The editor's line numbers, before the text or after it. CodeMirror's own line numbers are
 * always before it; the old side of the side by side view has them after, next to the new side's.
 */
export function lineNumberGutter(side: 'before' | 'after'): Extension {
  return gutter({
    class: 'cm-lineNumbers',
    side,
    lineMarker: (view, block) => new NumberMarker(String(view.state.doc.lineAt(block.from).number)),
    initialSpacer: (view) => new NumberMarker(String(view.state.doc.lines)),
  });
}

class FollowedMarker extends GutterMarker {
  override elementClass = 'cm-diff-followed';
}

const followedMarker = new FollowedMarker();

/**
 * A bar next to the lines a line history follows (0-based lines of the editor's text). Nothing
 * when there are none.
 */
export function followedGutter(lines: ReadonlySet<number>, side: 'before' | 'after'): Extension {
  if (lines.size === 0) return [];
  return gutter({
    class: 'cm-diff-followed-gutter',
    side,
    lineMarker: (view, block) =>
      lines.has(view.state.doc.lineAt(block.from).number - 1) ? followedMarker : null,
  });
}

class LineClass extends GutterMarker {
  constructor(override elementClass: string) {
    super();
  }
}

/**
 * Gives the gutter next to each changed line (1-based, in `kinds`) its line's color, and draws
 * the thin lines of `insertions` through the gutter too.
 */
export function kindGutterClasses(
  doc: Text,
  kinds: ReadonlyMap<number, LineKind>,
  insertions: readonly Insertion[] = [],
): Extension {
  const classes = new Map<number, string[]>();
  const add = (line: number, className: string) => {
    if (line >= 1 && line <= doc.lines)
      classes.set(line, [...(classes.get(line) ?? []), className]);
  };
  for (const [line, kind] of kinds) add(line, `cm-diff-gutter-${kind}`);
  for (const insertion of insertions) {
    const { line, className } = insertionMark(insertion, doc.lines);
    add(line, className);
  }
  const ranges = [...classes].map(([line, names]) =>
    new LineClass(names.join(' ')).range(doc.line(line).from),
  );
  // Moves with the text when the user edits it, until the diff is computed again.
  return StateField.define<RangeSet<GutterMarker>>({
    create: () => RangeSet.of(ranges, true),
    update: (value, transaction) => value.map(transaction.changes),
    provide: (field) => gutterLineClass.from(field),
  });
}
