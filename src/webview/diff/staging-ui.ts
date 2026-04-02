// Staging in the diff viewer: controls next to each changed block, as in PyCharm, and the lines
// picked with a text selection. A checkbox stages the block (checked in staged changes, where
// clearing it unstages the block); » in the side by side view, or ↶ in the inline view, discards
// it.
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

/** A block's control. `lines` is undefined for the invisible copy that sizes the gutter. */
abstract class BlockControl extends GutterMarker {
  constructor(
    readonly lines: Hunk | undefined,
    readonly controls: StagingControls,
  ) {
    super();
  }

  override eq(other: BlockControl): boolean {
    return (
      other.constructor === this.constructor &&
      other.lines === this.lines &&
      other.controls === this.controls
    );
  }

  abstract render(): HTMLButtonElement;

  abstract action(): StagingAction;

  override toDOM(): Node {
    const button = this.render();
    button.type = 'button';
    if (!this.lines) button.style.visibility = 'hidden';
    // Keep the editor's selection: the control acts on the block, not on the picked lines.
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      if (this.lines) this.controls.run(this.action(), { ...this.lines });
    });
    return button;
  }
}

/** Checked when the block is staged; clicking it stages or unstages the block. */
class StageBox extends BlockControl {
  override action(): StagingAction {
    return this.controls.kind === 'staged' ? 'unstage' : 'stage';
  }

  override render(): HTMLButtonElement {
    const staged = this.controls.kind === 'staged';
    const box = document.createElement('button');
    box.className = `cm-diff-stage-box${staged ? ' checked' : ''}`;
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(staged));
    box.title = staged ? 'Unstage this block' : 'Stage this block';
    if (staged) {
      const check = document.createElement('span');
      check.className = 'codicon codicon-check';
      box.append(check);
    }
    return box;
  }
}

/** Puts back the old version of the block in the file. */
class DiscardButton extends BlockControl {
  constructor(
    lines: Hunk | undefined,
    controls: StagingControls,
    readonly label: string,
  ) {
    super(lines, controls);
  }

  override action(): StagingAction {
    return 'discard';
  }

  override render(): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'cm-diff-discard';
    button.textContent = this.label;
    button.title = 'Discard this block (you can undo it in the editor)';
    return button;
  }
}

function controlGutter(
  places: BlockPlaces,
  make: (lines: Hunk | undefined) => BlockControl,
  className: string,
  side: 'before' | 'after',
): Extension {
  const byLine = new Map([...places.lines].map(([line, lines]) => [line, make(lines)] as const));
  const bySpacer = new Map(
    [...places.spacers].map(([spacer, lines]) => [spacer, make(lines)] as const),
  );
  return gutter({
    class: `cm-diff-control-gutter ${className}`,
    side,
    lineMarker: (view, block) => byLine.get(view.state.doc.lineAt(block.from).number) ?? null,
    widgetMarker: (_view, widget) =>
      widget instanceof SpacerWidget ? (bySpacer.get(widget.line) ?? null) : null,
    initialSpacer: () => make(undefined),
  });
}

/** A gutter with each block's stage checkbox. */
export function stageGutter(
  places: BlockPlaces,
  controls: StagingControls,
  side: 'before' | 'after' = 'before',
): Extension {
  return controlGutter(
    places,
    (lines) => new StageBox(lines, controls),
    'cm-diff-stage-gutter',
    side,
  );
}

/**
 * A gutter with each block's discard button: » in the side by side view (the old version goes
 * across to the new side), ↶ in the inline view. Only unstaged changes can be discarded.
 */
export function discardGutter(
  places: BlockPlaces,
  controls: StagingControls,
  label: '»' | '↶',
  side: 'before' | 'after' = 'before',
): Extension {
  if (controls.kind !== 'unstaged') return [];
  return controlGutter(
    places,
    (lines) => new DiscardButton(lines, controls, label),
    'cm-diff-discard-gutter',
    side,
  );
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
