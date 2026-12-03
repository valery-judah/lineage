import type { CommitFile, StagedCount } from '../../protocol/messages';
import { parentName, versionLabel } from '../../protocol/text';
import { stagedTag } from './staged';

const STATUS_NAMES: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
};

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
 * Status letter, file name, folder (and the old path of a renamed file), what it's compared with
 * and whether a merge resolved it, and line counts.
 */
export function FileLabel({
  file,
  staged,
}: {
  file: CommitFile;
  /** For comparisons with the working tree: how much of its uncommitted change is staged. */
  staged?: StagedCount | null | undefined;
}) {
  const tag = stagedTag(staged);
  const slash = file.path.lastIndexOf('/');
  const name = file.path.slice(slash + 1);
  const directory = slash > 0 ? file.path.slice(0, slash) : '';
  const renamed = file.previousPath && file.previousPath !== file.path;
  return (
    <>
      <span className={`file-status status-${file.status}`} title={STATUS_NAMES[file.status]}>
        {file.status}
      </span>
      <span className="file-name">{name}</span>
      <span className="muted file-dir" title={file.path}>
        {renamed ? `${file.previousPath} → ` : ''}
        {directory}
      </span>
      {file.parentIndex !== undefined && (
        <span
          className="file-tag"
          title={`Compared with the ${parentName(file.parentIndex)}${file.before ? `, ${versionLabel(file.before)}` : ''}`}
        >
          vs {parentName(file.parentIndex)}
        </span>
      )}
      {tag && (
        <span className="file-tag staged" title={tag.title}>
          {tag.text}
        </span>
      )}
      {file.resolved && (
        <span className="file-tag resolved" title={RESOLVED_TITLE}>
          resolved
        </span>
      )}
      <span className="file-counts">
        {file.added === undefined ? (
          <span className="muted">binary</span>
        ) : (
          <>
            <span className="added">+{file.added}</span>{' '}
            <span className="deleted">−{file.deleted ?? 0}</span>
          </>
        )}
      </span>
    </>
  );
}
