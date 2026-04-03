// Editing the new side of the side by side diff: the keys, the undo history, and the edits sent to
// the extension, which puts them in the file's document in VS Code.
import { defaultKeymap, history, historyField, historyKeymap } from '@codemirror/commands';
import {
  type ChangeSpec,
  EditorSelection,
  EditorState,
  type Extension,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { type Command, EditorView, keymap } from '@codemirror/view';
import type { EditableInfo, TextEdit, TextPosition } from '../../protocol/messages';

/** The editor's state kept when the diff is shown again, so the cursor and Undo stay. */
export interface SavedEditor {
  path: string;
  json: unknown;
  focused: boolean;
}

/** The state of an editable editor, for `restoreState`. */
export function saveEditor(path: string, view: EditorView): SavedEditor {
  return {
    path,
    json: view.state.toJSON({ history: historyField }),
    focused: view.hasFocus,
  };
}

/**
 * The editor's state with `extensions`: the saved one (cursor, selection, and Undo) when it has
 * the same text as `doc`, else a new one.
 */
export function editorState(
  doc: Text,
  extensions: Extension,
  saved: SavedEditor | undefined,
): EditorState {
  const json = saved?.json as { doc?: unknown } | undefined;
  if (json && json.doc === doc.toString()) {
    return EditorState.fromJSON(json, { extensions }, { history: historyField });
  }
  return EditorState.create({ doc, extensions });
}

/** The position of `offset` in `doc` as a line and a character in the line. */
export function textPosition(doc: Text, offset: number): TextPosition {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

/**
 * Makes the editor editable: typing, Undo, indenting as the file does, and `onEdit` with each
 * edit, in positions of the text before it.
 */
export function editingExtension(
  info: EditableInfo,
  onEdit: (changes: TextEdit[]) => void,
): Extension {
  const indent = info.insertSpaces ? ' '.repeat(info.tabSize) : '\t';
  const indentMore = command((state) => indentLines(state, indent, 1));
  const indentLess = command((state) => indentLines(state, indent, -1));
  return [
    history(),
    EditorState.tabSize.of(info.tabSize),
    keymap.of([
      { key: 'Enter', run: command(newlineKeepingIndent) },
      { key: 'Tab', run: indentMore },
      { key: 'Shift-Tab', run: indentLess },
      { key: 'Mod-]', run: indentMore },
      { key: 'Mod-[', run: indentLess },
      ...defaultKeymap,
      ...historyKeymap,
    ]),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged) return;
      const doc = update.startState.doc;
      const changes: TextEdit[] = [];
      update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        changes.push({
          from: textPosition(doc, fromA),
          to: textPosition(doc, toA),
          text: inserted.toString(),
        });
      });
      onEdit(changes);
    }),
  ];
}

/** A line break, with the current line's indentation on the new line. */
export function newlineKeepingIndent(state: EditorState): TransactionSpec {
  return {
    ...state.changeByRange((range) => {
      const line = state.doc.lineAt(range.from);
      const indent = /^[ \t]*/.exec(line.text)?.[0] ?? '';
      // Not more indentation than there's text before the cursor.
      const insert = `\n${indent.slice(0, range.from - line.from)}`;
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.cursor(range.from + insert.length),
      };
    }),
    scrollIntoView: true,
    userEvent: 'input',
  };
}

/**
 * Tab (1) adds `indent` at the cursor when nothing is selected, else at the start of each selected
 * line. Shift+Tab (-1) removes one `indent` (or what's there of it) from each line. Undefined
 * when nothing changes.
 */
export function indentLines(
  state: EditorState,
  indent: string,
  direction: 1 | -1,
): TransactionSpec | undefined {
  const cursorOnly = state.selection.ranges.every((range) => range.empty);
  if (direction === 1 && cursorOnly) {
    return { ...state.replaceSelection(indent), scrollIntoView: true, userEvent: 'input' };
  }
  const changes: ChangeSpec[] = [];
  const seen = new Set<number>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    // A selection that ends at the start of a line doesn't take in that line.
    const end = state.doc.lineAt(range.to);
    const last = range.to === end.from && range.to > range.from ? end.number - 1 : end.number;
    for (let number = first; number <= last; number++) {
      if (seen.has(number)) continue;
      seen.add(number);
      const line = state.doc.line(number);
      if (direction === 1) {
        if (line.length > 0) changes.push({ from: line.from, insert: indent });
        continue;
      }
      const leading = /^(\t| *)/.exec(line.text)?.[0] ?? '';
      const count = leading.startsWith('\t') ? 1 : Math.min(leading.length, indent.length);
      if (count > 0) changes.push({ from: line.from, to: line.from + count });
    }
  }
  if (changes.length === 0) return undefined;
  return { changes, scrollIntoView: true, userEvent: 'input.indent' };
}

/** Runs `spec` on the view's state as a command. */
function command(spec: (state: EditorState) => TransactionSpec | undefined): Command {
  return (view) => {
    const transaction = spec(view.state);
    if (transaction) view.dispatch(transaction);
    return true;
  };
}
