// Text helpers that the extension host and the webviews share, so both write hashes, counts,
// paths, and versions the same way.
import type {
  AppliedChanges,
  ChangesViewData,
  MergeSideInfo,
  OperationInfo,
  Version,
} from './messages';

/** How many characters of a commit hash Lineage shows. */
export const SHORT_SHA_LENGTH = 7;

/** A commit hash cut to the length Lineage shows: "142711e". */
export function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

/** A full commit hash: 40 hex digits, or 64 in a repository that uses SHA-256. */
export function isFullSha(ref: string): boolean {
  return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(ref);
}

/** A version as Lineage shows it: a full commit hash cut to 7 characters, a name as it is. */
export function refLabel(ref: string): string {
  return isFullSha(ref) ? shortSha(ref) : ref;
}

/** "1 file", "2 files". `many` is for words that take more than an "s": "2 branches". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Joins the facts that aren't empty with " · ": "↑2 ↓1 · origin/main". */
export function joinFacts(...facts: readonly (string | false | null | undefined)[]): string {
  return facts.filter((fact): fact is string => !!fact).join(' · ');
}

/** A path from the repository root, split into the file's name and its folder ('' at the root). */
export function splitPath(filePath: string): { name: string; folder: string } {
  const slash = filePath.lastIndexOf('/');
  return { name: filePath.slice(slash + 1), folder: slash < 0 ? '' : filePath.slice(0, slash) };
}

/**
 * Where a renamed file came from, as file lists say it: the old name when the folder is the same
 * ("utils.py"), the old path when the file moved to another folder.
 */
export function renamedFrom(filePath: string, previousPath: string): string {
  const before = splitPath(previousPath);
  return before.folder === splitPath(filePath).folder ? before.name : previousPath;
}

/** "12 lines added, 3 deleted": line counts in words, for tooltips and messages. */
export function lineCountsText(added: number, deleted: number): string {
  return `${plural(added, 'line')} added, ${deleted} deleted`;
}

/** A version's name: "142711e", "main", "HEAD", "Staged", "Working Tree", "stash@{0}". */
export function versionName(version: Version): string {
  switch (version.kind) {
    case 'commit':
      return shortSha(version.sha);
    case 'branch':
    case 'remote':
    case 'tag':
      return version.name;
    case 'head':
      return 'HEAD';
    case 'staged':
      return 'Staged';
    case 'workingTree':
      return 'Working Tree';
    case 'stash':
      return version.name ?? 'the stash';
    case 'applied':
      return 'the applied changes';
    case 'parents':
      return 'each parent';
    case 'none':
      return version.reason === 'firstCommit'
        ? 'Nothing (first commit)'
        : 'Nothing (untracked file)';
  }
}

/** A version's name with the facts the extension sent: "142711e · Add docstrings · Alice Ng, 4 days ago". */
export function versionLabel(version: Version): string {
  if (version.kind === 'commit') {
    const when = [version.author, version.ago].filter(Boolean).join(', ');
    return joinFacts(shortSha(version.sha), version.subject, when);
  }
  if (version.kind === 'head') return joinFacts('HEAD', version.branch);
  if (version.kind === 'workingTree' && version.unsaved)
    return joinFacts('Working Tree', 'unsaved');
  return versionName(version);
}

/** "Commit 142711e", "stash@{0}", or "main → Working Tree": a page of changed files. */
export function changesTitle(page: Pick<ChangesViewData, 'versions' | 'commit'>): string {
  const { before, after } = page.versions;
  if (!page.commit) return `${versionName(before)} → ${versionName(after)}`;
  return after.kind === 'commit' ? `Commit ${shortSha(after.sha)}` : versionName(after);
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];

/** "first parent", "second parent", …, "parent 6". */
export function parentName(index: number): string {
  const ordinal = ORDINALS[index];
  return ordinal ? `${ordinal} parent` : `parent ${index + 1}`;
}

/** A side of a conflict as headings name it: "main", "ddae264", "revert of ddae264". */
export function sideName(side: MergeSideInfo): string {
  const name = versionName(side.version);
  return side.undo ? `revert of ${name}` : name;
}

/** A commit in a heading comes with its subject: "ddae264 Add priority field". */
function headingName(version: Version): string {
  return version.kind === 'commit' && version.subject
    ? `${shortSha(version.sha)} ${version.subject}`
    : versionName(version);
}

/** "Merging feature/discounts into main", "Rebasing feature/priority onto main (commit 1 of 3)". */
export function operationHeading(operation: OperationInfo): string {
  const current = versionName(operation.current);
  const other = headingName(operation.other);
  switch (operation.kind) {
    case 'merge':
      return `Merging ${other} into ${current}`;
    case 'rebase': {
      const { progress } = operation;
      const step = progress ? ` (commit ${progress.done} of ${progress.total})` : '';
      return `Rebasing ${current} onto ${other}${step}`;
    }
    case 'cherry-pick':
      return `Cherry-picking ${other} onto ${current}`;
    case 'revert':
      return `Reverting ${other}`;
  }
}

/**
 * The heading of the conflicts page and the merge tool: the operation, or the changes applied
 * with conflicts. Undefined when there's nothing to merge.
 */
export function conflictsHeading(
  data: { operation?: OperationInfo; applied?: AppliedChanges; ours?: MergeSideInfo },
  files: number,
): string | undefined {
  if (data.operation) return operationHeading(data.operation);
  if (data.applied === 'stash' && data.ours) {
    return `Applying a stash to ${versionName(data.ours.version)}`;
  }
  if (data.applied) return files === 1 ? 'Conflicted file' : 'Conflicted files';
  return undefined;
}
