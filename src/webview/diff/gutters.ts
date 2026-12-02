// Gutter parts shared by the side by side and inline views: line numbers, and the block colors
// carried into the gutters, so a changed block reads as one band from side to side.
import { type Extension, RangeSet, type Text } from '@codemirror/state';
import { GutterMarker, gutter, gutterLineClass } from '@codemirror/view';
import type { LineKind } from './lines';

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

class KindClass extends GutterMarker {
  constructor(override elementClass: string) {
    super();
  }
}

const KIND_CLASSES: Record<LineKind, KindClass> = {
  added: new KindClass('cm-diff-gutter-added'),
  removed: new KindClass('cm-diff-gutter-removed'),
  changed: new KindClass('cm-diff-gutter-changed'),
  moved: new KindClass('cm-diff-gutter-moved'),
};

/** Gives the gutter next to each changed line (1-based, in `kinds`) its line's color. */
export function kindGutterClasses(doc: Text, kinds: ReadonlyMap<number, LineKind>): Extension {
  const ranges = [...kinds]
    .filter(([line]) => line <= doc.lines)
    .map(([line, kind]) => KIND_CLASSES[kind].range(doc.line(line).from));
  return gutterLineClass.of(RangeSet.of(ranges, true));
}
