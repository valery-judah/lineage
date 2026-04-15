import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, gutter } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { DiffViewData, TextPosition } from '../../protocol/messages';
import { vscodeTheme } from '../shared/theme';
import { type CodeTarget, codeFeatures, docPosition, selectRange } from './code-features';
import { cursorLine, middleLine } from './current-line';
import { flashExtension, flashRange, inlineDecorations } from './decorations';
import type { DiffViewProps, FileDiffHandle } from './FileDiff';
import { expandFoldIn, foldExtension } from './folds';
import { followedGutter, kindGutterClasses, NumberMarker } from './gutters';
import { counterpartLine, layoutPanes, type Side } from './layout';
import {
  changedLines,
  endingChanges,
  followedInlineLines,
  type Hunk,
  hunkActionLines,
  hunksOf,
  type InlineDoc,
  type InlineLine,
  inlineDoc,
  inlineFolds,
  inlineLines,
  insertionLine,
  isAddedOrDeletedFile,
  kindSpans,
  linesAt,
  moveLines,
  realLineCount,
} from './lines';
import {
  currentStop,
  goToChange,
  type NavigationState,
  scrollToLines,
  stopPositions,
  type Target,
} from './navigation';
import { changeOverview } from './overview';
import { pageTheme } from './SideBySideDiff';
import {
  type BlockPlaces,
  noPlaces,
  oldVersionGutter,
  type StagingControls,
  selectionListener,
  stageGutter,
} from './staging-ui';
import { applySyntax, syntaxExtension, type TokenRun } from './syntax';
import type { SyntaxRuns } from './use-syntax';
import { setWrap, wrapExtension, wrapsLines } from './wrap';

interface Inline {
  view: EditorView;
  inline: InlineDoc;
  targets: Target[];
  navigation: NavigationState;
  /** Blocks of unchanged code that can be hidden (0-based inline lines, inclusive). */
  folds: { id: number; from: number; to: number }[];
  /** The new side's line next to a line of the old side, or where its code would be. */
  newSideLine(line: number): number;
  /** The view's lines, with each one's line on each side. */
  lines: InlineLine[];
  /** The line of each side at a line of one side (see `linesAt`). */
  linesAt(side: Side, line: number): Record<Side, number>;
  /** The user clicked in the view after the last F7: its cursor shows where the user is. */
  clicked: boolean;
}

