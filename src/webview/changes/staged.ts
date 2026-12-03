// The tag that says how much of a file's uncommitted change is staged.
import type { StagedCount } from '../../protocol/messages';
import { plural } from '../../protocol/text';

function blocks(count: number): string {
  return plural(count, 'changed block');
}

/** "2 of 5 staged", "staged", or "partly staged", with a tooltip; undefined when nothing is. */
export function stagedTag(
  count: StagedCount | null | undefined,
): { text: string; title: string } | undefined {
  if (!count || (count.staged === 0 && count.partly === 0)) return undefined;
  const partly =
    count.partly === 0
      ? ''
      : count.partly === 1
        ? ' 1 block is partly staged.'
        : ` ${count.partly} blocks are partly staged.`;
  if (count.staged === count.blocks) {
    return {
      text: 'staged',
      title:
        count.blocks === 1
          ? 'The changed block is staged.'
          : `All ${blocks(count.blocks)} are staged.`,
    };
  }
  if (count.staged === 0) {
    return {
      text: 'partly staged',
      title: `Of ${blocks(count.blocks)}, none is staged fully.${partly}`,
    };
  }
  return {
    text: `${count.staged} of ${count.blocks} staged`,
    title: `${count.staged} of ${blocks(count.blocks)} are staged.${partly}`,
  };
}
