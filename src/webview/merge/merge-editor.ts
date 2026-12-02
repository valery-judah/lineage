// The merge tool's three editors: yours (left), the result (middle, editable), and theirs
// (right). As in PyCharm, the panes aren't padded: in the strips between them, a shape joins each
// block's lines in one pane to its lines in the next, and the panes scroll together through the
// lines that match. With Align changes (lineage.diff.alignChanges), blank space below a block
// makes it as tall in every pane as in the pane where it's tallest. A block's accept (» or «) and
// ignore (✕) buttons sit next to its side's line numbers.
import { defaultKeymap, history, historyKeymap, invertedEffects } from '@codemirror/commands';
import {
  Annotation,
  EditorState,
  type Extension,
  type Range,
  RangeSet,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  gutterLineClass,
  keymap,
  lineNumbers,
  WidgetType,
} from '@codemirror/view';
import type { MergeViewChunk, MergeViewData, SyntaxTheme } from '../../protocol/messages';
import {
  type ConnectorBlock,
  ConnectorStrip,
  forwardWheel,
  syncPanesByLines,
} from '../diff/connectors';
import { LINE_HEIGHT } from '../diff/decorations';
import { lineNumberGutter } from '../diff/gutters';
import { mapLine } from '../diff/lines';
import { applySyntax, highlight, syntaxExtension } from '../diff/syntax';
import { syncSideways } from '../shared/scroll-sideways';
import { vscodeTheme } from '../shared/theme';
import { blockPoints, insertionAt, lineRangeOf } from './merge-layout';
import {
  acceptChange,
  type ChunkFlags,
  chunkText,
  ignoreChange,
  isResolved,
  lineCount,
  type MergeProgress,
  type MergeSide,
  mergeProgress,
  type ResultChunk,
  resolveChunk,
  startResult,
} from './merge-model';

export type Pane = 'ours' | 'result' | 'theirs';
const PANES: readonly Pane[] = ['ours', 'result', 'theirs'];

/** Marks the result's changes made by the block buttons, so they don't count as hand edits. */
const byButton = Annotation.define<boolean>();

/** New flags for every block of the result. */
const setFlags = StateEffect.define<ChunkFlags[]>();

/** Turns Align changes on or off in a pane. */
const setAligned = StateEffect.define<boolean>();

/** True when blank space keeps the blocks of the three panes side by side. */
const alignedField = StateField.define<boolean>({
  create: () => false,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setAligned)) return effect.value;
    return value;
  },
});

const chunkField = StateField.define<ResultChunk[]>({
  create: () => [],
  update(chunks, transaction) {
    let next = chunks;
    if (transaction.docChanged) {
      next = next.map((chunk) => ({
        ...chunk,
        from: transaction.changes.mapPos(chunk.from, -1),
        to: transaction.changes.mapPos(chunk.to, 1),
      }));
    }
    for (const effect of transaction.effects) {
      if (effect.is(setFlags)) {
        next = next.map((chunk, index) => {
          const flags = effect.value[index];
          return flags
            ? { ...chunk, ours: flags.ours, theirs: flags.theirs, edited: flags.edited }
            : chunk;
        });
      }
    }
    return next;
  },
});

const flagsOf = (chunks: readonly ResultChunk[]): ChunkFlags[] =>
  chunks.map(({ ours, theirs, edited }) => ({ ours, theirs, edited }));

/** Undo brings back the blocks' flags along with their text. */
const undoFlags = invertedEffects.of((transaction) =>
  transaction.effects.some((effect) => effect.is(setFlags))
    ? [setFlags.of(flagsOf(transaction.startState.field(chunkField)))]
    : [],
);

