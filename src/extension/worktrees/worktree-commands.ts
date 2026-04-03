// The commands that make, open, lock, and delete worktrees, for the Worktrees view, the Branches
// view, and the Command Palette.
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { plural, shortSha } from '../../protocol/text';
import { dateSource } from '../blame/settings';
import { branchExists, listBranches } from '../git/branches';
import { fileAtRevision, listRefs } from '../git/log';
import { gitErrorText } from '../git/runner';
import {
  addWorktree,
  isInside,
  listWorktrees,
  lockWorktree,
  moveChanges,
  newWorktreePath,
  removeWorktree,
  repairWorktree,
  samePath,
  unlockWorktree,
  type Worktree,
  type WorktreeFile,
  worktreeFiles,
} from '../git/worktrees';
import { validBranchName } from '../graph/graph-commands';
import { languageIdForPath } from '../languages';
import { showError } from '../log';
import { compareWithRevision } from '../revisions/compare';
import type { RevisionDeps } from '../revisions/context';
import { headVersion } from '../revisions/versions';
import { relativeTime, shownTime } from '../text/dates';
import { DiffPanel } from '../webviews/diff-panel';
import type { OpenWindows } from './open-windows';
import { windowsWith } from './window-records';
import {
  loadWorktrees,
  sortWorktrees,
  type WorktreeInfo,
  worktreeDescription,
} from './worktree-info';

/** Where to open a worktree. */
export type OpenPlace = 'newWindow' | 'thisWindow' | 'workspace';

/** Opens the worktree's folder. VS Code focuses a window that has the folder open already. */
export async function openWorktree(folder: string, place: OpenPlace): Promise<void> {
  const uri = vscode.Uri.file(folder);
  if (place === 'workspace') {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.some((open) => samePath(open.uri.fsPath, folder))) {
      void vscode.window.showInformationMessage(`${folder} is in the workspace already.`);
      return;
    }
    if (!vscode.workspace.updateWorkspaceFolders(folders.length, 0, { uri })) {
      throw new Error(`Couldn’t add ${folder} to the workspace.`);
    }
    return;
  }
  await vscode.commands.executeCommand('vscode.openFolder', uri, {
    forceNewWindow: place === 'newWindow',
  });
}

/** Opens a worktree just made, as lineage.worktrees.openAfterCreate says. */
async function openNewWorktree(folder: string): Promise<void> {
  const setting = vscode.workspace
    .getConfiguration('lineage.worktrees')
    .get<string>('openAfterCreate', 'newWindow');
  if (setting !== 'prompt') {
    await openWorktree(folder, setting === 'thisWindow' ? 'thisWindow' : 'newWindow');
    return;
  }
  const places: Record<string, OpenPlace> = {
    'Open in New Window': 'newWindow',
    'Open in This Window': 'thisWindow',
    'Add to Workspace': 'workspace',
  };
  const choice = await vscode.window.showInformationMessage(
    `Made the worktree ${path.basename(folder)}.`,
    ...Object.keys(places),
  );
  const place = choice && places[choice];
  if (place) await openWorktree(folder, place);
}

/**
 * Makes a worktree in a new folder next to the main one. Goes through VS Code's Git extension
 * when it can make worktrees, so its settings for files to copy or link into new worktrees work.
 */
async function makeWorktree(
  deps: RevisionDeps,
  root: string,
  options: { start: string; newBranch?: string; name: string },
): Promise<string> {
  const worktrees = await listWorktrees(deps.git, root);
  const main = worktrees[0];
  if (!main) throw new Error('Git lists no worktrees for this repository.');
  const folder = newWorktreePath(
    main.path,
    options.name,
    (candidate) =>
      existsSync(candidate) || worktrees.some((worktree) => samePath(worktree.path, candidate)),
  );
  const repository = deps.gitApi.getRepository(vscode.Uri.file(root));
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Window,
      title: `Making the worktree ${path.basename(folder)}`,
    },
    async () => {
      try {
        if (repository?.createWorktree) {
          await repository.createWorktree({
            path: folder,
            commitish: options.start,
            ...(options.newBranch && { branch: options.newBranch }),
          });
        } else {
          await addWorktree(deps.git, root, {
            folder,
            start: options.start,
            ...(options.newBranch && { newBranch: options.newBranch }),
          });
        }
      } catch (error) {
        throw new Error(`Couldn’t make the worktree: ${gitErrorText(error)}`, { cause: error });
      }
    },
  );
  return folder;
}

