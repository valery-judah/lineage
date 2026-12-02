// The sizes set by dragging the lines between columns in the diff viewer, on the changes page,
// and in the commit graph (see PaneSizes). They're kept in the extension's global state, so they last between sessions
// without adding settings.
import * as vscode from 'vscode';
import type { PaneSizes } from '../../protocol/messages';
import { validPaneSizes } from '../../protocol/pane-sizes';

const KEY = 'paneSizes';

let storage: vscode.Memento | undefined;
const changes = new vscode.EventEmitter<PaneSizes>();

/** Called on activation with the extension's global state. */
export function storePaneSizesIn(globalState: vscode.Memento): vscode.Disposable {
  storage = globalState;
  return changes;
}

export function readPaneSizes(): PaneSizes {
  return validPaneSizes(storage?.get(KEY));
}

/** Saves the sizes a panel sends after a drag, and sends them to every open panel. */
export async function savePaneSizes(sizes: PaneSizes): Promise<void> {
  const valid = validPaneSizes(sizes);
  await storage?.update(KEY, valid);
  changes.fire(valid);
}

export const onPaneSizesChange = changes.event;
