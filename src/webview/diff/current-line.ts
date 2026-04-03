// Where the user is in one of a diff's editors: the line with the cursor, or the line in the
// middle of the view.
import type { EditorView } from '@codemirror/view';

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