/** Typing inside an open block resolves it: the person took it over. */
const handEdits = EditorState.transactionExtender.of((transaction) => {
  if (!transaction.docChanged || transaction.annotation(byButton)) return null;
  // Undo and redo bring back the flags they had.
  if (transaction.isUserEvent('undo') || transaction.isUserEvent('redo')) return null;
  const chunks = transaction.startState.field(chunkField);
  const touched = new Set<number>();
  transaction.changes.iterChangedRanges((from, to) => {
    for (const [index, chunk] of chunks.entries()) {
      if (from <= chunk.to && to >= chunk.from && !isResolved(chunk)) touched.add(index);
    }
  });
  if (touched.size === 0) return null;
  const flags = flagsOf(chunks).map((chunk, index) =>
    touched.has(index) ? { ...chunk, edited: true } : chunk,
  );
  return { effects: setFlags.of(flags) };
});

class Spacer extends WidgetType {
  constructor(
    readonly lines: number,
    readonly className: string,
  ) {
    super();
  }

  override eq(other: Spacer): boolean {
    return other.lines === this.lines && other.className === this.className;
  }

  override toDOM(): HTMLElement {
    const element = document.createElement('div');
    element.className = `cm-merge-spacer ${this.className}`;
    element.style.height = `${this.lines * LINE_HEIGHT}em`;
    element.setAttribute('aria-hidden', 'true');
    return element;
  }

  override get estimatedHeight(): number {
    return this.lines * 14 * LINE_HEIGHT;
  }
}

/** How a block looks in a pane. */
type Look = 'conflict' | 'inserted' | 'deleted' | 'modified' | 'handled' | 'plain';

const lineMarks = new Map<Look, Decoration>();
function lineMark(look: Look): Decoration {
  let mark = lineMarks.get(look);
  if (!mark) {
    mark = Decoration.line({ class: `cm-merge-line cm-merge-${look}` });
    lineMarks.set(look, mark);
  }
  return mark;
}

/** A block in one pane: its text, how it looks, and the blank space below it when aligned. */
interface PaneBlock {
  from: number;
  to: number;
  look: Look;
  spacerLines: number;
}

/**
 * Decorations of a pane's blocks: line backgrounds, and below each block the blank space that
 * aligns it, or, where a block has no lines and the panes aren't aligned, the thin line that shows
 * where they would be.
 */
function blockDecorations(doc: Text, blocks: readonly PaneBlock[], aligned: boolean) {
  const out: Range<Decoration>[] = [];
  for (const { from, to, look, spacerLines } of blocks) {
    if (look === 'plain') continue;
    const lines = lineRangeOf(doc, from, to);
    for (let line = lines.start; line < lines.end; line++) {
      out.push(lineMark(look).range(doc.line(line + 1).from));
    }
    if (!aligned) {
      if (lines.start === lines.end) {
        const { line, below } = insertionAt(lines, doc.lines);
        out.push(Decoration.line({ class: insertClass(look, below) }).range(doc.line(line).from));
      }
      continue;
    }
    if (spacerLines <= 0) continue;
    const atLineStart = to === 0 || (to <= doc.length && doc.sliceString(to - 1, to) === '\n');
    const position = atLineStart ? to : doc.lineAt(Math.min(to, doc.length)).to;
    out.push(
      Decoration.widget({
        widget: new Spacer(spacerLines, `cm-merge-${look}`),
        block: true,
        side: atLineStart ? -1 : 1,
      }).range(position),
    );
  }
  return Decoration.set(out, true);
}

function insertClass(look: Look, below: boolean): string {
  return `${below ? 'cm-diff-insert-below' : 'cm-diff-insert'} cm-merge-insert-${look}`;
}

class LineClass extends GutterMarker {
  constructor(override elementClass: string) {
    super();
  }
}

/** The same colors and thin lines in the gutters, so a block reads as one band. */
function blockGutterClasses(doc: Text, blocks: readonly PaneBlock[], aligned: boolean) {
  const out: Range<GutterMarker>[] = [];
  for (const { from, to, look } of blocks) {
    if (look === 'plain') continue;
    const lines = lineRangeOf(doc, from, to);
    for (let line = lines.start; line < lines.end; line++) {
      out.push(new LineClass(`cm-merge-gutter-${look}`).range(doc.line(line + 1).from));
    }
    if (!aligned && lines.start === lines.end) {
      const { line, below } = insertionAt(lines, doc.lines);
      out.push(new LineClass(insertClass(look, below)).range(doc.line(line).from));
    }
  }
  return RangeSet.of(out, true);
}

