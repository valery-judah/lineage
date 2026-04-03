// Quick picks for choosing a commit from a file's history, or a branch or tag.
import * as vscode from 'vscode';
import { joinFacts, shortSha } from '../../protocol/text';
import { dateFormat, dateSource } from '../blame/settings';
import type { FileRevision, GitRef } from '../git/log';
import { absoluteDate, relativeTime, shownTime } from '../text/dates';

export async function pickRevision(
  history: FileRevision[],
  title: string,
): Promise<FileRevision | undefined> {
  const now = Date.now();
  const locale = vscode.env.language;
  const items = history.map((revision) => ({
    label: `$(git-commit) ${revision.summary}`,
    description: `${revision.author}, ${relativeTime(shownTime(revision, dateSource()), now, locale)}`,
    detail: `${shortSha(revision.sha)} · ${absoluteDate(shownTime(revision, dateSource()), locale, dateFormat())}${
      revision.status === 'R' ? ` · renamed from ${revision.previousPath}` : ''
    }`,
    revision,
  }));
  const picked = await vscode.window.showQuickPick(items, {
    title,
    placeHolder: 'Commits that changed this file, newest first',
    matchOnDescription: true,
    matchOnDetail: true,
  });
  return picked?.revision;
}

/** Stands for the files on disk in `pickRef` results. */
export const WORKING_TREE = ':working-tree';

export interface PickRefOptions {
  /** Offer the working tree too. */
  workingTree?: boolean;
  /** Offer HEAD (on by default). */
  head?: boolean;
  /** Leave out this branch. */
  exclude?: string;
}

type RefItem = vscode.QuickPickItem & { ref?: string };

function refItems(refs: GitRef[], options: PickRefOptions): RefItem[] {
  const now = Date.now();
  const locale = vscode.env.language;
  const icons = { branch: '$(git-branch)', remote: '$(cloud)', tag: '$(tag)' };
  const headings = { branch: 'Branches', remote: 'Remote branches', tag: 'Tags' };
  const items: RefItem[] = [];
  if (options.workingTree) {
    items.push({
      label: '$(file-directory) Working Tree',
      description: 'The files on disk, including uncommitted changes',
      ref: WORKING_TREE,
    });
  }
  if (options.head ?? true) {
    const current = refs.find((ref) => ref.current);
    items.push({
      label: '$(git-commit) HEAD',
      description: current
        ? `The last commit on ${current.name}, the current branch`
        : 'The commit that’s checked out',
      ref: 'HEAD',
    });
  }
  let section: GitRef['kind'] | undefined;
  for (const ref of refs) {
    if (ref.name === options.exclude) continue;
    if (ref.kind !== section) {
      section = ref.kind;
      items.push({ label: headings[ref.kind], kind: vscode.QuickPickItemKind.Separator });
    }
    items.push({
      label: `${ref.current ? '$(check)' : icons[ref.kind]} ${ref.name}`,
      description: joinFacts(
        ref.current && 'current',
        ref.time ? relativeTime(ref.time, now, locale) : undefined,
      ),
      detail: ref.summary,
      ref: ref.name,
    });
  }
  return items;
}

export async function pickRef(
  refs: GitRef[],
  title: string,
  options: PickRefOptions = {},
): Promise<string | undefined> {
  const picked = await vscode.window.showQuickPick(refItems(refs, options), {
    title,
    matchOnDetail: true,
  });
  return picked?.ref;
}

/**
 * Like `pickRef`, with a button on each branch and tag that compares it with the current branch
 * (`current`). `withCurrent` is true when that button was used.
 */
export function pickRefOrCompareWithCurrent(
  refs: GitRef[],
  title: string,
  current: string,
): Promise<{ ref: string; withCurrent: boolean } | undefined> {
  const button: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('git-compare'),
    tooltip: `Compare with ${current} (the current branch)`,
  };
  const quickPick = vscode.window.createQuickPick<RefItem>();
  quickPick.title = title;
  quickPick.matchOnDetail = true;
  quickPick.items = refItems(refs, {}).map((item) =>
    item.ref && item.ref !== 'HEAD' && item.ref !== current ? { ...item, buttons: [button] } : item,
  );
  return new Promise((resolve) => {
    let done = false;
    const finish = (result: { ref: string; withCurrent: boolean } | undefined) => {
      if (done) return;
      done = true;
      resolve(result);
      quickPick.dispose();
    };
    quickPick.onDidAccept(() => {
      const ref = quickPick.selectedItems[0]?.ref;
      finish(ref ? { ref, withCurrent: false } : undefined);
    });
    quickPick.onDidTriggerItemButton((event) => {
      if (event.item.ref) finish({ ref: event.item.ref, withCurrent: true });
    });
    quickPick.onDidHide(() => finish(undefined));
    quickPick.show();
  });
}
