// The steps of showing a page, for the Lineage output channel at the Debug log level: its size when
// it starts, its first drawn frame, each resize, and when it's hidden or shown. They tell why a
// view stays blank: a page that never draws a frame isn't being shown by VS Code, and one that
// draws at a size of 0 has no room.
import { postMessage } from './vscode-api';

/** How long the size must stay the same after a resize before it's written down. */
const RESIZE_PAUSE = 300;

/** Writes a step of showing the page to the output channel, at the Debug log level. */
export function pageLog(text: string): void {
  postMessage({ type: 'pageLog', text });
}

/** Writes down when the page starts, draws its first frame, changes size, or is hidden or shown. */
export function logPageSteps(): void {
  const start = performance.now();
  pageLog(`started: ${pageState()}`);
  requestAnimationFrame(() => {
    pageLog(
      `drew its first frame, ${Math.round(performance.now() - start)} ms later: ${pageState()}`,
    );
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => pageLog(`resized: ${pageState()}`), RESIZE_PAUSE);
  });
  document.addEventListener('visibilitychange', () => pageLog(`is ${pageState()}`));
}

/** Such as "300×120 px at 1.25x, visible". */
export function pageState(): string {
  return `${window.innerWidth}×${window.innerHeight} px at ${window.devicePixelRatio}x, ${document.visibilityState}`;
}
