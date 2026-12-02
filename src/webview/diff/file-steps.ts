// F7 past the last change (Shift+F7 before the first) in a diff opened from a list of files: the
// first press says what's next, a second press opens that file.
import type { FileListPosition } from '../../protocol/messages';

export type Direction = 1 | -1;

export type PastEndStep =
  /** Nothing to do: the diff isn't part of a list, or moving on is turned off. */
  | { kind: 'none' }
  /** Show `text`; the next press in the same direction opens the file. */
  | { kind: 'note'; text: string }
  /** Open the next (1) or previous (-1) file of the list. */
  | { kind: 'open'; direction: Direction };

function fileName(filePath: string): string {
  return filePath.slice(filePath.lastIndexOf('/') + 1);
}

/**
 * What a press does when the diff has no change left in `direction`. `noted` is the direction
 * of the note on screen, if any: a second press in that direction opens the file.
 */
export function stepPastEnd(
  list: FileListPosition | undefined,
  direction: Direction,
  noted: Direction | undefined,
  enabled: boolean,
): PastEndStep {
  if (!list || !enabled) return { kind: 'none' };
  const target = direction === 1 ? list.nextPath : list.previousPath;
  if (target === undefined) {
    return {
      kind: 'note',
      text:
        direction === 1
          ? 'No more changes in the last file.'
          : 'No earlier changes in the first file.',
    };
  }
  if (noted === direction) return { kind: 'open', direction };
  const position = `file ${list.index + direction} of ${list.count}`;
  return {
    kind: 'note',
    text:
      direction === 1
        ? `No more changes in this file. F7 or ↓ again opens ${fileName(target)} (${position}).`
        : `No earlier changes in this file. Shift+F7 or ↑ again opens ${fileName(target)} (${position}).`,
  };
}
