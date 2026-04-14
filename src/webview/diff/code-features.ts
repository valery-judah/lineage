// VS Code's language features in the diff's code panes, answered by the extension: the hover,
// highlights of the symbol at the cursor, Ctrl+click (Cmd+click on macOS) to go to the definition,
// the right-click menu's commands, and the keybindings, such as F12.
import { type Extension, StateEffect, StateField, type Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  hoverTooltip,
  showTooltip,
  type Tooltip,
  tooltips,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type {
  CodeAnswer,
  CodeCommand,
  CodePlace,
  CodeQuery,
  DiffSideName,
  TextPosition,
  TextSpan,
} from '../../protocol/messages';
import { onMessage, postMessage } from '../shared/vscode-api';
import { hoverDom } from './code-hover';

/** How one diff's views find the places of their code, and show places. */
export interface CodeTarget {
  /** On a page of several diffs: the file's index. */
  file?: number;
  /** The place at a position of a view; undefined where the view shows no code of a side. */
  placeAt(view: EditorView, pos: number): CodePlace | undefined;
  /** The position of a side's place in a view; undefined when the view doesn't show its line. */
  posOf(view: EditorView, side: DiffSideName, position: TextPosition): number | undefined;
  /** Scrolls to a range of a side, selects it, and puts the focus there. */
  show(side: DiffSideName, range: TextSpan): void;
}

// ---- Asking the extension ----

let nextId = 1;
const pending = new Map<number, (answer: CodeAnswer) => void>();
let listening = false;

function ask(
  message: { type: 'codeQuery'; query: CodeQuery } | { type: 'codeCommand'; command: CodeCommand },
  place: CodePlace,
): Promise<CodeAnswer> {
  if (!listening) {
    listening = true;
    onMessage((reply) => {
      if (reply.type !== 'codeAnswer') return;
      pending.get(reply.id)?.(reply.answer);
      pending.delete(reply.id);
    });
  }
  const id = nextId++;
  postMessage({ ...message, id, place });
  return new Promise((resolve) => pending.set(id, resolve));
}

const askQuery = (query: CodeQuery, place: CodePlace) => ask({ type: 'codeQuery', query }, place);

// ---- Which view the commands run in ----

const targets = new WeakMap<EditorView, CodeTarget>();
/** The view the user last clicked or typed in: its cursor is where keybindings run. */
let focusedView: EditorView | undefined;
/** The view whose right-click menu was opened last. */
let menuView: EditorView | undefined;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
/** Ctrl, or Cmd on macOS: held for links to definitions, as in VS Code. */
const hasLinkKey = (event: MouseEvent | KeyboardEvent) => (isMac ? event.metaKey : event.ctrlKey);
const isLinkKey = (event: KeyboardEvent) => event.key === (isMac ? 'Meta' : 'Control');

/**
 * Runs a command (the extension asked: a keybinding or the right-click menu). From the menu,
 * `place` is where the menu opened; from a key, the command runs at the cursor of the code the
 * user last clicked.
 */
export function runCodeCommand(command: CodeCommand, place?: CodePlace): void {
  const view = place ? menuView : focusedView;
  const target = view && targets.get(view);
  if (!view?.dom.isConnected || !target) return;
  const at = place ?? target.placeAt(view, view.state.selection.main.head);
  if (at) void runAt(view, target, command, at, false);
}

async function runAt(
  view: EditorView,
  target: CodeTarget,
  command: CodeCommand,
  place: CodePlace,
  quiet: boolean,
): Promise<void> {
  const answer = await ask({ type: 'codeCommand', command }, place);
  if (!view.dom.isConnected) return;
  if (answer.show) target.show(answer.show.side, answer.show.range);
  else if (answer.note && !quiet) {
    const pos = target.posOf(view, place.side, place);
    if (pos !== undefined) showNote(view, pos, answer.note);
  }
}

// ---- Positions ----

/** The position of a line and character in a document, kept inside the line. */
export function docPosition(doc: Text, position: TextPosition): number | undefined {
  if (position.line < 0 || position.line >= doc.lines) return undefined;
  const line = doc.line(position.line + 1);
  return line.from + Math.max(0, Math.min(position.character, line.length));
}

function spanRange(
  target: CodeTarget,
  view: EditorView,
  side: DiffSideName,
  span: TextSpan,
): { from: number; to: number } | undefined {
  const from = target.posOf(view, side, span.start);
  const to = target.posOf(view, side, span.end);
  return from !== undefined && to !== undefined && to >= from ? { from, to } : undefined;
}

/** True when there's no code at or right before the position, such as between words. */
function onBlank(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const at = pos - line.from;
  const blank = (char: string | undefined) => char === undefined || /\s/.test(char);
  return blank(line.text[at]) && blank(line.text[at - 1]);
}

// ---- Hover ----

function hover(target: CodeTarget): Extension {
  return hoverTooltip(
    async (view, pos) => {
      if (onBlank(view, pos)) return null;
      const place = target.placeAt(view, pos);
      if (!place) return null;
      const answer = await askQuery('hover', place);
      const shown = answer.hover;
      if (!shown || !view.dom.isConnected) return null;
      const range = shown.range && spanRange(target, view, place.side, shown.range);
      const covers = range && range.from <= pos && pos <= range.to;
      return {
        pos: covers ? range.from : pos,
        end: covers ? range.to : pos,
        above: true,
        create: () => ({ dom: hoverDom(shown.parts) }),
      };
    },
    { hoverTime: 300, hideOnChange: true },
  );
}

// ---- Highlights of the symbol at the cursor ----

const setHighlights = StateEffect.define<DecorationSet>();

const highlightMarks = {
  text: Decoration.mark({ class: 'cm-code-highlight' }),
  read: Decoration.mark({ class: 'cm-code-highlight' }),
  write: Decoration.mark({ class: 'cm-code-highlight cm-code-highlight-write' }),
};

const highlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = transaction.docChanged ? Decoration.none : value;
    for (const effect of transaction.effects) if (effect.is(setHighlights)) next = effect.value;
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Wait this long after the cursor stops before asking for the highlights. */
const HIGHLIGHT_DELAY_MS = 250;

function highlights(target: CodeTarget): Extension {
  return [
    highlightField,
    ViewPlugin.fromClass(
      class {
        private timer: ReturnType<typeof setTimeout> | undefined;
        private asked = 0;

        constructor(private readonly view: EditorView) {}

        update(update: ViewUpdate) {
          if (update.selectionSet || update.docChanged) this.schedule();
        }

        private schedule() {
          clearTimeout(this.timer);
          const asked = ++this.asked;
          this.timer = setTimeout(async () => {
            const { view } = this;
            const selection = view.state.selection.main;
            const place = selection.empty ? target.placeAt(view, selection.head) : undefined;
            const found =
              place && !onBlank(view, selection.head)
                ? ((await askQuery('highlights', place)).highlights ?? [])
                : [];
            if (asked !== this.asked || !view.dom.isConnected) return;
            const ranges = found.flatMap((item) => {
              const range = place && spanRange(target, view, place.side, item);
              return range && range.to > range.from
                ? [highlightMarks[item.kind].range(range.from, range.to)]
                : [];
            });
            view.dispatch({ effects: setHighlights.of(Decoration.set(ranges, true)) });
          }, HIGHLIGHT_DELAY_MS);
        }

        destroy() {
          clearTimeout(this.timer);
        }
      },
    ),
  ];
}

// ---- Links to definitions, while Ctrl or Cmd is down ----

const setLink = StateEffect.define<{ from: number; to: number } | null>();
const linkMark = Decoration.mark({ class: 'cm-code-link' });

const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = transaction.docChanged ? Decoration.none : value;
    for (const effect of transaction.effects) {
      if (effect.is(setLink)) {
        next = effect.value
          ? Decoration.set([linkMark.range(effect.value.from, effect.value.to)])
          : Decoration.none;
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** Wait this long after the mouse stops before asking whether it's over a link. */
const LINK_DELAY_MS = 60;

function links(target: CodeTarget): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      /** Where the mouse is over this view, in the page. */
      mouse: { x: number; y: number } | undefined;
      shown: { from: number; to: number } | null = null;
      private timer: ReturnType<typeof setTimeout> | undefined;
      private asked = 0;
      private readonly onKey = (event: KeyboardEvent) => {
        if (!isLinkKey(event)) return;
        if (event.type === 'keydown' && this.mouse) this.schedule();
        else if (event.type === 'keyup') this.clear();
      };

      constructor(private readonly view: EditorView) {
        window.addEventListener('keydown', this.onKey);
        window.addEventListener('keyup', this.onKey);
        window.addEventListener('blur', this.clear);
      }

      move(event: MouseEvent) {
        this.mouse = { x: event.clientX, y: event.clientY };
        if (hasLinkKey(event)) this.schedule();
        else this.clear();
      }

      leave() {
        this.mouse = undefined;
        this.clear();
      }

      schedule() {
        clearTimeout(this.timer);
        const asked = ++this.asked;
        this.timer = setTimeout(async () => {
          const { view, mouse } = this;
          const pos = mouse ? view.posAtCoords(mouse) : null;
          if (pos === null) return this.clear();
          if (this.shown && this.shown.from <= pos && pos < this.shown.to) return;
          const place = onBlank(view, pos) ? undefined : target.placeAt(view, pos);
          const link = place ? (await askQuery('link', place)).link : undefined;
          if (asked !== this.asked || !view.dom.isConnected || !this.mouse) return;
          const range = place && link && spanRange(target, view, place.side, link);
          this.show(range && range.to > range.from ? range : null);
        }, LINK_DELAY_MS);
      }

      readonly clear = () => {
        clearTimeout(this.timer);
        this.asked++;
        this.show(null);
      };

      private show(range: { from: number; to: number } | null) {
        if (
          this.shown === range ||
          (this.shown && range && this.shown.from === range.from && this.shown.to === range.to)
        )
          return;
        this.shown = range;
        this.view.dispatch({ effects: setLink.of(range) });
      }

      destroy() {
        clearTimeout(this.timer);
        window.removeEventListener('keydown', this.onKey);
        window.removeEventListener('keyup', this.onKey);
        window.removeEventListener('blur', this.clear);
      }
    },
    {
      eventHandlers: {
        mousemove(event) {
          this.move(event);
        },
        mouseleave() {
          this.leave();
        },
      },
    },
  );
  return [linkField, plugin];
}

