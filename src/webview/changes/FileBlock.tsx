import {
  forwardRef,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CommitFile,
  DiffViewData,
  DiffViewSettings,
  FileDiffState,
  StagedCount,
  SyntaxTheme,
} from '../../protocol/messages';
import { FileDiff, type FileDiffHandle } from '../diff/FileDiff';
import { layoutPanes, type Side } from '../diff/layout';
import {
  changedLines,
  endingChanges,
  keptLines,
  realLineCount,
  sideBySideFolds,
} from '../diff/lines';
import { summarize } from '../diff/summary';
import { Notice } from '../shared/Notice';
import { FileLabel } from './FileLabel';

export interface FileBlockHandle {
  element: HTMLElement | null;
  /** True once the diff is shown (it's created when it first comes near the screen). */
  isShown(): boolean;
  /** Screen positions (y) of the changes, when the diff is shown (see `FileDiffHandle`). */
  changePositions(): number[];
  /** Shows the diff if it's hidden or not created yet, then a line of it (see `FileDiffHandle`). */
  showLine(side: Side, line: number): void;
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

/** A line's height in the diff's code: 1.5 times the editor's font size (see theme.ts). */
function lineHeight(): number {
  const style = getComputedStyle(document.documentElement);
  const size = Number.parseFloat(style.getPropertyValue('--vscode-editor-font-size'));
  return size > 0 ? size * 1.5 : 18;
}

/** CodeMirror's space above and below the text. */
const TEXT_PADDING = 8;

/**
 * About how tall a diff will be, for the space it takes before it's shown, so the page's
 * scrollbar doesn't jump much when it is: a row for each line of the side with more, less the
 * unchanged lines the settings hide. Lines that wrap make it taller.
 */
function estimatedHeight(
  data: DiffViewData,
  settings: Pick<
    DiffViewSettings,
    'collapseUnchanged' | 'contextLines' | 'showFormatting' | 'ignoreLineEndings'
  >,
): number {
  const layouts = layoutPanes(data);
  const counts = {
    before: realLineCount(data.before.text, layouts.before.doc),
    after: realLineCount(data.after.text, layouts.after.doc),
  };
  // The text's last line counts, also when it's empty after a final line break.
  const rows = { before: layouts.before.doc.lines, after: layouts.after.doc.lines };
  if (settings.collapseUnchanged) {
    const changed = changedLines(layouts, endingChanges(data, settings), settings);
    const folds = sideBySideFolds(
      data.result.alignment,
      keptLines(changed, data.followedLines),
      counts,
      settings.contextLines,
    );
    // A hidden block is one row.
    for (const fold of folds) {
      rows.before -= fold.before.to - fold.before.from;
      rows.after -= fold.after.to - fold.after.from;
    }
  }
  return Math.max(rows.before, rows.after, 1) * lineHeight() + TEXT_PADDING;
}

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
  /** A line to show once the diff is created. */
  const pendingLine = useRef<{ side: Side; line: number } | undefined>(undefined);

  useImperativeHandle(
    ref,
    () => ({
      element: element.current,
      isShown: () => shown,
      changePositions: () => fileDiff.current?.changePositions() ?? [],
      showLine: (side, line) => {
        if (shown && fileDiff.current) {
          fileDiff.current.showLine(side, line);
          return;
        }
        pendingLine.current = { side, line };
        setNear(true);
        setCollapsed(false);
      },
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

  const placeholder = !shown && !collapsed && diff.status === 'ready';
  const { collapseUnchanged, contextLines, showFormatting, ignoreLineEndings } = settings;
  const placeholderHeight = useMemo(
    () =>
      placeholder && diff.status === 'ready'
        ? estimatedHeight(diff.data, {
            collapseUnchanged,
            contextLines,
            showFormatting,
            ignoreLineEndings,
          })
        : 0,
    [placeholder, diff, collapseUnchanged, contextLines, showFormatting, ignoreLineEndings],
  );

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
      {placeholder && <div className="file-placeholder" style={{ height: placeholderHeight }} />}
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