/** A pane's block decorations and gutter colors, kept up to date from `blocks`. */
function paneDecorations(
  dependencies: Parameters<typeof gutterLineClass.compute>[0],
  blocks: (state: EditorState) => readonly PaneBlock[],
): Extension {
  return [
    EditorView.decorations.compute([...dependencies, alignedField], (state) =>
      blockDecorations(state.doc, blocks(state), state.field(alignedField)),
    ),
    gutterLineClass.compute([...dependencies, alignedField], (state) =>
      blockGutterClasses(state.doc, blocks(state), state.field(alignedField)),
    ),
  ];
}

/** What each side pane needs to draw its blocks: the flags, and each block's height. */
interface SideInfo {
  flags: ChunkFlags[];
  heights: number[];
}

const setSideInfo = StateEffect.define<SideInfo>();

const sideInfoField = StateField.define<SideInfo>({
  create: () => ({ flags: [], heights: [] }),
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(setSideInfo)) return effect.value;
    return value;
  },
});

function sideLook(chunk: MergeViewChunk, flags: ChunkFlags | undefined, side: MergeSide): Look {
  const state = flags?.[side] ?? 'none';
  if (state === 'none') return 'plain';
  if (state !== 'pending' || (flags && isResolved(flags))) return 'handled';
  if (chunk.kind === 'conflict') return 'conflict';
  if (chunk.base.start === chunk.base.end) return 'inserted';
  if (chunk[side].start === chunk[side].end) return 'deleted';
  return 'modified';
}

function resultLook(chunk: MergeViewChunk, flags: ChunkFlags): Look {
  if (isResolved(flags)) return 'handled';
  return chunk.kind === 'conflict' ? 'conflict' : 'modified';
}

/** Decorations of a side pane (yours or theirs), from its blocks and the result's heights. */
function sideDecorations(data: MergeViewData, side: MergeSide): Extension {
  return paneDecorations([sideInfoField], (state) => {
    const info = state.field(sideInfoField);
    return data.chunks.map((chunk, index) => {
      const range = chunk[side];
      const own = lineCount(chunkText(data, chunk, side));
      return {
        from: range.start,
        to: range.end,
        look: sideLook(chunk, info.flags[index], side),
        spacerLines: (info.heights[index] ?? own) - own,
      };
    });
  });
}

/** Height of each block (in lines): its height in the pane where it's tallest. */
function blockHeights(data: MergeViewData, doc: Text, chunks: readonly ResultChunk[]): number[] {
  return data.chunks.map((chunk, index) => {
    const result = chunks[index];
    const resultLines = result ? lineCount(doc.sliceString(result.from, result.to)) : 0;
    return Math.max(
      lineCount(chunkText(data, chunk, 'ours')),
      lineCount(chunkText(data, chunk, 'theirs')),
      resultLines,
    );
  });
}

function resultDecorations(data: MergeViewData): Extension {
  return paneDecorations([chunkField, 'doc'], (state) => {
    const chunks = state.field(chunkField);
    const heights = blockHeights(data, state.doc, chunks);
    return chunks.map((chunk, index) => {
      const own = lineCount(state.doc.sliceString(chunk.from, chunk.to));
      return {
        from: chunk.from,
        to: chunk.to,
        look: resultLook(data.chunks[index] as MergeViewChunk, chunk),
        spacerLines: (heights[index] ?? own) - own,
      };
    });
  });
}

/** The wand next to a conflict Lineage can merge, in the result's gutter. */
class WandMarker extends GutterMarker {
  constructor(
    readonly index: number,
    readonly title: string,
    readonly run: (index: number) => void,
  ) {
    super();
  }

