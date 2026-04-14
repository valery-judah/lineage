// The places a navigation command found, and the picker that lists them when there's more than
// one, as VS Code's peek view lists them in an editor.
import * as path from 'node:path';
import * as vscode from 'vscode';
import { plural, shortSha } from '../../protocol/text';
import { parseRevisionUri } from '../revisions/revision-documents';

export interface CodeLocation {
  uri: vscode.Uri;
  range: vscode.Range;
}

/** Locations and location links as one kind, without repeats. */
export function toLocations(
  results: readonly (vscode.Location | vscode.LocationLink)[],
): CodeLocation[] {
  const seen = new Set<string>();
  const locations: CodeLocation[] = [];
  for (const result of results) {
    const location =
      'targetUri' in result
        ? { uri: result.targetUri, range: result.targetSelectionRange ?? result.targetRange }
        : { uri: result.uri, range: result.range };
    const key = `${location.uri.toString()}#${location.range.start.line}:${location.range.start.character}`;
    if (seen.has(key)) continue;
    seen.add(key);
    locations.push(location);
  }
  return locations;
}

/** The locations grouped by file, in the order they came, each file's sorted by position. */
export function byFile(locations: readonly CodeLocation[]): [vscode.Uri, CodeLocation[]][] {
  const files = new Map<string, [vscode.Uri, CodeLocation[]]>();
  for (const location of locations) {
    const key = location.uri.toString();
    const file = files.get(key) ?? [location.uri, []];
    file[1].push(location);
    files.set(key, file);
  }
  for (const [, list] of files.values())
    list.sort((a, b) => a.range.start.compareTo(b.range.start));
  return [...files.values()];
}

/**
 * The text of a file's lines, for previews: an open document's, with its unsaved edits, or the
 * file's on disk. Undefined when it can't be read.
 */
export async function fileLines(uri: vscode.Uri): Promise<string[] | undefined> {
  const key = uri.toString();
  const open = vscode.workspace.textDocuments.find((document) => document.uri.toString() === key);
  try {
    const text = open
      ? open.getText()
      : uri.scheme === 'file'
        ? new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))
        : (await vscode.workspace.openTextDocument(uri)).getText();
    return text.split(/\r\n|\r|\n/);
  } catch {
    return undefined;
  }
}

/**
 * Where a file is, for a list: its path from the repository root (or the workspace), and the
 * commit for a file at a commit.
 */
export function locationPath(uri: vscode.Uri, root: string | undefined): string {
  const revision = parseRevisionUri(uri);
  if (revision) return `${revision.path} (${shortSha(revision.sha)})`;
  if (uri.scheme === 'file' && root) {
    const relative = path.relative(root, uri.fsPath);
    if (!relative.startsWith('..') && !path.isAbsolute(relative)) {
      return relative.split(path.sep).join('/');
    }
  }
  return vscode.workspace.asRelativePath(uri);
}

interface PickOptions {
  /** The picker's title, such as "References of parse". */
  title: string;
  /** What one location is, such as "reference", and more than one, "references". */
  noun: string;
  plural: string;
  root: string;
  /** Where the command ran: the location there, if listed, is picked at first. */
  current: vscode.Location;
  /** Shows all of them in the References view, from a button of the picker. */
  showAll?: () => Promise<boolean | undefined>;
}

interface LocationItem extends vscode.QuickPickItem {
  location?: CodeLocation;
}

/** Lists the locations by file, with each one's line, and returns the one picked. */
export async function pickLocation(
  locations: readonly CodeLocation[],
  options: PickOptions,
): Promise<CodeLocation | undefined> {
  const files = byFile(locations);
  const items: LocationItem[] = [];
  let active: LocationItem | undefined;
  for (const [uri, list] of files) {
    const lines = await fileLines(uri);
    items.push({
      label: locationPath(uri, options.root),
      kind: vscode.QuickPickItemKind.Separator,
    });
    for (const location of list) {
      const line = location.range.start.line;
      const text = lines?.[line]?.trim() ?? '';
      const item: LocationItem = {
        label: text === '' ? `Line ${line + 1}` : text.slice(0, 200),
        description: `line ${line + 1}`,
        location,
      };
      if (
        !active &&
        uri.toString() === options.current.uri.toString() &&
        location.range.contains(options.current.range.start)
      ) {
        active = item;
      }
      items.push(item);
    }
  }

  const picker = vscode.window.createQuickPick<LocationItem>();
  picker.title = options.title;
  picker.placeholder = `${plural(locations.length, options.noun, options.plural)} in ${plural(files.length, 'file')}`;
  picker.items = items;
  picker.matchOnDescription = true;
  if (active) picker.activeItems = [active];
  const showAll: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('list-tree'),
    tooltip: 'Show in the References View',
  };
  if (options.showAll) picker.buttons = [showAll];

  return new Promise((resolve) => {
    let picked: CodeLocation | undefined;
    picker.onDidAccept(() => {
      picked = picker.selectedItems[0]?.location;
      picker.hide();
    });
    picker.onDidTriggerButton(() => {
      picker.hide();
      void options.showAll?.();
    });
    picker.onDidHide(() => {
      picker.dispose();
      resolve(picked);
    });
    picker.show();
  });
}
