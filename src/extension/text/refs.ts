// A detached HEAD as Lineage shows it in rows, tooltips, and messages. No VS Code imports, so it
// can be tested on its own.
import { shortSha } from '../../protocol/text';

/** "Detached at 142711e": a detached HEAD as the label of a row. */
export function detachedLabel(sha: string): string {
  return `Detached at ${shortSha(sha)}`;
}

/** "detached at 142711e": a detached HEAD among the facts of a row's description. */
export function detachedDescription(sha: string): string {
  return `detached at ${shortSha(sha)}`;
}

/** "HEAD is detached at 142711e.", for tooltips and messages. */
export function detachedSentence(sha: string | undefined): string {
  return sha ? `HEAD is detached at ${shortSha(sha)}.` : 'HEAD is detached.';
}
