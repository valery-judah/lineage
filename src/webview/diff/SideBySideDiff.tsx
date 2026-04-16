import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { DiffViewData } from '../../protocol/messages';
import { diffSplit } from '../../protocol/pane-sizes';
import { openMenuAt } from '../shared/native-menu';
import { Sash } from '../shared/Sash';
import { syncSideways } from '../shared/scroll-sideways';
import { type PaneSync, syncScrollTops } from '../shared/scroll-together';
import { vscodeTheme } from '../shared/theme';
import { type CodeTarget, codeFeatures, docPosition, selectRange } from './code-features';
import { ConnectorStrip, editorPane, forwardWheel, syncByLines } from './connectors';
import { cursorLine, middleLine, scrollToPlace, type TopPlace, topPlace } from './current-line';
import {
  changeDecorations,
  flashExtension,
  flashRange,
  insertionDecorations,
  movingDecorations,
} from './decorations';
import { editingExtension, editorState, type SavedEditor, saveEditor } from './editing';
import type { DiffViewProps, FileDiffHandle } from './FileDiff';
import { expandFoldIn, type Fold, foldExtension } from './folds';
import { followedGutter, kindGutterClasses, lineNumberGutter } from './gutters';
import { counterpartLine, layoutPanes, otherSide, type PaneLayout, type Side } from './layout';
import {
  blockPlace,
  changedLines,
  type DiffBlock,
  diffBlocks,
  type EndingChange,
  endingChanges,
  type FollowedLines,
  type Hunk,
  hunkActionLines,
  hunksOf,
  type Insertion,
  inlineLines,
  insertionLine,
  isAddedOrDeletedFile,
  keptLines,
  kindSpans,
  type LineKind,
  lineKinds,
  linesAt,
  moveLines,
  realLineCount,
  rowSelection,
  sideBySideFolds,
  syncPoints,
} from './lines';
import {
  centerPosition,
  currentStop,
  goToChange,
  type NavigationState,
  scrollToLines,
  stopPositions,
  type Target,
} from './navigation';
import { changeOverview } from './overview';
import { boxOnPage, type PageBox } from './page-box';
import { dragPanes } from './pane-drag';
import {
  type BlockPlaces,
  noPlaces,
  oldVersionGutter,
  type StagingControls,
  selectionListener,
  stageGutter,
} from './staging-ui';
import { applySyntax, syntaxExtension } from './syntax';
import type { SyntaxRuns } from './use-syntax';
import { setWrap, wrapExtension, wrapsLines } from './wrap';

const SIDES = ['before', 'after'] as const;

/** In a scrolling page, each editor is as tall as its content. */
export const pageTheme = EditorView.theme({ '&.cm-editor': { height: 'auto' } });

interface Panes {
  views: Record<Side, EditorView>;
  targets: Target[];
  navigation: NavigationState;
  /** Blocks of unchanged code that can be hidden, by id (0-based lines on each side). */
  folds: Record<Side, { from: number; to: number }>[];
  /** Padded: the sides scroll as one. Not padded: the old side follows the new one. */
  aligned: boolean;
  /** The new side's line next to a line of the old side, or where its code would be. */
  newSideLine(line: number): number;
  /** The line of each side at a line of one side (see `linesAt`). */
  linesAt(side: Side, line: number): Record<Side, number>;
  /** The side the user last clicked in, after the last F7: its cursor shows where the user is. */
  clicked?: Side;
  /** The new side has no lines, such as for a deleted file: the old side scrolls on its own. */
  newSideEmpty: boolean;
  /** Scrolls the sides together, when they scroll inside their panes (pane 0 is the old side). */
  sync?: PaneSync;
  /** On a page of several diffs: the box the page's scrollbar scrolls (see page-box.ts). */
  box?: PageBox;
}

/** Lines the sides up again after the user dragged one on its own, keeping the new side. */
function realign(panes: Panes): void {
  if (panes.sync?.shifts.some((shift) => shift !== 0)) panes.sync.realign(1);
}

