// Issue IDs in commit messages, such as "#31" or "PROJ-7", and the web pages they link to.
// No VS Code imports, so it can be tested on its own.
import type { TextLink } from '../../protocol/messages';
import type { RemoteRepository } from './providers';

/** One entry of the `lineage.autolinks.rules` setting. */
export interface AutolinkSetting {
  /** Text before the number, such as "PROJ-". */
  prefix?: string;
  /** A regular expression; its first group (or the whole match) is the ID. */
  pattern?: string;
  /** The link, with `<num>` standing for the ID. */
  url: string;
  ignoreCase?: boolean;
}

/** A compiled rule: where IDs are in the text, and the link for each. */
export interface Autolink {
  regex: RegExp;
  url: string;
}

const NUMBER_PLACEHOLDER = '<num>';

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * IDs that start with a prefix and end with digits. The ID can't follow a letter, digit, "&"
 * (an HTML entity), or "/" (part of a URL), and can't be followed by a letter or digit.
 */
function prefixRegex(prefix: string, ignoreCase = false): RegExp {
  return new RegExp(`(?<![\\w&/-])${escapeRegex(prefix)}(\\d+)(?!\\w)`, ignoreCase ? 'gi' : 'g');
}

/** Turns the setting's entries into rules, and describes the entries that can't be used. */
export function compileAutolinks(entries: readonly unknown[]): {
  rules: Autolink[];
  errors: string[];
} {
  const rules: Autolink[] = [];
  const errors: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const where = `lineage.autolinks.rules[${index}]`;
    if (typeof entry !== 'object' || entry === null) {
      errors.push(`${where} isn't an object.`);
      continue;
    }
    const { prefix, pattern, url, ignoreCase } = entry as Partial<AutolinkSetting>;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      errors.push(`${where}: "url" must start with http:// or https://.`);
      continue;
    }
    if (typeof prefix === 'string' && prefix !== '') {
      rules.push({ regex: prefixRegex(prefix, ignoreCase === true), url });
    } else if (typeof pattern === 'string' && pattern !== '') {
      try {
        rules.push({ regex: new RegExp(pattern, ignoreCase === true ? 'gi' : 'g'), url });
      } catch (error) {
        errors.push(`${where}: ${error instanceof Error ? error.message : String(error)}`);
      }
    } else {
      errors.push(`${where} needs a "prefix" or a "pattern".`);
    }
  }
  return { rules, errors };
}

/**
 * The hosting service's own links: "#31" to its issue or pull request. GitHub and Gitea open
 * the pull request when 31 is one. On GitLab "!31" is a merge request, and on Azure DevOps
 * "#31" is a work item and "!31" a pull request.
 */
export function remoteAutolinks(repository: RemoteRepository): Autolink[] {
  const base = repository.baseUrl;
  switch (repository.provider) {
    case 'github':
    case 'gitea':
    case 'bitbucket':
      return [{ regex: prefixRegex('#'), url: `${base}/issues/${NUMBER_PLACEHOLDER}` }];
    case 'gitlab':
      return [
        { regex: prefixRegex('#'), url: `${base}/-/issues/${NUMBER_PLACEHOLDER}` },
        { regex: prefixRegex('!'), url: `${base}/-/merge_requests/${NUMBER_PLACEHOLDER}` },
      ];
    case 'azure': {
      // https://dev.azure.com/org/project/_git/repo: work items belong to the project.
      const project = base.slice(0, base.lastIndexOf('/_git/'));
      return [
        { regex: prefixRegex('#'), url: `${project}/_workitems/edit/${NUMBER_PLACEHOLDER}` },
        { regex: prefixRegex('!'), url: `${base}/pullrequest/${NUMBER_PLACEHOLDER}` },
      ];
    }
  }
}

/**
 * The IDs in `text` and their links, in order. When two rules match overlapping text, the match
 * that starts first wins, then the rule that comes first.
 */
export function findLinks(text: string, rules: readonly Autolink[]): TextLink[] {
  const found: (TextLink & { rule: number })[] = [];
  for (const [rule, { regex, url }] of rules.entries()) {
    const global = regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
    global.lastIndex = 0;
    for (const match of text.matchAll(global)) {
      if (match[0] === '') continue;
      const id = match[1] ?? match[0];
      found.push({
        start: match.index,
        end: match.index + match[0].length,
        url: url.split(NUMBER_PLACEHOLDER).join(encodeURIComponent(id)),
        rule,
      });
    }
  }
  found.sort((a, b) => a.start - b.start || a.rule - b.rule);
  const links: TextLink[] = [];
  let end = 0;
  for (const { start, end: matchEnd, url } of found) {
    if (start < end) continue;
    links.push({ start, end: matchEnd, url });
    end = matchEnd;
  }
  return links;
}

/** Splits `text` into plain pieces and linked pieces. */
export function linkPieces(
  text: string,
  links: readonly TextLink[],
): { text: string; url?: string }[] {
  const pieces: { text: string; url?: string }[] = [];
  let at = 0;
  for (const link of links) {
    if (link.start > at) pieces.push({ text: text.slice(at, link.start) });
    pieces.push({ text: text.slice(link.start, link.end), url: link.url });
    at = link.end;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}
