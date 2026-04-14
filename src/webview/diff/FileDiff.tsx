import { forwardRef, useEffect } from 'react';
import type {
  DiffViewData,
  DiffViewSettings,
  SyntaxTheme,
  TextEdit,
} from '../../protocol/messages';
import { setHoverTheme } from './code-hover';
import { InlineDiff } from './InlineDiff';
import type { Side } from './layout';
import { SideBySideDiff } from './SideBySideDiff';
import type { StagingControls } from './staging-ui';
import { type SyntaxRuns, useSyntaxRuns } from './use-syntax';

export interface FileDiffHandle {
  /**
   * Scrolls the diff's own scroller to the next (1), previous (-1), first, or last change.
   * Returns false when there's no change in that direction. For diffs that fill their container.
   */
  goToChange(direction: 1 | -1 | 'first' | 'last'): boolean;
  /** Screen positions (y) of the changes, top to bottom. */
  changePositions(): number[];
  /**
   * The line (0-based) of each side where the user is: at the cursor, when the user clicked in
   * the diff and the cursor is on screen, else in the middle of the view. Undefined before the
   * diff is shown. For diffs that fill their container.
   */
  currentLines(): Record<Side, number> | undefined;
  /**
   * Scrolls line `line` (0-based) of one side to the middle and highlights it for a moment.
   * Hidden unchanged code around the line is shown first.
   */
  showLine(side: Side, line: number): void;
  /**
   * On a page of several diffs: the element the diff scrolls in, when its new side is taller than
   * the diff's box (a side by side diff without padding). Null when the page scrolls the diff.
   */
  scroller(): HTMLElement | null;
  /**
   * For a diff with a scroller: scrolls it so the top of change `index` (of `changePositions`)
   * is in its middle, as far as it can go.
   */
  centerChange(index: number): void;
}

/** Props of the side-by-side and inline views. */
export interface DiffViewProps {
  data: DiffViewData;
  settings: DiffViewSettings;
  runs: SyntaxRuns | undefined;
  /**
   * True: fills its container and scrolls inside it. False: for a page that shows several diffs
   * and scrolls as a whole. The diff is then as tall as its content, except a side by side diff
   * without padding, which scrolls in a box no taller than the page.
   */
  fill: boolean;
  /** Set for diffs that can stage, unstage, or discard. */
  staging?: StagingControls | undefined;
  /**
   * Gets the user's edits of the new side, when `data.editable` is set. Only the side by side
   * view can edit.
   */
  onEdit?: ((changes: TextEdit[]) => void) | undefined;
  /** Set for VS Code's language features in the code: hover, Go to Definition, and others. */
  code?: CodeOptions | undefined;
}

/** Turns on the language features of a diff's code. */
export interface CodeOptions {
  /** On a page of several diffs: the file's index, which the extension finds the file by. */
  file?: number;
}

interface Props {
  data: DiffViewData;
  settings: DiffViewSettings;
  /** undefined until the extension sends it; null when it couldn't read the user's theme. */
  theme: SyntaxTheme | null | undefined;
  fill: boolean;
  staging?: StagingControls | undefined;
  onEdit?: ((changes: TextEdit[]) => void) | undefined;
  code?: CodeOptions | undefined;
}

/** One file's diff, side by side or inline, as the settings say. */
export const FileDiff = forwardRef<FileDiffHandle, Props>(function FileDiff(
  { data, settings, theme, fill, staging, onEdit, code },
  ref,
) {
  const runs = useSyntaxRuns(data, theme);
  // Code blocks in hovers are colored as the diff is.
  useEffect(() => setHoverTheme(theme), [theme]);
  const View = settings.layout === 'inline' ? InlineDiff : SideBySideDiff;
  return (
    <View
      ref={ref}
      data={data}
      settings={settings}
      runs={runs}
      fill={fill}
      staging={staging}
      onEdit={onEdit}
      code={code}
    />
  );
});
