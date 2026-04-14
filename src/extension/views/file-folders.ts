// View as Tree and View as List for the views that list files. Each view has its own switch in
// its title bar; as in VS Code's Source Control view, each workspace keeps its choice, and VS
// Code's scm.defaultViewMode is the one it starts with. In a tree, the files are in the folder
// rows of folder-rows.ts.
import * as vscode from 'vscode';
import type { ViewMode } from '../../protocol/messages';
import { plural } from '../../protocol/text';
import type { FolderNode } from './folder-rows';
import { rowTooltip } from './tooltip';

/**
 * URI scheme of folder rows. VS Code picks a folder's icon by the URI's name; another scheme than
 * "file" keeps the working tree's colors off folders of commits and stashes.
 */
const FOLDER_SCHEME = 'lineage-folder';

/** A folder's row: its icon and name, open at first. */
export function folderItem(node: FolderNode<unknown>): vscode.TreeItem {
  const item = new vscode.TreeItem(node.names.join('/'), vscode.TreeItemCollapsibleState.Expanded);
  item.id = node.id;
  item.resourceUri = vscode.Uri.from({ scheme: FOLDER_SCHEME, path: `/${node.path}` });
  item.iconPath = vscode.ThemeIcon.Folder;
  item.tooltip = rowTooltip({
    title: { icon: 'folder', name: node.path },
    lines: [plural(node.count, 'file')],
  });
  item.contextValue = 'folder';
  return item;
}

const DEFAULT_SETTING = 'scm.defaultViewMode';

/**
 * A view's list or tree: kept in the workspace's state under `key`, which is also the context key
 * that shows the title bar's View as Tree or View as List.
 */
export class ViewModeSwitch implements vscode.Disposable {
  private readonly disposable: vscode.Disposable;

  constructor(
    private readonly key: string,
    private readonly storage: vscode.Memento,
    /** Draws the view again. */
    private readonly changed: () => void,
  ) {
    this.disposable = vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration(DEFAULT_SETTING) || this.stored()) return;
      this.showContext();
      this.changed();
    });
    this.showContext();
  }

  dispose(): void {
    this.disposable.dispose();
  }

  get mode(): ViewMode {
    const stored = this.stored();
    if (stored) return stored;
    const fallback = vscode.workspace.getConfiguration().get<string>(DEFAULT_SETTING);
    return fallback === 'tree' ? 'tree' : 'list';
  }

  async set(mode: ViewMode): Promise<void> {
    await this.storage.update(this.key, mode);
    this.showContext();
    this.changed();
  }

  private stored(): ViewMode | undefined {
    const stored = this.storage.get<string>(this.key);
    return stored === 'list' || stored === 'tree' ? stored : undefined;
  }

  private showContext(): void {
    void vscode.commands.executeCommand('setContext', this.key, this.mode);
  }
}
