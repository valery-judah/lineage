// Reads how much of each file's uncommitted change is staged.
import type { StagedCount } from '../../protocol/messages';
import type { GitRunner } from '../git/runner';
import { stagedCounts } from './staged-blocks';

/** Options that keep `git diff` output the same whatever the user's Git settings are. */
const DIFF_ARGS = [
  'diff',
  '-U0',
  '--no-color',
  '--no-ext-diff',
  '--no-renames',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

/**
 * The staged counts of every file with uncommitted changes, by path relative to the root. Empty
 * when the repository has no commit yet.
 */
export async function readStagedCounts(
  git: GitRunner,
  root: string,
): Promise<Map<string, StagedCount>> {
  try {
    const [headToWorkingTree, headToIndex, indexToWorkingTree] = await Promise.all([
      git.run([...DIFF_ARGS, 'HEAD', '--'], { cwd: root }),
      git.run([...DIFF_ARGS, '--cached', 'HEAD', '--'], { cwd: root }),
      git.run([...DIFF_ARGS, '--'], { cwd: root }),
    ]);
    return stagedCounts(headToWorkingTree, headToIndex, indexToWorkingTree);
  } catch {
    return new Map();
  }
}
