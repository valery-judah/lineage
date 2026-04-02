import { useEffect, useState } from 'react';
import type { DiffViewData, SyntaxTheme } from '../../protocol/messages';
import type { Side } from './layout';
import { highlight, type TokenRun } from './syntax';

/** Syntax colors of both sides of one diff, as positions in each side's text (with "\n" line breaks). */
export interface SyntaxRuns extends Record<Side, readonly TokenRun[]> {
  /** The diff these colors are for: views must not apply colors from an older diff. */
  data: DiffViewData;
}

/**
 * Colors both sides of the diff. Grammars load on demand and large files are colored in steps,
 * so colors arrive after the diff is shown: first the top of each file, then the rest.
 * `theme` is undefined until the extension sends it.
 */
export function useSyntaxRuns(
  data: DiffViewData,
  theme: SyntaxTheme | null | undefined,
): SyntaxRuns | undefined {
  const [runs, setRuns] = useState<SyntaxRuns>();

  useEffect(() => {
    setRuns(undefined);
    if (theme === undefined) return;
    let cancelled = false;
    for (const side of ['before', 'after'] as const) {
      const code = data[side].text.replace(/\r\n?/g, '\n');
      highlight(code, data.languageId, theme, {
        onRuns: (sideRuns) => {
          if (cancelled) return;
          const copy = sideRuns.slice();
          setRuns((previous) => ({
            data,
            before: previous?.data === data ? previous.before : [],
            after: previous?.data === data ? previous.after : [],
            [side]: copy,
          }));
        },
        isCancelled: () => cancelled,
      }).catch((error: unknown) => console.error('Syntax highlighting failed', error));
    }
    return () => {
      cancelled = true;
    };
  }, [data, theme]);

  return runs;
}
