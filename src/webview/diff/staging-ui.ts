// Staging in the diff viewer: buttons next to each changed block, as in PyCharm with its staging
// area on, and the lines picked with a text selection. Each button copies the block from one side
// to the other: in unstaged changes « stages it (the working copy's version goes into the index)
// and » discards it (the staged version goes back into the file); in staged changes » unstages it
// (HEAD's version goes back into the index). The inline view shows ✓ for stage and ↶ for the
// others.
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { LineSelection, StagingAction, StagingKind } from '../../protocol/messages';
import { SpacerWidget } from './decorations';
import type { Hunk } from './lines';

/** What the viewer does with staging: passed down from the app to each editor. */
export interface StagingControls {
  kind: StagingKind;
  run(action: StagingAction, selection: LineSelection): void;
  /** The picked lines changed; undefined when nothing is picked. */
  onSelect(selection: LineSelection | undefined): void;
}

/**
 * Where a control is drawn for each block, and the lines it acts on: by line number (1-based),
 * and by spacer (`SpacerWidget.line`) for blocks with no lines on that side.
 */
export interface BlockPlaces {
  lines: Map<number, Hunk>;
  spacers: Map<number, Hunk>;
}

export const noPlaces = (): BlockPlaces => ({ lines: new Map(), spacers: new Map() });

/** The view the buttons are in: arrows between the two sides, or ✓ and ↶ in the inline view. */
export type ControlView = 'sideBySide' | 'inline';

/** What a block's button does and how it looks. */
interface ButtonType {
  action: StagingAction;
  /** The text, or a codicon's name when `icon` is set. */
  label: string;
  icon?: boolean;
  title: string;
}

const TITLES: Record<StagingAction, string> = {
  stage: 'Stage this block',
  discard: 'Discard this block (you can undo it in the editor)',
  unstage: 'Unstage this block',
};

function buttonType(action: StagingAction, view: ControlView): ButtonType {
  const title = TITLES[action];
  if (view === 'inline') {
    return action === 'stage'
      ? { action, label: 'check', icon: true, title }
      : { action, label: '↶', title };
  }
  return { action, label: action === 'stage' ? '«' : '»', title };
}

/** A block's button. `lines` is undefined for the invisible copy that sizes the gutter. */
class BlockButton extends GutterMarker {
  constructor(
    readonly lines: Hunk | undefined,
    readonly controls: StagingControls,
    readonly type: ButtonType,
  ) {
    super();
  }

  override eq(other: BlockButton): boolean {
    return (
      other.lines === this.lines &&
      other.controls === this.controls &&
      other.type.action === this.type.action &&
      other.type.label === this.type.label
    );
  }

  override toDOM(): Node {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `cm-diff-block-action ${this.type.action}`;
    button.title = this.type.title;
    button.setAttribute('aria-label', this.type.title);
    if (this.type.icon) {
      const icon = document.createElement('span');
      icon.className = `codicon codicon-${this.type.label}`;
      button.append(icon);
    } else {
      button.textContent = this.type.label;
    }
    if (!this.lines) button.style.visibility = 'hidden';
    // Keep the editor's selection: the button acts on the block, not on the picked lines.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (this.lines) this.controls.run(this.type.action, { ...this.lines });
    });
    return button;
  }
}

function controlGutter(
  places: BlockPlaces,
  controls: StagingControls,
  type: ButtonType,
  side: 'before' | 'after',
): Extension {
  const make = (lines: Hunk | undefined) => new BlockButton(lines, controls, type);
  const byLine = new Map([...places.lines].map(([line, lines]) => [line, make(lines)] as const));
  const bySpacer = new Map(
    [...places.spacers].map(([spacer, lines]) => [spacer, make(lines)] as const),
  );
  return gutter({
    class: `cm-diff-control-gutter cm-diff-${type.action}-gutter`,
    side,
    lineMarker: (view, block) => byLine.get(view.state.doc.lineAt(block.from).number) ?? null,
    widgetMarker: (_view, widget) =>
      widget instanceof SpacerWidget ? (bySpacer.get(widget.line) ?? null) : null,
    initialSpacer: () => make(undefined),
  });
}

/**
 * A gutter with each block's button that takes the old side's version: » discard in unstaged
 * changes, » unstage in staged ones (↶ in the inline view).
 */
export function oldVersionGutter(
  places: BlockPlaces,
  controls: StagingControls,
  view: ControlView,
  side: 'before' | 'after' = 'before',
): Extension {
  const action = controls.kind === 'unstaged' ? 'discard' : 'unstage';
  return controlGutter(places, controls, buttonType(action, view), side);
}

/** A gutter with each block's « stage button (✓ in the inline view), in unstaged changes. */
export function stageGutter(
  places: BlockPlaces,
  controls: StagingControls,
  view: ControlView,
  side: 'before' | 'after' = 'before',
): Extension {
  if (controls.kind !== 'unstaged') return [];
  return controlGutter(places, controls, buttonType('stage', view), side);
}

/** Lines (0-based) covered by the selection; a selection ending at a line start leaves that line out. */
export function selectedLines(state: EditorState): number[] {
  const lines = new Set<number>();
  for (const range of state.selection.ranges) {
    if (range.empty) continue;
    const first = state.doc.lineAt(range.from);
    let last = state.doc.lineAt(range.to);
    if (range.to === last.from && last.number > first.number)
      last = state.doc.line(last.number - 1);
    for (let number = first.number; number <= last.number; number++) lines.add(number - 1);
  }
  return [...lines].sort((a, b) => a - b);
}

/** Calls `onChange` with the selected lines whenever the selection changes. */
export function selectionListener(onChange: (lines: number[]) => void): Extension {
  return EditorView.updateListener.of((update) => {
    if (update.selectionSet) onChange(selectedLines(update.state));
  });
}