/** One column: unchanged lines once, and each changed block as its old lines, then its new lines. */
export const InlineDiff = forwardRef<FileDiffHandle, DiffViewProps>(function InlineDiff(
  { data, settings, runs, fill, staging, code },
  ref,
) {
  /** Language features: on, and the file's index on a page of several diffs. */
  const codeOn = code !== undefined;
  const codeFile = code?.file;
  const parent = useRef<HTMLDivElement>(null);
  const stagingRef = useRef(staging);
  stagingRef.current = staging;
  const stagingKind = staging?.kind;
  const current = useRef<Inline | null>(null);
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const lastScroll = useRef<{ path: string; top: number } | null>(null);
  const { collapseUnchanged, contextLines, showFormatting, ignoreLineEndings } = settings;
  const wordWrap = wrapsLines(settings, data.languageId);
  /** Read when the editor is made; turning wrapping on or off changes the open editor. */
  const wordWrapRef = useRef(wordWrap);
  wordWrapRef.current = wordWrap;

  useImperativeHandle(
    ref,
    () => ({
      goToChange: (direction) => {
        const inline = current.current;
        if (!inline) return false;
        const { navigation, targets, view } = inline;
        const moved = goToChange(navigation, targets, view.scrollDOM, direction);
        // Where the user is now: the change, not the line clicked before.
        if (moved) inline.clicked = false;
        return moved;
      },
      changePositions: () => (current.current ? stopPositions(current.current.targets) : []),
      currentLines: () => (current.current ? currentLines(current.current) : undefined),
      showLine: (side, line) => {
        if (current.current) showLine(current.current, side, line);
      },
      // On a page, an inline diff is as tall as its content.
      scroller: () => null,
      centerChange: () => {},
    }),
    [],
  );

  useEffect(() => {
    if (!parent.current) return;
    const layouts = layoutPanes(data);
    const endings = endingChanges(data, { ignoreLineEndings });
    const changed = changedLines(layouts, endings, { showFormatting });
    const lineCounts = {
      before: realLineCount(data.before.text, layouts.before.doc),
      after: realLineCount(data.after.text, layouts.after.doc),
    };
    const lines = inlineLines(data.result.alignment, changed, lineCounts);
    const inline = inlineDoc(lines, { before: layouts.before.doc, after: layouts.after.doc });
    const followed = followedInlineLines(lines, data.followedLines);
    const folds = collapseUnchanged
      ? inlineFolds(lines, contextLines, followed).map((span, id) => ({ id, ...span }))
      : [];
    // An added or deleted file's lines are all new or all gone, so they aren't colored.
    const { decorations, moves, targets, kinds } = inlineDecorations(
      inline,
      layouts,
      endings,
      showFormatting,
      !isAddedOrDeletedFile(data),
    );

    // Reads the current controls, so new controls don't need a new editor.
    const controls: StagingControls | undefined = stagingKind && {
      kind: stagingKind,
      run: (action, selection) => stagingRef.current?.run(action, selection),
      onSelect: (selection) => stagingRef.current?.onSelect(selection),
    };
    const places = controls ? inlineBlocks(lines, layouts) : undefined;
    const stagingExtensions =
      controls && places
        ? [
            oldVersionGutter(places.first, controls, 'inline'),
            stageGutter(places.firstNew, controls, 'inline'),
            selectionListener((picked) => controls.onSelect(pickedLines(lines, picked))),
          ]
        : [];

    const inlinePosition = (shown: EditorView, side: Side, position: TextPosition) => {
      const index = inlineIndex(inline, side, position.line, (line) =>
        current.current?.newSideLine(line),
      );
      return index === undefined
        ? undefined
        : docPosition(shown.state.doc, { line: index, character: position.character });
    };
    // Each line of the view is a line of one side: removed lines of the old side, the others of
    // the new side.
    const codeTarget: CodeTarget | undefined = codeOn
      ? {
          ...(codeFile !== undefined && { file: codeFile }),
          placeAt: (shown, pos) => {
            const docLine = shown.state.doc.lineAt(pos);
            const info = lines[docLine.number - 1];
            const side: Side = info?.kind === 'removed' ? 'before' : 'after';
            const line = info?.[side];
            if (line === undefined) return undefined;
            return {
              ...(codeFile !== undefined && { file: codeFile }),
              side,
              line,
              character: pos - docLine.from,
            };
          },
          posOf: (shown, side, position) => inlinePosition(shown, side, position),
          show: (side, range) => {
            const shown = current.current;
            if (!shown) return;
            const from = inlinePosition(view, side, range.start);
            const to = inlinePosition(view, side, range.end);
            if (from === undefined) return;
            showLine(shown, side, range.start.line);
            selectRange(view, from, Math.max(from, to ?? from));
            shown.clicked = true;
          },
        }
      : undefined;

    const view: EditorView = new EditorView({
      parent: parent.current,
      state: EditorState.create({
        doc: inline.doc,
        extensions: [
          lineNumberGutters(lines),
          stagingExtensions,
          followedGutter(followed, 'before'),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          vscodeTheme,
          fill ? [] : pageTheme,
          wrapExtension(wordWrapRef.current),
          EditorView.decorations.of(decorations),
          kindGutterClasses(inline.doc, kinds),
          fill ? changeOverview(kindSpans(kinds)) : [],
          foldExtension(folds, (id) => expandFoldIn(view, id)),
          flashExtension,
          syntaxExtension,
          codeTarget ? codeFeatures(codeTarget) : [],
          EditorView.domEventHandlers({
            // Clicking moved code shows its other end. Ctrl+click (Cmd+click) goes to a
            // definition instead.
            click(event, clicked) {
              if (event.ctrlKey || event.metaKey) return false;
              const position = clicked.posAtCoords({ x: event.clientX, y: event.clientY });
              if (position === null) return false;
              const move = moves.find((m) => m.range.from <= position && position < m.range.to);
              if (!move) return false;
              flashRange(clicked, move.partner.from, move.partner.to);
              return true;
            },
          }),
        ],
      }),
    });
    const { alignment } = data.result;
    const created: Inline = {
      view,
      inline,
      targets: targets.map((position) => ({ view, position })),
      navigation: {},
      folds,
      newSideLine: (line) =>
        counterpartLine(alignment, 'before', line, lineCounts) ??
        insertionLine(alignment, 'before', line, lineCounts.after),
      lines,
      linesAt: (side, line) => linesAt(alignment, side, line, lineCounts),
      clicked: false,
    };
    current.current = created;
    const onClick = () => {
      created.clicked = true;
    };
    view.contentDOM.addEventListener('mousedown', onClick);
    applyRuns(created, data, runsRef.current);

    const previous = lastScroll.current;
    const frame = fill
      ? requestAnimationFrame(() => {
          if (previous?.path === data.path) view.scrollDOM.scrollTop = previous.top;
          else if (followed.size > 0)
            scrollToLines(view, Math.min(...followed), Math.max(...followed));
          else
            goToChange(created.navigation, created.targets, view.scrollDOM, data.start ?? 'first');
        })
      : 0;

    return () => {
      cancelAnimationFrame(frame);
      lastScroll.current = { path: data.path, top: view.scrollDOM.scrollTop };
      view.contentDOM.removeEventListener('mousedown', onClick);
      view.destroy();
      current.current = null;
    };
  }, [
    data,
    fill,
    collapseUnchanged,
    contextLines,
    showFormatting,
    ignoreLineEndings,
    stagingKind,
    codeOn,
    codeFile,
  ]);

  useEffect(() => {
    if (current.current) applyRuns(current.current, data, runs);
  }, [data, runs]);

  useEffect(() => {
    if (current.current) setWrap(current.current.view, wordWrap);
  }, [wordWrap]);

  return <div className={`inline-pane${fill ? '' : ' page'}`} ref={parent} />;
});