/**
 * The two versions next to each other, with a strip between them where a shape joins each
 * changed block's two sides. As in PyCharm, the sides aren't padded and scroll together through
 * the lines that match; on a page of several diffs, they scroll in a box no taller than the page,
 * which the page's scrollbar scrolls (see page-box.ts).
 * When the "align changes" setting is on, blank lines keep unchanged code side by side instead,
 * and on a page the diff is as tall as its content. While long lines wrap, the sides aren't
 * padded: the blank lines are counted in lines, and a wrapped line is taller than one.
 */
export const SideBySideDiff = forwardRef<FileDiffHandle, DiffViewProps>(function SideBySideDiff(
  { data, settings, runs, fill, staging, onEdit, code },
  ref,
) {
  /** Language features: on, and the file's index on a page of several diffs. */
  const codeOn = code !== undefined;
  const codeFile = code?.file;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  /** Only in the viewer: the new side when it's the working tree's file. */
  const editable = fill && onEdit ? data.editable : undefined;
  /** The new side's cursor and Undo, kept when the diff of the edited text comes back. */
  const savedEditor = useRef<SavedEditor | undefined>(undefined);
  const beforeParent = useRef<HTMLDivElement>(null);
  const stagingRef = useRef(staging);
  stagingRef.current = staging;
  const stagingKind = staging?.kind;
  const afterParent = useRef<HTMLDivElement>(null);
  const stripParent = useRef<HTMLDivElement>(null);
  /** On a page: the element around the panes, and the track they stick in (see page-box.ts). */
  const panesElement = useRef<HTMLDivElement>(null);
  const trackElement = useRef<HTMLDivElement>(null);
  const panes = useRef<Panes | null>(null);
  const runsRef = useRef(runs);
  runsRef.current = runs;
  /**
   * Where the new side's view started, to start there again when the same file's diff is
   * refreshed or its settings change. Kept as a line, since settings such as word wrap change
   * the lines' heights. On a page, only a box the page was scrolling through starts there again
   * (`stuck`); the page's place says where the others are.
   */
  const lastScroll = useRef<{ path: string; top: TopPlace; stuck: boolean } | null>(null);
  const { collapseUnchanged, contextLines, showFormatting, ignoreLineEndings } = settings;
  const wordWrap = wrapsLines(settings, data.languageId);
  const aligned = settings.alignChanges && !wordWrap;
  /** Read when the editors are made; turning wrapping on or off changes the open editors. */
  const wordWrapRef = useRef(wordWrap);
  wordWrapRef.current = wordWrap;
  /** On a page: the sides aren't padded, so they scroll in a box that the page scrolls. */
  const boxed = !fill && !aligned;
  /** The editors fill their panes and scroll inside them. */
  const scrolls = fill || boxed;

  useImperativeHandle(
    ref,
    () => ({
      goToChange: (direction) => {
        const current = panes.current;
        if (!current) return false;
        realign(current);
        const scroller = current.views.after.scrollDOM;
        const moved = goToChange(current.navigation, current.targets, scroller, direction);
        // Where the user is now: the change, not the line clicked before.
        if (moved) current.clicked = undefined;
        return moved;
      },
      changePositions: () =>
        panes.current ? stopPositions(panes.current.targets, panes.current.box?.offset) : [],
      currentLines: () => (panes.current ? currentLines(panes.current) : undefined),
      showLine: (side, line) => {
        if (panes.current) showLine(panes.current, side, line);
      },
    }),
    [],
  );

  useEffect(() => {
    const before = beforeParent.current;
    const after = afterParent.current;
    const stripElement = stripParent.current;
    if (!before || !after || !stripElement) return;
    const parents = { before, after };
    const layouts = layoutPanes(data);
    const endings = endingChanges(data, { ignoreLineEndings });
    const changed = changedLines(layouts, endings, { showFormatting });
    const lineCounts = {
      before: realLineCount(data.before.text, layouts.before.doc),
      after: realLineCount(data.after.text, layouts.after.doc),
    };
    // An added or deleted file has lines on one side only. They aren't colored, and no shape
    // joins the sides.
    const oneSided = isAddedOrDeletedFile(data);
    const kinds = oneSided
      ? { before: new Map<number, LineKind>(), after: new Map<number, LineKind>() }
      : lineKinds(layouts, data.result.alignment, endings, lineCounts);
    const blocks = oneSided ? [] : diffBlocks(layouts, data.result.alignment, endings, lineCounts);
    const regions = collapseUnchanged
      ? sideBySideFolds(
          data.result.alignment,
          keptLines(changed, data.followedLines),
          lineCounts,
          contextLines,
        )
      : [];

    const places = stagingKind
      ? stagingBlocks(data, layouts, changed, lineCounts, aligned)
      : { before: noPlaces(), after: noPlaces() };
    // Reads the current controls, so new controls don't need new editors.
    const controls: StagingControls | undefined = stagingKind && {
      kind: stagingKind,
      run: (action, selection) => stagingRef.current?.run(action, selection),
      onSelect: (selection) => stagingRef.current?.onSelect(selection),
    };

    const views = {} as Record<Side, EditorView>;
    let strip: ConnectorStrip | undefined;
    const codeTarget: CodeTarget | undefined = codeOn
      ? {
          ...(codeFile !== undefined && { file: codeFile }),
          placeAt: (view, pos) => {
            const side: Side = view === views.before ? 'before' : 'after';
            if (data[side].missing) return undefined;
            const line = view.state.doc.lineAt(pos);
            return {
              ...(codeFile !== undefined && { file: codeFile }),
              side,
              line: line.number - 1,
              character: pos - line.from,
            };
          },
          posOf: (view, side, position) =>
            view === views[side] ? docPosition(view.state.doc, position) : undefined,
          show: (side, range) => {
            const current = panes.current;
            if (!current) return;
            const view = current.views[side];
            const from = docPosition(view.state.doc, range.start);
            const to = docPosition(view.state.doc, range.end);
            if (from === undefined || to === undefined) return;
            showLine(current, side, range.start.line);
            selectRange(view, from, Math.max(from, to));
            current.clicked = side;
          },
        }
      : undefined;
    const redraw = EditorView.updateListener.of((update) => {
      if (update.geometryChanged || update.heightChanged || update.viewportChanged) {
        strip?.schedule();
      }
    });
    const jump = (side: Side, from: number, to: number) => flashRange(views[side], from, to);
    // Hidden blocks have the same height on both sides; show both halves together.
    const expand = (id: number) => {
      for (const side of SIDES) expandFoldIn(views[side], id);
    };
    for (const side of SIDES) {
      views[side] = createView({
        side,
        layouts,
        endings: endings[side],
        kinds: kinds[side],
        aligned,
        insertions: aligned ? [] : insertionsOn(side, blocks),
        redraw,
        folds: regions.map((region, id) => ({ id, ...region[side] })),
        followed: followedSet(data.followedLines, side),
        parent: parents[side],
        jump,
        expand,
        scrolls,
        wrap: wordWrapRef.current,
        code: codeTarget,
        editing:
          side === 'after' && editable
            ? {
                extension: editingExtension(editable, (changes) => onEditRef.current?.(changes)),
                saved: savedEditor.current?.path === data.path ? savedEditor.current : undefined,
              }
            : undefined,
        staging: controls && {
          // As in PyCharm: » (discard or unstage) next to the old side's line numbers, « (stage)
          // next to the new side's.
          gutter:
            side === 'before'
              ? oldVersionGutter(places.before, controls, 'sideBySide', 'after')
              : stageGutter(places.after, controls, 'sideBySide'),
          listener: selectionListener((lines) =>
            controls.onSelect(
              lines.length > 0
                ? rowSelection(data.result.alignment, side, lines, lineCounts)
                : undefined,
            ),
          ),
        },
      });
    }
    const { alignment } = data.result;
    const created: Panes = {
      views,
      targets: changeTargets(views, layouts, endings, showFormatting, aligned, data, lineCounts),
      navigation: {},
      folds: regions,
      aligned,
      newSideLine: (line) =>
        counterpartLine(alignment, 'before', line, lineCounts) ??
        insertionLine(alignment, 'before', line, lineCounts.after),
      linesAt: (side, line) => linesAt(alignment, side, line, lineCounts),
      newSideEmpty: lineCounts.after === 0,
    };
    panes.current = created;
    const clickedIn: Record<Side, () => void> = {
      before: () => {
        created.clicked = 'before';
      },
      after: () => {
        created.clicked = 'after';
      },
    };
    for (const side of SIDES) {
      views[side].contentDOM.addEventListener('mousedown', clickedIn[side]);
    }
    // Typing goes on where it was.
    if (editable && savedEditor.current?.path === data.path && savedEditor.current.focused) {
      created.clicked = 'after';
      views.after.focus();
    }
    savedEditor.current = undefined;
    applyRuns(created, data, runsRef.current);

    strip = new ConnectorStrip(stripElement, views, blocks, aligned);
    const drawOnScroll = () => strip?.schedule();
    for (const side of SIDES) views[side].scrollDOM.addEventListener('scroll', drawOnScroll);
    const sync = !scrolls
      ? undefined
      : aligned
        ? syncScrollTops([editorPane(views.before), editorPane(views.after)])
        : syncByLines(views, syncPoints(data.result.alignment, lineCounts));
    created.sync = sync;
    const scrollers = SIDES.map((side) => views[side].scrollDOM);
    const stopDrag = sync
      ? dragPanes(scrollers, sync, (pane, x, y) => {
          const scroller = scrollers[pane];
          if (scroller) openMenuAt(scroller, x, y);
        })
      : undefined;
    // On a page, the wheel scrolls the page, which scrolls a box's sides.
    const stopWheel = fill
      ? forwardWheel(views.before.scrollDOM, views.after.scrollDOM)
      : undefined;
    const stopSideways = syncSideways(SIDES.map((side) => views[side].scrollDOM));
    const track = trackElement.current;
    const boxElement = panesElement.current;
    const box =
      boxed && track && boxElement
        ? boxOnPage(
            track,
            boxElement,
            [views.after, views.before].map((view) => ({
              scroller: view.scrollDOM,
              content: view.contentDOM,
            })),
            // The page scrolled a side: the other side and the shapes between them follow now.
            (side) => {
              sync?.follow(side === 0 ? 1 : 0);
              strip?.schedule();
            },
          )
        : undefined;
    created.box = box;
    const previous = lastScroll.current;
    // The viewer starts at the first change. A box on a page starts where the page says.
    const frame = scrolls
      ? requestAnimationFrame(() => {
          if (previous?.path === data.path && (fill || previous.stuck)) {
            scrollToPlace(views.after, previous.top);
          } else if (fill && !showFollowed(created, data.followedLines))
            goToChange(
              created.navigation,
              created.targets,
              views.after.scrollDOM,
              data.start ?? 'first',
            );
        })
      : 0;

    return () => {
      cancelAnimationFrame(frame);
      lastScroll.current = {
        path: data.path,
        top: topPlace(views.after),
        stuck: box?.stuck() ?? false,
      };
      box?.stop();
      sync?.stop();
      stopDrag?.();
      stopSideways();
      for (const side of SIDES) {
        views[side].scrollDOM.removeEventListener('scroll', drawOnScroll);
        views[side].contentDOM.removeEventListener('mousedown', clickedIn[side]);
      }
      strip?.destroy();
      stopWheel?.();
      if (editable) savedEditor.current = saveEditor(data.path, views.after);
      for (const side of SIDES) views[side].destroy();
      panes.current = null;
    };
  }, [
    data,
    fill,
    aligned,
    boxed,
    scrolls,
    collapseUnchanged,
    contextLines,
    showFormatting,
    ignoreLineEndings,
    stagingKind,
    editable,
    codeOn,
    codeFile,
  ]);

  useEffect(() => {
    if (panes.current) applyRuns(panes.current, data, runs);
  }, [data, runs]);

  useEffect(() => {
    const current = panes.current;
    if (!current) return;
    const { views } = current;
    const top = topPlace(views.after);
    // On a page, a box the page isn't scrolling through goes where the page says.
    const keep = !current.box || current.box.stuck();
    const changed = SIDES.map((side) => setWrap(views[side], wordWrap));
    // Each side keeps its own top line, but the old side follows the new one, so the new side
    // says where both go.
    if (changed.some(Boolean) && keep) scrollToPlace(views.after, top);
  }, [wordWrap]);

  const panesDiv = (
    <div ref={panesElement} className={`panes${fill ? '' : ' page'}${boxed ? ' boxed' : ''}`}>
      <div className="code-pane" ref={beforeParent} />
      <div className="diff-strip" ref={stripParent} />
      <div className="code-pane" ref={afterParent} />
      <Sash
        className="diff-sash"
        size="diffSplit"
        label="Width of the two sides"
        measure={(x, sash) => {
          const panes = sash.parentElement?.getBoundingClientRect();
          return panes ? diffSplit(x - panes.left, panes.width) : 0.5;
        }}
      />
    </div>
  );
  // On a page, the panes are in a track that a box sticks in while the page scrolls through it.
  return fill ? (
    panesDiv
  ) : (
    <div className="box-track" ref={trackElement}>
      {panesDiv}
    </div>
  );
});

