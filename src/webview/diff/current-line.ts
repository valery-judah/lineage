// Where the user is in one of a diff's editors: the line with the cursor, the line in the middle
// of the view, or the line at its top.
import { EditorView } from '@codemirror/view';

/** The line (0-based) of the editor's document with the cursor, when the cursor is on screen. */
export function cursorLine(view: EditorView): number | undefined {
  const head = view.state.selection.main.head;
  const coords = view.coordsAtPos(head);
  if (!coords) return undefined;
  const box = view.scrollDOM.getBoundingClientRect();
  const top = Math.max(box.top, 0);
  const bottom = Math.min(box.bottom, window.innerHeight);
  if (coords.bottom <= top || coords.top >= bottom) return undefined;
  return view.state.doc.lineAt(head).number - 1;
}

/**
 * The line (0-based) of the editor's document in the middle of what it shows, for an editor that
 * scrolls inside its own box. F7 puts each change there. When the document ends above the bottom
 * of the box, the middle of the lines on screen.
 */
export function middleLine(view: EditorView): number {
  const scroller = view.scrollDOM;
  const top = scroller.scrollTop - view.documentPadding.top;
  const end = view.lineBlockAt(view.state.doc.length).bottom;
  const bottom = Math.min(top + scroller.clientHeight, end);
  const block = view.lineBlockAtHeight(Math.max(0, (Math.max(0, top) + bottom) / 2));
  return view.state.doc.lineAt(block.from).number - 1;
}

/** The line (0-based) at the top of an editor that scrolls in its own box (see `topPlace`). */
export interface TopPlace {
  line: number;
  /** How far the line is scrolled past the top, in pixels; less than 0 above the first line. */
  offset: number;
}

/** Where the editor's view starts, to scroll back there after its lines change height. */
export function topPlace(view: EditorView): TopPlace {
  const height = view.scrollDOM.scrollTop - view.documentPadding.top;
  const block = view.lineBlockAtHeight(Math.max(0, height));
  return { line: view.state.doc.lineAt(block.from).number - 1, offset: height - block.top };
}

/** Scrolls the editor so its view starts at `place` again (see `topPlace`). */
export function scrollToPlace(view: EditorView, place: TopPlace): void {
  const { doc } = view.state;
  const position = doc.line(Math.min(place.line + 1, doc.lines)).from;
  view.dispatch({
    effects: EditorView.scrollIntoView(position, { y: 'start', yMargin: -place.offset }),
  });
}