  override eq(other: WandMarker): boolean {
    return other.index === this.index && other.title === this.title;
  }

  override toDOM(): Node {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cm-merge-wand';
    button.textContent = '✦';
    button.title = this.title;
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => this.run(this.index));
    return button;
  }
}

function wandGutter(data: MergeViewData, run: (index: number) => void): Extension {
  return gutter({
    class: 'cm-merge-wand-gutter',
    lineMarker(view, line) {
      const chunks = view.state.field(chunkField);
      for (const [index, chunk] of chunks.entries()) {
        const viewChunk = data.chunks[index];
        if (!viewChunk?.resolution || isResolved(chunk)) continue;
        if (view.state.doc.lineAt(chunk.from).from !== line.from) continue;
        return new WandMarker(
          index,
          viewChunk.resolution.method === 'imports'
            ? 'Merge the two import lists'
            : 'Merge this conflict word by word: the two sides changed different words',
          run,
        );
      }
      return null;
    },
    lineMarkerChange: (update) =>
      update.docChanged || update.transactions.some((t) => t.effects.some((e) => e.is(setFlags))),
    initialSpacer: () => new WandMarker(-1, '', () => {}),
  });
}

/** What a block's buttons do. */
interface BlockActions {
  accept(index: number, side: MergeSide): void;
  ignore(index: number, side: MergeSide): void;
}

/**
 * A block's buttons in a side pane: ✕ and » in yours, « and ✕ in theirs, with the arrow next to
 * the line numbers. `actions` is undefined for the invisible copy that sizes the gutter.
 */
class BlockButtons extends GutterMarker {
  constructor(
    readonly index: number,
    readonly side: MergeSide,
    /** In a conflict whose other side is applied: accepting adds this side after it. */
    readonly afterOther: boolean,
    readonly actions: BlockActions | undefined,
  ) {
    super();
  }

  override eq(other: BlockButtons): boolean {
    return (
      other.index === this.index &&
      other.side === this.side &&
      other.afterOther === this.afterOther &&
      other.actions === this.actions
    );
  }

  override toDOM(): Node {
    const { index, side, actions } = this;
    const group = document.createElement('span');
    group.className = 'cm-merge-block-buttons';
    if (!actions) group.style.visibility = 'hidden';
    const button = (title: string, run: () => void) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'cm-diff-block-action';
      element.title = title;
      element.setAttribute('aria-label', title);
      // Keep the editor's selection: the button acts on the block.
      element.addEventListener('mousedown', (event) => event.preventDefault());
      element.addEventListener('click', run);
      return element;
    };
    const accept = button(
      this.afterOther
        ? 'Add this change after the other side’s change in the result'
        : 'Apply this change to the result',
      () => actions?.accept(index, side),
    );
    accept.textContent = side === 'ours' ? '»' : '«';
    const ignore = button('Leave this change out of the result', () =>
      actions?.ignore(index, side),
    );
    const icon = document.createElement('span');
    icon.className = 'codicon codicon-close';
    ignore.append(icon);
    group.append(...(side === 'ours' ? [ignore, accept] : [accept, ignore]));
    return group;
  }
}