/** The lines of one side that a line history follows (0-based). */
function followedSet(followed: FollowedLines, side: Side): Set<number> {
  const range = followed?.[side];
  const lines = new Set<number>();
  if (range) for (let line = range.start; line < range.end; line++) lines.add(line);
  return lines;
}

/** Scrolls to the lines a line history follows. False when there are none. */
function showFollowed(panes: Panes, followed: FollowedLines): boolean {
  const { before, after } = followed ?? {};
  if (after && after.end > after.start) {
    scrollToLines(panes.views.after, after.start, after.end - 1);
    return true;
  }
  if (before && before.end > before.start) {
    // Without padding, only the new side scrolls.
    if (panes.aligned) scrollToLines(panes.views.before, before.start, before.end - 1);
    else {
      const from = panes.newSideLine(before.start);
      scrollToLines(panes.views.after, from, Math.max(from, panes.newSideLine(before.end - 1)));
    }
    return true;
  }
  return false;
}

/**
 * See `FileDiffHandle.currentLines`: the clicked line, else the change F7 went to, else the
 * middle. Without padding, only the new side scrolls, unless it's empty.
 */
function currentLines(panes: Panes): Record<Side, number> {
  const { clicked, views } = panes;
  const cursor = clicked ? cursorLine(views[clicked]) : undefined;
  if (clicked && cursor !== undefined) return panes.linesAt(clicked, cursor);
  const side: Side = panes.newSideEmpty ? 'before' : 'after';
  // F7 records the new side's scroll position, as goToChange above.
  const stop = currentStop(panes.navigation, panes.targets, views.after.scrollDOM);
  if (stop) {
    const stopSide: Side = stop.view === views.before ? 'before' : 'after';
    return panes.linesAt(stopSide, stop.view.state.doc.lineAt(stop.position).number - 1);
  }
  return panes.linesAt(side, middleLine(views[side]));
}

