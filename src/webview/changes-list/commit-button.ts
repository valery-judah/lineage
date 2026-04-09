// What the commit button of the Changes view does, from what's staged and selected. Its label says
// so, so there's no question to answer when nothing is staged.
import type { ChangesListData, CommitScope, ListedFile } from '../../protocol/messages';
import { listedFileId, plural, shortSha } from '../../protocol/text';

export interface CommitCounts {
  /** Files with staged changes. */
  staged: number;
  /** Files Commit All takes; a partly staged one counts once. */
  all: number;
  /** Files selected in the list. */
  selected: number;
}

export function commitCounts(
  files: readonly ListedFile[],
  selected: ReadonlySet<string>,
  trackedOnly: boolean,
): CommitCounts {
  const count = (takes: (file: ListedFile) => boolean) =>
    new Set(files.filter(takes).map((file) => file.path)).size;
  return {
    staged: count((file) => file.kind === 'staged'),
    all: count((file) => !trackedOnly || file.status !== 'U'),
    selected: count((file) => selected.has(listedFileId(file))),
  };
}

export interface CommitButton {
  /** Undefined when there's nothing to commit. */
  scope: CommitScope | undefined;
  label: string;
  /** What exactly it commits, on hover. */
  title: string;
}

/**
 * The button commits the staged files, as VS Code's does. With nothing staged, it commits the
 * selected files when there are several (one selected file is usually one whose diff was just
 * opened), or else every change. When amending with nothing staged or selected, it changes only
 * the message, so adding files to a commit is always a choice.
 */
export function commitButton(
  { staged, all, selected }: CommitCounts,
  {
    trackedOnly,
    branch,
    lastCommit,
  }: Pick<ChangesListData, 'trackedOnly' | 'branch' | 'lastCommit'>,
  amend: boolean,
): CommitButton {
  const files = (count: number, kind: string) => plural(count, `${kind} file`);
  if (amend && lastCommit) {
    const commit = `the commit ${shortSha(lastCommit.sha)}`;
    if (staged > 0) {
      const title = `Put ${files(staged, 'staged')} in ${commit}`;
      return { scope: 'staged', label: 'Amend Commit', title };
    }
    if (selected > 1) {
      const title = `Put only the ${files(selected, 'selected')} in ${commit}`;
      return { scope: 'selected', label: `Amend with ${selected} Selected Files`, title };
    }
    return {
      scope: 'message',
      label: 'Amend Message',
      title: `Change only the message of ${commit}; nothing is staged`,
    };
  }
  const where = branch ? ` on ${branch}` : '';
  if (staged > 0) {
    return { scope: 'staged', label: 'Commit', title: `Commit ${files(staged, 'staged')}${where}` };
  }
  if (selected > 1) {
    return {
      scope: 'selected',
      label: `Commit ${selected} Selected Files`,
      title: `Commit only the ${files(selected, 'selected')}${where}`,
    };
  }
  if (all > 0) {
    const kind = trackedOnly ? 'changed, tracked' : 'changed';
    return {
      scope: 'all',
      label: trackedOnly ? 'Commit All Tracked' : 'Commit All',
      title: `Commit ${all === 1 ? '' : 'all '}${files(all, kind)}${where}; nothing is staged`,
    };
  }
  return { scope: undefined, label: 'Commit', title: 'No staged or unstaged changes' };
}
