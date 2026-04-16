// A side by side diff without padding on a page of several diffs, such as a commit's page. Its
// sides have different heights, so they can't each be as tall as their text there; they scroll in
// a box no taller than the page below the file's header instead. The page's scrollbar scrolls
// them, so the page has one scrollbar: while the page scrolls through the file, the box sticks
// below the file's header, in a track as tall as the box plus how far its leading side scrolls,
// and each pixel the page scrolls there scrolls that side a pixel. The other side follows it (see
// `syncByLines`). When something else scrolls the leading side, such as the keyboard, a click on
// a change's mark, or Go to Definition, the page moves to match.

import { type BoxPlace, leadFor, pageFor } from './box-place';

/** A diff's box on the page (see `boxOnPage`). */
export interface PageBox {
  /** The scroll element of the side the page scrolls, when the box can scroll; else null. */
  scroller(): HTMLElement | null;
  /** True while the box sticks below the file's header with the page inside its track. */
  stuck(): boolean;
  /**
   * Moves the page so the box sticks below the file's header, showing what its leading side shows
   * now. Does nothing for a box that can't scroll.
   */
  reveal(): void;
  /**
   * How much lower a point in `scroller` would be on the screen if the file's text were as tall on
   * the page as it is, all of it shown: add it to the point's place on the screen. It's 0 for the
   * leading side once the page and the box have caught up with each other.
   */
  offset(scroller: HTMLElement): number;
  stop(): void;
}

/** A side of the box: its scroll element, and its text, whose height sets how far it scrolls. */
export interface BoxSide {
  scroller: HTMLElement;
  content: HTMLElement;
}

/**
 * Lets the page's scrollbar scroll `box`, which sticks in `track` (see the top of this file). The
 * first of `sides` that can scroll leads. `onScroll(side)` is called after the page scrolled
 * side `side` (an index into `sides`), so the other side can follow at once.
 */
export function boxOnPage(
  track: HTMLElement,
  box: HTMLElement,
  sides: readonly BoxSide[],
  onScroll: (side: number) => void,
): PageBox {
  const page = scrollingParent(track);
  /** The leading side and its scroll position the last time the page and the box matched. */
  let last = { side: -1, top: Number.NaN };

  const rangeOf = (scroller: HTMLElement) =>
    Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const leading = (): number => {
    const index = sides.findIndex(({ scroller }) => rangeOf(scroller) > 1);
    return Math.max(0, index);
  };
  const scrollerOf = (side: number) => (sides[side] as BoxSide).scroller;

  /** Makes the track as tall as the box plus the side's range; false when it doesn't scroll. */
  const fitTrack = (scroller: HTMLElement): boolean => {
    const range = rangeOf(scroller);
    const sticks = range > 1;
    box.classList.toggle('sticks', sticks);
    const height = sticks ? `${box.offsetHeight + range}px` : '';
    if (track.style.height !== height) track.style.height = height;
    return sticks;
  };

  const placeOf = (scroller: HTMLElement): BoxPlace => {
    const header = Number.parseFloat(getComputedStyle(box).top) || 0;
    const start =
      track.getBoundingClientRect().top -
      page.getBoundingClientRect().top +
      page.scrollTop -
      header;
    return { start, range: rangeOf(scroller) };
  };

  /** True when some of the box is on the screen. */
  const inView = (): boolean => {
    const shown = page.getBoundingClientRect();
    const rect = box.getBoundingClientRect();
    return rect.bottom > shown.top && rect.top < shown.bottom;
  };

  const update = () => {
    const side = leading();
    const scroller = scrollerOf(side);
    if (fitTrack(scroller)) {
      const place = placeOf(scroller);
      const moved = side === last.side && Math.abs(scroller.scrollTop - last.top) >= 1;
      // The side scrolled on its own while the user can see it: the page follows. Otherwise the
      // page leads, also when the side scrolled while out of view, such as when CodeMirror keeps
      // its lines in place while their heights change.
      if (moved && inView()) {
        const top = pageFor(scroller.scrollTop, page.scrollTop, place);
        if (Math.abs(top - page.scrollTop) >= 1) page.scrollTop = top;
      } else {
        const top = leadFor(page.scrollTop, place);
        if (Math.abs(top - scroller.scrollTop) >= 1) {
          scroller.scrollTop = top;
          onScroll(side);
        }
      }
    }
    last = { side, top: scroller.scrollTop };
  };

  const resized = new ResizeObserver(update);
  resized.observe(box);
  for (const { content } of sides) resized.observe(content, { box: 'border-box' });
  page.addEventListener('scroll', update, { passive: true });
  for (const { scroller } of sides) scroller.addEventListener('scroll', update, { passive: true });
  update();

  return {
    scroller: () => {
      const scroller = scrollerOf(leading());
      return rangeOf(scroller) > 1 ? scroller : null;
    },
    stuck: () => {
      if (!box.classList.contains('sticks')) return false;
      const { start, range } = placeOf(scrollerOf(leading()));
      return page.scrollTop > start && page.scrollTop < start + range;
    },
    reveal: () => {
      const side = leading();
      const scroller = scrollerOf(side);
      if (!fitTrack(scroller)) return;
      page.scrollTop = placeOf(scroller).start + scroller.scrollTop;
      last = { side, top: scroller.scrollTop };
      onScroll(side);
    },
    offset: (scroller) => {
      if (!box.classList.contains('sticks')) return 0;
      return (
        track.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top +
        scroller.scrollTop
      );
    },
    stop: () => {
      resized.disconnect();
      page.removeEventListener('scroll', update);
      for (const { scroller } of sides) scroller.removeEventListener('scroll', update);
      box.classList.remove('sticks');
      track.style.height = '';
    },
  };
}

/** The nearest element above `element` that scrolls up and down. */
function scrollingParent(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.scrollingElement as HTMLElement;
}
