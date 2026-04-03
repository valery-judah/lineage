// Hidden blocks of unchanged code. Each shows as a bar ("⋯ 42 unchanged lines"); clicking it
// shows the lines again. In the side-by-side view both panes hide the same blocks, so a click
// expands the block in both.
import { type Extension, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { plural } from '../../protocol/text';
import { LINE_HEIGHT } from './decorations';

export interface Fold {
  /** The same block has the same id in both panes. */
  id: number;
  /** 0-based lines, inclusive. */
  from: number;
  to: number;
}

class FoldWidget extends WidgetType {
  constructor(
    readonly id: number,
    readonly lines: number,
    readonly onExpand: (id: number) => void,
  ) {
    super();
  }

  override eq(other: FoldWidget): boolean {
    return other.id === this.id && other.lines === this.lines;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('div');
    element.className = 'cm-diff-fold';
    element.style.height = `${LINE_HEIGHT}em`;
    element.textContent = `⋯ ${plural(this.lines, 'unchanged line')}`;
    element.title = 'Click to show these lines';
    element.addEventListener('mousedown', (event) => event.preventDefault());
    element.addEventListener('click', () => this.onExpand(this.id));
    return element;
  }

  override ignoreEvent(): boolean {
    return true;
  }

  // One line high: -1 tells CodeMirror to use its measured line height.
  override get estimatedHeight(): number {
    return -1;
  }
}

const expandFold = StateEffect.define<number>();

function foldDecorations(
  doc: Text,
  folds: readonly Fold[],
  onExpand: (id: number) => void,
): DecorationSet {
  return Decoration.set(
    // After an edit, until the diff is computed again, a block may be past the end.
    folds
      .filter((fold) => fold.to < doc.lines)
      .map((fold) =>
        Decoration.replace({
          widget: new FoldWidget(fold.id, fold.to - fold.from + 1, onExpand),
          block: true,
        }).range(doc.line(fold.from + 1).from, doc.line(fold.to + 1).to),
      ),
    true,
  );
}

/** Hides `folds` until they're expanded. `onExpand` runs when a bar is clicked. */
export function foldExtension(folds: readonly Fold[], onExpand: (id: number) => void): Extension {
  return StateField.define<{ folds: readonly Fold[]; decorations: DecorationSet }>({
    create: (state) => ({ folds, decorations: foldDecorations(state.doc, folds, onExpand) }),
    update(value, transaction) {
      // Hidden code moves with the text when the user edits it.
      let next = transaction.docChanged
        ? { ...value, decorations: value.decorations.map(transaction.changes) }
        : value;
      for (const effect of transaction.effects) {
        if (!effect.is(expandFold)) continue;
        const remaining = next.folds.filter((fold) => fold.id !== effect.value);
        next = {
          folds: remaining,
          decorations: foldDecorations(transaction.state.doc, remaining, onExpand),
        };
      }
      return next;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
}

/** Shows the lines of the block with this id. */
export function expandFoldIn(view: EditorView, id: number): void {
  view.dispatch({ effects: expandFold.of(id) });
}
