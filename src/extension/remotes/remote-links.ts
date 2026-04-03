// "Open on remote" and "Copy link" commands for files and lines, commits, branches, comparisons,
// and the repository itself.
import * as vscode from 'vscode';
import { shortSha } from '../../protocol/text';
import type { BlameService } from '../blame/blame-service';
import { branchStatus } from '../git/commits';
import { listRefs } from '../git/log';
import { isOnRemote, listRemotes, mergeBase, upstreamRemote } from '../git/remotes';
import type { GitRunner } from '../git/runner';
import type { GitApi } from '../git/vscode-git';
import { log } from '../log';
import { activeFileContext, currentRepositoryRoot } from '../revisions/context';
import { detachedSentence } from '../text/refs';
import {
  buildUrl,
  type LinkTarget,
  PROVIDER_NAMES,
  type RemoteRepository,
  toRemoteRepository,
} from './providers';

export type LinkAction = 'open' | 'copy';

export interface RemoteLinkDeps {
  git: GitRunner;
  gitApi: GitApi;
  blame: BlameService;
}

interface ResolvedRemote {
  name: string;
  repository: RemoteRepository;
  branch?: string;
  /** The upstream branch on this remote, without the remote name ("main" for "origin/main"). */
  remoteBranch?: string;
}

function remoteSettings(): { linkTo: 'commit' | 'branch'; customHosts: Record<string, string> } {
  const config = vscode.workspace.getConfiguration('lineage.remotes');
  return {
    linkTo: config.get('linkTo', 'commit'),
    customHosts: config.get('customHosts', {}),
  };
}

/**
 * The remote to link into: the branch's upstream remote, then "origin", then any other remote on
 * a known hosting service. Shows a message and returns undefined when there's none.
 */
async function resolveRemote(git: GitRunner, root: string): Promise<ResolvedRemote | undefined> {
  const { customHosts } = remoteSettings();
  const [remotes, status] = await Promise.all([listRemotes(git, root), branchStatus(git, root)]);
  const upstream = status.branch ? await upstreamRemote(git, root, status.branch) : undefined;
  const order = [upstream, 'origin', ...remotes.map((remote) => remote.name)];

  for (const name of order) {
    const remote = remotes.find((candidate) => candidate.name === name);
    const repository = remote && toRemoteRepository(remote.url, customHosts);
    if (!remote || !repository) continue;
    const resolved: ResolvedRemote = { name: remote.name, repository };
    if (status.branch) resolved.branch = status.branch;
    if (status.upstream?.startsWith(`${remote.name}/`)) {
      resolved.remoteBranch = status.upstream.slice(remote.name.length + 1);
    }
    return resolved;
  }

  void vscode.window.showInformationMessage(
    remotes.length === 0
      ? 'This repository has no remotes.'
      : `No remote is on ${Object.values(PROVIDER_NAMES).join(', ')}. For a self-hosted server, add its host to the lineage.remotes.customHosts setting.`,
  );
  return undefined;
}

/**
 * A commit the remote has, for permanent links. When `sha` isn't pushed yet, uses the newest
 * commit it shares with the upstream branch, and says so.
 */
async function pushedCommit(
  git: GitRunner,
  root: string,
  remote: ResolvedRemote,
  sha: string,
): Promise<{ sha: string; note?: string }> {
  if (await isOnRemote(git, root, sha, remote.name)) return { sha };
  if (remote.remoteBranch) {
    const base = await mergeBase(git, root, sha, `${remote.name}/${remote.remoteBranch}`);
    if (base) {
      return {
        sha: base,
        note: `Your latest commits aren’t on ${remote.name} yet, so the link points to ${shortSha(base)}, the newest commit it has. Lines may differ.`,
      };
    }
  }
  return {
    sha,
    note: `The commit ${shortSha(sha)} isn’t on ${remote.name} yet: the link works after you push it.`,
  };
}

async function deliver(
  url: string,
  action: LinkAction,
  what: string,
  remote: ResolvedRemote,
  note?: string,
): Promise<void> {
  log(`Remote link (${action}): ${url}`);
  if (action === 'open') {
    // False when the user cancels VS Code's "open external website?" prompt.
    if (!(await vscode.env.openExternal(vscode.Uri.parse(url)))) return;
  } else {
    await vscode.env.clipboard.writeText(url);
    vscode.window.setStatusBarMessage(
      `Copied the link to ${what} on ${PROVIDER_NAMES[remote.repository.provider]}`,
      3000,
    );
  }
  if (note) void vscode.window.showInformationMessage(note);
}

