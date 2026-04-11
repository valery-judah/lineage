import type { SyncedPane, VerticalScroller } from '../../../src/webview/shared/scroll-together';

/**
 * A pane with `text` pixels of text in a box `clientHeight` high. As in a browser, its scroll
 * events come later (`flush`), and setting it where it is sends none.
 */
export class FakePane extends EventTarget implements SyncedPane, VerticalScroller {
  readonly scroller = this;
  private top = 0;
  private pending = false;
  private blank = { above: 0, below: 0 };

  constructor(
    readonly text: number,
    readonly clientHeight: number,
  ) {
    super();
  }

  get scrollHeight(): number {
    return Math.max(this.clientHeight, this.blank.above + this.text + this.blank.below);
  }

  get scrollTop(): number {
    return this.top;
  }

  set scrollTop(value: number) {
    const top = Math.min(this.scrollHeight - this.clientHeight, Math.max(0, value));
    if (top === this.top) return;
    this.top = top;
    this.pending = true;
  }

  /** Where the top of the text is in the box: below 0 when it's scrolled up. */
  get textTop(): number {
    return this.blank.above - this.top;
  }

  textHeight(): number {
    return this.text;
  }

  setBlank(above: number, below: number, scrollTop: number): void {
    this.blank = { above, below };
    this.scrollTop = scrollTop;
  }

  flush(): void {
    if (!this.pending) return;
    this.pending = false;
    this.dispatchEvent(new Event('scroll'));
  }
}

/** Sends the pending scroll events, as frames go by, until there are none. */
export function settle(panes: readonly FakePane[]): void {
  for (let frame = 0; frame < 10; frame++) for (const pane of panes) pane.flush();
}
