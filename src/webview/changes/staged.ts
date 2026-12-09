// The mark that says how much of a file's uncommitted change is staged.
import type { StagedCount } from '../../protocol/messages';
import { plural } from '../../protocol/text';

function blocks(count: number): string {
  return plural(count, 'changed block');
}

/**
 * ● when all of the change is staged, ◐ when part of it is, with how much in a sentence for the
 * tooltip; undefined when nothing is.
 */
export function stagedMark(
  count: StagedCount | null | undefined,
): { mark: '●' | '◐'; title: string } | undefined {
  if (!count || (count.staged === 0 && count.partly === 0)) return undefined;
  const partly =
    count.partly === 0
      ? ''
      : count.partly === 1
        ? ' 1 block is partly staged.'
        : ` ${count.partly} blocks are partly staged.`;
  if (count.staged === count.blocks) {
    return {
      mark: '●',
      title:
        count.blocks === 1
          ? 'The changed block is staged.'
          : `All ${blocks(count.blocks)} are staged.`,
    };
  }
  if (count.staged === 0) {
    return {
      mark: '◐',
      title: `Of ${blocks(count.blocks)}, none is staged fully.${partly}`,
    };
  }
  return {
    mark: '◐',
    title: `${count.staged} of ${blocks(count.blocks)} are staged.${partly}`,
  };
}
