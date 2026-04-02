// Text shown for a blamed line. No VS Code imports, so it can be tested on its own.
import type { BlameCommit } from '../git/blame';

export interface FormatContext {
  /** Milliseconds since 1970. */
  now: number;
  /** BCP 47 language tag for dates, such as "en" or "de". */
  locale: string;
  /** The user's `user.email`: their own commits show as "You". */
  userEmail: string | undefined;
  /** Pattern for ${date} (see formatDate); empty for the locale's usual format. */
  dateFormat?: string;
  /** Which date ${ago} and ${date} show. */
  dateSource?: DateSource;
}

/** "authored": when the change was written. "committed": when the commit was made. */
export type DateSource = 'authored' | 'committed';

interface Dated {
  authorTime: number;
  committerTime: number;
}

/** The commit's date as the setting chooses. */
export function shownTime(commit: Dated, source: DateSource = 'authored'): number {
  return source === 'committed' && commit.committerTime > 0
    ? commit.committerTime
    : commit.authorTime;
}

/** Commits made more than a minute after the change was written count as made separately. */
const SEPARATE_COMMIT_MS = 60_000;

/**
 * True when the commit was made separately from the change: by someone else (a cherry-pick or
 * an applied patch) or later (a rebase or an amend).
 */
export function committedSeparately(
  commit: Dated & {
    author: string;
    authorEmail: string;
    committer: string;
    committerEmail: string;
  },
): boolean {
  if (!commit.committer && commit.committerTime === 0) return false;
  const otherPerson =
    commit.committer !== commit.author ||
    commit.committerEmail.toLowerCase() !== commit.authorEmail.toLowerCase();
  return otherPerson || Math.abs(commit.committerTime - commit.authorTime) > SEPARATE_COMMIT_MS;
}

/** Template values: ${author}, ${initials}, ${ago}, ${date}, ${message}, ${sha}. */
export interface BlameTokens {
  author: string;
  initials: string;
  ago: string;
  date: string;
  message: string;
  sha: string;
}

/** Longest commit summary shown in one-line text; longer ones end with "…". */
const MAX_MESSAGE_LENGTH = 60;

export function blameTokens(commit: BlameCommit, context: FormatContext): BlameTokens {
  const isYou =
    commit.uncommitted ||
    (context.userEmail !== undefined &&
      commit.authorEmail.toLowerCase() === context.userEmail.toLowerCase());
  const message = commit.uncommitted
    ? commit.summary === 'Not committed yet'
      ? 'Not committed yet'
      : 'Uncommitted changes'
    : commit.summary;
  // Git gives uncommitted lines the time blame ran, which says nothing about the edit: say "now".
  const time = commit.uncommitted ? context.now : shownTime(commit, context.dateSource);
  return {
    author: isYou ? 'You' : commit.author,
    initials: isYou ? 'You' : initials(commit.author),
    ago: relativeTime(time, context.now, context.locale),
    date: absoluteDate(time, context.locale, context.dateFormat),
    message: truncate(message, MAX_MESSAGE_LENGTH),
    sha: commit.uncommitted ? '' : commit.sha.slice(0, 7),
  };
}

/**
 * A note for commits made separately from the change (see committedSeparately), naming the date
 * that isn't shown: "Committed by Carol Diaz, Feb 21, 2026, 9:00 AM" when author dates are shown,
 * "Authored Feb 19, 2026, 9:00 AM · committed by Carol Diaz" when commit dates are.
 */
