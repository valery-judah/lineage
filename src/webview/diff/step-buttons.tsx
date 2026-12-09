// The buttons at the left of the diff toolbars, as in PyCharm: ↑ ↓ for the previous and next
// change, then ← 2/5 files → for the previous and next file of the list.
import { plural } from '../../protocol/text';
import { IconButton, ToolGroup } from '../shared/toolbar';
import type { Direction } from './file-steps';

/** ↑ ↓: the previous and next change (Shift+F7, F7). */
export function ChangeSteps({ onStep }: { onStep(direction: Direction): void }) {
  return (
    <ToolGroup>
      <IconButton icon="arrow-up" title="Previous change (Shift+F7)" onClick={() => onStep(-1)} />
      <IconButton icon="arrow-down" title="Next change (F7)" onClick={() => onStep(1)} />
    </ToolGroup>
  );
}

/** ← 2/5 files →: the previous and next file of a list. */
export function FileSteps({
  index,
  count,
  listTitle,
  previous,
  next,
  onStep,
}: {
  /** The file's place in the list, 1 for the first. */
  index: number;
  count: number;
  /** What the list is, shown when pointing at the count. */
  listTitle?: string;
  /** Each button's tooltip, and whether there's a file that way. */
  previous: { title: string; enabled: boolean };
  next: { title: string; enabled: boolean };
  onStep(direction: Direction): void;
}) {
  return (
    <ToolGroup>
      <IconButton
        icon="arrow-left"
        title={previous.title}
        disabled={!previous.enabled}
        onClick={() => onStep(-1)}
      />
      <span className="count tool-count" title={listTitle}>
        {index}/{plural(count, 'file')}
      </span>
      <IconButton
        icon="arrow-right"
        title={next.title}
        disabled={!next.enabled}
        onClick={() => onStep(1)}
      />
    </ToolGroup>
  );
}
