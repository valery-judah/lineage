// "Compare with ..." commands: the active file against HEAD, its previous revision, a branch or
// tag, or a commit from its history.
import * as vscode from 'vscode';
import type { DiffInput, Version } from '../../protocol/messages';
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
import { commitVersion, headVersion, refVersion } from './versions';

/**
 * Opens the diff viewer: the file at `revision` (a commit or ref, which `version` names) on the
 * left, what the editor shows on the right. For the working tree, the diff follows edits,
 * including unsaved ones.
 */
export async function compareWithRevision(
  deps: RevisionDeps,
  file: FileContext,
  revision: string,
  revisionPath: string,
  version: Version,
  placement?: ListPlacement,
  followedLines?: DiffInput['followedLines'],
): Promise<void> {
  const before = await fileAtRevision(deps.git, file.root, revision, revisionPath);
  const beforeVersion =
    version.kind === 'head' && !version.branch ? await headVersion(deps.git, file.root) : version;
  const document = file.document;
  const path = file.revision?.path ?? file.workingPath;

  const read = (): DiffInput => ({
    path,
    languageId: document.languageId,
    before: {
      version: beforeVersion,
      ...(revisionPath !== path && { path: revisionPath }),
      ...(before === undefined && { missing: true }),
      text: before ?? '',
    },
    after: {
      version: file.revision
        ? commitVersion(file.revision.sha)
        : { kind: 'workingTree', ...(document.isDirty && { unsaved: true }) },
      text: document.getText(),
    },
    ...(followedLines && { followedLines }),
  });

  // A file at a commit never changes, so only the working copy needs refreshing.
  await DiffPanel.show(deps, read(), {
    ...(!file.revision && { source: { uri: document.uri, read } }),
    files: { root: file.root, workingPath: file.workingPath },
    ...placement,
  });
}

export async function compareWithHead(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (file) await compareWithRevision(deps, file, 'HEAD', file.workingPath, { kind: 'head' });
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
  await compareWithRevision(
    deps,
    file,
    previous.sha,
    previous.path,
    commitVersion(previous.sha, { subject: previous.summary }),
  );
}

export async function compareWithRef(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const ref = await pickRef(await listRefs(deps.git, file.root), 'Compare with Branch or Tag');
  if (!ref) return;
  const version = await refVersion(deps.git, file.root, ref);
  await compareWithRevision(deps, file, ref, file.workingPath, version);
}

export async function compareWithCommit(deps: RevisionDeps): Promise<void> {
  const file = activeFileContext(deps.gitApi);
  if (!file) return;
  const history = await historyOf(deps.git, file);
  if (!history) return;
  const revision = await pickRevision(history, 'Compare with Commit');
  if (!revision) return;
  const version = commitVersion(revision.sha, { subject: revision.summary });
  await compareWithRevision(deps, file, revision.sha, revision.path, version);
}
