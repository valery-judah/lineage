// CodeMirror decorations for the diff: change highlights, line backgrounds, spacer lines,
// changed line endings, and a short highlight ("flash") on a moved block's other end after a jump.
import { type Extension, type Range, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { otherSide, type PaneLayout, type PaneRange, type Side } from './layout';
import {
  type EndingChange,
  type InlineDoc,
  type Insertion,
  insertionMark,
  type LineKind,
} from './lines';

/** Line height in em; the theme uses the same value, so spacer heights match real lines. */
export const LINE_HEIGHT = 1.5;

/**
 * A line's height in pixels, from VS Code's editor font size. CodeMirror uses it to estimate the
 * height of spacers it hasn't drawn yet; a wrong estimate puts the two sides out of step until
 * they're drawn.
 */
function lineHeightPixels(): number {
  const fontSize = Number.parseFloat(
    getComputedStyle(document.body).getPropertyValue('--vscode-editor-font-size'),
  );
  return (Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 14) * LINE_HEIGHT;
}

/** Blank lines that keep the two sides aligned (see `Spacer`). */
export class SpacerWidget extends WidgetType {
  constructor(
    /** The spacer's place: the line (0-based) it's drawn before, or past the last line. */
    readonly line: number,
    readonly lines: number,
    readonly lineHeight: number,
  ) {
    super();
  }

  override eq(other: SpacerWidget): boolean {
    return other.line === this.line && other.lines === this.lines;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('div');
    element.className = 'cm-diff-spacer';
    element.style.height = `${this.lines * LINE_HEIGHT}em`;
    element.setAttribute('aria-hidden', 'true');
    return element;
  }

  override get estimatedHeight(): number {
    return this.lines * this.lineHeight;
  }
}

/** The line ending of a line whose ending changed, at the end of the line. */
class EndingWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: EndingWidget): boolean {
    return other.label === this.label;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('span');
    element.className = 'cm-diff-ending';
    element.textContent = this.label;
    element.title = 'Line ending changed';
    return element;
  }
}

const endingMarks = new Map<string, Decoration>();

function endingMark(label: string): Decoration {
  let mark = endingMarks.get(label);
  if (!mark) {
    mark = Decoration.widget({ widget: new EndingWidget(label), side: 1 });
    endingMarks.set(label, mark);
  }
  return mark;
}

/**
 * Highlight class and tooltip for a change on one side. In the side by side view, text replaced in
 * place is "changed" on both sides; in the inline view, old text is "removed" and new text "added".
 */
function changeMark(
  change: PaneLayout['changes'][number]['change'],
  side: Side,
  partnerLine: number | undefined,
  inline: boolean,
): Decoration {
  if (change.formatting) {
    return Decoration.mark({
      class: 'cm-diff-formatting',
      attributes: { title: 'Formatting change' },
    });
  }
  if (change.kind === 'moved') {
    const title =
      side === 'before'
        ? `Moved to line ${partnerLine}. Click to go there.`
        : `Moved from line ${partnerLine}. Click to go there.`;
    return Decoration.mark({ class: 'cm-diff-moved', attributes: { title } });
  }
  if (change.kind === 'updated' && !inline) return changedMark;
  return side === 'before' ? removedMark : addedMark;
}

const changedMark = Decoration.mark({ class: 'cm-diff-changed' });
const removedMark = Decoration.mark({ class: 'cm-diff-removed' });
const addedMark = Decoration.mark({ class: 'cm-diff-added' });

/** The line background class of each kind of line. */
export const LINE_CLASSES: Record<LineKind, string> = {
  added: 'cm-diff-line-added',
  removed: 'cm-diff-line-removed',
  changed: 'cm-diff-line-changed',
  moved: 'cm-diff-line-moved',
};

/** The side by side view's decorations for one side. `kinds` comes from `lineKinds`. */
export function changeDecorations(
  side: Side,
  layout: PaneLayout,
  otherDoc: Text,
  kinds: ReadonlyMap<number, LineKind>,
  endings: readonly EndingChange[] = [],
): DecorationSet {
  const { doc } = layout;
  const ranges: Range<Decoration>[] = [];

  for (const { change, range, partner } of layout.changes) {
    if (range.to <= range.from) continue;
    const partnerLine = partner && otherDoc.lineAt(partner.from).number;
    ranges.push(changeMark(change, side, partnerLine, false).range(range.from, range.to));
  }
  for (const { line, label } of endings) {
    ranges.push(endingMark(label).range(doc.line(line + 1).to));
  }
  for (const [line, kind] of kinds) {
    if (line <= doc.lines) {
      ranges.push(Decoration.line({ class: LINE_CLASSES[kind] }).range(doc.line(line).from));
    }
  }

  const lineHeight = lineHeightPixels();
  for (const spacer of layout.spacers) {
    const atEnd = spacer.line >= doc.lines;
    ranges.push(
      Decoration.widget({
        widget: new SpacerWidget(spacer.line, spacer.count, lineHeight),
        block: true,
        side: atEnd ? 1 : -1,
      }).range(atEnd ? doc.length : doc.line(spacer.line + 1).from),
    );
  }

  return Decoration.set(ranges, true);
}