/** The gutter with each open block's buttons, next to a side pane's line numbers. */
function buttonGutter(data: MergeViewData, side: MergeSide, actions: BlockActions): Extension {
  let cache: { info: SideInfo; markers: RangeSet<GutterMarker> } | undefined;
  const markersFor = (state: EditorState): RangeSet<GutterMarker> => {
    const info = state.field(sideInfoField);
    if (cache?.info === info) return cache.markers;
    const doc = state.doc;
    const taken = new Set<number>();
    const out: Range<GutterMarker>[] = [];
    for (const [index, chunk] of data.chunks.entries()) {
      const flags = info.flags[index];
      if (flags?.[side] !== 'pending' || isResolved(flags)) continue;
      const lines = lineRangeOf(doc, chunk[side].start, chunk[side].end);
      const line = lines.start < lines.end ? lines.start + 1 : insertionAt(lines, doc.lines).line;
      if (taken.has(line)) continue;
      taken.add(line);
      const other = side === 'ours' ? 'theirs' : 'ours';
      const afterOther = chunk.kind === 'conflict' && flags[other] === 'applied';
      out.push(new BlockButtons(index, side, afterOther, actions).range(doc.line(line).from));
    }
    cache = { info, markers: RangeSet.of(out, true) };
    return cache.markers;
  };
  return gutter({
    class: 'cm-merge-button-gutter',
    side: side === 'ours' ? 'after' : 'before',
    markers: (view) => markersFor(view.state),
    initialSpacer: () => new BlockButtons(-1, side, false, undefined),
  });
}

export interface MergeEditorOptions {
  data: MergeViewData;
  parents: Record<Pane, HTMLElement>;
  /** The strips between the panes, for the shapes that join each block's lines. */
  gaps: { left: HTMLElement; right: HTMLElement };
  /** Align changes: blank space keeps the blocks side by side. */
  aligned: boolean;
  /** Called when blocks are resolved or the result is edited. */
  onProgress(progress: MergeProgress): void;
}

/**
 * Scrolls aligned panes up and down together, by the same amount (`syncSideways` does it
 * sideways). Returns a function that stops it.
 */
function syncScrolling(scrollers: HTMLElement[]): () => void {
  let leader: HTMLElement | null = null;
  let frame = 0;
  const listeners = scrollers.map((from) => {
    const listener = () => {
      if (leader && leader !== from) return;
      leader = from;
      for (const to of scrollers)
        if (to !== from && to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        leader = null;
      });
    };
    from.addEventListener('scroll', listener);
    return listener;
  });
  return () => {
    cancelAnimationFrame(frame);
    scrollers.forEach((scroller, index) => {
      const listener = listeners[index];
      if (listener) scroller.removeEventListener('scroll', listener);
    });
  };
}

export class MergeEditor {
  readonly views: Record<Pane, EditorView>;
  private readonly data: MergeViewData;
  private readonly strips: { left: ConnectorStrip; right: ConnectorStrip };
  private aligned: boolean;
  /** Stops the panes scrolling up and down together; it changes with Align changes. */
  private stopVertical: () => void = () => {};
  private readonly stops: (() => void)[] = [];
  /** Where each side pane lines up with the result (see `points`), until the result changes. */
  private pointsCache: Partial<Record<MergeSide, [number, number][]>> = {};
  private theme: SyntaxTheme | null | undefined;
  private highlightTimer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with each coloring of the result, so an older one can't replace a newer one. */
  private highlightVersion = 0;