// ---- Notes, such as "No definition found" ----

const setNote = StateEffect.define<Tooltip | null>();

const noteField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, transaction) {
    let next = transaction.docChanged || transaction.selection ? null : value;
    for (const effect of transaction.effects) if (effect.is(setNote)) next = effect.value;
    return next;
  },
  provide: (field) => showTooltip.from(field),
});

/** How long a note stays. */
const NOTE_MS = 4000;

function showNote(view: EditorView, pos: number, text: string): void {
  const note: Tooltip = {
    pos,
    above: true,
    create: () => {
      const dom = document.createElement('div');
      dom.className = 'code-note';
      dom.textContent = text;
      return { dom };
    },
  };
  view.dispatch({ effects: setNote.of(note) });
  setTimeout(() => {
    if (view.dom.isConnected && view.state.field(noteField, false) === note) {
      view.dispatch({ effects: setNote.of(null) });
    }
  }, NOTE_MS);
}

// ---- Clicks, the right-click menu, and focus ----

function events(target: CodeTarget): Extension {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      focusedView = view;
      if (event.button !== 0 || !hasLinkKey(event)) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const place = pos === null || onBlank(view, pos) ? undefined : target.placeAt(view, pos);
      if (pos === null || !place) return false;
      // Ctrl+click (Cmd+click) goes to the definition instead of adding a cursor.
      event.preventDefault();
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
      void runAt(view, target, 'definition', place, true);
      return true;
    },
    focus(_event, view) {
      focusedView = view;
      return false;
    },
    contextmenu(event, view) {
      menuView = view;
      focusedView = view;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      const place = pos === null ? undefined : target.placeAt(view, pos);
      if (pos !== null) {
        // As in VS Code, a right-click outside the selection moves the cursor there.
        const selection = view.state.selection.main;
        if (pos < selection.from || pos > selection.to)
          view.dispatch({ selection: { anchor: pos } });
      }
      // VS Code's menu reads what it's on from data-vscode-context; it keeps Cut, Copy, and Paste.
      if (place) {
        view.contentDOM.dataset.vscodeContext = JSON.stringify({
          webviewSection: 'code',
          ...place,
        });
      } else {
        delete view.contentDOM.dataset.vscodeContext;
      }
      return false;
    },
  });
}

/** The language features for one view of a diff. */
export function codeFeatures(target: CodeTarget): Extension {
  return [
    ViewPlugin.define((view) => {
      targets.set(view, target);
      return {};
    }),
    // In the page's body, so the tooltips can reach past the pane, over the other side.
    tooltips({ parent: document.body }),
    hover(target),
    highlights(target),
    links(target),
    noteField,
    events(target),
  ];
}

/** Selects a range of a view, scrolls it into view, and puts the focus there. */
export function selectRange(view: EditorView, from: number, to: number): void {
  view.dispatch({
    selection: { anchor: from, head: to },
    effects: EditorView.scrollIntoView(from, { y: 'center' }),
  });
  view.focus();
  focusedView = view;
}