/** The active file, with the selected lines (or the cursor's line). */
export async function fileLink(deps: RemoteLinkDeps, action: LinkAction): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const file = activeFileContext(deps.gitApi);
  if (!editor || !file) return;
  const remote = await resolveRemote(deps.git, file.root);
  if (!remote) return;

  const selection = editor.selection;
  const lastLine =
    selection.end.character === 0 && selection.end.line > selection.start.line
      ? selection.end.line - 1
      : selection.end.line;
  const lines = { startLine: selection.start.line + 1, endLine: lastLine + 1 };

  let target: LinkTarget;
  let note: string | undefined;
  if (!file.revision && remoteSettings().linkTo === 'branch' && remote.remoteBranch) {
    target = {
      kind: 'file',
      ref: remote.remoteBranch,
      refType: 'branch',
      path: file.workingPath,
      ...lines,
    };
  } else {
    const sha =
      file.revision?.sha ?? (await deps.git.run(['rev-parse', 'HEAD'], { cwd: file.root })).trim();
    const pushed = await pushedCommit(deps.git, file.root, remote, sha);
    note = pushed.note;
    target = {
      kind: 'file',
      ref: pushed.sha,
      refType: 'commit',
      path: file.revision?.path ?? file.workingPath,
      ...lines,
    };
  }
  await deliver(buildUrl(remote.repository, target), action, 'this file', remote, note);
}

/**
 * A commit: from a command link or a view ({ root, sha }), or else the commit that last changed
 * the cursor's line.
 */
export async function commitLink(
  deps: RemoteLinkDeps,
  action: LinkAction,
  ref?: { root: string; sha: string },
): Promise<void> {
  let commit = ref;
  if (!commit) {
    const editor = vscode.window.activeTextEditor;
    const documentBlame = editor && (await deps.blame.get(editor.document));
    const line = documentBlame?.blame.lines[editor?.selection.active.line ?? 0];
    if (!documentBlame || !line || line.commit.uncommitted) {
      void vscode.window.showInformationMessage('The line with the cursor has no commit yet.');
      return;
    }
    commit = { root: documentBlame.root, sha: line.commit.sha };
  }
  const remote = await resolveRemote(deps.git, commit.root);
  if (!remote) return;
  const pushed = await isOnRemote(deps.git, commit.root, commit.sha, remote.name);
  const note = pushed
    ? undefined
    : `The commit ${shortSha(commit.sha)} isn’t on ${remote.name} yet: the link works after you push it.`;
  const url = buildUrl(remote.repository, { kind: 'commit', sha: commit.sha });
  await deliver(url, action, `the commit ${shortSha(commit.sha)}`, remote, note);
}

export async function branchLink(deps: RemoteLinkDeps, action: LinkAction): Promise<void> {
  const root = currentRepositoryRoot(deps.gitApi);
  const remote = root && (await resolveRemote(deps.git, root));
  if (!root || !remote) return;
  if (!remote.remoteBranch) {
    const head = remote.branch
      ? ''
      : await deps.git.run(['rev-parse', 'HEAD'], { cwd: root }).catch(() => '');
    void vscode.window.showInformationMessage(
      remote.branch
        ? `The branch ${remote.branch} isn’t on ${remote.name}: publish it first.`
        : detachedSentence(head.trim() || undefined),
    );
    return;
  }
  const url = buildUrl(remote.repository, { kind: 'branch', name: remote.remoteBranch });
  await deliver(url, action, `the branch ${remote.remoteBranch}`, remote);
}

export async function repositoryLink(deps: RemoteLinkDeps, action: LinkAction): Promise<void> {
  const root = currentRepositoryRoot(deps.gitApi);
  const remote = root && (await resolveRemote(deps.git, root));
  if (remote) {
    await deliver(
      buildUrl(remote.repository, { kind: 'repository' }),
      action,
      'the repository',
      remote,
    );
  }
}

/** Compares a branch of the remote (picked) with the current branch's upstream. */
export async function comparisonLink(deps: RemoteLinkDeps, action: LinkAction): Promise<void> {
  const root = currentRepositoryRoot(deps.gitApi);
  const remote = root && (await resolveRemote(deps.git, root));
  if (!root || !remote) return;
  if (!remote.remoteBranch) {
    void vscode.window.showInformationMessage(
      `The current branch isn’t on ${remote.name}: publish it first.`,
    );
    return;
  }
  const prefix = `${remote.name}/`;
  const branches = (await listRefs(deps.git, root))
    .filter((ref) => ref.kind === 'remote' && ref.name.startsWith(prefix))
    .map((ref) => ref.name.slice(prefix.length))
    .filter((name) => name !== remote.remoteBranch);
  const base = await vscode.window.showQuickPick(branches, {
    title: `Compare ${remote.remoteBranch} with…`,
    placeHolder: `Branches on ${remote.name}`,
  });
  if (!base) return;
  const url = buildUrl(remote.repository, { kind: 'compare', base, head: remote.remoteBranch });
  await deliver(url, action, `${base}...${remote.remoteBranch}`, remote);
}