  constructor(private readonly options: MergeEditorOptions) {
    const { data, parents } = options;
    this.data = data;
    this.aligned = options.aligned;
    const start = startResult(data);
    const common = [vscodeTheme, syntaxExtension, alignedField.init(() => options.aligned)];
    const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
    const redrawOnResize = EditorView.updateListener.of((update) => {
      if (update.geometryChanged || update.viewportChanged) this.scheduleStrips();
    });
    const actions: BlockActions = {
      accept: (index, side) => this.accept(index, side),
      ignore: (index, side) => this.ignore(index, side),
    };
    const result = new EditorView({
      parent: parents.result,
      state: EditorState.create({
        doc: start.text,
        extensions: [
          // The line numbers next to the strip, then the wand.
          lineNumbers(),
          wandGutter(data, (index) => this.resolve(index)),
          common,
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          chunkField.init(() => start.chunks),
          undoFlags,
          handEdits,
          resultDecorations(data),
          EditorView.updateListener.of((update) => {
            const flagsChanged = update.transactions.some((transaction) =>
              transaction.effects.some((effect) => effect.is(setFlags)),
            );
            if (update.docChanged || flagsChanged) this.resultChanged(update.docChanged);
            else if (update.geometryChanged || update.viewportChanged) this.scheduleStrips();
          }),
        ],
      }),
    });
    const side = (pane: MergeSide) =>
      new EditorView({
        parent: parents[pane],
        state: EditorState.create({
          doc: pane === 'ours' ? data.oursText : data.theirsText,
          extensions: [
            // Yours has its line numbers after its text, next to the strip, as the old side of
            // the side by side diff; theirs before it.
            pane === 'ours'
              ? [buttonGutter(data, pane, actions), lineNumberGutter('after')]
              : [lineNumbers(), buttonGutter(data, pane, actions)],
            common,
            readOnly,
            sideInfoField,
            sideDecorations(data, pane),
            redrawOnResize,
          ],
        }),
      });
    this.views = { ours: side('ours'), result, theirs: side('theirs') };
    this.updateSides();
    this.strips = {
      left: new ConnectorStrip(
        options.gaps.left,
        { before: this.views.ours, after: result },
        this.blocks('ours'),
        this.aligned,
      ),
      right: new ConnectorStrip(
        options.gaps.right,
        { before: result, after: this.views.theirs },
        this.blocks('theirs'),
        this.aligned,
      ),
    };
    const scrollers = PANES.map((pane) => this.views[pane].scrollDOM);
    const redraw = () => this.scheduleStrips();
    for (const scroller of scrollers) scroller.addEventListener('scroll', redraw);
    this.stops.push(
      () => {
        for (const scroller of scrollers) scroller.removeEventListener('scroll', redraw);
      },
      syncSideways(scrollers),
      // Yours has no scrollbar, so its line numbers sit next to the strip: the result's serves it.
      forwardWheel(this.views.ours.scrollDOM, result.scrollDOM),
    );
    this.startVertical();
    options.onProgress(this.progress());
  }

  destroy(): void {
    this.stopVertical();
    for (const stop of this.stops) stop();
    this.strips.left.destroy();
    this.strips.right.destroy();
    clearTimeout(this.highlightTimer);
    for (const pane of PANES) this.views[pane].destroy();
  }

  /** Turns Align changes on or off, keeping the result's place. */
  setAligned(aligned: boolean): void {
    if (aligned === this.aligned) return;
    this.aligned = aligned;
    for (const pane of PANES) this.views[pane].dispatch({ effects: setAligned.of(aligned) });
    this.stopVertical();
    this.startVertical();
    this.updateStrips();
    // Brings the other panes to the result's place once the panes have their new heights.
    requestAnimationFrame(() => this.views.result.scrollDOM.dispatchEvent(new Event('scroll')));
  }

  /**
   * Scrolls the panes up and down together: by the same amount when they're aligned, otherwise
   * through the lines that match, as in PyCharm.
   */
  private startVertical(): void {
    const views = PANES.map((pane) => this.views[pane]);
    if (this.aligned) {
      this.stopVertical = syncScrolling(views.map((view) => view.scrollDOM));
      return;
    }
    // Panes 0 and 2 (yours and theirs) are matched through the result (1).
    const sideOf = (pane: number): MergeSide | undefined =>
      pane === 0 ? 'ours' : pane === 2 ? 'theirs' : undefined;
    this.stopVertical = syncPanesByLines(
      views,
      (pane, line) => {
        const side = sideOf(pane);
        return side ? mapLine(this.points(side), 'before', line) : line;
      },
      (pane, line) => {
        const side = sideOf(pane);
        return side ? mapLine(this.points(side), 'after', line) : line;
      },
    );
  }