/**
 * See `FileDiffHandle.showLine`. In a box on a page that scrolls (see page-box.ts), the line goes
 * to the box's middle, and the page moves so the box sticks below the file's header.
 */
function showLine(panes: Panes, side: Side, line: number): void {
  const { views } = panes;
  realign(panes);
  // Without padding, only the new side scrolls: go to the new side's line next to this one.
  const scrollSide = side === 'after' || panes.aligned ? side : 'after';
  const scrollLine = scrollSide === side ? line : panes.newSideLine(line);
  for (const [id, fold] of panes.folds.entries()) {
    const covers = (s: Side, l: number) => fold[s].from <= l && l <= fold[s].to;
    if (covers(side, line) || covers(scrollSide, scrollLine)) {
      for (const each of SIDES) expandFoldIn(views[each], id);
    }
  }
  panes.navigation.lastStop = undefined;
  const lineAt = (s: Side, l: number) => {
    const doc = views[s].state.doc;
    return doc.line(Math.max(1, Math.min(l + 1, doc.lines)));
  };
  const target = lineAt(side, line);
  const scrollTo = lineAt(scrollSide, scrollLine);
  const box = panes.box?.scroller() ? panes.box : undefined;
  if (box) {
    centerPosition(views[scrollSide], scrollTo.from);
    flashRange(views[side], target.from, target.to, false);
    box.reveal();
    return;
  }
  if (scrollSide === side) {
    flashRange(views[side], target.from, target.to);
    return;
  }
  views[scrollSide].dispatch({
    effects: EditorView.scrollIntoView(scrollTo.from, { y: 'center' }),
  });
  flashRange(views[side], target.from, target.to, false);
}

