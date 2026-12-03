// A stash's changes: all its files on the commit page, or one file in the diff viewer, with the
// stash's other files before and after it.
import { shortSha } from '../../protocol/text';
import { fileAtRevision } from '../git/log';
import { type Stash, type StashFile, stashFiles } from '../git/stashes';
import { languageIdForPath } from '../languages';
import { ChangesPanel, commitInfo } from '../webviews/changes-panel';
import { DiffPanel, type ListPlacement, openFromList } from '../webviews/diff-panel';
import { textFiles } from './commit-changes';
import type { RevisionDeps } from './context';

/** "stash@{0}", from where the stash was in the list when it was read. */
export function stashName(stash: Stash): string {
  return `stash@{${stash.index}}`;
}

const UNTRACKED_LABEL = 'Nothing (untracked file)';

/** The file's version in the commit the stash was made on, and in the stash. */
async function stashFileVersions(
  deps: RevisionDeps,
  root: string,
  stash: Stash,
  file: StashFile,
): Promise<{ before: string | undefined; after: string | undefined }> {
  if (file.untracked) {
    const after = stash.untracked
      ? await fileAtRevision(deps.git, root, stash.untracked, file.path)
      : undefined;
    return { before: undefined, after };
  }
  const [before, after] = await Promise.all([
    file.status === 'A'
      ? undefined
      : fileAtRevision(deps.git, root, stash.base, file.previousPath ?? file.path),
    file.status === 'D' ? undefined : fileAtRevision(deps.git, root, stash.sha, file.path),
  ]);
  return { before, after };
}

/** The stash's page: its message, and the diff of every file it changed, untracked ones last. */
export async function showStashDetails(
  deps: RevisionDeps,
  root: string,
  stash: Stash,
): Promise<void> {
  const files = await stashFiles(deps.git, root, stash);
  const name = stashName(stash);
  const open = openStashFile(deps, root, stash, files);
  // Untracked files show "U", as in the Stashes view.
  const pageFiles = files.map((file) =>
    file.untracked ? { ...file, status: 'U', beforeLabel: UNTRACKED_LABEL } : file,
  );
  ChangesPanel.show(deps, {
    data: {
      title: name,
      // Only the commit it was made on: its other parents hold its staged and untracked files.
      commit: {
        ...commitInfo({ ...stash, message: stash.summary, files }, []),
        parents: [stash.base],
      },
      labels: { before: shortSha(stash.base), after: name },
      files: pageFiles,
    },
    readFile: async (file) => {
      const index = pageFiles.findIndex(
        (other) => other.path === file.path && other.status === file.status,
      );
      const stashFile = files[index];
      return stashFile
        ? stashFileVersions(deps, root, stash, stashFile)
        : { before: undefined, after: undefined };
    },
    openFile: async (index) => {
      const file = files[index];
      if (file) await open(file);
    },
  });
}

/**
 * A function that opens one of the stash's files in the diff viewer, as part of the list of its
 * files (binary files are left out), so the viewer can move to the others.
 */
export function openStashFile(
  deps: RevisionDeps,
  root: string,
  stash: Stash,
  files: readonly StashFile[],
): (file: StashFile) => Promise<void> {
  const listed = textFiles(files) as StashFile[];
  const open = openFromList(
    stashName(stash),
    listed.map((file) => file.path),
    (at, placement) => showStashFile(deps, root, stash, listed[at] as StashFile, placement),
  );
  return async (file) => {
    const index = listed.indexOf(file);
    if (index >= 0) await open(index);
    else await showStashFile(deps, root, stash, file);
  };
}

async function showStashFile(
  deps: RevisionDeps,
  root: string,
  stash: Stash,
  file: StashFile,
  placement?: ListPlacement,
): Promise<void> {
  const { before, after } = await stashFileVersions(deps, root, stash, file);
  const base = shortSha(stash.base);
  const renamed = file.previousPath !== undefined && file.previousPath !== file.path;
  const beforeLabel = file.untracked
    ? UNTRACKED_LABEL
    : before === undefined
      ? `${base} (file added in the stash)`
      : `${base}${renamed ? ` · ${file.previousPath}` : ''}`;
  await DiffPanel.show(
    deps,
    {
      path: file.path,
      languageId: languageIdForPath(file.path),
      before: { label: beforeLabel, text: before ?? '' },
      after: { label: stashName(stash), text: after ?? '' },
    },
    { ...placement },
  );
}
