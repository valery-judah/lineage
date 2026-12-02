import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { DiffViewData } from '../../protocol/messages';
import { diffSplit } from '../../protocol/pane-sizes';
import { Sash } from '../shared/Sash';
import { vscodeTheme } from '../shared/theme';
import { changeDecorations, flashExtension, flashRange } from './decorations';
import type { DiffViewProps, FileDiffHandle } from './FileDiff';
import { expandFoldIn, type Fold, foldExtension } from './folds';
import { kindGutterClasses, lineNumberGutter } from './gutters';
import { layoutPanes, otherSide, type PaneLayout, type Side } from './layout';
import {
  blockPlace,
  changedLines,
  type EndingChange,
  endingChanges,
  type Hunk,
  hunkActionLines,
  hunksOf,
  inlineLines,
  kindSpans,
  type LineKind,
  lineKinds,
  moveLines,
  realLineCount,
  rowSelection,
  sideBySideFolds,
} from './lines';
import { goToChange, type NavigationState, stopPositions, type Target } from './navigation';
import { changeOverview } from './overview';
import {
  type BlockPlaces,
  discardGutter,
  noPlaces,
  type StagingControls,
  selectionListener,
  stageGutter,
} from './staging-ui';
import { applySyntax, syntaxExtension } from './syntax';
import type { SyntaxRuns } from './use-syntax';

const SIDES = ['before', 'after'] as const;

/** In a scrolling page, each editor is as tall as its content. */
export const pageTheme = EditorView.theme({ '&': { height: 'auto' } });

interface Panes {
  views: Record<Side, EditorView>;
  targets: Target[];
  navigation: NavigationState;
}

