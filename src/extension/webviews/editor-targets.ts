// Which versions of a diff the viewer can open in the editor, and the commit each one is at. No
// VS Code imports, so it can be tested on its own.
import type { DiffInput, DiffSide, EditorTargets, Version } from '../../protocol/messages';
import type { GitRunner } from '../git/runner';

/**
 * The full name Git knows a version's commit by, for the versions that are commits: a commit,
 * HEAD, a branch, a remote branch, a tag, or a stash Lineage can name. Undefined for the others.
 */
export function commitName(version: Version): string | undefined {
  switch (version.kind) {
    case 'commit':
      return version.sha;
    case 'head':
      return version.sha ?? 'HEAD';
    case 'branch':
      return `refs/heads/${version.name}`;
    case 'remote':
      return `refs/remotes/${version.name}`;
    case 'tag':
      return `refs/tags/${version.name}`;
    case 'stash':
      return version.name;
    default:
      return undefined;
  }
}

/** True when the side has the file, in the working tree or in a commit. */
export function canOpenSide(side: DiffSide): boolean {
  if (side.missing) return false;
  return side.version.kind === 'workingTree' || commitName(side.version) !== undefined;
}

/** The working tree is a side of the diff that has the file. */
export function workingTreeSide(input: DiffInput): 'before' | 'after' | undefined {
  if (input.after.version.kind === 'workingTree' && !input.after.missing) return 'after';
  if (input.before.version.kind === 'workingTree' && !input.before.missing) return 'before';
  return undefined;
}

/**
 * True when the new side is the working tree's file, so the viewer can edit it, when the panel
 * also follows the file's document.
 */
export function canEditNewSide(input: DiffInput): boolean {
  return input.after.version.kind === 'workingTree' && !input.after.missing;
}

/**
 * The versions the viewer can open. `onDisk`: the file is in the working tree, which a diff of two
 * commits can't tell.
 */
export function editorTargets(input: DiffInput, onDisk: boolean): EditorTargets {
  return {
    workingTree: onDisk || workingTreeSide(input) !== undefined,
    before: canOpenSide(input.before),
    after: canOpenSide(input.after),
  };
}

/** The commit `name` (from `commitName`) points to. Throws Git's error when it can't find it. */
export async function resolveCommit(git: GitRunner, root: string, name: string): Promise<string> {
  const output = await git.run(['rev-parse', '--verify', '--end-of-options', `${name}^{commit}`], {
    cwd: root,
  });
  return output.trim();
}
