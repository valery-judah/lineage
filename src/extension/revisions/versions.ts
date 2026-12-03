// The versions that pages compare, as the data the webviews name them from (see Version in
// protocol/messages.ts). No VS Code imports, so it can be tested on its own.
import type { CommitVersion, Version } from '../../protocol/messages';
import { isFullSha } from '../../protocol/text';
import type { GitRunner } from '../git/runner';

/** A commit, with the facts that aren't empty. */
export function commitVersion(
  sha: string,
  facts: {
    subject?: string | undefined;
    author?: string | undefined;
    ago?: string | undefined;
  } = {},
): CommitVersion {
  return {
    kind: 'commit',
    sha,
    ...(facts.subject && { subject: facts.subject }),
    ...(facts.author && { author: facts.author }),
    ...(facts.ago && { ago: facts.ago }),
  };
}

/** HEAD, with the branch it's on, or with its commit when HEAD is detached. */
export async function headVersion(git: GitRunner, root: string): Promise<Version> {
  const branch = await git.run(['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: root }).then(
    (output) => output.trim(),
    () => '',
  );
  if (branch) return { kind: 'head', branch };
  // A repository with no commits has no HEAD commit either.
  const sha = await git.run(['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root }).then(
    (output) => output.trim(),
    () => '',
  );
  return sha ? { kind: 'head', sha } : { kind: 'head' };
}

/**
 * What a name from a picker or a view stands for: HEAD, a branch, a remote branch, a tag, or a
 * commit. A name Git can't find is taken as a branch.
 */
export async function refVersion(git: GitRunner, root: string, ref: string): Promise<Version> {
  if (ref === 'HEAD') return headVersion(git, root);
  if (isFullSha(ref)) return commitVersion(ref);
  const run = (args: string[]) =>
    git.run(args, { cwd: root }).then(
      (output) => output.trim(),
      () => '',
    );
  const [full, head] = await Promise.all([
    run(['rev-parse', '--symbolic-full-name', ref]),
    run(['symbolic-ref', '--quiet', 'HEAD']),
  ]);
  if (full.startsWith('refs/heads/')) {
    return { kind: 'branch', name: ref, ...(full === head && { current: true }) };
  }
  if (full.startsWith('refs/remotes/')) return { kind: 'remote', name: ref };
  if (full.startsWith('refs/tags/')) return { kind: 'tag', name: ref };
  const sha = await run(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return sha ? commitVersion(sha) : { kind: 'branch', name: ref };
}