/** The two versions next to each other, with blank lines that keep unchanged code side by side. */
export const SideBySideDiff = forwardRef<FileDiffHandle, DiffViewProps>(function SideBySideDiff(
  { data, settings, runs, fill, staging },
  ref,
) {
  const beforeParent = useRef<HTMLDivElement>(null);
  const stagingRef = useRef(staging);
  stagingRef.current = staging;
  const stagingKind = staging?.kind;
  const afterParent = useRef<HTMLDivElement>(null);
  const panes = useRef<Panes | null>(null);
  const runsRef = useRef(runs);
  runsRef.current = runs;
  /** Scroll position to keep when the same file's diff is refreshed or its settings change. */
  const lastScroll = useRef<{ path: string; top: number } | null>(null);
  const { collapseUnchanged, contextLines, showFormatting, ignoreLineEndings } = settings;

  useImperativeHandle(
    ref,
    () => ({
      goToChange: (direction) => {
        const current = panes.current;
        if (!current) return false;
        const scroller = current.views.after.scrollDOM;
        return goToChange(current.navigation, current.targets, scroller, direction);
      },
      changePositions: () => (panes.current ? stopPositions(panes.current.targets) : []),
    }),
    [],
  );

  useEffect(() => {
    const before = beforeParent.current;
    const after = afterParent.current;
    if (!before || !after) return;
    const parents = { before, after };
    const layouts = layoutPanes(data);
    const endings = endingChanges(data, { ignoreLineEndings });
    const changed = changedLines(layouts, endings, { showFormatting });
    const lineCounts = {
      before: realLineCount(data.before.text, layouts.before.doc),
      after: realLineCount(data.after.text, layouts.after.doc),
    };
    const kinds = lineKinds(layouts, data.result.alignment, endings, lineCounts);
    const regions = collapseUnchanged
      ? sideBySideFolds(data.result.alignment, changed, lineCounts, contextLines)
      : [];

    const blocks = stagingKind
      ? stagingBlocks(data, layouts, changed, lineCounts)
      : { before: noPlaces(), after: noPlaces() };
    // Reads the current controls, so new controls don't need new editors.
    const controls: StagingControls | undefined = stagingKind && {
      kind: stagingKind,
      run: (action, selection) => stagingRef.current?.run(action, selection),
      onSelect: (selection) => stagingRef.current?.onSelect(selection),
    };

    const views = {} as Record<Side, EditorView>;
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
        folds: regions.map((region, id) => ({ id, ...region[side] })),
        parent: parents[side],
        jump,
        expand,
        fill,
        staging: controls && {
          // As in PyCharm: » next to the old side's line numbers, the checkbox next to the new
          // side's.
          gutter:
            side === 'before'
              ? discardGutter(blocks.before, controls, '»', 'after')
              : stageGutter(blocks.after, controls),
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
    const created: Panes = {
      views,
      targets: changeTargets(views, layouts, endings, showFormatting),
      navigation: {},
    };
    panes.current = created;
    applyRuns(created, data, runsRef.current);

    const stopSync = fill ? syncScrolling(views.before, views.after) : undefined;
    const stopWheel = fill
      ? forwardWheel(views.before.scrollDOM, views.after.scrollDOM)
      : undefined;
    const previous = lastScroll.current;
    const frame = fill
      ? requestAnimationFrame(() => {
          if (previous?.path === data.path) views.after.scrollDOM.scrollTop = previous.top;
          else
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
      lastScroll.current = { path: data.path, top: views.after.scrollDOM.scrollTop };
      stopSync?.();
      stopWheel?.();
      for (const side of SIDES) views[side].destroy();
      panes.current = null;
    };
  }, [data, fill, collapseUnchanged, contextLines, showFormatting, ignoreLineEndings, stagingKind]);

  useEffect(() => {
    if (panes.current) applyRuns(panes.current, data, runs);
  }, [data, runs]);

  return (
    <div className={`panes${fill ? '' : ' page'}`}>
      <div className="code-pane" ref={beforeParent} />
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
});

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
): Target[] {
  const targets: Target[] = [];
  for (const side of ['after', 'before'] as const) {
    for (const { change, range } of layouts[side].changes) {
      if (change.formatting && !showFormatting) continue;
      if (side === 'before' && change.after) continue;
      targets.push({ view: views[side], position: range.from });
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
): Record<Side, BlockPlaces> {
  const hunks = hunksOf(inlineLines(data.result.alignment, changed, lineCounts));
  const actionLines = hunkActionLines(hunks, moveLines(layouts));
  const blocks = { before: noPlaces(), after: noPlaces() };
  for (const [index, hunk] of hunks.entries()) {
    const lines = actionLines[index] as Hunk;
    for (const side of SIDES) {
      const place = blockPlace(hunk, side, data.result.alignment, layouts[side].doc.lines);
      if ('line' in place) blocks[side].lines.set(place.line, lines);
      else blocks[side].spacers.set(place.spacer, lines);
    }
  }
  return blocks;
}

interface ViewOptions {
  side: Side;
  layouts: Record<Side, PaneLayout>;
  endings: EndingChange[];
  kinds: Map<number, LineKind>;
  folds: Fold[];
  parent: HTMLElement;
  jump: (side: Side, from: number, to: number) => void;
  expand: (id: number) => void;
  fill: boolean;
  /** The block controls' gutter and the selection listener, for diffs that can stage. */
  staging: { gutter: Extension; listener: Extension } | undefined;
}

function createView({
  side,
  layouts,
  endings,
  kinds,
  folds,
  parent,
  jump,
  expand,
  fill,
  staging,
}: ViewOptions): EditorView {
  const layout = layouts[side];
  const moves = layout.changes.filter((c) => c.change.kind === 'moved' && c.partner);

  return new EditorView({
    parent,
    state: EditorState.create({
      doc: layout.doc,
      extensions: [
        // The old side's line numbers are after its text, next to the new side's, with » before
        // them. In a scrolling pane the old side has no scrollbar (see forwardWheel); its marks
        // go in an empty gutter before the text.
        side === 'before'
          ? [fill ? overviewGutter : [], staging?.gutter ?? [], lineNumberGutter('after')]
          : [lineNumberGutter('before'), staging?.gutter ?? []],
        staging?.listener ?? [],
        kindGutterClasses(layout.doc, kinds),
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        vscodeTheme,
        fill ? [] : pageTheme,
        EditorView.decorations.of(
          changeDecorations(side, layout, layouts[otherSide(side)].doc, kinds, endings),
        ),
        fill ? changeOverview(kindSpans(kinds), side === 'before' ? 'left' : 'right') : [],
        foldExtension(folds, expand),
        flashExtension,
        syntaxExtension,
        EditorView.domEventHandlers({
          // Clicking moved code shows where it went (or came from) on the other side.
          click(event, view) {
            const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (position === null) return false;
            const move = moves.find((m) => m.range.from <= position && position < m.range.to);
            if (!move?.partner) return false;
            jump(otherSide(side), move.partner.from, move.partner.to);
            return true;
          },
        }),
      ],
    }),
  });
}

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

/**
 * The old side of a scrolling diff has no vertical scrollbar, so the two line number columns
 * sit next to each other (the new side's scrollbar serves both). Turning the wheel over the old
 * side scrolls the new side, which the old side follows. Sideways scrolling stays with the old
 * side. Returns a function that stops it.
 */
function forwardWheel(from: HTMLElement, to: HTMLElement): () => void {
  const onWheel = (event: WheelEvent) => {
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    const unit =
      event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 20
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? to.clientHeight
          : 1;
    to.scrollTop += event.deltaY * unit;
  };
  from.addEventListener('wheel', onWheel, { passive: false });
  return () => from.removeEventListener('wheel', onWheel);
}

/** Keeps the vertical scroll position of the two panes equal. Returns a function that stops it. */
function syncScrolling(a: EditorView, b: EditorView): () => void {
  let leader: HTMLElement | null = null;
  let frame = 0;
  const follow = (from: HTMLElement, to: HTMLElement) => () => {
    if (leader && leader !== from) return;
    leader = from;
    if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      leader = null;
    });
  };
  const onA = follow(a.scrollDOM, b.scrollDOM);
  const onB = follow(b.scrollDOM, a.scrollDOM);
  a.scrollDOM.addEventListener('scroll', onA);
  b.scrollDOM.addEventListener('scroll', onB);
  return () => {
    cancelAnimationFrame(frame);
    a.scrollDOM.removeEventListener('scroll', onA);
    b.scrollDOM.removeEventListener('scroll', onB);
  };
}
