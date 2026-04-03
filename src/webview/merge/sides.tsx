// How the conflicts page and the merge tool name what's being merged: the heading with its
// versions as pills, each side of the conflicts, and what each side did to a file.
import type { ConflictSideAction, MergeSideInfo, Version } from '../../protocol/messages';
import type { HeadingPart } from '../../protocol/text';
import { StatusLetter, statusWord } from '../shared/files';
import { Hash, VersionLabel } from '../shared/names';
import { Icon } from '../shared/toolbar';

/** A version in a heading or a pane title: a commit as its hash and subject, the rest as pills. */
function HeadingVersion({ version }: { version: Version }) {
  if (version.kind !== 'commit') return <VersionLabel version={version} brief />;
  return (
    <span className="version">
      <Icon name="git-commit" />
      <Hash sha={version.sha} />
      {version.subject && ` ${version.subject}`}
    </span>
  );
}

/** "Rebasing [feature/priority] onto [main]": the words, and the versions as pills. */
export function HeadingParts({ parts }: { parts: readonly HeadingPart[] }) {
  const [first, ...rest] = parts;
  if (first === undefined) return null;
  return (
    <>
      {typeof first === 'string' ? first : <HeadingVersion version={first} />}
      <HeadingParts parts={rest} />
    </>
  );
}

/**
 * One side of the conflicts: "[main]", "ddae264 Add priority field", or "revert of ddae264". With
 * `brief`, a commit is only its hash.
 */
export function SideName({ side, brief }: { side: MergeSideInfo; brief?: boolean }) {
  return (
    <span className="side-name">
      {side.undo && 'revert of '}
      {brief ? (
        <VersionLabel version={side.version} brief />
      ) : (
        <HeadingVersion version={side.version} />
      )}
    </span>
  );
}

const ACTION_LETTERS: Record<ConflictSideAction, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
};

/** What a side did to the file, in the letters and colors of file lists: "M Modified". */
export function SideAction({ action }: { action: ConflictSideAction }) {
  const letter = ACTION_LETTERS[action];
  return (
    <span className="side-action">
      <StatusLetter status={letter} />
      {statusWord(letter)}
    </span>
  );
}