/** The thin lines that show where blocks with no lines on this side would be. */
export function insertionDecorations(doc: Text, insertions: readonly Insertion[]): DecorationSet {
  return Decoration.set(
    insertions.map((insertion) => {
      const { line, className } = insertionMark(insertion, doc.lines);
      return Decoration.line({ class: className }).range(doc.line(line).from);
    }),
    true,
  );
}

/** A moved block in the inline view, and where its other end is. */
export interface InlineMove {
  range: PaneRange;
  partner: PaneRange;
}

/**
 * Decorations for the inline view: each side's changes on the lines shown from that side.
 * Also returns the moved blocks (for click-to-jump), the position of each changed block, and the
 * kind of each changed line.
 */
export function inlineDecorations(
  inline: InlineDoc,
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, readonly EndingChange[]>,
  showFormatting: boolean,
): {
  decorations: DecorationSet;
  moves: InlineMove[];
  targets: number[];
  /** The kind of each changed line (1-based): old lines are "removed", new lines "added". */
  kinds: Map<number, LineKind>;
} {
  const { doc, lines } = inline;
  const ranges: Range<Decoration>[] = [];
  const moves: InlineMove[] = [];
  /** Inline lines (0-based) touched by an edit, and by a move. A line with only moves is purple. */
  const edited = new Set<number>();
  const movedLines = new Set<number>();

  for (const side of ['before', 'after'] as const) {
    const otherDoc = layouts[otherSide(side)].doc;
    for (const { change, range, partner } of layouts[side].changes) {
      if (range.to <= range.from) continue;
      const parts = inline.mapRange(side, range.from, range.to);
      if (parts.length === 0) continue;
      const partnerLine = partner && otherDoc.lineAt(partner.from).number;
      const mark = changeMark(change, side, partnerLine, true);
      const counts = !change.formatting || showFormatting;
      for (const part of parts) {
        if (part.to > part.from) ranges.push(mark.range(part.from, part.to));
        if (!counts) continue;
        const line = doc.lineAt(part.from).number - 1;
        (change.kind === 'moved' ? movedLines : edited).add(line);
      }
      if (change.kind === 'moved' && partner) {
        const partnerParts = inline.mapRange(otherSide(side), partner.from, partner.to);
        const first = partnerParts[0];
        const last = partnerParts.at(-1);
        if (first && last) {
          for (const part of parts)
            moves.push({ range: part, partner: { from: first.from, to: last.to } });
        }
      }
    }
  }

  for (const side of ['before', 'after'] as const) {
    for (const { line, label } of endings[side]) {
      const index = inline.lineOf[side].get(line);
      if (index === undefined || lines[index]?.kind === 'context') continue;
      ranges.push(endingMark(label).range(doc.line(index + 1).to));
    }
  }

  const targets: number[] = [];
  const kinds = new Map<number, LineKind>();
  for (const [index, line] of lines.entries()) {
    if (line.kind === 'context') continue;
    const position = doc.line(index + 1).from;
    if (index === 0 || lines[index - 1]?.kind === 'context') targets.push(position);
    const onlyMoved = movedLines.has(index) && !edited.has(index);
    const kind: LineKind = onlyMoved ? 'moved' : line.kind;
    kinds.set(index + 1, kind);
    ranges.push(Decoration.line({ class: LINE_CLASSES[kind] }).range(position));
  }

  return { decorations: Decoration.set(ranges, true), moves, targets, kinds };
}

const setFlash = StateEffect.define<{ from: number; to: number } | null>();

const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setFlash)) continue;
      next = effect.value
        ? Decoration.set([
            Decoration.mark({ class: 'cm-diff-flash' }).range(effect.value.from, effect.value.to),
          ])
        : Decoration.none;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const flashExtension: Extension = flashField;

/** Scrolls a range to the middle of the pane and highlights it briefly. */
export function flashRange(view: EditorView, from: number, to: number): void {
  view.dispatch({
    effects: [setFlash.of({ from, to }), EditorView.scrollIntoView(from, { y: 'center' })],
  });
  setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: setFlash.of(null) });
  }, 1500);
}
