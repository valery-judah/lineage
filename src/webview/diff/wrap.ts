// Word wrap in the diff's editors (lineage.diff.wordWrap). As in VS Code's editor, a wrapped
// line's next rows start below its text, after its indentation (styles.css, .cm-diff-hang).
import { Compartment, countColumn, type Extension, type Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { DiffViewSettings } from '../../protocol/messages';

/** Whether long lines of a file in this language wrap. */
export function wrapsLines(
  settings: Pick<DiffViewSettings, 'wordWrap' | 'editorWordWrap'>,
  languageId: string | undefined,
): boolean {
  if (settings.wordWrap !== 'inherit') return settings.wordWrap === 'on';
  const { on, languages } = settings.editorWordWrap;
  const own = languageId !== undefined && Object.hasOwn(languages, languageId);
  return (own ? languages[languageId] : undefined) ?? on;
}

/**
 * Columns of a line's indentation, with tabs taken to the next multiple of `tabSize`. 0 for a
 * line of only spaces and tabs: it has no text to wrap.
 */
export function indentColumns(text: string, tabSize: number): number {
  const indent = /^[ \t]*/.exec(text)?.[0] ?? '';
  return indent.length === text.length ? 0 : countColumn(indent, tabSize);
}

const hangs = new Map<number, Decoration>();

/** Moves a line's wrapped rows right by `columns` characters. */
function hang(columns: number): Decoration {
  let decoration = hangs.get(columns);
  if (!decoration) {
    decoration = Decoration.line({
      class: 'cm-diff-hang',
      attributes: { style: `--hang-columns: ${columns}` },
    });
    hangs.set(columns, decoration);
  }
  return decoration;
}

/**
 * A line's indentation, which can't wrap: without it, a line whose text after the indentation is
 * too long for one row, with no space in it, would wrap after the indentation and leave a blank
 * first row.
 */
const indentation = Decoration.mark({ class: 'cm-diff-indent' });

/** Marks each indented line in view with its indentation. */
function hangDecorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const { doc, tabSize } = view.state;
  let next = 0;
  for (const { from, to } of view.visibleRanges) {
    for (let position = Math.max(from, next); position <= to; position = next) {
      const line = doc.lineAt(position);
      const columns = indentColumns(line.text, tabSize);
      if (columns > 0) {
        const length = /^[ \t]*/.exec(line.text)?.[0].length ?? 0;
        ranges.push(hang(columns).range(line.from));
        ranges.push(indentation.range(line.from, line.from + length));
      }
      next = line.to + 1;
    }
  }
  return Decoration.set(ranges, true);
}

const hangingIndent = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = hangDecorations(view);
    }
    update(update: ViewUpdate) {
      // Heights change when a hidden block of unchanged code is shown, which adds lines to view.
      if (update.docChanged || update.viewportChanged || update.heightChanged) {
        this.decorations = hangDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const WRAP: Extension = [EditorView.lineWrapping, hangingIndent];
const NO_WRAP: Extension = [];

/** Holds the wrapping, so it can be turned on and off in an open editor (see `setWrap`). */
const wrapping = new Compartment();

/** Wraps long lines when `on` is true. */
export function wrapExtension(on: boolean): Extension {
  return wrapping.of(on ? WRAP : NO_WRAP);
}

/**
 * Turns wrapping on or off in an editor made with `wrapExtension`. The editor keeps its cursor,
 * Undo, and the line at the top of its view. Returns false when it already was.
 */
export function setWrap(view: EditorView, on: boolean): boolean {
  const wanted = on ? WRAP : NO_WRAP;
  if (wrapping.get(view.state) === wanted) return false;
  view.dispatch({ effects: wrapping.reconfigure(wanted) });
  return true;
}