function applyRuns(panes: Panes, data: DiffViewData, runs: SyntaxRuns | undefined): void {
  if (runs?.data !== data) return;
  for (const side of SIDES) applySyntax(panes.views[side], runs[side]);
}

/** Where F7 / Shift+F7 stop: each change, shown once (on the "after" side when it has one). */
function changeTargets(
  views: Record<Side, EditorView>,
  layouts: Record<Side, PaneLayout>,
  endings: Record<Side, EndingChange[]>,
  showFormatting: boolean,
  aligned: boolean,
  data: DiffViewData,
  lineCounts: Record<Side, number>,
): Target[] {
  const targets: Target[] = [];
  for (const side of ['after', 'before'] as const) {
    for (const { change, range } of layouts[side].changes) {
      if (change.formatting && !showFormatting) continue;
      if (side === 'before' && change.after) continue;
      if (side === 'after' || aligned) {
        targets.push({ view: views[side], position: range.from });
        continue;
      }
      // Without padding, the sides' heights differ, so every stop is on the new side (which
      // the old side follows): where the removed code was.
      const line = layouts.before.doc.lineAt(range.from).number - 1;
      const { alignment } = data.result;
      const at =
        counterpartLine(alignment, 'before', line, lineCounts) ??
        insertionLine(alignment, 'before', line, lineCounts.after);
      const doc = layouts.after.doc;
      targets.push({ view: views.after, position: doc.line(Math.min(at + 1, doc.lines)).from });
    }
  }
  for (const { line } of endings.after) {
    targets.push({ view: views.after, position: layouts.after.doc.line(line + 1).from });
  }
  return targets;
}