/**
 * See `FileDiffHandle.currentLines`: the clicked line, else the change F7 went to, else the
 * middle. A line shown once for both sides counts as the new side's.
 */
function currentLines(current: Inline): Record<Side, number> | undefined {
  const { view, lines } = current;
  const stop = currentStop(current.navigation, current.targets, view.scrollDOM);
  const index =
    (current.clicked ? cursorLine(view) : undefined) ??
    (stop ? view.state.doc.lineAt(stop.position).number - 1 : middleLine(view));
  const line = lines[Math.min(index, lines.length - 1)];
  if (!line) return undefined;
  if (line.after !== undefined) return current.linesAt('after', line.after);
  return current.linesAt('before', line.before ?? 0);
}

/**
 * The line of the view (0-based) that shows a side's line. Unchanged lines are shown once, from
 * the new side, so an unchanged line of the old side is the new side's line next to it.
 */
function inlineIndex(
  inline: InlineDoc,
  side: Side,
  line: number,
  newSideLine: (line: number) => number | undefined,
): number | undefined {
  const shown = inline.lineOf[side].get(line);
  if (shown !== undefined || side === 'after') return shown;
  const next = newSideLine(line);
  return next === undefined ? undefined : inline.lineOf.after.get(next);
}

/**
 * See `FileDiffHandle.showLine`. Unchanged lines are shown once, from the new side, so a line of
 * the old side that isn't shown goes to the new side's line next to it.
 */
function showLine(current: Inline, side: Side, line: number): void {
  const { lineOf } = current.inline;
  const index =
    lineOf[side].get(line) ??
    (side === 'before' ? lineOf.after.get(current.newSideLine(line)) : undefined);
  if (index === undefined) return;
  for (const fold of current.folds) {
    if (fold.from <= index && index <= fold.to) expandFoldIn(current.view, fold.id);
  }
  current.navigation.lastStop = undefined;
  const doc = current.view.state.doc;
  const target = doc.line(Math.min(index + 1, doc.lines));
  flashRange(current.view, target.from, target.to);
}

/**
 * Where each block's buttons go (1-based lines), as in PyCharm's unified view: ↶ (discard or
 * unstage) on the block's first line, ✓ (stage) on its first new line. A block with lines on one
 * side only has both on its first line.
 */
function inlineBlocks(
  lines: readonly InlineLine[],
  layouts: Parameters<typeof moveLines>[0],
): { first: BlockPlaces; firstNew: BlockPlaces } {
  const hunks = hunksOf(lines);
  const actionLines = hunkActionLines(hunks, moveLines(layouts));
  const places = { first: noPlaces(), firstNew: noPlaces() };
  for (const [index, hunk] of hunks.entries()) {
    const action = actionLines[index] as Hunk;
    const firstNew = hunk.after.length > 0 ? hunk.start + hunk.before.length : hunk.start;
    places.first.lines.set(hunk.start + 1, action);
    places.firstNew.lines.set(firstNew + 1, action);
  }
  return places;
}

/** The picked inline lines as line numbers on each side; undefined when none is picked. */
function pickedLines(lines: readonly InlineLine[], picked: readonly number[]): Hunk | undefined {
  if (picked.length === 0) return undefined;
  const selection: Hunk = { before: [], after: [] };
  for (const index of picked) {
    const line = lines[index];
    if (line?.kind === 'removed' && line.before !== undefined) selection.before.push(line.before);
    if (line?.kind === 'added' && line.after !== undefined) selection.after.push(line.after);
  }
  return selection;
}

/** Moves each side's syntax colors to where its lines are shown. */
function applyRuns(current: Inline, data: DiffViewData, runs: SyntaxRuns | undefined): void {
  if (runs?.data !== data) return;
  const mapped: TokenRun[] = [];
  for (const side of ['before', 'after'] as const) {
    for (const run of runs[side]) {
      for (const part of current.inline.mapRange(side, run.from, run.to)) {
        if (part.to > part.from) mapped.push({ ...part, className: run.className });
      }
    }
  }
  applySyntax(current.view, mapped);
}

/** Two line number columns: the line's number in the old version, and in the new version. */
function lineNumberGutters(lines: readonly InlineLine[]): Extension {
  const column = (side: Side): Extension => {
    const widest = lines.reduce((max, line) => Math.max(max, (line[side] ?? 0) + 1), 1);
    return gutter({
      class: `cm-diff-numbers cm-diff-numbers-${side}`,
      lineMarker(view, block) {
        const number = lines[view.state.doc.lineAt(block.from).number - 1]?.[side];
        return number === undefined ? null : new NumberMarker(String(number + 1));
      },
      initialSpacer: () => new NumberMarker(String(widest)),
    });
  };
  return [column('before'), column('after')];
}