  /** Where side pane `side` lines up with the result ([side, result] pairs, for `mapLine`). */
  private points(side: MergeSide): [number, number][] {
    const cached = this.pointsCache[side];
    if (cached) return cached;
    const sideDoc = this.views[side].state.doc;
    const resultDoc = this.views.result.state.doc;
    const pairs = this.chunks.map((chunk, index) => {
      const range = (this.data.chunks[index] as MergeViewChunk)[side];
      return [
        lineRangeOf(sideDoc, range.start, range.end),
        lineRangeOf(resultDoc, chunk.from, chunk.to),
      ] as const;
    });
    const points = blockPoints(pairs, [sideDoc.lines, resultDoc.lines]);
    this.pointsCache[side] = points;
    return points;
  }

  /** The shapes between side pane `side` and the result: one for each block that side changed. */
  private blocks(side: MergeSide): ConnectorBlock[] {
    const sideDoc = this.views[side].state.doc;
    const resultDoc = this.views.result.state.doc;
    const blocks: ConnectorBlock[] = [];
    for (const [index, chunk] of this.chunks.entries()) {
      const viewChunk = this.data.chunks[index];
      if (!viewChunk || chunk[side] === 'none') continue;
      const range = viewChunk[side];
      const sideLines = lineRangeOf(sideDoc, range.start, range.end);
      const resultLines = lineRangeOf(resultDoc, chunk.from, chunk.to);
      const kind = `merge-${sideLook(viewChunk, chunk, side)}`;
      blocks.push(
        side === 'ours'
          ? { kind, before: sideLines, after: resultLines }
          : { kind, before: resultLines, after: sideLines },
      );
    }
    return blocks;
  }

  private updateStrips(): void {
    this.strips.left.update(this.blocks('ours'), this.aligned);
    this.strips.right.update(this.blocks('theirs'), this.aligned);
  }

  private scheduleStrips(): void {
    this.strips?.left.schedule();
    this.strips?.right.schedule();
  }

  private get chunks(): ResultChunk[] {
    return this.views.result.state.field(chunkField);
  }

  progress(): MergeProgress {
    return mergeProgress(this.data, flagsOf(this.chunks));
  }

  text(): string {
    return this.views.result.state.doc.toString();
  }

  setTheme(theme: SyntaxTheme | null): void {
    this.theme = theme;
    for (const pane of ['ours', 'theirs'] as const) {
      const view = this.views[pane];
      void highlight(view.state.doc.toString(), this.data.languageId, theme, {
        onRuns: (runs) => applySyntax(view, runs.slice()),
        isCancelled: () => false,
      }).catch((error: unknown) => console.error('Syntax highlighting failed', error));
    }
    this.highlightResult();
  }

  private highlightResult(): void {
    if (this.theme === undefined) return;
    const version = ++this.highlightVersion;
    const view = this.views.result;
    const doc = view.state.doc;
    void highlight(doc.toString(), this.data.languageId, this.theme, {
      onRuns: (runs) => {
        // Colors for an older text would land in the wrong places.
        if (version === this.highlightVersion && view.state.doc === doc)
          applySyntax(view, runs.slice());
      },
      isCancelled: () => version !== this.highlightVersion,
    }).catch((error: unknown) => console.error('Syntax highlighting failed', error));
  }

  private resultChanged(docChanged: boolean): void {
    this.pointsCache = {};
    this.updateSides();
    this.updateStrips();
    this.options.onProgress(this.progress());
    if (docChanged) {
      clearTimeout(this.highlightTimer);
      this.highlightTimer = setTimeout(() => this.highlightResult(), 300);
    }
  }

  /** Sends the result's flags and block heights to the side panes. */
  private updateSides(): void {
    const chunks = this.chunks;
    const info: SideInfo = {
      flags: flagsOf(chunks),
      heights: blockHeights(this.data, this.views.result.state.doc, chunks),
    };
    for (const pane of ['ours', 'theirs'] as const) {
      this.views[pane].dispatch({ effects: setSideInfo.of(info) });
    }
  }

