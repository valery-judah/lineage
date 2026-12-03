// "Compare with ..." commands: the active file against HEAD, its previous revision, a branch or
// tag, or a commit from its history.
import * as vscode from 'vscode';
import type { DiffInput } from '../../protocol/messages';
import { shortSha } from '../../protocol/text';
import { fileAtRevision, listRefs } from '../git/log';
import { DiffPanel, type ListPlacement } from '../webviews/diff-panel';
import { showRevisionChanges } from './commit-changes';
import {
  activeFileContext,
  type FileContext,
  historyOf,
  previousRevision,
  type RevisionDeps,
} from './context';
import { pickRef, pickRevision } from './pick';

/**
 * Opens the diff viewer: the file at `revision` (a commit or ref) on the left, what the editor
 * shows on the right. For the working copy, the diff follows edits, including unsaved ones.
 */
export async function compareWithRevision(
  deps: RevisionDeps,
  file: FileContext,
  revision: string,
  revisionPath: string,
  label: string,
  placement?: ListPlacement,
  followedLines?: DiffInput['followedLines'],
): Promise<void> {
  const before = await fileAtRevision(deps.git, file.root, revision, revisionPath);
  const beforeLabel = before === undefined ? `${label} (file not there)` : label;
  const document = file.document;

  const read = (): DiffInput => {
    const afterLabel = file.revision
      ? shortSha(file.revision.sha)
      : document.isDirty
        ? 'Working copy (unsaved)'
        : 'Working copy';
    return {
      path: file.revision?.path ?? file.workingPath,
      languageId: document.languageId,
      before: { label: beforeLabel, text: before ?? '' },
      after: { label: afterLabel, text: document.getText() },
      ...(followedLines && { followedLines }),
    };
  };

  // A file at a commit never changes, so only the working copy needs refreshing.
  await DiffPanel.show(deps, read(), {
    ...(!file.revision && { source: { uri: document.uri, read } }),
    ...placement,
  });
}

export async function compareWithHead(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (file) await compareWithRevision(deps, file, 'HEAD', file.workingPath, 'HEAD');
}

/**
 * For the working copy: compares with the last commit that changed it. For a file at a commit:
 * shows what that commit changed, with Older / Newer to step through the history.
 */
export async function compareWithPrevious(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;

  if (file.revision) {
    const index = history.findIndex((revision) => revision.sha === file.revision?.sha);
    if (index >= 0) {
      await showRevisionChanges(
        deps,
        { ...file, languageId: file.document.languageId },
        history,
        index,
      );
      return;
    }
  }
  const previous = await previousRevision(deps.git, file, history);
  if (!previous) {
    void vscode.window.showInformationMessage('There is no earlier version of this file.');
    return;
  }
  await compareWithRevision(deps, file, previous.sha, previous.path, shortSha(previous.sha));
}

export async function compareWithRef(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const ref = await pickRef(await listRefs(deps.git, file.root), 'Compare with branch or tag');
  if (ref) await compareWithRevision(deps, file, ref, file.workingPath, ref);
}

export async function compareWithCommit(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;
  const revision = await pickRevision(history, 'Compare with commit');
  if (revision)
    await compareWithRevision(deps, file, revision.sha, revision.path, shortSha(revision.sha));
}
