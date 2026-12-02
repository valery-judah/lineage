// Who wrote a block of code (a function or class), from the file's blame: the author who last
// changed most of its lines, how many others changed it, and whether it has uncommitted edits.
// No VS Code imports, so it can be tested on its own.
import type { BlameLine } from '../git/blame';

export interface BlockAuthor {
  name: string;
  /** Lines of the block this author changed last. */
  lines: number;
  /** The user's own commits (their `user.email`). */
  you: boolean;
}

export interface BlockAuthors {
  /** Most lines first; for a tie, the one who changed it more recently first. */
  authors: BlockAuthor[];
  /** Lines with uncommitted or unsaved changes. They don't count for any author. */
  uncommitted: number;
}

/**
 * Counts who last changed lines `startLine`..`endLine` (0-based, inclusive). Blank lines don't
 * count. People are told apart by email, ignoring case, or by name when there's no email.
 */
export function blockAuthors(
  lines: readonly (BlameLine | undefined)[],
  startLine: number,
  endLine: number,
  isBlank: (line: number) => boolean,
  userEmail: string | undefined,
): BlockAuthors {
  const byPerson = new Map<string, BlockAuthor & { latest: number }>();
  let uncommitted = 0;
  const you = userEmail?.toLowerCase();
  for (let line = startLine; line <= endLine && line < lines.length; line++) {
    const commit = lines[line]?.commit;
    if (!commit || isBlank(line)) continue;
    if (commit.uncommitted) {
      uncommitted++;
      continue;
    }
    const email = commit.authorEmail.toLowerCase();
    const key = email || commit.author;
    const entry = byPerson.get(key) ?? {
      name: commit.author,
      lines: 0,
      you: you !== undefined && email === you,
      latest: 0,
    };
    entry.lines++;
    if (commit.authorTime > entry.latest) {
      entry.latest = commit.authorTime;
      // The name from their latest commit, in case it was spelled differently before.
      entry.name = commit.author;
    }
    byPerson.set(key, entry);
  }
  const authors = [...byPerson.values()]
    .sort((a, b) => b.lines - a.lines || b.latest - a.latest)
    .map(({ name, lines: count, you: isYou }) => ({ name, lines: count, you: isYou }));
  return { authors, uncommitted };
}

/**
 * The CodeLens text: "Alice Ng", "+2" when two others changed it too, "*" when it has
 * uncommitted edits. "You" for the user's own lines. Undefined for a block with no lines.
 */
export function blockAuthorsTitle(block: BlockAuthors): string | undefined {
  const [main, ...others] = block.authors;
  if (!main && block.uncommitted === 0) return undefined;
  const name = !main || main.you ? 'You' : main.name;
  const more = others.length > 0 ? ` +${others.length}` : '';
  const edited = block.uncommitted > 0 ? ' *' : '';
  return `${name}${more}${edited}`;
}

function lineCount(count: number): string {
  return count === 1 ? '1 line' : `${count} lines`;
}

/** The CodeLens tooltip: every author with their line count, and the uncommitted lines. */
export function blockAuthorsTooltip(block: BlockAuthors): string {
  const parts: string[] = [];
  if (block.authors.length > 0) {
    const names = block.authors.map(
      (author) => `${author.you ? 'You' : author.name} (${lineCount(author.lines)})`,
    );
    parts.push(`Last changed by ${names.join(', ')}.`);
  }
  if (block.uncommitted > 0) parts.push(`Uncommitted changes in ${lineCount(block.uncommitted)}.`);
  parts.push('Click to show file blame.');
  return parts.join('\n');
}
