// People as Lineage shows them: "You" for the user's own commits, initials, and a note for a
// commit made by someone else or later than the change was written. No VS Code imports, so it can
// be tested on its own.
import { absoluteDate, type Dated, type DateSource } from './dates';

/** The author and the committer of a commit. */
export interface People {
  author: string;
  authorEmail: string;
  committer: string;
  committerEmail: string;
}

/** True when `email` is the user's `user.email`, which shows as "You". Case doesn't count. */
export function isYourEmail(email: string, userEmail: string | undefined): boolean {
  return userEmail !== undefined && email.toLowerCase() === userEmail.toLowerCase();
}

function otherPerson(commit: People): boolean {
  return (
    commit.committer !== commit.author ||
    commit.committerEmail.toLowerCase() !== commit.authorEmail.toLowerCase()
  );
}

/** True when someone other than the author made the commit: a cherry-pick or an applied patch. */
export function otherCommitter(commit: People): boolean {
  return !!commit.committer && otherPerson(commit);
}

/** Commits made more than a minute after the change was written count as made separately. */
const SEPARATE_COMMIT_MS = 60_000;

/**
 * True when the commit was made separately from the change: by someone else (a cherry-pick or
 * an applied patch) or later (a rebase or an amend).
 */
export function committedSeparately(commit: Dated & People): boolean {
  if (!commit.committer && commit.committerTime === 0) return false;
  return (
    otherPerson(commit) || Math.abs(commit.committerTime - commit.authorTime) > SEPARATE_COMMIT_MS
  );
}

/**
 * A note for commits made separately from the change (see committedSeparately), naming the date
 * that isn't shown: "Committed by Carol Diaz, Feb 21, 2026, 9:00 AM" when author dates are shown,
 * "Authored Feb 19, 2026, 9:00 AM · committed by Carol Diaz" when commit dates are.
 */
export function separateCommitNote(
  commit: Dated & People,
  options: { source?: DateSource; locale: string; dateFormat?: string; withEmail?: boolean },
): string | undefined {
  if (!committedSeparately(commit)) return undefined;
  const other = otherPerson(commit);
  const committer =
    options.withEmail && commit.committerEmail
      ? `${commit.committer} <${commit.committerEmail}>`
      : commit.committer;
  const date = (time: number) => absoluteDate(time, options.locale, options.dateFormat);
  if (options.source === 'committed') {
    const authored = `Authored ${date(commit.authorTime)}`;
    return other ? `${authored} · committed by ${committer}` : authored;
  }
  return other
    ? `Committed by ${committer}, ${date(commit.committerTime)}`
    : `Committed ${date(commit.committerTime)}`;
}

/**
 * The first letters of a name's first and last words ("Alice Ng" → "AN"), or the first letter of a
 * one-word name. Words are split at spaces, punctuation, and changes from lower to upper case
 * ("aliceNg" → "AN"). A name that is an email address counts as the part before "@".
 */
export function initials(name: string): string {
  const at = name.indexOf('@');
  const person = at > 0 && !/\s/.test(name) ? name.slice(0, at) : name;
  const words = person.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').match(/[\p{L}\p{N}]+/gu) ?? [];
  const firstLetter = (word: string | undefined) => (word ? ([...word][0] ?? '') : '');
  const last = words.length > 1 ? firstLetter(words.at(-1)) : '';
  return (firstLetter(words[0]) + last).toUpperCase();
}