type BranchPick = vscode.QuickPickItem & {
  pick?: { kind: 'newBranch' } | { kind: 'branch'; start: string; newBranch?: string };
};

/**
 * Makes a worktree for a branch and opens it. Without a branch, picks one: a local branch that
 * no worktree has checked out, or a remote branch with no local branch of that name, for which
 * Git makes a local branch that tracks it.
 */
export async function newWorktree(
  deps: RevisionDeps,
  root: string,
  branchName?: string,
): Promise<void> {
  let start = branchName;
  let newBranch: string | undefined;
  if (!start) {
    const picked = await vscode.window.showQuickPick(branchPicks(deps, root), {
      title: 'New Worktree',
      placeHolder: 'Pick the branch to check out in the new worktree',
      matchOnDescription: true,
    });
    const pick = picked?.pick;
    if (!pick) return;
    if (pick.kind === 'newBranch') {
      await newBranchWorktree(deps, root);
      return;
    }
    start = pick.start;
    newBranch = pick.newBranch;
  }
  const folder = await makeWorktree(deps, root, {
    start,
    ...(newBranch && { newBranch }),
    name: newBranch ?? start,
  });
  await openNewWorktree(folder);
}

async function branchPicks(deps: RevisionDeps, root: string): Promise<BranchPick[]> {
  const [branches, refs] = await Promise.all([
    listBranches(deps.git, root),
    listRefs(deps.git, root),
  ]);
  const now = Date.now();
  const locale = vscode.env.language;
  const source = dateSource();
  const local = new Set(branches.map((branch) => branch.name));
  const free = branches
    .filter((branch) => !branch.current && !branch.worktree)
    .sort((a, b) => shownTime(b, source) - shownTime(a, source));
  const remote = refs.filter(
    (ref) => ref.kind === 'remote' && !local.has(ref.name.slice(ref.name.indexOf('/') + 1)),
  );
  const picks: BranchPick[] = [
    {
      label: '$(add) New Branch…',
      description: 'starts at the current commit',
      pick: { kind: 'newBranch' },
      alwaysShow: true,
    },
  ];
  if (free.length > 0) {
    picks.push({ label: 'Branches', kind: vscode.QuickPickItemKind.Separator });
    for (const branch of free) {
      picks.push({
        label: `$(git-branch) ${branch.name}`,
        description: [relativeTime(shownTime(branch, source), now, locale), branch.summary]
          .filter(Boolean)
          .join(' · '),
        pick: { kind: 'branch', start: branch.name },
      });
    }
  }
  if (remote.length > 0) {
    picks.push({ label: 'Remote branches', kind: vscode.QuickPickItemKind.Separator });
    for (const ref of remote) {
      const name = ref.name.slice(ref.name.indexOf('/') + 1);
      picks.push({
        label: `$(cloud) ${ref.name}`,
        description: [relativeTime(ref.time, now, locale), ref.summary].filter(Boolean).join(' · '),
        detail: `Makes the branch ${name}, which tracks ${ref.name}`,
        pick: { kind: 'branch', start: ref.name, newBranch: name },
      });
    }
  }
  return picks;
}

/**
 * Makes a branch at the current commit in a new worktree, and opens it. Uncommitted changes can
 * move along: they're stashed here and applied there.
 */
