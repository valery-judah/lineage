// Diffs of the index: unstaged changes (index → working copy) and staged changes (HEAD → index).
// In them, the viewer stages, unstages, or discards picked lines, changed blocks, or the file.
import { stat } from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { DiffInput, LineSelection, StagingAction, StagingKind } from '../../protocol/messages';
import { indexEntry, readIndexFile, writeIndexFile } from '../git/index-file';
import { fileAtRevision } from '../git/log';
import type { Repository } from '../git/vscode-git';
import { languageIdForPath } from '../languages';
import type { RevisionDeps } from '../revisions/context';
import { parseRevisionUri } from '../revisions/revision-documents';
import { headVersion } from '../revisions/versions';
import {
  DiffPanel,
  type DiffStart,
  type FileList,
  type StagingHandler,
} from '../webviews/diff-panel';
import { applyLines } from './apply-lines';
import { stagingFiles, stagingLabel } from './changed-files';

interface StagingFile {
  repository: Repository;
  root: string;
  /** Relative to the root, with forward slashes. */
  path: string;
  /** The working copy. */
  uri: vscode.Uri;
}

/**
 * The file to show: from a Source Control view item or a URI (command arguments), or else the
 * active editor's file. Shows a message and returns undefined when it isn't in a repository.
 */
function stagingFile(deps: RevisionDeps, arg: unknown): StagingFile | undefined {
  let uri: vscode.Uri | undefined;
  if (arg instanceof vscode.Uri) uri = arg;
  else if (arg && typeof arg === 'object' && 'resourceUri' in arg) {
    uri = (arg as vscode.SourceControlResourceState).resourceUri;
  } else {
    const document = vscode.window.activeTextEditor?.document;
    const revision = document && parseRevisionUri(document.uri);
    uri = revision
      ? vscode.Uri.file(path.join(revision.root, revision.workingPath))
      : document?.uri;
  }
  if (!uri) {
    void vscode.window.showInformationMessage('Open a file first.');
    return undefined;
  }
  const repository = uri.scheme === 'file' ? deps.gitApi.getRepository(uri) : null;
  if (!repository) {
    void vscode.window.showInformationMessage('This file is not in a Git repository.');
    return undefined;
  }
  const root = repository.rootUri.fsPath;
  return {
    repository,
    root,
    path: path.relative(root, uri.fsPath).split(path.sep).join('/'),
    uri,
  };
}

/** The open document of the working copy, opening it if needed; undefined when it's deleted. */
async function workingDocument(uri: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const open = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
  if (open) return open;
  try {
    await stat(uri.fsPath);
  } catch {
    return undefined;
  }
  return vscode.workspace.openTextDocument(uri);
}

export function showUnstagedChanges(deps: RevisionDeps, arg?: unknown): Promise<void> {
  return showStaging(deps, 'unstaged', arg);
}

export function showStagedChanges(deps: RevisionDeps, arg?: unknown): Promise<void> {
  return showStaging(deps, 'staged', arg);
}

/** Git runs this many paths at a time, to keep command lines short. */
const PATHS_PER_RUN = 100;

function inRuns(paths: readonly string[]): string[][] {
  const runs: string[][] = [];
  for (let at = 0; at < paths.length; at += PATHS_PER_RUN) {
    runs.push(paths.slice(at, at + PATHS_PER_RUN));
  }
  return runs;
}

/**
 * Stages whole files as they are on disk, as Source Control's Stage does: also deleted files and
 * new ones. Paths are relative to `root`.
 */
export async function stageFiles(
  deps: RevisionDeps,
  root: string,
  paths: readonly string[],
): Promise<void> {
  for (const run of inRuns(paths)) await deps.git.run(['add', '-A', '--', ...run], { cwd: root });
}

/** Unstages whole files: their staged versions go back to HEAD's. Paths are relative to `root`. */
export async function unstageFiles(
  deps: RevisionDeps,
  root: string,
  paths: readonly string[],
): Promise<void> {
  for (const run of inRuns(paths)) {
    await deps.git.run(['reset', '-q', '--', ...run], { cwd: root }).catch(() =>
      // Without any commit yet, there's no HEAD to reset to: take the files out of the index.
      deps.git.run(['rm', '--cached', '-r', '-q', '--ignore-unmatch', '--', ...run], {
        cwd: root,
      }),
    );
  }
}

