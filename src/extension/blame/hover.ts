import * as vscode from 'vscode';
import { isOn } from '../features';
import type { BlameCommit } from '../git/blame';
import type { Autolink } from '../remotes/autolinks';
import { appendLinkedText } from '../remotes/issue-links';
import { separateCommitNote } from '../text/people';
import type { BlameTokens } from './format';
import { dateFormat, dateSource } from './settings';

/** Arguments of the "open changes" command, passed through command links. */
export interface OpenChangesArgs {
  /** The document the blame is for. */
  uri: string;
  languageId: string;
  root: string;
  sha: string;
  uncommitted: boolean;
  /** The file's path in the commit. */
  path: string;
  previous?: { sha: string; path: string };
}

export const OPEN_CHANGES_COMMAND = 'lineage.blame.openChanges';
export const COPY_SHA_COMMAND = 'lineage.copySha';
export const DETAILS_COMMAND = 'lineage.showCommitDetails';
export const OPEN_ON_REMOTE_COMMAND = 'lineage.openCommitOnRemote';

export function openChangesArgs(
  document: vscode.TextDocument,
  root: string,
  commit: BlameCommit,
): OpenChangesArgs {
  return {
    uri: document.uri.toString(),
    languageId: document.languageId,
    root,
    sha: commit.sha,
    uncommitted: commit.uncommitted,
    path: commit.path,
    ...(commit.previous && { previous: commit.previous }),
  };
}

/** A Markdown link that runs `command` with `args`; the MarkdownString has to trust it. */
export function commandLink(label: string, command: string, args: unknown): string {
  return `[${label}](command:${command}?${encodeURIComponent(JSON.stringify([args]))})`;
}

/**
 * The hover for a blamed line: who, when, the full message (with issue IDs linked by
 * `autolinks`), and actions.
 */
export function blameHover(
  commit: BlameCommit,
  tokens: BlameTokens,
  message: string | undefined,
  args: OpenChangesArgs,
  autolinks: readonly Autolink[],
): vscode.MarkdownString {
  const separateNote = separateCommitNote(commit, {
    source: dateSource(),
    locale: vscode.env.language,
    dateFormat: dateFormat(),
    withEmail: true,
  });
  const markdown = new vscode.MarkdownString('', true);
  markdown.isTrusted = {
    enabledCommands: [
      OPEN_CHANGES_COMMAND,
      COPY_SHA_COMMAND,
      DETAILS_COMMAND,
      OPEN_ON_REMOTE_COMMAND,
    ],
  };

  if (commit.uncommitted) {
    markdown.appendMarkdown('$(person) **You** · ');
    markdown.appendText(tokens.message);
    markdown.appendMarkdown('\n\n---\n\n');
    markdown.appendMarkdown(commandLink('$(diff) Compare with HEAD', OPEN_CHANGES_COMMAND, args));
    return markdown;
  }

  markdown.appendMarkdown('$(person) **');
  markdown.appendText(commit.author);
  markdown.appendMarkdown('**');
  if (commit.authorEmail) {
    markdown.appendMarkdown(' ');
    markdown.appendText(`<${commit.authorEmail}>`);
  }
  markdown.appendMarkdown(' · ');
  markdown.appendText(`${tokens.ago} (${tokens.date})`);
  if (separateNote) {
    markdown.appendMarkdown('  \n');
    markdown.appendText(separateNote);
  }
  markdown.appendMarkdown('\n\n');
  // Escapes Markdown like appendText; paragraph breaks in the message stay paragraph breaks.
  appendLinkedText(markdown, message ?? commit.summary, autolinks);
  markdown.appendMarkdown('\n\n---\n\n');
  markdown.appendMarkdown(`$(git-commit) \`${tokens.sha}\` · `);
  markdown.appendMarkdown(commandLink('$(diff) Open Changes', OPEN_CHANGES_COMMAND, args));
  markdown.appendMarkdown(' · ');
  markdown.appendMarkdown(
    commandLink('$(info) Details', DETAILS_COMMAND, { root: args.root, sha: commit.sha }),
  );
  markdown.appendMarkdown(' · ');
  markdown.appendMarkdown(commandLink('$(copy) Copy Hash', COPY_SHA_COMMAND, commit.sha));
  if (isOn('lineage.remotes.enabled')) {
    markdown.appendMarkdown(' · ');
    markdown.appendMarkdown(
      commandLink('$(globe) Open on Remote', OPEN_ON_REMOTE_COMMAND, {
        root: args.root,
        sha: commit.sha,
      }),
    );
  }
  return markdown;
}