export async function newBranchWorktree(deps: RevisionDeps, root: string): Promise<void> {
  const head = (
    await deps.git.run(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: root }).catch(() => '')
  ).trim();
  if (!head) {
    void vscode.window.showInformationMessage('Make a first commit before making a worktree.');
    return;
  }
  const current = (
    await deps.git.run(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: root }).catch(() => '')
  ).trim();
  const valid = validBranchName(deps, root);
  const input = await vscode.window.showInputBox({
    title: 'New Branch in New Worktree',
    prompt: `The branch starts at ${current || shortSha(head)}, in a folder of its own.`,
    placeHolder: 'Branch name',
    validateInput: async (value) =>
      (await valid(value)) ??
      ((await branchExists(deps.git, root, value.trim()))
        ? `The branch ${value.trim()} already exists.`
        : undefined),
  });
  const name = input?.trim();
  if (!name) return;

  const files = await worktreeFiles(deps.git, root).catch((): WorktreeFile[] => []);
  let move = false;
  if (files.length > 0) {
    const unsaved = vscode.workspace.textDocuments.filter(
      (document) =>
        document.isDirty && document.uri.scheme === 'file' && isInside(document.uri.fsPath, root),
    ).length;
    const moveThem = 'Move Them';
    const leave = 'Leave Them Here';
    const choice = await vscode.window.showInformationMessage(
      `Move your ${plural(files.length, 'uncommitted change')} to the new worktree?`,
      {
        modal: true,
        detail: [
          'They’re moved through a stash, which is dropped once they’re in the new worktree. If a step fails, they stay in the stash.',
          unsaved > 0 &&
            `${plural(unsaved, 'file')} with unsaved edits: save them first to move the edits too.`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
      moveThem,
      leave,
    );
    if (!choice) return;
    move = choice === moveThem;
  }

  const folder = await makeWorktree(deps, root, { start: head, newBranch: name, name });
  if (move) {
    try {
      await moveChanges(deps.git, root, folder, name);
    } catch (error) {
      showError(`Made the worktree, but couldn’t move your changes: ${gitErrorText(error)}`, error);
    }
  }
  await openNewWorktree(folder);
}

type SwitchItem = vscode.QuickPickItem & {
  action?: 'fromBranch' | 'newBranch';
  info?: WorktreeInfo;
};

const OPEN_HERE_BUTTON: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('window'),
  tooltip: 'Open in This Window',
};
const ADD_BUTTON: vscode.QuickInputButton = {
  iconPath: new vscode.ThemeIcon('root-folder-opened'),
  tooltip: 'Add to Workspace',
};

/**
 * Lists the repository's worktrees with what they have checked out and where they're open:
 * picking one opens it, or goes to the window that has it open. The first items make a new one.
 */
export async function switchWorktree(
  deps: RevisionDeps,
  windows: OpenWindows,
  root: string,
): Promise<void> {
  const quickPick = vscode.window.createQuickPick<SwitchItem>();
  quickPick.title = 'Switch Worktree';
  quickPick.placeholder = 'Pick a worktree to open, or make a new one';
  quickPick.matchOnDescription = true;
  const create: SwitchItem[] = [
    { label: '$(add) New Worktree from Branch…', action: 'fromBranch', alwaysShow: true },
    { label: '$(git-branch) New Branch in New Worktree…', action: 'newBranch', alwaysShow: true },
  ];
  quickPick.items = create;
  quickPick.busy = true;
  const chosen = new Promise<{ item: SwitchItem; place: OpenPlace } | undefined>((resolve) => {
    quickPick.onDidAccept(() => {
      const item = quickPick.selectedItems[0];
      resolve(item && { item, place: 'newWindow' });
      quickPick.hide();
    });
    quickPick.onDidTriggerItemButton(({ item, button }) => {
      resolve({ item, place: button === OPEN_HERE_BUTTON ? 'thisWindow' : 'workspace' });
      quickPick.hide();
    });
    quickPick.onDidHide(() => resolve(undefined));
  });
  quickPick.show();
  void (async () => {
    const records = await windows.refresh();
    const infos = await loadWorktrees({
      git: deps.git,
      root,
      here: windows.openHere(),
      windows: records,
    });
    const source = dateSource();
    const items = sortWorktrees(infos, (branch) => shownTime(branch, source)).map(
      (info): SwitchItem => ({
        label: `$(${worktreeIcon(info)}) ${info.name}`,
        description: worktreeDescription(info),
        detail: info.worktree.path,
        info,
        ...(!info.here && !info.missing && { buttons: [OPEN_HERE_BUTTON, ADD_BUTTON] }),
      }),
    );
    quickPick.items = [
      ...create,
      { label: 'Worktrees', kind: vscode.QuickPickItemKind.Separator },
      ...items,
    ];
  })()
    .catch((error: unknown) => {
      quickPick.placeholder = `Couldn’t list the worktrees: ${gitErrorText(error)}`;
    })
    .finally(() => {
      quickPick.busy = false;
    });

  const result = await chosen;
  quickPick.dispose();
  if (!result) return;
  const { item, place } = result;
  if (item.action === 'fromBranch') return newWorktree(deps, root);
  if (item.action === 'newBranch') return newBranchWorktree(deps, root);
  const info = item.info;
  if (!info || info.here) return;
  if (info.missing) {
    void vscode.window.showInformationMessage(
      `Git can’t find the folder of the worktree ${info.name}: ${info.worktree.path}.`,
    );
    return;
  }
  await openWorktree(info.worktree.path, place);
}