  /** Replaces block `index`'s text in the result and sets its flags. */
  private change(index: number, text: string | undefined, flags: ChunkFlags): void {
    const chunks = this.chunks;
    const chunk = chunks[index];
    if (!chunk) return;
    const all = flagsOf(chunks);
    all[index] = { ours: flags.ours, theirs: flags.theirs, edited: flags.edited };
    this.views.result.dispatch({
      ...(text !== undefined && { changes: { from: chunk.from, to: chunk.to, insert: text } }),
      effects: setFlags.of(all),
      annotations: byButton.of(true),
      userEvent: 'merge',
    });
  }

  accept(index: number, side: MergeSide): void {
    const chunk = this.chunks[index];
    const viewChunk = this.data.chunks[index];
    if (!chunk || !viewChunk || chunk[side] !== 'pending') return;
    const current = this.views.result.state.doc.sliceString(chunk.from, chunk.to);
    const next = acceptChange(this.data, viewChunk, chunk, current, side);
    this.change(index, next.text, next.flags);
  }

  ignore(index: number, side: MergeSide): void {
    const chunk = this.chunks[index];
    const viewChunk = this.data.chunks[index];
    if (!chunk || !viewChunk || chunk[side] !== 'pending') return;
    this.change(index, undefined, ignoreChange(viewChunk, chunk, side));
  }

  resolve(index: number): void {
    const chunk = this.chunks[index];
    const viewChunk = this.data.chunks[index];
    if (!chunk || !viewChunk || isResolved(chunk)) return;
    const next = resolveChunk(viewChunk);
    if (next) this.change(index, next.text, next.flags);
  }

  /** Applies every open block one side changed: from that side, or (`all`) from both. */
  applyNonConflicting(from: MergeSide | 'all'): void {
    this.batch((index, chunk, viewChunk) => {
      if (viewChunk.kind === 'conflict' || isResolved(chunk)) return;
      const side: MergeSide = viewChunk.kind === 'theirs' ? 'theirs' : 'ours';
      if (from !== 'all' && viewChunk.kind !== 'both' && side !== from) return;
      this.accept(index, side);
    });
  }

  /** Merges every open conflict Lineage can merge, and applies the other open changes. */
  resolveSimple(): void {
    this.batch((index, chunk, viewChunk) => {
      if (isResolved(chunk)) return;
      if (viewChunk.kind === 'conflict') this.resolve(index);
      else this.accept(index, viewChunk.kind === 'theirs' ? 'theirs' : 'ours');
    });
  }

  /** Runs `step` for each block, last first, so earlier blocks keep their positions. */
  private batch(
    step: (index: number, chunk: ResultChunk, viewChunk: MergeViewChunk) => void,
  ): void {
    for (let index = this.data.chunks.length - 1; index >= 0; index--) {
      const chunk = this.chunks[index];
      const viewChunk = this.data.chunks[index];
      if (chunk && viewChunk) step(index, chunk, viewChunk);
    }
  }

  /**
   * Scrolls to the next (1) or previous (-1) open block. Returns false when there's none in
   * that direction.
   */
  goTo(direction: 1 | -1): boolean {
    const view = this.views.result;
    const scroller = view.scrollDOM;
    const tops = this.chunks
      .filter((chunk) => !isResolved(chunk))
      .map((chunk) => view.lineBlockAt(chunk.from).top);
    const offset = scroller.clientHeight / 3;
    const here = scroller.scrollTop + offset;
    const target =
      direction === 1 ? tops.find((top) => top > here + 1) : tops.findLast((top) => top < here - 1);
    if (target === undefined) return false;
    scroller.scrollTop = Math.max(0, target - offset);
    return true;
  }

  /** Scrolls to the first open block, for when the tool opens. */
  goToFirst(): void {
    const view = this.views.result;
    const first = this.chunks.find((chunk) => !isResolved(chunk));
    if (!first) return;
    requestAnimationFrame(() => {
      const top = view.lineBlockAt(first.from).top;
      view.scrollDOM.scrollTop = Math.max(0, top - view.scrollDOM.clientHeight / 3);
    });
  }
}
