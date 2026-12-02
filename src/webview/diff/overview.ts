// Marks on a pane's scrollbar where its changes are, as PyCharm shows them. Clicking a mark
// scrolls to that change. The old side of a side by side diff has no vertical scrollbar, so its
// marks are at its left edge, where PyCharm puts that side's scrollbar.
import type { Extension } from '@codemirror/state';
import {
  type BlockInfo,
  BlockType,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { KindSpan } from './lines';

/** The marks' width when the scrollbar takes no room (scrollbars that only show while scrolling). */
const OVERLAY_WIDTH = 8;

/** A line's text, without the spacers and other blocks drawn above or below it. */
function textBlock(block: BlockInfo): BlockInfo {
  if (!Array.isArray(block.type)) return block;
  return block.type.find((part) => part.type === BlockType.Text) ?? block;
}

class Overview {
  readonly dom = document.createElement('div');
  readonly marks: HTMLElement[];

  constructor(
    readonly view: EditorView,
    readonly spans: readonly KindSpan[],
    readonly edge: 'left' | 'right',
  ) {
    this.dom.className = `cm-diff-overview ${edge}`;
    this.dom.setAttribute('aria-hidden', 'true');
    this.marks = spans.map((span) => {
      const mark = document.createElement('div');
      mark.className = `cm-diff-overview-mark ${span.kind}`;
      mark.addEventListener('mousedown', (event) => {
        event.preventDefault();
        const line = view.state.doc.line(Math.min(span.from, view.state.doc.lines));
        view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
      });
      this.dom.append(mark);
      return mark;
    });
    view.dom.append(this.dom);
    this.measure();
  }

  update(update: ViewUpdate): void {
    if (update.heightChanged || update.geometryChanged || update.docChanged) this.measure();
  }

  measure(): void {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const scroller = view.scrollDOM;
        const total = scroller.scrollHeight;
        const track = scroller.clientHeight;
        if (total <= track + 1) return undefined;
        // Line positions are measured from the top of the text, which sits below the padding.
        const offset = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
        const { doc } = view.state;
        const at = (line: number) => textBlock(view.lineBlockAt(doc.line(line).from));
        return {
          track,
          total,
          width: scroller.offsetWidth - scroller.clientWidth || OVERLAY_WIDTH,
          spans: this.spans.map((span) => ({
            top: at(Math.min(span.from, doc.lines)).top + offset,
            bottom: at(Math.min(span.to, doc.lines)).bottom + offset,
          })),
        };
      },
      write: (result) => {
        this.dom.hidden = !result;
        if (!result) return;
        // On the left, the marks fill the gutter made for them (see the stylesheet).
        if (this.edge === 'right') this.dom.style.width = `${result.width}px`;
        this.dom.style.height = `${result.track}px`;
        const scale = result.track / result.total;
        for (const [index, { top, bottom }] of result.spans.entries()) {
          const mark = this.marks[index];
          if (!mark) continue;
          mark.style.top = `${top * scale}px`;
          mark.style.height = `${Math.max(2, (bottom - top) * scale)}px`;
        }
      },
    });
  }

  destroy(): void {
    this.dom.remove();
  }
}

/**
 * Marks for each run of changed lines (from `kindSpans`), on the scrollbar at the right edge, or
 * at the left edge for a pane whose scrollbar is hidden.
 */
export function changeOverview(
  spans: readonly KindSpan[],
  edge: 'left' | 'right' = 'right',
): Extension {
  if (spans.length === 0) return [];
  return ViewPlugin.define((view) => new Overview(view, spans, edge));
}