/** The icon of a worktree: where it's open, or what's wrong with it. */
export function worktreeIcon(info: WorktreeInfo): string {
  if (info.missing) return 'warning';
  if (info.here) return 'check';
  if (info.elsewhere.length > 0) return 'multiple-windows';
  if (info.worktree.locked !== undefined) return 'lock';
  return info.worktree.main ? 'repo' : 'folder';
}

/**
 * Deletes a worktree and its folder, after one question that says what's lost: uncommitted
 * changes, unsaved files in a window that has it open, and that it's locked. Read again just
 * before, as another window may have changed it. Afterwards, offers to delete its branch.
 */
export async function deleteWorktree(
  deps: RevisionDeps,
  windows: OpenWindows,
  root: string,
  folder: string,
): Promise<void> {
  const worktree = await findWorktree(deps, root, folder);
  if (!worktree) return;
  const name = path.basename(folder);
  if (worktree.main) {
    void vscode.window.showInformationMessage(
      'The main worktree can’t be deleted: its folder holds the repository.',
    );
    return;
  }
  if (windows.openHere().some((open) => samePath(open.path, folder))) {
    void vscode.window.showInformationMessage(
      `This window has the worktree ${name} open. Delete it from another window, or open another folder here first.`,
    );
    return;
  }
  const missing = !existsSync(folder);
  const [files, records] = await Promise.all([
    missing ? [] : worktreeFiles(deps.git, folder).catch((): WorktreeFile[] => []),
    windows.refresh(),
  ]);
  const open = windowsWith(records, folder);
  const unsaved = open.reduce((sum, { worktree: openHere }) => sum + openHere.unsaved, 0);
  const locked = worktree.locked;
  const detail = [
    `Its folder, ${folder}, is deleted with all its files, also the ones Git ignores.`,
    files.length > 0 &&
      `It has ${plural(files.length, 'file')} with uncommitted changes, which are lost.`,
    open.length > 0 &&
      `It’s open in ${open.length === 1 ? 'another VS Code window' : `${open.length} other VS Code windows`}${unsaved > 0 ? `, with ${plural(unsaved, 'unsaved file')}` : ''}.`,
    locked !== undefined && `It’s locked${locked ? `: ${locked}` : ''}.`,
    worktree.branch && `The branch ${worktree.branch} stays.`,
  ]
    .filter(Boolean)
    .join('\n\n');
  const remove = 'Delete';
  const choice = await vscode.window.showWarningMessage(
    `Delete the worktree ${name}?`,
    { modal: true, detail },
    remove,
  );
  if (choice !== remove) return;
  // Git asks for --force to lose changes, and for it twice to delete a locked worktree.
  const force = locked !== undefined ? 2 : files.length > 0 || missing ? 1 : 0;
  try {
    await removeWorktree(deps.git, root, folder, force);
  } catch (error) {
    throw new Error(`Couldn’t delete the worktree ${name}: ${gitErrorText(error)}`, {
      cause: error,
    });
  }
  if (!worktree.branch) {
    vscode.window.setStatusBarMessage(`Deleted the worktree ${name}`, 4000);
    return;
  }
  await offerToDeleteBranch(deps, root, name, worktree.branch);
}

async function offerToDeleteBranch(
  deps: RevisionDeps,
  root: string,
  name: string,
  branchName: string,
): Promise<void> {
  const deleteBranch = 'Delete Branch';
  const choice = await vscode.window.showInformationMessage(
    `Deleted the worktree ${name}. The branch ${branchName} is still there.`,
    deleteBranch,
  );
  if (choice !== deleteBranch) return;
  const branch = (await listBranches(deps.git, root)).find((each) => each.name === branchName);
  if (!branch) return;
  // The Branches view's Delete Branch asks when the branch has unmerged commits, and can restore it.
  await vscode.commands.executeCommand('lineage.branches.delete', { kind: 'branch', root, branch });
}

/**
 * Removes a worktree whose folder is missing from Git's list. Its folder may be on a drive that
 * isn't connected, so it asks first and suggests locking it.
 */
