import {
  forwardRef,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type {
  CommitFile,
  DiffViewSettings,
  FileDiffState,
  StagedCount,
  SyntaxTheme,
} from '../../protocol/messages';
import { FileDiff, type FileDiffHandle } from '../diff/FileDiff';
import type { Side } from '../diff/layout';
import { summarize } from '../diff/summary';
import { Notice } from '../shared/Notice';
import { FileLabel } from './FileLabel';

export interface FileBlockHandle {
  element: HTMLElement | null;
  /** True once the diff is shown (it's created when it first comes near the screen). */
  isShown(): boolean;
  /** Screen positions (y) of the changes, when the diff is shown. */
  changePositions(): number[];
  /** Shows the diff if it's hidden or not created yet, then a line of it (see `FileDiffHandle`). */
  showLine(side: Side, line: number, then?: () => void): void;
  /** The element the diff scrolls in, when it has one (see `FileDiffHandle.scroller`). */
  scroller(): HTMLElement | null;
  /** Scrolls the diff's scroller so change `index` is in its middle, as far as it can go. */
  centerChange(index: number): void;
}

interface Props {
  file: CommitFile;
  /** The file's index in the page's list. */
  index: number;
  diff: FileDiffState;
  settings: DiffViewSettings;
  theme: SyntaxTheme | null | undefined;
  /** The page's scrolling element. */
  scrollRoot: RefObject<HTMLElement | null>;
  onOpen: () => void;
  /** For comparisons with the working tree: how much of the file's uncommitted change is staged. */
  staged?: StagedCount | null | undefined;
}

/** Lines are about this high before the diff is shown; only used to size the empty space. */
const ESTIMATED_LINE_HEIGHT = 18;

/** One file on the changes page: a header, then its diff. */
export const FileBlock = forwardRef<FileBlockHandle, Props>(function FileBlock(
  { file, index, diff, settings, theme, scrollRoot, onOpen, staged },
  ref,
) {
  const element = useRef<HTMLElement>(null);
  const fileDiff = useRef<FileDiffHandle>(null);
  const [near, setNear] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const shown = near && !collapsed && diff.status === 'ready';
  /** A line to show once the diff is created, and what to do after. */
  const pendingLine = useRef<{ side: Side; line: number; then?: () => void } | undefined>(
    undefined,
  );

  useImperativeHandle(
    ref,
    () => ({
      element: element.current,
      isShown: () => shown,
      changePositions: () => fileDiff.current?.changePositions() ?? [],
      showLine: (side, line, then) => {
        if (shown && fileDiff.current) {
          fileDiff.current.showLine(side, line);
          then?.();
          return;
        }
        pendingLine.current = { side, line, then };
        setNear(true);
        setCollapsed(false);
      },
      scroller: () => fileDiff.current?.scroller() ?? null,
      centerChange: (index) => fileDiff.current?.centerChange(index),
    }),
    [shown],
  );

  // The diff's editors are created by now; they measure their lines on the next frame.
  useEffect(() => {
    const pending = pendingLine.current;
    if (!shown || !pending) return;
    pendingLine.current = undefined;
    const frame = requestAnimationFrame(() => {
      fileDiff.current?.showLine(pending.side, pending.line);
      pending.then?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [shown]);

  // Create the diff when the block comes within a screen or so of the visible area. Diffs stay
  // once created, so scrolling back doesn't redraw them.
  useEffect(() => {
    const target = element.current;
    if (!target || near) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { root: scrollRoot.current, rootMargin: '1000px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [near, scrollRoot]);

  return (
    <section className="file-block" ref={element}>
      <header className="file-header">
        <button
          type="button"
          className="chevron"
          aria-expanded={!collapsed}
          title={collapsed ? 'Show this file’s diff' : 'Hide this file’s diff'}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <FileLabel file={file} staged={staged} />
        {diff.status === 'ready' && (
          <span className="muted file-summary">{summarize(diff.data, settings)}</span>
        )}
        <span className="grow" />
        <button
          type="button"
          className="header-button"
          onClick={onOpen}
          title="Open this file’s change in the diff viewer"
        >
          Open
        </button>
      </header>
      {!collapsed && <FileBody diff={diff} />}
      {shown && diff.status === 'ready' && (
        <FileDiff
          ref={fileDiff}
          data={diff.data}
          settings={settings}
          theme={theme}
          fill={false}
          code={{ file: index }}
        />
      )}
      {!shown && !collapsed && diff.status === 'ready' && (
        <div
          className="file-placeholder"
          style={{
            height:
              Math.min(40, diff.data.after.text.split('\n').length + 2) * ESTIMATED_LINE_HEIGHT,
          }}
        />
      )}
    </section>
  );
});

function FileBody({ diff }: { diff: FileDiffState }) {
  if (diff.status === 'loading') return <p className="file-note muted">Comparing…</p>;
  if (diff.status === 'binary') return <p className="file-note muted">Binary file not shown.</p>;
  if (diff.status === 'error') {
    return (
      <div className="file-note">
        <Notice kind="error">{diff.message}</Notice>
      </div>
    );
  }
  return null;
}
