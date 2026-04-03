import { history, historyField, undo } from '@codemirror/commands';
import { EditorSelection, EditorState, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  editorState,
  indentLines,
  newlineKeepingIndent,
  type SavedEditor,
  textPosition,
} from '../../../src/webview/diff/editing';

function state(text: string, selection: EditorSelection): EditorState {
  return EditorState.create({
    doc: text,
    selection,
    extensions: EditorState.allowMultipleSelections.of(true),
  });
}

function apply(start: EditorState, spec: ReturnType<typeof indentLines>): string {
  return spec ? start.update(spec).state.doc.toString() : start.doc.toString();
}

describe('textPosition', () => {
  it('gives the line and the character in it', () => {
    const doc = Text.of(['one', 'two', '']);
    expect(textPosition(doc, 0)).toEqual({ line: 0, character: 0 });
    expect(textPosition(doc, 5)).toEqual({ line: 1, character: 1 });
    expect(textPosition(doc, 8)).toEqual({ line: 2, character: 0 });
  });
});

describe('newlineKeepingIndent', () => {
  it('starts the new line with the indentation of the current one', () => {
    const start = state('\tif x:\n', EditorSelection.single(6));
    const next = start.update(newlineKeepingIndent(start)).state;
    expect(next.doc.toString()).toBe('\tif x:\n\t\n');
    expect(next.selection.main.head).toBe(8);
  });

  it('keeps no more indentation than is before the cursor', () => {
    const start = state('    x', EditorSelection.single(2));
    expect(start.update(newlineKeepingIndent(start)).state.doc.toString()).toBe('  \n    x');
  });
});

describe('indentLines', () => {
  it('adds the indentation at the cursor', () => {
    const start = state('ab', EditorSelection.single(1));
    expect(apply(start, indentLines(start, '    ', 1))).toBe('a    b');
  });

  it('indents each selected line that has text', () => {
    // The selection ends at the start of the last line, which stays as it is.
    const start = state('a\n\nb\nc', EditorSelection.single(0, 5));
    expect(apply(start, indentLines(start, '\t', 1))).toBe('\ta\n\n\tb\nc');
  });

  it('removes one indentation, or what there is of it', () => {
    const start = state('      a\n  b\n\tc\nd', EditorSelection.single(0, 14));
    expect(apply(start, indentLines(start, '    ', -1))).toBe('  a\nb\nc\nd');
    const flat = state('d', EditorSelection.single(0));
    expect(indentLines(flat, '    ', -1)).toBeUndefined();
  });
});

describe('editorState', () => {
  it('keeps the cursor and Undo when the text is the same', () => {
    const doc = Text.of(['one', 'two']);
    let first = EditorState.create({ doc, extensions: history() });
    first = first.update({ changes: { from: 3, insert: '!' }, selection: { anchor: 4 } }).state;
    const saved: SavedEditor = {
      path: 'a.txt',
      json: first.toJSON({ history: historyField }),
      focused: true,
    };
    const restored = editorState(Text.of(['one!', 'two']), history(), saved);
    expect(restored.selection.main.head).toBe(4);
    let undone = restored;
    undo({ state: restored, dispatch: (transaction) => (undone = transaction.state) });
    expect(undone.doc.toString()).toBe('one\ntwo');
  });

  it('starts over when the text changed in the meantime', () => {
    const first = EditorState.create({ doc: 'one', extensions: history() });
    const saved: SavedEditor = {
      path: 'a.txt',
      json: first.toJSON({ history: historyField }),
      focused: false,
    };
    const restored = editorState(Text.of(['other']), history(), saved);
    expect(restored.doc.toString()).toBe('other');
    expect(restored.selection.main.head).toBe(0);
  });
});