export async function pruneWorktree(deps: RevisionDeps, root: string, folder: string) {
  const worktree = await findWorktree(deps, root, folder);
  if (!worktree) return;
  const name = path.basename(folder);
  const remove = 'Remove';
  const choice = await vscode.window.showWarningMessage(
    `Remove the worktree ${name} from Git’s list?`,
    {
      modal: true,
      detail: [
        `Git can’t find its folder, ${folder}. If it’s on a drive that isn’t connected, lock the worktree instead, so Git keeps it.`,
        worktree.branch && `The branch ${worktree.branch} stays.`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
    remove,
  );
  if (choice !== remove) return;
  try {
    await removeWorktree(deps.git, root, folder, worktree.locked !== undefined ? 2 : 1);
  } catch (error) {
    throw new Error(`Couldn’t remove the worktree ${name}: ${gitErrorText(error)}`, {
      cause: error,
    });
  }
  vscode.window.setStatusBarMessage(`Removed ${name} from the list of worktrees`, 4000);
}

/** Tells Git where a worktree's folder was moved to. */
export async function findMovedFolder(deps: RevisionDeps, root: string, folder: string) {
  const picked = await vscode.window.showOpenDialog({
    title: `Where is the worktree ${path.basename(folder)} now?`,
    openLabel: 'Select Moved Folder',
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: vscode.Uri.file(path.dirname(folder)),
  });
  const moved = picked?.[0]?.fsPath;
  if (!moved) return;
  try {
    await repairWorktree(deps.git, root, moved);
  } catch (error) {
    throw new Error(`Couldn’t repair the worktree: ${gitErrorText(error)}`, { cause: error });
  }
  const listed = (await listWorktrees(deps.git, root)).some((worktree) =>
    samePath(worktree.path, moved),
  );
  if (!listed) {
    throw new Error(`Git doesn’t list ${moved} as a worktree: it may not be the moved folder.`);
  }
  vscode.window.setStatusBarMessage(`Repaired the worktree at ${moved}`, 4000);
}

/** Locks a worktree, so Git keeps it while its folder can't be found. */
export async function lockWithReason(deps: RevisionDeps, root: string, folder: string) {
  const reason = await vscode.window.showInputBox({
    title: `Lock Worktree ${path.basename(folder)}`,
    prompt:
      'Git keeps a locked worktree in its list when it can’t find the folder, such as on a drive that isn’t connected.',
    placeHolder: 'Reason (optional)',
  });
  if (reason === undefined) return;
  try {
    await lockWorktree(deps.git, root, folder, reason.trim());
  } catch (error) {
    throw new Error(`Couldn’t lock the worktree: ${gitErrorText(error)}`, { cause: error });
  }
}

export async function unlock(deps: RevisionDeps, root: string, folder: string) {
  try {
    await unlockWorktree(deps.git, root, folder);
  } catch (error) {
    throw new Error(`Couldn’t unlock the worktree: ${gitErrorText(error)}`, { cause: error });
  }
}

async function findWorktree(
  deps: RevisionDeps,
  root: string,
  folder: string,
): Promise<Worktree | undefined> {
  const worktree = (await listWorktrees(deps.git, root)).find((each) =>
    samePath(each.path, folder),
  );
  if (!worktree) {
    void vscode.window.showInformationMessage(`Git doesn’t list a worktree at ${folder} anymore.`);
  }
  return worktree;
}

/**
 * Opens a changed file of a worktree in the diff viewer, compared with the worktree's HEAD. A
 * file that isn't there anymore shows HEAD's version beside an empty side.
 */
export async function showWorktreeFileChange(
  deps: RevisionDeps,
  folder: string,
  file: WorktreeFile,
): Promise<void> {
  const workingUri = vscode.Uri.file(path.join(folder, file.path));
  const basePath = file.previousPath ?? file.path;
  if (!existsSync(workingUri.fsPath)) {
    const before = await fileAtRevision(deps.git, folder, 'HEAD', basePath);
    await DiffPanel.show(
      deps,
      {
        path: file.path,
        languageId: languageIdForPath(file.path),
        before: {
          version: await headVersion(deps.git, folder),
          ...(basePath !== file.path && { path: basePath }),
          ...(before === undefined && { missing: true }),
          text: before ?? '',
        },
        after: { version: { kind: 'workingTree' }, missing: true, text: '' },
      },
      { files: { root: folder } },
    );
    return;
  }
  const document = await vscode.workspace.openTextDocument(workingUri);
  const context = { root: folder, workingPath: file.path, workingUri, document };
  await compareWithRevision(deps, context, 'HEAD', basePath, { kind: 'head' });
}
