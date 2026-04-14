// How pages show files: the status letter, the name and folder, and the line counts, in the
// letters and colors of VS Code's own file lists.
import type { CSSProperties } from 'react';
import type { FileIcon } from '../../protocol/messages';
import { lineCountsText, renamedFrom, splitPath } from '../../protocol/text';

const STATUS_WORDS: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
  '!': 'Conflict',
};

/** The word for a status letter: "Modified" for M. */
export function statusWord(status: string): string {
  return STATUS_WORDS[status] ?? status;
}

/** A file's status letter in its color (A, M, D, R, C, T, U, or ! for a conflict), with the word on hover. */
export function StatusLetter({ status }: { status: string }) {
  return (
    <span
      className={`status-letter status-${status === '!' ? 'conflict' : status}`}
      title={statusWord(status)}
    >
      {status}
    </span>
  );
}

/** A file's icon from VS Code's file icon theme; without one, its room stays empty. */
export function FileIconMark({ icon }: { icon: FileIcon | undefined }) {
  if (!icon) return <span className="file-icon" aria-hidden="true" />;
  let style: CSSProperties;
  if ('character' in icon) {
    style = { fontFamily: icon.font, fontSize: icon.size, color: icon.color };
  } else if (icon.mask) {
    const mask = `url("${icon.image}") left center / 16px no-repeat`;
    style = { mask, background: 'var(--vscode-icon-foreground, currentColor)' };
  } else {
    style = { background: `url("${icon.image}") left center / 16px no-repeat` };
  }
  return (
    <span className="file-icon" style={style} aria-hidden="true">
      {'character' in icon && icon.character}
    </span>
  );
}

/**
 * A file's name, then its folder in gray. A renamed file adds where it came from: "strings.py
 * src/textkit, renamed from utils.py". The whole path is on hover.
 */
export function PathLabel({
  path,
  previousPath,
  title,
  withFolder = true,
}: {
  path: string;
  previousPath?: string | undefined;
  /** In place of the path on hover. */
  title?: string;
  /** False in a tree, where the file's folder is the row above it. */
  withFolder?: boolean;
}) {
  const { name, folder } = splitPath(path);
  const renamed = previousPath !== undefined && previousPath !== path;
  const detail = [
    withFolder && folder,
    renamed && `renamed from ${renamedFrom(path, previousPath)}`,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <span
      className="path-label"
      title={title ?? (renamed ? `${path}\nRenamed from ${previousPath}` : path)}
    >
      <span className="path-name">{name}</span>
      {detail && <span className="path-detail">{detail}</span>}
    </span>
  );
}

/** "+12 −3" in the added and deleted colors, or "binary" for a file without line counts. */
export function LineCounts({
  added,
  deleted,
}: {
  added: number | undefined;
  deleted: number | undefined;
}) {
  if (added === undefined) return <span className="line-counts muted">binary</span>;
  const removed = deleted ?? 0;
  return (
    <span className="line-counts" title={lineCountsText(added, removed)}>
      <span className="added">+{added}</span> <span className="deleted">−{removed}</span>
    </span>
  );
}
