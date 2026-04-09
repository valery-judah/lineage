import type { CSSProperties } from 'react';
import type { OutlineChange } from '../../protocol/messages';
import { capitalize } from '../../protocol/text';
import { MenuTitle, PopupMenu } from '../shared/PopupMenu';
import { StateMark } from '../shared/states';
import { Icon } from '../shared/toolbar';
import {
  OUTLINE_MARKS,
  outlineKey,
  outlineTag,
  outlineTitle,
  visibleOutline,
} from './outline-items';

const KIND_ICONS: Record<OutlineChange['kind'], string> = {
  function: 'symbol-function',
  method: 'symbol-method',
  class: 'symbol-class',
};

/**
 * Functions, classes, and methods with changes, each a button that shows it in the diff. The
 * icon has the color of the change: green for added, gray for removed, blue for changed, and
 * purple for moved.
 */
export function OutlineList({
  items,
  onPick,
}: {
  items: readonly OutlineChange[];
  onPick(item: OutlineChange): void;
}) {
  return (
    <ul className="outline-list">
      {items.map((item) => {
        const tag = outlineTag(item);
        const mark = tag && OUTLINE_MARKS[tag];
        return (
          <li key={outlineKey(item)}>
            <button
              type="button"
              className={`outline-row outline-${item.status}${tag === 'formatting' ? ' outline-formatting' : ''}`}
              style={{ '--depth': item.depth } as CSSProperties}
              title={outlineTitle(item)}
              onClick={() => onPick(item)}
            >
              <Icon name={KIND_ICONS[item.kind]} />
              <span className="outline-name">
                {item.previousName && (
                  <span className="outline-old-name">{item.previousName} → </span>
                )}
                {item.name}
              </span>
              {tag && mark && <StateMark mark={mark} tone={item.status} title={capitalize(tag)} />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The diff viewer's toolbar button that lists the functions, classes, and methods with changes.
 * Not shown for the line diff, which has no outline.
 */
export function OutlineMenu({
  outline,
  showFormatting,
  onPick,
}: {
  outline: readonly OutlineChange[] | undefined;
  showFormatting: boolean;
  onPick(item: OutlineChange): void;
}) {
  if (!outline) return null;
  const items = visibleOutline(outline, showFormatting);
  return (
    <PopupMenu
      className="tool-button outline-button"
      label={
        <>
          <Icon name="symbol-method" />
          <span>{items.length}</span>
        </>
      }
      title={
        items.length > 0
          ? 'Functions, classes, and methods with changes'
          : 'No function, class, or method has changes'
      }
      disabled={items.length === 0}
    >
      {(close) => (
        <>
          <MenuTitle>Functions, classes, and methods with changes</MenuTitle>
          <OutlineList
            items={items}
            onPick={(item) => {
              close();
              onPick(item);
            }}
          />
        </>
      )}
    </PopupMenu>
  );
}
