// The merge, rebase, cherry-pick, revert, or bisect that Git is in the middle of, named the same
// way everywhere. The operation's own name ("cherry-pick") is the word in sentences. No VS Code
// imports, so it can be tested on its own.
import type { Operation } from '../git/worktrees';

const DOING: Record<Operation, string> = {
  merge: 'merging',
  rebase: 'rebasing',
  'cherry-pick': 'cherry-picking',
  revert: 'reverting',
  bisect: 'bisecting',
};

/** "rebasing": the operation among the facts of a row's description. */
export function operationDescription(operation: Operation): string {
  return DOING[operation];
}

/** "A rebase is in progress.", for tooltips and messages. */
export function operationSentence(operation: Operation): string {
  return `A ${operation} is in progress.`;
}

/** "Cherry-Pick": the operation's name in Title Case, for buttons. */
export function operationTitle(operation: Operation): string {
  return operation.replace(
    /(^|-)([a-z])/g,
    (_, start: string, letter: string) => `${start}${letter.toUpperCase()}`,
  );
}
