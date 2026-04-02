// The File History Chart's commits, read from Git. No VS Code imports, so the viewer preview and
// the tests can use it.
import type { HistoryChartCommit } from '../../protocol/messages';
import { absoluteDate, type DateSource, shownTime } from '../blame/format';
import { type FileRevision, fileHistory, fileLineCounts, type LineCounts } from '../git/log';
import type { GitRunner } from '../git/runner';

/** How the chart's dates are picked and written: the lineage.dates settings. */
export interface ChartDateOptions {
  locale: string;
  source: DateSource;
  /** A lineage.dates.format pattern; empty for the locale's medium date and short time. */
  format: string;
}

/** One commit of the chart. */
export function chartCommit(
  revision: FileRevision,
  counts: LineCounts | undefined,
  options: ChartDateOptions,
): HistoryChartCommit {
  const time = shownTime(revision, options.source);
  const renamed = revision.status === 'R' && revision.previousPath !== revision.path;
  return {
    sha: revision.sha,
    author: revision.author,
    authorEmail: revision.authorEmail,
    time,
    date: absoluteDate(time, options.locale, options.format),
    summary: revision.summary,
    added: counts?.added ?? 0,
    deleted: counts?.deleted ?? 0,
    ...(counts?.binary && { binary: true }),
    status: revision.status,
    ...(renamed && revision.previousPath && { renamedFrom: revision.previousPath }),
  };
}

/** The file's history, newest first, and the chart's commits for it. */
export async function readChartCommits(
  git: GitRunner,
  root: string,
  path: string,
  options: ChartDateOptions,
): Promise<{ history: FileRevision[]; commits: HistoryChartCommit[] }> {
  const [history, counts] = await Promise.all([
    fileHistory(git, root, path),
    fileLineCounts(git, root, path),
  ]);
  const commits = history.map((revision) =>
    chartCommit(revision, counts.get(revision.sha), options),
  );
  return { history, commits };
}