/**
 * Discards the unstaged changes of whole files: tracked files go back to their index versions
 * (deleted ones come back), and untracked ones move to the trash. Paths are relative to `root`.
 */
export async function discardFiles(
  deps: RevisionDeps,
  root: string,
  tracked: readonly string[],
  untracked: readonly string[],
): Promise<void> {
  for (const run of inRuns(tracked)) {
    await deps.git.run(['checkout', '-q', '--', ...run], { cwd: root });
  }
  for (const file of untracked) {
    await vscode.workspace.fs.delete(vscode.Uri.file(path.join(root, file)), {
      recursive: true,
      useTrash: true,
    });
  }
}

async function showStaging(
  deps: RevisionDeps,
  kind: StagingKind,
  arg: unknown,
  start?: DiffStart,
): Promise<void> {
  const file = stagingFile(deps, arg);
  if (!file) return;
  if ((await indexEntry(deps.git, file.root, file.path))?.conflicted) {
    void vscode.window.showInformationMessage(
      `${file.path} has unresolved merge conflicts. Resolve them before staging parts of it.`,
    );
    return;
  }
  const read = kind === 'unstaged' ? () => readUnstaged(deps, file) : () => readStaged(deps, file);
  const input = await read();
  await DiffPanel.show(deps, input, {
    source: {
      ...(kind === 'unstaged' && { uri: file.uri }),
      onDidChange: file.repository.state.onDidChange,
      read,
    },
    staging: stagingHandler(deps, file, kind),
    ...stagingList(deps, file, kind),
    ...(start && { start }),
    files: { root: file.root },
  });
}

/**
 * The files with staged and unstaged changes, so the viewer can move to them: the staged ones,
 * then the unstaged ones, as in PyCharm. Read when a file is opened: files staged since then are
 * still in the list, and show no changes.
 */
function stagingList(
  deps: RevisionDeps,
  file: StagingFile,
  kind: StagingKind,
): { fileList: FileList } | undefined {
  const files = stagingFiles(file.repository.state, file.root);
  const index = files.findIndex((entry) => entry.kind === kind && entry.path === file.path);
  if (index < 0) return undefined;
  return {
    fileList: {
      title: 'Staged and Unstaged Changes',
      paths: files.map(stagingLabel),
      index,
      open: async (at, start) => {
        const entry = files[at];
        if (!entry) return;
        await showStaging(
          deps,
          entry.kind,
          vscode.Uri.file(path.join(file.root, entry.path)),
          start,
        );
      },
    },
  };
}

async function readUnstaged(deps: RevisionDeps, file: StagingFile): Promise<DiffInput> {
  const [index, document] = await Promise.all([
    readIndexFile(deps.git, file.root, file.path),
    workingDocument(file.uri),
  ]);
  return {
    path: file.path,
    languageId: document?.languageId ?? languageIdForPath(file.path),
    before: {
      version: { kind: 'staged' },
      ...(index === undefined && { missing: true }),
      text: index ?? '',
    },
    after: {
      version: { kind: 'workingTree', ...(document?.isDirty && { unsaved: true }) },
      ...(!document && { missing: true }),
      text: document?.getText() ?? '',
    },
  };
}

async function readStaged(deps: RevisionDeps, file: StagingFile): Promise<DiffInput> {
  const [head, index, headRef] = await Promise.all([
    fileAtRevision(deps.git, file.root, 'HEAD', file.path),
    readIndexFile(deps.git, file.root, file.path),
    headVersion(deps.git, file.root),
  ]);
  return {
    path: file.path,
    languageId: languageIdForPath(file.path),
    before: {
      version: headRef,
      ...(head === undefined && { missing: true }),
      text: head ?? '',
    },
    after: {
      version: { kind: 'staged' },
      ...(index === undefined && { missing: true }),
      text: index ?? '',
    },
  };
}