/**
 * Where each changed block's controls go on each side: on the block's first line there, or next
 * to the blank lines drawn in its place when it has no lines on that side.
 */
function stagingBlocks(
  data: DiffViewData,
  layouts: Record<Side, PaneLayout>,
  changed: Record<Side, Set<number>>,
  lineCounts: Record<Side, number>,
  aligned: boolean,
): Record<Side, BlockPlaces> {
  const hunks = hunksOf(inlineLines(data.result.alignment, changed, lineCounts));
  const actionLines = hunkActionLines(hunks, moveLines(layouts));
  const blocks = { before: noPlaces(), after: noPlaces() };
  for (const [index, hunk] of hunks.entries()) {
    const lines = actionLines[index] as Hunk;
    for (const side of SIDES) {
      const docLines = layouts[side].doc.lines;
      const place = blockPlace(hunk, side, data.result.alignment, docLines);
      if ('line' in place) blocks[side].lines.set(place.line, lines);
      // Without padding there are no blank lines: the control goes on the line below the thin
      // line drawn where the block would be, as in PyCharm.
      else if (!aligned) blocks[side].lines.set(Math.min(place.spacer + 1, docLines), lines);
      else blocks[side].spacers.set(place.spacer, lines);
    }
  }
  return blocks;
}

/** Where a thin line marks a block with no lines on `side`: the line it's drawn above. */
function insertionsOn(side: Side, blocks: readonly DiffBlock[]): Insertion[] {
  return blocks
    .filter((block) => block[side].start === block[side].end)
    .map((block) => ({ line: block[side].start, kind: block.kind }));
}

