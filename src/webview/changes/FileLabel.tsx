import type { CommitFile, StagedCount } from '../../protocol/messages';
import { parentName, versionLabel } from '../../protocol/text';
import { LineCounts, PathLabel, StatusLetter } from '../shared/files';
import { StateMark } from '../shared/states';
import { stagedMark } from './staged';

/**
 * A key that tells the page's files apart, also when one file is listed once per parent, or a
 * stash has a tracked change and an untracked file at the same path.
 */
export function fileKey(file: CommitFile): string {
  return `${file.status}:${file.previousPath ?? ''}:${file.path}:${file.parentIndex ?? ''}`;
}

const RESOLVED_TITLE =
  'The merge differs from every parent in this file: a conflict it resolved, or an edit made during the merge.';

/**
 * Status letter, file name and folder (and where a renamed file came from), what it's compared
 * with and whether a merge resolved it, and line counts.
 */
export function FileLabel({
  file,
  staged,
}: {
  file: CommitFile;
  /** For comparisons with the working tree: how much of its uncommitted change is staged. */
  staged?: StagedCount | null | undefined;
}) {
  const mark = stagedMark(staged);
  return (
    <>
      <StatusLetter status={file.status} />
      <PathLabel path={file.path} previousPath={file.previousPath} />
      {file.parentIndex !== undefined && (
        <span
          className="file-state"
          title={`Compared with the ${parentName(file.parentIndex)}${file.before ? `, ${versionLabel(file.before)}` : ''}`}
        >
          vs {parentName(file.parentIndex)}
        </span>
      )}
      {mark && <StateMark mark={mark.mark} tone="staged" title={mark.title} />}
      {file.resolved && (
        <span className="file-state resolved" title={RESOLVED_TITLE}>
          resolved
        </span>
      )}
      <LineCounts added={file.added} deleted={file.deleted} />
    </>
  );
}