function stagingHandler(deps: RevisionDeps, file: StagingFile, kind: StagingKind): StagingHandler {
  const git = (args: string[]) => deps.git.run(args, { cwd: file.root });
  return {
    kind,
    async apply(action, selection, current) {
      const document = await workingDocument(file.uri);
      if (selection !== 'file' && document && !isPlainUtf8(document)) {
        throw new Error(
          `Lines can only be picked in UTF-8 files without a byte order mark; ${file.path} is ${document.encoding}. Use the whole-file buttons instead.`,
        );
      }
      const key: `${StagingKind}:${StagingAction}` = `${kind}:${action}`;
      switch (key) {
        case 'unstaged:stage':
          if (selection === 'file' && !document?.isDirty) {
            // Like Source Control's Stage: also stages a deleted file and any encoding.
            await git(['add', '--', file.path]);
          } else {
            const content =
              selection === 'file'
                ? current.after.text
                : applyLines(current.before.text, current.after.text, selection, 'forward');
            await writeIndexFile(deps.git, file.root, file.path, content, {
              mode: await fileMode(file.uri),
              fromWorkingCopy: true,
            });
          }
          return;
        case 'unstaged:discard': {
          const inIndex = (await indexEntry(deps.git, file.root, file.path)) !== undefined;
          await discard(file, current, selection, document, inIndex, git);
          return;
        }
        case 'staged:unstage':
          if (selection === 'file') {
            // Without any commit yet, there's no HEAD to reset to: take the file out of the index.
            await git(['reset', '-q', '--', file.path]).catch(() =>
              git(['rm', '--cached', '-q', '--', file.path]),
            );
          } else {
            const content = applyLines(
              current.before.text,
              current.after.text,
              selection,
              'reverse',
            );
            await writeIndexFile(deps.git, file.root, file.path, content, {
              mode: '100644',
              fromWorkingCopy: false,
            });
          }
          return;
        default:
          throw new Error(`can’t ${action} in the ${kind} changes`);
      }
    },
  };
}

/** Undoes unstaged changes in the working copy: back to the index version. */
async function discard(
  file: StagingFile,
  current: DiffInput,
  selection: LineSelection | 'file',
  document: vscode.TextDocument | undefined,
  inIndex: boolean,
  git: (args: string[]) => Promise<string>,
): Promise<void> {
  // Messages name a file by its path from the repository root.
  const name = file.path;
  if (selection === 'file') {
    if (!inIndex) {
      throw new Error(`${name} isn’t in the index, so there’s no version to go back to.`);
    }
    const choice = await vscode.window.showWarningMessage(
      `Discard all unstaged changes in ${name}?`,
      {
        modal: true,
        detail: document
          ? 'The file goes back to its staged version. You can undo this in the editor.'
          : 'The deleted file comes back with its staged version.',
      },
      'Discard Changes',
    );
    if (choice !== 'Discard Changes') return;
    if (!document) {
      await git(['checkout', '-q', '--', file.path]);
      return;
    }
    await replaceDocumentText(document, current.before.text);
    return;
  }
  if (!document) throw new Error(`${name} is deleted; discard the whole file instead.`);
  await replaceDocumentText(
    document,
    applyLines(current.before.text, current.after.text, selection, 'reverse'),
  );
}

/**
 * Changes the document's text with one edit (so Undo in the editor reverts it), touching only
 * the part that differs. Saves it when it had no unsaved changes before, so Git sees the change
 * without saving someone's other edits.
 */
async function replaceDocumentText(document: vscode.TextDocument, text: string): Promise<void> {
  const old = document.getText();
  // Compare with the document's line endings; the editor converts inserted text to them anyway.
  const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const target = text.replace(/\r\n|\r|\n/g, eol);
  let start = 0;
  while (start < old.length && start < target.length && old[start] === target[start]) start++;
  let end = 0;
  while (
    end < old.length - start &&
    end < target.length - start &&
    old[old.length - 1 - end] === target[target.length - 1 - end]
  ) {
    end++;
  }
  const range = new vscode.Range(document.positionAt(start), document.positionAt(old.length - end));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, range, target.slice(start, target.length - end));
  const wasDirty = document.isDirty;
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('the editor refused the change');
  if (!wasDirty) await document.save();
}

/** Text that round-trips through Git as UTF-8. */
function isPlainUtf8(document: vscode.TextDocument): boolean {
  return document.encoding === 'utf8';
}

/** The mode a new index entry gets: executable or not, as on disk. */
async function fileMode(uri: vscode.Uri): Promise<string> {
  try {
    return (await stat(uri.fsPath)).mode & 0o111 ? '100755' : '100644';
  } catch {
    return '100644';
  }
}
