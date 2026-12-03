// Text shown for a blamed line. No VS Code imports, so it can be tested on its own.
import { shortSha } from '../../protocol/text';
import type { BlameCommit } from '../git/blame';
import { absoluteDate, type DateSource, relativeTime, shownTime } from '../text/dates';
import { initials, isYourEmail } from '../text/people';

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
  const isYou = commit.uncommitted || isYourEmail(commit.authorEmail, context.userEmail);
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
    sha: commit.uncommitted ? '' : shortSha(commit.sha),
  };
}

/** Replaces ${name} placeholders. Unknown names are left as they are. */
export function formatTemplate(template: string, tokens: BlameTokens): string {
  return template.replace(/\$\{(\w+)\}/g, (placeholder, name: string) =>
    name in tokens ? tokens[name as keyof BlameTokens] : placeholder,
  );
}

function truncate(text: string, maxLength: number): string {
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}
