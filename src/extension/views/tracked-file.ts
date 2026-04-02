// The file that views about one file (File History, File History Chart) show: the active
// editor's file, either the working copy or a read-only copy at a commit.
import * as path from 'node:path';
import type * as vscode from 'vscode';
import type { GitApi } from '../git/vscode-git';
import { parseRevisionUri } from '../revisions/revision-documents';

export interface TrackedFile {
  root: string;
  workingPath: string;
  languageId: string;
  /** The commit shown, when the editor shows the file at a commit. */
  shownSha?: string;
  /** The file's path in that commit, which differs from `workingPath` before a rename. */
  shownPath?: string;
}

/**
 * The file in an editor. 'outside' when it's a file outside any Git repository; undefined when the
 * editor shows something else, such as an output channel.
 */
export function trackedFileOf(
  document: vscode.TextDocument,
  gitApi: GitApi,
): TrackedFile | 'outside' | undefined {
  const revision = parseRevisionUri(document.uri);
  if (revision) {
    return {
      root: revision.root,
      workingPath: revision.workingPath,
      languageId: document.languageId,
      shownSha: revision.sha,
      shownPath: revision.path,
    };
  }
  if (document.uri.scheme !== 'file') return undefined;
  const repository = gitApi.getRepository(document.uri);
  if (!repository) return 'outside';
  const root = repository.rootUri.fsPath;
  return {
    root,
    workingPath: path.relative(root, document.uri.fsPath).split(path.sep).join('/'),
    languageId: document.languageId,
  };
}

export function sameTrackedFile(a: TrackedFile | undefined, b: TrackedFile | undefined): boolean {
  return a?.root === b?.root && a?.workingPath === b?.workingPath && a?.shownSha === b?.shownSha;
}
