// The strip between the two sides of a side by side diff, with a shape for each changed block
// that joins its lines on the left to its lines on the right, as in PyCharm. Also scrolls the
// two sides together when they aren't padded to line up: the sides then have different heights,
// so a position on one side is found on the other through the lines that match (`mapLine`).
import type { EditorView } from '@codemirror/view';
import { otherSide, type Side } from './layout';
import { type DiffBlock, mapLine } from './lines';

/** Height in the document of a position in lines (2.5 is the middle of the third line). */
export function heightAtLine(view: EditorView, line: number): number {
  const { doc } = view.state;
  if (line >= doc.lines) return view.lineBlockAt(doc.length).bottom;
  const block = view.lineBlockAt(doc.line(Math.max(0, Math.floor(line)) + 1).from);
  // A hidden block of unchanged code is one block for several lines.
  const first = doc.lineAt(block.from).number - 1;
  const end = doc.lineAt(block.to).number;
  return block.top + ((Math.max(line, first) - first) / (end - first)) * block.height;
}

/** The position in lines at a height in the document. */
export function lineAtHeight(view: EditorView, height: number): number {
  const { doc } = view.state;
  const block = view.lineBlockAtHeight(height);
  const first = doc.lineAt(block.from).number - 1;
  const end = doc.lineAt(block.to).number;
  const share = block.height > 0 ? (height - block.top) / block.height : 0;
  return first + Math.min(1, Math.max(0, share)) * (end - first);
}

/**
 * Keeps the two sides at matching places while either scrolls. The place compared is at the
 * same share of each viewport as the scroll position is of the scroll range: the top at the top,
 * the bottom at the bottom, and the middle in between, so both sides reach their ends together.
 * Returns a function that stops it.
 */
export function syncByLines(
  views: Record<Side, EditorView>,
  points: readonly [number, number][],
): () => void {
  /** Where this code scrolled each side last, so the scroll event that follows is ignored. */
  const setTo: Record<Side, number> = { before: Number.NaN, after: Number.NaN };
  const follow = (from: Side) => () => {
    const source = views[from];
    const scroller = source.scrollDOM;
    if (Math.abs(scroller.scrollTop - setTo[from]) < 1) {
      setTo[from] = Number.NaN;
      return;
    }
    const to = otherSide(from);
    const target = views[to];
    const range = scroller.scrollHeight - scroller.clientHeight;
    const share = range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0;
    const place = scroller.scrollTop + scroller.clientHeight * share - source.documentPadding.top;
    const line = mapLine(points, from, lineAtHeight(source, place));
    const top =
      heightAtLine(target, line) +
      target.documentPadding.top -
      target.scrollDOM.clientHeight * share;
    const before = target.scrollDOM.scrollTop;
    if (Math.abs(before - top) < 1) return;
    target.scrollDOM.scrollTop = top;
    if (target.scrollDOM.scrollTop !== before) setTo[to] = target.scrollDOM.scrollTop;
  };
  const onBefore = follow('before');
  const onAfter = follow('after');
  views.before.scrollDOM.addEventListener('scroll', onBefore);
  views.after.scrollDOM.addEventListener('scroll', onAfter);
  return () => {
    views.before.scrollDOM.removeEventListener('scroll', onBefore);
    views.after.scrollDOM.removeEventListener('scroll', onAfter);
  };
}

const SVG = 'http://www.w3.org/2000/svg';

/**
 * Draws the shapes in `strip`, again whenever `schedule` is called (on scrolling, and when the
 * editors' heights change). Only the shapes in view are drawn.
 */
export class ConnectorStrip {
  readonly svg = document.createElementNS(SVG, 'svg');
  private frame = 0;
  private readonly observer = new ResizeObserver(() => this.schedule());

  constructor(
    readonly strip: HTMLElement,
    readonly views: Record<Side, EditorView>,
    readonly blocks: readonly DiffBlock[],
    /** True when blank lines pad the sides, so each block is a straight band. */
    readonly aligned: boolean,
  ) {
    this.svg.setAttribute('class', 'diff-connectors');
    this.svg.setAttribute('aria-hidden', 'true');
    strip.replaceChildren(this.svg);
    this.observer.observe(strip);
    this.schedule();
  }

  schedule(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const box = this.strip.getBoundingClientRect();
    const width = box.width;
    const y = (side: Side, line: number) =>
      this.views[side].documentTop + heightAtLine(this.views[side], line) - box.top;
    const shapes: Element[] = [];
    for (const block of this.blocks) {
      let lt = y('before', block.before.start);
      let lb = y('before', block.before.end);
      let rt = y('after', block.after.start);
      let rb = y('after', block.after.end);
      if (this.aligned) {
        // Both sides of a block start on the same row, and the shorter one ends in blank lines:
        // the band covers both.
        lt = rt = Math.min(lt, rt);
        lb = rb = Math.max(lb, rb);
      }
      if (Math.max(lb, rb) < 0 || Math.min(lt, rt) > box.height) continue;
      const c = width / 2;
      const top = `M0 ${lt} C${c} ${lt} ${c} ${rt} ${width} ${rt}`;
      const bottom = `M${width} ${rb} C${c} ${rb} ${c} ${lb} 0 ${lb}`;
      const fill = document.createElementNS(SVG, 'path');
      fill.setAttribute('d', `${top} L${width} ${rb} C${c} ${rb} ${c} ${lb} 0 ${lb} Z`);
      fill.setAttribute('class', `diff-connector ${block.kind}`);
      shapes.push(fill);
      // A block at the same height on both sides is a plain band, like the lines next to it.
      if (Math.abs(lt - rt) < 0.5 && Math.abs(lb - rb) < 0.5) continue;
      const edges = document.createElementNS(SVG, 'path');
      edges.setAttribute('d', `${top} ${bottom}`);
      edges.setAttribute('class', `diff-connector-edge ${block.kind}`);
      shapes.push(edges);
    }
    this.svg.replaceChildren(...shapes);
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.observer.disconnect();
    this.svg.remove();
  }
}
