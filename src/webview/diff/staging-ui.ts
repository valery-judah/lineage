// Staging in the diff viewer: buttons next to each changed block (stage, discard, unstage), and
// the lines picked with a text selection.
import type { EditorState, Extension } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { LineSelection, StagingAction, StagingKind } from '../../protocol/messages';
import type { Hunk } from './lines';

/** What the viewer does with staging: passed down from the app to each editor. */
export interface StagingControls {
  kind: StagingKind;
  run(action: StagingAction, selection: LineSelection): void;
  /** The picked lines changed; undefined when nothing is picked. */
  onSelect(selection: LineSelection | undefined): void;
}

const BUTTONS: Record<StagingKind, { action: StagingAction; label: string; title: string }[]> = {
  unstaged: [
    { action: 'stage', label: '+', title: 'Stage this block' },
    { action: 'discard', label: '↶', title: 'Discard this block (you can undo it in the editor)' },
  ],
  staged: [{ action: 'unstage', label: '−', title: 'Unstage this block' }],
};

class BlockButtons extends GutterMarker {
  constructor(
    /** Undefined for the invisible copy that sizes the gutter. */
    readonly lines: Hunk | undefined,
    readonly controls: StagingControls,
  ) {
    super();
  }

  override eq(other: BlockButtons): boolean {
    return other.lines === this.lines && other.controls === this.controls;
  }

  override toDOM(): Node {
    const element = document.createElement('span');
    element.className = 'cm-diff-block-buttons';
    if (!this.lines) element.style.visibility = 'hidden';
    for (const { action, label, title } of BUTTONS[this.controls.kind]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = title;
      button.className = `cm-diff-block-button ${action}`;
      // Keep the editor's selection: the button acts on the block, not on the picked lines.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        if (this.lines) this.controls.run(action, { ...this.lines });
      });
      element.append(button);
    }
    return element;
  }
}

/**
 * A gutter with the block buttons, on the first line of each block. `blocks` maps a line number
 * (1-based, in this editor) to what the buttons act on.
 */
export function blockGutter(blocks: Map<number, Hunk>, controls: StagingControls): Extension {
  const markers = new Map(
    [...blocks].map(([line, lines]) => [line, new BlockButtons(lines, controls)] as const),
  );
  return gutter({
    class: 'cm-diff-block-gutter',
    lineMarker(view, block) {
      return markers.get(view.state.doc.lineAt(block.from).number) ?? null;
    },
    initialSpacer: () => new BlockButtons(undefined, controls),
  });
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
