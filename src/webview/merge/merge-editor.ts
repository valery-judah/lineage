// The merge tool's three editors: yours (left), the result (middle, editable), and theirs
// (right), with the accept (») and ignore (✕) buttons between them. Blocks stay side by side:
// in every pane a block is as tall as in the pane where it's tallest, with blank space below it
// in the others, so the three panes scroll together.
import { defaultKeymap, history, historyKeymap, invertedEffects } from '@codemirror/commands';
import {
  Annotation,
  EditorState,
  type Extension,
  type Range,
  StateEffect,
  StateField,
  type Text,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  keymap,
  lineNumbers,
  WidgetType,
} from '@codemirror/view';
import type { MergeViewChunk, MergeViewData, SyntaxTheme } from '../../protocol/messages';
import { LINE_HEIGHT } from '../diff/decorations';
import { applySyntax, highlight, syntaxExtension } from '../diff/syntax';
import { syncSideways } from '../shared/scroll-sideways';
import { vscodeTheme } from '../shared/theme';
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

/** Decorations of one block in a pane: line backgrounds, and the blank space below it. */
function blockDecorations(
  doc: Text,
  from: number,
  to: number,
  look: Look,
  spacerLines: number,
  out: Range<Decoration>[],
): void {
  if (look !== 'plain' && to > from) {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(to - 1).number;
    for (let number = first; number <= last; number++) {
      out.push(lineMark(look).range(doc.line(number).from));
    }
  }
  if (spacerLines <= 0) return;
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
  return EditorView.decorations.compute([sideInfoField], (state) => {
    const info = state.field(sideInfoField);
    const ranges: Range<Decoration>[] = [];
    for (const [index, chunk] of data.chunks.entries()) {
      const range = chunk[side];
      const own = lineCount(chunkText(data, chunk, side));
      blockDecorations(
        state.doc,
        range.start,
        range.end,
        sideLook(chunk, info.flags[index], side),
        (info.heights[index] ?? own) - own,
        ranges,
      );
    }
    return Decoration.set(ranges, true);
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
  return EditorView.decorations.compute([chunkField, 'doc'], (state) => {
    const chunks = state.field(chunkField);
    const heights = blockHeights(data, state.doc, chunks);
    const ranges: Range<Decoration>[] = [];
    for (const [index, chunk] of chunks.entries()) {
      const viewChunk = data.chunks[index] as MergeViewChunk;
      const own = lineCount(state.doc.sliceString(chunk.from, chunk.to));
      blockDecorations(
        state.doc,
        chunk.from,
        chunk.to,
        resultLook(viewChunk, chunk),
        (heights[index] ?? own) - own,
        ranges,
      );
    }
    return Decoration.set(ranges, true);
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

export interface MergeEditorOptions {
  data: MergeViewData;
  parents: Record<Pane, HTMLElement>;
  /** The strips between the panes, for the block buttons. */
  gaps: { left: HTMLElement; right: HTMLElement };
  /** Called when blocks are resolved or the result is edited. */
  onProgress(progress: MergeProgress): void;
}

/**
 * Scrolls the panes up and down together (`syncSideways` does it sideways). Returns a function
 * that stops it.
 */
function syncScrolling(scrollers: HTMLElement[], onScroll: () => void): () => void {
  let leader: HTMLElement | null = null;
  let frame = 0;
  const listeners = scrollers.map((from) => {
    const listener = () => {
      if (leader && leader !== from) return;
      leader = from;
      for (const to of scrollers)
        if (to !== from && to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
      onScroll();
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
  private readonly gaps: { left: HTMLElement; right: HTMLElement };
  private readonly stopSync: () => void;
  private layoutFrame = 0;
  private theme: SyntaxTheme | null | undefined;
  private highlightTimer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with each coloring of the result, so an older one can't replace a newer one. */
  private highlightVersion = 0;

  constructor(private readonly options: MergeEditorOptions) {
    const { data, parents } = options;
    this.data = data;
    this.gaps = options.gaps;
    const start = startResult(data);
    const common = [lineNumbers(), vscodeTheme, syntaxExtension];
    const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
    const result = new EditorView({
      parent: parents.result,
      state: EditorState.create({
        doc: start.text,
        extensions: [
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
            else if (update.geometryChanged || update.viewportChanged) this.scheduleLayout();
          }),
        ],
      }),
    });
    const side = (pane: MergeSide) =>
      new EditorView({
        parent: parents[pane],
        state: EditorState.create({
          doc: pane === 'ours' ? data.oursText : data.theirsText,
          extensions: [common, readOnly, sideInfoField, sideDecorations(data, pane)],
        }),
      });
    this.views = { ours: side('ours'), result, theirs: side('theirs') };
    const scrollers = PANES.map((pane) => this.views[pane].scrollDOM);
    const stopScrolling = syncScrolling(scrollers, () => this.scheduleLayout());
    const stopSideways = syncSideways(scrollers);
    this.stopSync = () => {
      stopScrolling();
      stopSideways();
    };
    this.updateSides();
    this.scheduleLayout();
    options.onProgress(this.progress());
  }

  destroy(): void {
    this.stopSync();
    cancelAnimationFrame(this.layoutFrame);
    clearTimeout(this.highlightTimer);
    for (const pane of PANES) this.views[pane].destroy();
    this.gaps.left.replaceChildren();
    this.gaps.right.replaceChildren();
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
    this.updateSides();
    this.scheduleLayout();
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

  private scheduleLayout(): void {
    cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => this.layoutGaps());
  }

  /** Draws each block's band and buttons in the strips between the panes. */
  private layoutGaps(): void {
    const view = this.views.result;
    const lineHeight = view.defaultLineHeight;
    const chunks = this.chunks;
    const heights = blockHeights(this.data, view.state.doc, chunks);
    for (const [gapName, side] of [
      ['left', 'ours'],
      ['right', 'theirs'],
    ] as const) {
      const gap = this.gaps[gapName];
      const origin = gap.getBoundingClientRect().top;
      const elements: HTMLElement[] = [];
      for (const [index, chunk] of chunks.entries()) {
        const viewChunk = this.data.chunks[index] as MergeViewChunk;
        if (chunk[side] === 'none') continue;
        const top = view.documentTop + view.lineBlockAt(chunk.from).top - origin;
        const height = Math.max(heights[index] ?? 0, 0) * lineHeight;
        if (top + height < -lineHeight || top > gap.clientHeight + lineHeight) continue;
        const look = sideLook(viewChunk, chunk, side);
        const band = document.createElement('div');
        band.className = `merge-band cm-merge-${look}`;
        band.style.top = `${top}px`;
        band.style.height = `${Math.max(height, 2)}px`;
        elements.push(band);
        if (chunk[side] !== 'pending' || isResolved(chunk)) continue;
        elements.push(this.blockButtons(index, side, viewChunk, top));
      }
      gap.replaceChildren(...elements);
    }
  }

  private blockButtons(
    index: number,
    side: MergeSide,
    chunk: MergeViewChunk,
    top: number,
  ): HTMLElement {
    const group = document.createElement('div');
    group.className = `merge-block-buttons ${side}`;
    group.style.top = `${top}px`;
    const otherApplied =
      chunk.kind === 'conflict' &&
      this.chunks[index]?.[side === 'ours' ? 'theirs' : 'ours'] === 'applied';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.className = 'merge-block-button';
    accept.textContent = side === 'ours' ? '»' : '«';
    accept.title = otherApplied
      ? 'Add this change after the other side’s change in the result'
      : 'Apply this change to the result';
    accept.addEventListener('click', () => this.accept(index, side));
    const ignore = document.createElement('button');
    ignore.type = 'button';
    ignore.className = 'merge-block-button';
    ignore.textContent = '✕';
    ignore.title = 'Leave this change out of the result';
    ignore.addEventListener('click', () => this.ignore(index, side));
    group.append(...(side === 'ours' ? [ignore, accept] : [accept, ignore]));
    return group;
  }
}
