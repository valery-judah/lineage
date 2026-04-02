// Links for issue IDs in commit messages: the rules for a repository (from its remotes and the
// lineage.autolinks settings), and Markdown with the IDs linked.
import * as vscode from 'vscode';
import type { TextLink } from '../../protocol/messages';
import type { GitApi } from '../git/vscode-git';
import { log } from '../log';
import {
  type Autolink,
  compileAutolinks,
  findLinks,
  linkPieces,
  remoteAutolinks,
} from './autolinks';
import { type RemoteRepository, toRemoteRepository } from './providers';

/** The last compiled rules, by what they were compiled from. */
const compiled = new Map<string, Autolink[]>();

/**
 * The hosting service the repository's issue numbers belong to: the current branch's upstream
 * remote, then "origin", then any other remote on a known service. Read from VS Code's Git
 * extension, which keeps the remotes up to date.
 */
function issueRepository(gitApi: GitApi, root: string): RemoteRepository | undefined {
  const repository = gitApi.getRepository(vscode.Uri.file(root));
  if (!repository) return undefined;
  const { remotes, HEAD } = repository.state;
  const customHosts = vscode.workspace
    .getConfiguration('lineage.remotes')
    .get<Record<string, string>>('customHosts', {});
  const order = [HEAD?.upstream?.remote, 'origin', ...remotes.map((remote) => remote.name)];
  for (const name of order) {
    const remote = remotes.find((candidate) => candidate.name === name);
    const url = remote?.fetchUrl ?? remote?.pushUrl;
    const found = url ? toRemoteRepository(url, customHosts) : undefined;
    if (found) return found;
  }
  return undefined;
}

/** The rules for issue IDs in the repository's commit messages; none when they're turned off. */
export function autolinksFor(gitApi: GitApi, root: string): Autolink[] {
  const config = vscode.workspace.getConfiguration('lineage.autolinks');
  if (!config.get<boolean>('enabled', true)) return [];
  const entries = config.get<unknown[]>('rules', []);
  const repository = issueRepository(gitApi, root);
  const key = JSON.stringify([entries, repository]);
  let rules = compiled.get(key);
  if (!rules) {
    const { rules: custom, errors } = compileAutolinks(Array.isArray(entries) ? entries : []);
    for (const error of errors) log(`Autolinks: ${error}`);
    rules = [...custom, ...(repository ? remoteAutolinks(repository) : [])];
    // Settings and remotes rarely change: keep a few, so a hover doesn't compile them again.
    if (compiled.size > 20) compiled.clear();
    compiled.set(key, rules);
  }
  return rules;
}

/** The IDs in a message and their links, for the commit page. */
export function messageLinks(message: string, rules: readonly Autolink[]): TextLink[] {
  return rules.length > 0 ? findLinks(message, rules) : [];
}

function escapeLinkText(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[\\`*_{}[\]()#+\-.!|<>~]/g, '\\$&');
}

/** Characters that would end a Markdown link's address early. */
function escapeLinkUrl(url: string): string {
  return url.replace(
    /[()<>\s]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
}

/** Appends `text` like `appendText` does, with the issue IDs in it as links. */
export function appendLinkedText(
  markdown: vscode.MarkdownString,
  text: string,
  rules: readonly Autolink[],
): void {
  for (const piece of linkPieces(text, messageLinks(text, rules))) {
    if (piece.url) {
      markdown.appendMarkdown(`[${escapeLinkText(piece.text)}](${escapeLinkUrl(piece.url)})`);
    } else {
      markdown.appendText(piece.text);
    }
  }
}
