// Tree items shared by the Lineage views.
import * as vscode from 'vscode';
import { joinFacts, splitPath } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import type { ChangedFile, Commit } from '../git/commits';
import type { Autolink } from '../remotes/autolinks';
import { relativeTime, shownTime } from '../text/dates';
import { separateCommitNote } from '../text/people';
import { commitDescription } from './describe';
import { rowTooltip } from './tooltip';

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

  item.tooltip = rowTooltip({
    commit,
    root,
    message: commit.summary,
    autolinks: options.autolinks,
    facts: [
      tags.length > 0 && { icon: 'tag', text: tags.join(', ') },
      separateCommitNote(commit, { source, locale, dateFormat: dateFormat() }),
      options.note,
    ],
  });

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

/**
 * A file row, as every view shows it: the file's icon and name with its status letter, then its
 * folder, its line counts when they're counted ("binary" for a binary file), and its state, such
 * as "staged" or "conflict". The tooltip has the whole path, the status, and where a renamed file
 * came from.
 */
export function fileRow(
  file: { path: string; previousPath?: string | undefined },
  options: {
    id: string;
    /** The letter the row shows (A, M, D, R, C, T, U, or ! for a conflict). */
    status: string;
    command: vscode.Command;
    counts?: { added: number | undefined; deleted: number | undefined };
    /** "uncommitted", "staged", "partly staged", or "conflict", after the folder and counts. */
    state?: string | undefined;
    /** A state for the tooltip only, where the row's group already says it. */
    tooltipState?: string | undefined;
    /** False in a tree, where the folder is the row above. */
    withFolder?: boolean;
  },
): vscode.TreeItem {
  const item = new vscode.TreeItem(
    statusFileUri(file.path, options.status),
    vscode.TreeItemCollapsibleState.None,
  );
  item.id = options.id;
  const { counts } = options;
  const countsText =
    counts && (counts.added === undefined ? 'binary' : `+${counts.added} −${counts.deleted ?? 0}`);
  const folder = options.withFolder === false ? undefined : splitPath(file.path).folder;
  item.description = joinFacts(folder, countsText, options.state);
  const status = STATUS_NAMES[options.status] ?? options.status;
  const state = options.state ?? options.tooltipState;
  const renamed = file.previousPath !== undefined && file.previousPath !== file.path;
  item.tooltip = rowTooltip({
    title: { icon: 'file', name: file.path },
    lines: [
      state && state !== status.toLowerCase() ? `${status}, ${state}` : status,
      renamed && `Renamed from ${file.previousPath}`,
    ],
  });
  item.command = options.command;
  return item;
}

/**
 * One file changed by a commit. Clicking it opens the file's change in the diff viewer.
 * `withFolder` is false in a tree.
 */
export function changedFileItem(
  ref: FileChangeRef,
  id: string,
  withFolder = true,
): vscode.TreeItem {
  const item = listedFileItem(
    ref.file,
    ref.file.status,
    id,
    { command: OPEN_FILE_CHANGE_COMMAND, title: 'Open Changes', arguments: [ref] },
    withFolder,
  );
  item.contextValue = 'commitFile';
  return item;
}

/**
 * A changed file with its status letter, folder, and line counts. `status` can differ from the
 * file's own, such as "U" for an untracked file. `withFolder` is false in a tree.
 */
export function listedFileItem(
  file: ChangedFile,
  status: string,
  id: string,
  command: vscode.Command,
  withFolder = true,
): vscode.TreeItem {
  return fileRow(file, {
    id,
    status,
    command,
    counts: { added: file.added, deleted: file.deleted },
    withFolder,
  });
}

export const STATUS_NAMES: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
  '!': 'Conflict',
};

const STATUS_COLORS: Record<string, string> = {
  A: 'gitDecoration.addedResourceForeground',
  M: 'gitDecoration.modifiedResourceForeground',
  D: 'gitDecoration.deletedResourceForeground',
  R: 'gitDecoration.renamedResourceForeground',
  C: 'gitDecoration.addedResourceForeground',
  U: 'gitDecoration.untrackedResourceForeground',
  '!': 'gitDecoration.conflictingResourceForeground',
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
