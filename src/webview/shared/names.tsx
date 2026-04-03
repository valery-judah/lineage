// How pages name things: branches, tags, and the other versions as pills, commit hashes, people,
// dates, and the versions a page compares. The words come from src/protocol/text.ts, so pages,
// tooltips, and messages say the same.
import type { Version } from '../../protocol/messages';
import { shortSha, versionName } from '../../protocol/text';
import { Icon, IconButton } from './toolbar';

/** What a pill names. Branches, remote branches, and tags have their own colors; the rest are gray. */
export type PillKind =
  | 'branch'
  | 'remote'
  | 'tag'
  | 'head'
  | 'staged'
  | 'workingTree'
  | 'stash'
  | 'worktree';

const PILLS: Record<PillKind, { icon?: string; word?: string }> = {
  branch: { icon: 'git-branch', word: 'Branch' },
  remote: { icon: 'cloud', word: 'Remote branch' },
  tag: { icon: 'tag', word: 'Tag' },
  head: { icon: 'git-commit' },
  staged: {},
  workingTree: { icon: 'file' },
  stash: { icon: 'git-stash', word: 'Stash' },
  worktree: { icon: 'folder', word: 'Worktree' },
};

const COLORED: ReadonlySet<PillKind> = new Set(['branch', 'remote', 'tag']);

/**
 * A branch, remote branch, tag, or other named version as a pill. The current branch is filled.
 * With `nameHidden`, only the icon shows and the tooltip names it. `context` is what VS Code's
 * right-click menu gets (data-vscode-context).
 */
export function RefPill({
  kind,
  name,
  current,
  nameHidden,
  context,
}: {
  kind: PillKind;
  name: string;
  current?: boolean;
  nameHidden?: boolean;
  context?: Record<string, unknown>;
}) {
  const { icon, word } = PILLS[kind];
  const classes = [
    'ref-pill',
    COLORED.has(kind) && kind,
    current && 'current',
    nameHidden && 'icon-only',
  ];
  return (
    <span
      className={classes.filter(Boolean).join(' ')}
      title={word && `${current ? 'Current branch' : word} ${name}`}
      data-vscode-context={context && JSON.stringify(context)}
    >
      {icon && <Icon name={icon} />}
      {!nameHidden && <span className="ref-pill-name">{name}</span>}
    </span>
  );
}

/**
 * A commit hash: 7 characters, or all 40 with `full`. With `onOpen` it's a link that opens the
 * commit; with `onCopy`, a copy button follows it.
 */
export function Hash({
  sha,
  full,
  onOpen,
  onCopy,
}: {
  sha: string;
  full?: boolean;
  onOpen?: () => void;
  onCopy?: () => void;
}) {
  const text = full ? sha : shortSha(sha);
  const hash = onOpen ? (
    <button
      type="button"
      className="hash link"
      title={`${sha}\nClick to open the commit.`}
      onClick={onOpen}
    >
      {text}
    </button>
  ) : (
    <span className="hash" title={full ? undefined : sha}>
      {text}
    </span>
  );
  if (!onCopy) return hash;
  return (
    <span className="hash-group">
      {hash}
      <IconButton icon="copy" title="Copy Hash" onClick={onCopy} />
    </span>
  );
}

/** A person's name, and their email in gray when it's given: "Alice Ng <alice@example.com>". */
export function Person({ name, email }: { name: string; email?: string | undefined }) {
  return (
    <span className="person">
      <span className="person-name">{name}</span>
      {email && <span className="muted"> &lt;{email}&gt;</span>}
    </span>
  );
}

/**
 * When something happened: "4 days ago", with the exact date on hover, or after it with `exact`,
 * on pages about one commit: "4 days ago (Nov 28, 2026, 3:20 PM)".
 */
export function When({ ago, date, exact }: { ago: string; date: string; exact?: boolean }) {
  return (
    <span className="when" title={exact ? undefined : date}>
      {ago}
      {exact && <span className="muted"> ({date})</span>}
    </span>
  );
}

/** " · " between facts, in gray. */
function Separator() {
  return <span className="muted"> · </span>;
}

/**
 * A version as a page names it: a branch or tag as a pill; a commit as its hash, subject, and the
 * author and age when the extension sent them; HEAD (with its branch), Staged, Working Tree, and a
 * stash as gray pills. Each parent of a merge and the missing versions are words. With `brief`,
 * a commit is only its hash, and Working Tree leaves out "unsaved".
 */
export function VersionLabel({ version, brief }: { version: Version; brief?: boolean }) {
  switch (version.kind) {
    case 'branch':
    case 'remote':
    case 'tag':
      return <RefPill kind={version.kind} name={version.name} current={version.current === true} />;
    case 'head':
      return (
        <span className="version">
          <RefPill kind="head" name="HEAD" />
          {version.branch ? (
            <>
              {' '}
              <RefPill kind="branch" name={version.branch} current />
            </>
          ) : (
            version.sha && (
              <>
                {' '}
                <span className="muted">detached at</span> <Hash sha={version.sha} />
              </>
            )
          )}
        </span>
      );
    case 'staged':
      return <RefPill kind="staged" name={versionName(version)} />;
    case 'stash':
      return <RefPill kind="stash" name={version.name ?? 'stash'} />;
    case 'workingTree':
      return (
        <span className="version">
          <RefPill kind="workingTree" name={versionName(version)} />
          {version.unsaved && !brief && (
            <>
              <Separator />
              <span className="muted">unsaved</span>
            </>
          )}
        </span>
      );
    case 'commit': {
      if (brief) {
        return (
          <span className="version">
            <Icon name="git-commit" />
            <Hash sha={version.sha} />
          </span>
        );
      }
      const when = [version.author, version.ago].filter(Boolean).join(', ');
      return (
        <span className="version">
          <Icon name="git-commit" />
          <Hash sha={version.sha} />
          {version.subject && (
            <>
              <Separator />
              <span className="version-subject">{version.subject}</span>
            </>
          )}
          {when && (
            <>
              <Separator />
              <span className="muted">{when}</span>
            </>
          )}
        </span>
      );
    }
    default:
      return <span className="muted">{versionName(version)}</span>;
  }
}