export function separateCommitNote(
  commit: Dated & {
    author: string;
    authorEmail: string;
    committer: string;
    committerEmail: string;
  },
  options: { source?: DateSource; locale: string; dateFormat?: string; withEmail?: boolean },
): string | undefined {
  if (!committedSeparately(commit)) return undefined;
  const otherPerson =
    commit.committer !== commit.author ||
    commit.committerEmail.toLowerCase() !== commit.authorEmail.toLowerCase();
  const committer =
    options.withEmail && commit.committerEmail
      ? `${commit.committer} <${commit.committerEmail}>`
      : commit.committer;
  const date = (time: number) => absoluteDate(time, options.locale, options.dateFormat);
  if (options.source === 'committed') {
    const authored = `Authored ${date(commit.authorTime)}`;
    return otherPerson ? `${authored} · committed by ${committer}` : authored;
  }
  return otherPerson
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

/** Replaces ${name} placeholders. Unknown names are left as they are. */
export function formatTemplate(template: string, tokens: BlameTokens): string {
  return template.replace(/\$\{(\w+)\}/g, (placeholder, name: string) =>
    name in tokens ? tokens[name as keyof BlameTokens] : placeholder,
  );
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "3 days ago", "2 weeks ago", "last year", "now". Rounds to the nearest unit and moves to the
 * next unit before the count gets awkward (the same limits as the dayjs library): 26 days or
 * more counts in months, 320 days or more in years.
 */
export function relativeTime(time: number, now: number, locale: string): string {
  const seconds = (time - now) / 1000;
  const elapsed = Math.abs(seconds);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const count = (size: number) => Math.sign(seconds) * Math.max(1, Math.round(elapsed / size));

  if (elapsed < 45) return format.format(0, 'second');
  if (elapsed < 45 * MINUTE) return format.format(count(MINUTE), 'minute');
  if (elapsed < 22 * HOUR) return format.format(count(HOUR), 'hour');
  if (elapsed < 7 * DAY) return format.format(count(DAY), 'day');
  if (elapsed < 26 * DAY) return format.format(count(7 * DAY), 'week');
  if (elapsed < 320 * DAY) return format.format(count(30 * DAY), 'month');
  return format.format(count(365 * DAY), 'year');
}

/**
 * The date and time, written with `pattern` (see formatDate). Without a pattern, the locale's
 * usual medium date and short time: "Nov 24, 2026, 10:00 AM" in English.
 */
export function absoluteDate(time: number, locale: string, pattern = ''): string {
  if (pattern.trim() !== '') return formatDate(time, pattern, locale);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
}

/** Pattern tokens, longest first so "MMMM" isn't read as "MM" twice; [text] is kept as is. */
const DATE_TOKEN = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|hh|h|mm|m|ss|s|A|a|Z/g;

/**
 * Writes a date in local time with the tokens of the dayjs library: YYYY 2026, YY 26, MMMM
 * November, MMM Nov, MM 11, M 11, DD 04, D 4, dddd Wednesday, ddd Wed, HH 09, H 9 (24-hour),
 * hh 09, h 9 (12-hour), mm 05, m 5, ss 07, s 7, A AM, a am, Z +01:00. Names follow `locale`.
 * Text in [brackets] is kept as is; other characters too, but letters that are tokens ("a" in
 * "at") need brackets: "D MMM [at] HH:mm".
 */
export function formatDate(time: number, pattern: string, locale: string): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  const named = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options).format(date);
  const hours = date.getHours();
  const dayPeriod = () =>
    new Intl.DateTimeFormat(locale, { hour: 'numeric', hour12: true })
      .formatToParts(date)
      .find((part) => part.type === 'dayPeriod')?.value ?? (hours < 12 ? 'AM' : 'PM');
  const offset = () => {
    const minutes = -date.getTimezoneOffset();
    const sign = minutes < 0 ? '-' : '+';
    return `${sign}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  };

  return pattern.replace(DATE_TOKEN, (token, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case 'YYYY':
        return String(date.getFullYear());
      case 'YY':
        return pad(date.getFullYear() % 100);
      case 'MMMM':
        return named({ month: 'long' });
      case 'MMM':
        return named({ month: 'short' });
      case 'MM':
        return pad(date.getMonth() + 1);
      case 'M':
        return String(date.getMonth() + 1);
      case 'DD':
        return pad(date.getDate());
      case 'D':
        return String(date.getDate());
      case 'dddd':
        return named({ weekday: 'long' });
      case 'ddd':
        return named({ weekday: 'short' });
      case 'HH':
        return pad(hours);
      case 'H':
        return String(hours);
      case 'hh':
        return pad(hours % 12 || 12);
      case 'h':
        return String(hours % 12 || 12);
      case 'mm':
        return pad(date.getMinutes());
      case 'm':
        return String(date.getMinutes());
      case 'ss':
        return pad(date.getSeconds());
      case 's':
        return String(date.getSeconds());
      case 'A':
        return dayPeriod();
      case 'a':
        return dayPeriod().toLowerCase();
      default:
        return offset();
    }
  });
}

function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}
