// Tree items shared by the Lineage views.
import * as vscode from 'vscode';
import { joinFacts, shortSha, splitPath } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import type { ChangedFile, Commit } from '../git/commits';
import type { Autolink } from '../remotes/autolinks';
import { appendLinkedText } from '../remotes/issue-links';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';
import { separateCommitNote } from '../text/people';
import { commitDescription } from './describe';

/** Arguments of the commands that open a commit or one file's change in it. */
export interface CommitRef {
  root: string;
  sha: string;
}

export interface FileChangeRef extends CommitRef {
  parents: string[];
  file: ChangedFile;
  /** All files the commit changed, so the diff viewer can step through them. */
  files?: ChangedFile[];
}

export const SHOW_COMMIT_DETAILS_COMMAND = 'lineage.showCommitDetails';
export const OPEN_FILE_CHANGE_COMMAND = 'lineage.openFileChange';

/**
 * One commit. Clicking it opens the commit details panel. The description starts with the
 * commit's tags, and the author gets a "*" when someone else made the commit.
 */
export function commitItem(
  root: string,
  commit: Commit,
  options: {
    id: string;
    collapsible: boolean;
    note?: string;
    highlight?: boolean;
    tags?: readonly string[];
    /** Rules for linking issue IDs in the tooltip's message. */
    autolinks?: readonly Autolink[];
  },
): vscode.TreeItem {
  const item = new vscode.TreeItem(
    commit.summary || '(no message)',
    options.collapsible
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None,
  );
  const locale = vscode.env.language;
  const source = dateSource();
  const time = shownTime(commit, source);
  const tags = options.tags ?? [];
  item.id = options.id;
  item.description = commitDescription(commit, tags, relativeTime(time, Date.now(), locale));
  item.iconPath = options.highlight
    ? new vscode.ThemeIcon('arrow-circle-up', new vscode.ThemeColor('charts.yellow'))
    : new vscode.ThemeIcon(tags.length > 0 ? 'tag' : 'git-commit');

  const tooltip = new vscode.MarkdownString('', true);
  tooltip.appendMarkdown('$(person) **');
  tooltip.appendText(commit.author);
  tooltip.appendMarkdown('**, ');
  tooltip.appendText(absoluteDate(time, locale, dateFormat()));
  const note = separateCommitNote(commit, { source, locale, dateFormat: dateFormat() });
  if (note) {
    tooltip.appendMarkdown('  \n');
    tooltip.appendText(note);
  }
  tooltip.appendMarkdown('\n\n');
  appendLinkedText(tooltip, commit.summary, options.autolinks ?? []);
  tooltip.appendMarkdown(`\n\n$(git-commit) \`${shortSha(commit.sha)}\``);
  for (const tag of tags) {
    tooltip.appendMarkdown(' · $(tag) ');
    tooltip.appendText(tag);
  }
  if (options.note) {
    tooltip.appendMarkdown(' · ');
    tooltip.appendText(options.note);
  }
  item.tooltip = tooltip;

  const ref: CommitRef = { root, sha: commit.sha };
  item.command = {
    command: SHOW_COMMIT_DETAILS_COMMAND,
    title: 'Show Commit Details',
    arguments: [ref],
  };
  return item;
}

/**
 * URI scheme for listed files that show a status of their own (in a commit, or staged or
 * unstaged), not their status in the working tree. The status letter is the query.
 */
export const STATUS_FILE_SCHEME = 'lineage-file-status';

/** A URI that shows `status` next to the file in a tree view, with the file's icon. */
export function statusFileUri(file: string, status: string): vscode.Uri {
  return vscode.Uri.from({ scheme: STATUS_FILE_SCHEME, path: `/${file}`, query: status });
}

/** One file changed by a commit. Clicking it opens the file's change in the diff viewer. */
export function changedFileItem(ref: FileChangeRef, id: string): vscode.TreeItem {
  const item = listedFileItem(ref.file, ref.file.status, id, {
    command: OPEN_FILE_CHANGE_COMMAND,
    title: 'Open Changes',
    arguments: [ref],
  });
  item.contextValue = 'commitFile';
  return item;
}

/**
 * A changed file with its status letter, folder, and line counts. `status` can differ from the
 * file's own, such as "U" for an untracked file.
 */
export function listedFileItem(
  file: ChangedFile,
  status: string,
  id: string,
  command: vscode.Command,
): vscode.TreeItem {
  const item = new vscode.TreeItem(
    statusFileUri(file.path, status),
    vscode.TreeItemCollapsibleState.None,
  );
  item.id = id;
  const counts = file.added === undefined ? 'binary' : `+${file.added} −${file.deleted ?? 0}`;
  item.description = joinFacts(splitPath(file.path).folder, counts);
  item.tooltip = `${STATUS_NAMES[status] ?? status}: ${
    file.previousPath && file.previousPath !== file.path ? `${file.previousPath} → ` : ''
  }${file.path}`;
  item.command = command;
  return item;
}

export const STATUS_NAMES: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
};

const STATUS_COLORS: Record<string, string> = {
  A: 'gitDecoration.addedResourceForeground',
  M: 'gitDecoration.modifiedResourceForeground',
  D: 'gitDecoration.deletedResourceForeground',
  R: 'gitDecoration.renamedResourceForeground',
  C: 'gitDecoration.addedResourceForeground',
  U: 'gitDecoration.untrackedResourceForeground',
};

/** The status letter and color of listed files (A, M, D, R, ...). */
export class StatusFileDecorations implements vscode.FileDecorationProvider {
  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== STATUS_FILE_SCHEME) return undefined;
    const status = uri.query;
    const color = STATUS_COLORS[status];
    return {
      badge: status,
      tooltip: STATUS_NAMES[status] ?? status,
      ...(color && { color: new vscode.ThemeColor(color) }),
    };
  }
}