interface ViewOptions {
  side: Side;
  layouts: Record<Side, PaneLayout>;
  endings: EndingChange[];
  kinds: Map<number, LineKind>;
  /** False: no blank lines keep the sides aligned. */
  aligned: boolean;
  insertions: Insertion[];
  /** Tells the strip between the sides to draw again. */
  redraw: Extension;
  folds: Fold[];
  /** The lines a line history follows (0-based), marked with a bar. */
  followed: ReadonlySet<number>;
  parent: HTMLElement;
  jump: (side: Side, from: number, to: number) => void;
  expand: (id: number) => void;
  /** True: the editor fills its pane and scrolls inside it. False: as tall as its content. */
  scrolls: boolean;
  /** Long lines wrap (see `setWrap`). */
  wrap: boolean;
  /** The block controls' gutter and the selection listener, for diffs that can stage. */
  staging: { gutter: Extension; listener: Extension } | undefined;
  /** For the new side when the user can edit it: what makes it editable, and its kept state. */
  editing: { extension: Extension; saved: SavedEditor | undefined } | undefined;
  /** Hover, Go to Definition, and VS Code's other language features. */
  code: CodeTarget | undefined;
}

function createView({
  side,
  layouts,
  endings,
  kinds,
  aligned,
  insertions,
  redraw,
  folds,
  followed,
  parent,
  jump,
  expand,
  scrolls,
  wrap,
  staging,
  editing,
  code,
}: ViewOptions): EditorView {
  const layout = layouts[side];
  // Reordered imports count as formatting, so they don't jump.
  const moves = layout.changes.filter(
    (c) => c.change.kind === 'moved' && !c.change.formatting && c.partner,
  );

  return new EditorView({
    parent,
    state: editorState(
      layout.doc,
      [
        // The old side's line numbers are after its text, next to the new side's, with » before
        // them. In a scrolling pane the old side has no scrollbar (see forwardWheel); its marks
        // go in an empty gutter before the text.
        // The bar next to followed lines is next to the text on both sides.
        side === 'before'
          ? [
              scrolls ? overviewGutter : [],
              staging?.gutter ?? [],
              followedGutter(followed, 'after'),
              lineNumberGutter('after'),
            ]
          : [lineNumberGutter('before'), staging?.gutter ?? [], followedGutter(followed, 'before')],
        staging?.listener ?? [],
        kindGutterClasses(layout.doc, kinds, insertions),
        redraw,
        editing?.extension ?? readOnly,
        vscodeTheme,
        scrolls ? [] : pageTheme,
        wrapExtension(wrap),
        movingDecorations(
          changeDecorations(
            side,
            aligned ? layout : { ...layout, spacers: [] },
            layouts[otherSide(side)].doc,
            kinds,
            endings,
          ),
        ),
        movingDecorations(insertionDecorations(layout.doc, insertions)),
        scrolls ? changeOverview(kindSpans(kinds), side === 'before' ? 'left' : 'right') : [],
        foldExtension(folds, expand),
        flashExtension,
        syntaxExtension,
        code ? codeFeatures(code) : [],
        EditorView.domEventHandlers({
          // Clicking moved code shows where it went (or came from) on the other side. Ctrl+click
          // (Cmd+click) goes to a definition instead.
          click(event, view) {
            if (event.ctrlKey || event.metaKey) return false;
            const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (position === null) return false;
            const move = moves.find((m) => m.range.from <= position && position < m.range.to);
            if (!move?.partner) return false;
            jump(otherSide(side), move.partner.from, move.partner.to);
            return true;
          },
        }),
      ],
      editing?.saved,
    ),
  });
}

const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];

class BlankMarker extends GutterMarker {
  override toDOM(): Node {
    const element = document.createElement('div');
    element.className = 'cm-diff-overview-space';
    return element;
  }
}

/** Room before the old side's text for the marks of its changes. */
const overviewGutter = gutter({
  class: 'cm-diff-overview-gutter',
  initialSpacer: () => new BlankMarker(),
});
