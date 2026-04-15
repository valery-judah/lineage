// CodeMirror decorations for the diff: change highlights, line backgrounds, spacer lines,
// changed line endings, and a short highlight ("flash") on a moved block's other end after a jump.
import {
  type Extension,
  findClusterBreak,
  type Range,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { ChangeKind } from '../../protocol/messages';
import { otherSide, type PaneLayout, type PaneRange, type Side } from './layout';
import {
  changedLines,
  coversLine,
  type EndingChange,
  type HighlightPiece,
  highlightPieces,
  hunksOf,
  type InlineDoc,
  type Insertion,
  insertionMark,
  type LineKind,
} from './lines';

/**
 * Decorations that move with the text when the user edits it, until the diff is computed again.
 * For a side that can't be edited, the same as `EditorView.decorations.of(set)`.
 */
export function movingDecorations(set: DecorationSet): Extension {
  return StateField.define<DecorationSet>({
    create: () => set,
    update: (value, transaction) => value.map(transaction.changes),
    provide: (field) => EditorView.decorations.from(field),
  });
}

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

/** The mark of a formatting change or of moved code; other changes are drawn by `highlights`. */
function specialMark(
  change: PaneLayout['changes'][number]['change'],
  side: Side,
  partnerLine: number | undefined,
): Decoration {
  if (change.formatting) {
    // A formatting change that moved is an import in a new place among the imports.
    const title = change.kind === 'moved' ? 'Import order changed' : 'Formatting change';
    return Decoration.mark({ class: 'cm-diff-formatting', attributes: { title } });
  }
  const title =
    side === 'before'
      ? `Moved to line ${partnerLine}. Click to go there.`
      : `Moved from line ${partnerLine}. Click to go there.`;
  return Decoration.mark({ class: 'cm-diff-moved', attributes: { title } });
}

/** How changed words are colored: blue where replaced, green where added, gray where removed. */
export type HighlightKind = 'changed' | 'added' | 'removed';

const highlightMarks: Record<HighlightKind, Decoration> = {
  changed: Decoration.mark({ class: 'cm-diff-changed' }),
  added: Decoration.mark({ class: 'cm-diff-added' }),
  removed: Decoration.mark({ class: 'cm-diff-removed' }),
};

/** Colors a line from the end of its text to the right edge of the pane. */
class EdgeWidget extends WidgetType {
  constructor(readonly kind: HighlightKind) {
    super();
  }

  override eq(other: EdgeWidget): boolean {
    return other.kind === this.kind;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('span');
    element.className = `cm-diff-edge cm-diff-edge-${this.kind}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
}

const BAR_TITLES = {
  added: 'Code was added here on the other side',
  removed: 'Code was removed here',
};

/** A thin bar where code added or removed on the other side would be, on an empty line. */
class BarWidget extends WidgetType {
  constructor(readonly kind: 'added' | 'removed') {
    super();
  }

  override eq(other: BarWidget): boolean {
    return other.kind === this.kind;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('span');
    element.className = `cm-diff-bar cm-diff-bar-${this.kind}`;
    element.setAttribute('aria-hidden', 'true');
    element.title = BAR_TITLES[this.kind];
    return element;
  }
}

/**
 * The same bar, drawn by the character after the place, or at the end of a line by the character
 * before it. A wrapped line can break at the place, and the bar stays on that character's row.
 */
const barMarks = {
  before: {
    added: Decoration.mark({
      class: 'cm-diff-bar-before cm-diff-bar-added',
      attributes: { title: BAR_TITLES.added },
    }),
    removed: Decoration.mark({
      class: 'cm-diff-bar-before cm-diff-bar-removed',
      attributes: { title: BAR_TITLES.removed },
    }),
  },
  after: {
    added: Decoration.mark({
      class: 'cm-diff-bar-after cm-diff-bar-added',
      attributes: { title: BAR_TITLES.added },
    }),
    removed: Decoration.mark({
      class: 'cm-diff-bar-after cm-diff-bar-removed',
      attributes: { title: BAR_TITLES.removed },
    }),
  },
};

/** Lines that hold an edge fill or a bar, which are drawn positioned against the line. */
const anchorLine = Decoration.line({ class: 'cm-diff-anchor-line' });

/** Decorations that color the pieces of a range (from `highlightPieces`) in `doc`. */
function pieceDecorations(
  doc: Text,
  pieces: readonly HighlightPiece[],
  kind: HighlightKind,
): Range<Decoration>[] {
  const ranges: Range<Decoration>[] = [];
  for (const piece of pieces) {
    const line = doc.lineAt(piece.from);
    if (piece.wholeLine) {
      ranges.push(Decoration.line({ class: `cm-diff-whole-${kind}` }).range(line.from));
      continue;
    }
    if (piece.to > piece.from) ranges.push(highlightMarks[kind].range(piece.from, piece.to));
    if (piece.toEdge) {
      ranges.push(anchorLine.range(line.from));
      ranges.push(Decoration.widget({ widget: new EdgeWidget(kind), side: 1 }).range(line.to));
    }
  }
  return ranges;
}

/** A thin bar at `at` where code added or removed on the other side would be, as in PyCharm. */
function barRanges(doc: Text, at: number, kind: 'added' | 'removed'): Range<Decoration>[] {
  const line = doc.lineAt(at);
  const offset = at - line.from;
  const bar =
    at < line.to
      ? barMarks.before[kind].range(at, line.from + findClusterBreak(line.text, offset))
      : at > line.from
        ? barMarks.after[kind].range(line.from + findClusterBreak(line.text, offset, false), at)
        : Decoration.widget({ widget: new BarWidget(kind), side: -1 }).range(at);
  return [anchorLine.range(line.from), bar];
}

/** The color of a change's words in the side by side view. */
function sideBySideKind(kind: ChangeKind): HighlightKind {
  return kind === 'updated' ? 'changed' : kind === 'added' ? 'added' : 'removed';
}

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
  /** Words are colored only in blocks with lines on both sides, as in PyCharm. */
  const inChangedBlock = (from: number, to: number) => {
    const last = doc.lineAt(to).number;
    for (let line = doc.lineAt(from).number; line <= last; line++) {
      if (kinds.get(line) === 'changed') return true;
    }
    return false;
  };

  for (const { change, range, partner, parts } of layout.changes) {
    if (range.to <= range.from) continue;
    if (change.formatting || change.kind === 'moved') {
      const partnerLine = partner && otherDoc.lineAt(partner.from).number;
      ranges.push(specialMark(change, side, partnerLine).range(range.from, range.to));
      continue;
    }
    if (!inChangedBlock(range.from, range.to)) continue;
    for (const piece of parts ?? [{ kind: change.kind, range }]) {
      if (piece.range.to <= piece.range.from) continue;
      const wholeLines = piece.kind !== 'updated';
      const pieces = highlightPieces(doc, piece.range.from, piece.range.to, wholeLines);
      ranges.push(...pieceDecorations(doc, pieces, sideBySideKind(piece.kind)));
    }
  }
  for (const bar of layout.bars) {
    if (kinds.get(doc.lineAt(bar.at).number) === 'changed') {
      ranges.push(...barRanges(doc, bar.at, bar.kind));
    }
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
 * kind of each changed line. With `colorLines` false, as for an added or deleted file, changed
 * lines keep their default background and `kinds` is empty.
 */
export function inlineDecorations(
  inline: InlineDoc,
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, readonly EndingChange[]>,
  showFormatting: boolean,
  colorLines = true,
): {
  decorations: DecorationSet;
  moves: InlineMove[];
  targets: number[];
  /** The kind of each colored line (1-based): old lines are "removed", new lines "added". */
  kinds: Map<number, LineKind>;
} {
  const { doc, lines } = inline;
  const ranges: Range<Decoration>[] = [];
  const moves: InlineMove[] = [];
  /**
   * Inline lines (0-based) touched by an edit, and by a move. A line with only moved code is
   * purple; a line that keeps code of its own next to moved code counts as edited.
   */
  const edited = new Set<number>();
  const movedLines = new Set<number>();

  // Words are colored only in blocks with changed lines on both sides, as in PyCharm.
  const changed = changedLines(layouts, endings, { showFormatting });
  const inChangedBlock = new Set<number>();
  for (const hunk of hunksOf(lines)) {
    if (
      hunk.before.some((line) => changed.before.has(line)) &&
      hunk.after.some((line) => changed.after.has(line))
    ) {
      const count = hunk.before.length + hunk.after.length;
      for (let index = hunk.start; index < hunk.start + count; index++) inChangedBlock.add(index);
    }
  }
  /** A position on one side → the inline view, when its line is in a changed block there. */
  const toInline = (side: Side, position: number): number | undefined => {
    const line = layouts[side].doc.lineAt(position);
    const index = inline.lineOf[side].get(line.number - 1);
    if (index === undefined || !inChangedBlock.has(index)) return undefined;
    return doc.line(index + 1).from + position - line.from;
  };

  for (const side of ['before', 'after'] as const) {
    const sideDoc = layouts[side].doc;
    const otherDoc = layouts[otherSide(side)].doc;
    // Old code is gray, new code green.
    const kind: HighlightKind = side === 'before' ? 'removed' : 'added';
    for (const { change, range, partner, parts: words } of layouts[side].changes) {
      if (range.to <= range.from) continue;
      const parts = inline.mapRange(side, range.from, range.to);
      if (parts.length === 0) continue;
      const counts = !change.formatting || showFormatting;
      for (const part of parts) {
        if (!counts) continue;
        const line = doc.lineAt(part.from).number;
        const movedLine = change.kind === 'moved' && coversLine(doc, line, part);
        (movedLine ? movedLines : edited).add(line - 1);
      }
      if (change.formatting || change.kind === 'moved') {
        const partnerLine = partner && otherDoc.lineAt(partner.from).number;
        const mark = specialMark(change, side, partnerLine);
        for (const part of parts) {
          if (part.to > part.from) ranges.push(mark.range(part.from, part.to));
        }
      } else {
        for (const word of words ?? [{ kind: change.kind, range }]) {
          if (word.range.to <= word.range.from) continue;
          const wholeLines = word.kind !== 'updated';
          const pieces = highlightPieces(sideDoc, word.range.from, word.range.to, wholeLines);
          const shown = pieces.flatMap((piece) => {
            const from = toInline(side, piece.from);
            return from === undefined ? [] : [{ ...piece, from, to: from + piece.to - piece.from }];
          });
          ranges.push(...pieceDecorations(doc, shown, kind));
        }
      }
      if (change.kind === 'moved' && !change.formatting && partner) {
        const partnerParts = inline.mapRange(otherSide(side), partner.from, partner.to);
        const first = partnerParts[0];
        const last = partnerParts.at(-1);
        if (first && last) {
          for (const part of parts)
            moves.push({ range: part, partner: { from: first.from, to: last.to } });
        }
      }
    }
    for (const bar of layouts[side].bars) {
      const at = toInline(side, bar.at);
      if (at !== undefined) ranges.push(...barRanges(doc, at, kind));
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
    if (!colorLines) continue;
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

/** Highlights a range briefly and, unless `scroll` is false, scrolls it to the middle of the pane. */
export function flashRange(view: EditorView, from: number, to: number, scroll = true): void {
  view.dispatch({
    effects: [
      setFlash.of({ from, to }),
      ...(scroll ? [EditorView.scrollIntoView(from, { y: 'center' })] : []),
    ],
  });
  setTimeout(() => {
    if (view.dom.isConnected) view.dispatch({ effects: setFlash.of(null) });
  }, 1500);
}
