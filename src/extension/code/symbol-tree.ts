// Results in VS Code's References view, the one Find All References and Show Call Hierarchy fill,
// through the API that its built-in extension (vscode.references-view) gives other extensions.
import * as vscode from 'vscode';
import { plural } from '../../protocol/text';
import { byFile, type CodeLocation, fileLines, locationPath, toLocations } from './locations';

// The API, as the extension's references-view.d.ts has it.
interface SymbolTree {
  setInput(input: SymbolTreeInput<unknown>): void;
}

interface SymbolTreeInput<T> {
  /** Set as the "reference-list.source" context key. */
  readonly contextValue: string;
  readonly title: string;
  /** Where the input came from. */
  readonly location: vscode.Location;
  resolve(): vscode.ProviderResult<SymbolTreeModel<T>>;
  /** The same input at another location, such as when the view runs it again. */
  with(location: vscode.Location): SymbolTreeInput<T>;
}

interface SymbolTreeModel<T> {
  message: string | undefined;
  provider: vscode.TreeDataProvider<T>;
  navigation?: {
    nearest(uri: vscode.Uri, position: vscode.Position): T | undefined;
    next(from: T): T;
    previous(from: T): T;
    location(item: T): vscode.Location | undefined;
  };
}

async function symbolTree(): Promise<SymbolTree | undefined> {
  const extension = vscode.extensions.getExtension<SymbolTree>('vscode.references-view');
  if (!extension) return undefined;
  try {
    return extension.isActive ? extension.exports : await extension.activate();
  } catch {
    return undefined;
  }
}

/** Opens a location in the editor, with its range selected. */
const openCommand = (uri: vscode.Uri, range: vscode.Range): vscode.Command => ({
  command: 'vscode.open',
  title: 'Open',
  arguments: [uri, { selection: range }],
});

// ---- Locations: Find All References, Find All Implementations ----

interface FileNode {
  kind: 'file';
  uri: vscode.Uri;
  locations: LocationNode[];
}

interface LocationNode {
  kind: 'location';
  file: FileNode;
  location: CodeLocation;
}

type LocationsNode = FileNode | LocationNode;

class LocationsInput implements SymbolTreeInput<LocationsNode> {
  readonly contextValue = 'lineage.locations';

  constructor(
    readonly title: string,
    private readonly provider: string,
    readonly location: vscode.Location,
    /** The first resolve's locations, found before the view was shown. */
    private found?: CodeLocation[],
  ) {}

  async resolve(): Promise<SymbolTreeModel<LocationsNode>> {
    const locations =
      this.found ??
      (await findLocations(this.provider, this.location.uri, this.location.range.start));
    this.found = undefined;
    return locationsModel(locations);
  }

  with(location: vscode.Location): LocationsInput {
    return new LocationsInput(this.title, this.provider, location);
  }
}

async function findLocations(
  provider: string,
  uri: vscode.Uri,
  position: vscode.Position,
): Promise<CodeLocation[]> {
  const results = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
    provider,
    uri,
    position,
  );
  return toLocations(results ?? []);
}

function locationsModel(locations: CodeLocation[]): SymbolTreeModel<LocationsNode> {
  const files: FileNode[] = byFile(locations).map(([uri, list]) => {
    const file: FileNode = { kind: 'file', uri, locations: [] };
    file.locations = list.map((location) => ({ kind: 'location', file, location }));
    return file;
  });
  const all = files.flatMap((file) => file.locations);
  const lines = new Map<string, Promise<string[] | undefined>>();
  const linesOf = (uri: vscode.Uri) => {
    const key = uri.toString();
    let loaded = lines.get(key);
    if (!loaded) {
      loaded = fileLines(uri);
      lines.set(key, loaded);
    }
    return loaded;
  };
  const root = (uri: vscode.Uri) => vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath;
  const step = (from: LocationsNode, by: 1 | -1): LocationsNode => {
    const node = from.kind === 'file' ? from.locations[0] : from;
    const index = node ? all.indexOf(node) : -1;
    return all[(index + by + all.length) % all.length] ?? from;
  };

  return {
    message: `${plural(locations.length, 'result')} in ${plural(files.length, 'file')}`,
    provider: {
      getChildren: (node) => (node ? (node.kind === 'file' ? node.locations : []) : files),
      getParent: (node) => (node.kind === 'location' ? node.file : undefined),
      async getTreeItem(node) {
        if (node.kind === 'file') {
          const item = new vscode.TreeItem(node.uri, vscode.TreeItemCollapsibleState.Expanded);
          const where = locationPath(node.uri, root(node.uri));
          const folder = where.includes('/') ? where.slice(0, where.lastIndexOf('/')) : '';
          item.description = folder;
          return item;
        }
        const { uri, range } = node.location;
        const text = (await linesOf(uri))?.[range.start.line] ?? '';
        const indent = text.length - text.trimStart().length;
        const label = text.trim();
        const from = Math.max(0, range.start.character - indent);
        const to = range.isSingleLine
          ? Math.min(label.length, range.end.character - indent)
          : label.length;
        const item = new vscode.TreeItem(
          label === ''
            ? `Line ${range.start.line + 1}`
            : { label, ...(to > from && { highlights: [[from, to] as [number, number]] }) },
        );
        item.command = openCommand(uri, range);
        return item;
      },
    },
    navigation: {
      nearest(uri, position) {
        const file = files.find((candidate) => candidate.uri.toString() === uri.toString());
        if (!file) return all[0];
        return (
          file.locations.find((node) => node.location.range.end.isAfterOrEqual(position)) ??
          file.locations.at(-1)
        );
      },
      next: (from) => step(from, 1),
      previous: (from) => step(from, -1),
      location: (node) =>
        node.kind === 'location'
          ? new vscode.Location(node.location.uri, node.location.range)
          : undefined,
    },
  };
}

/**
 * Shows what `provider` finds at `location` in the References view. Undefined when VS Code has no
 * References view (its extension is turned off); false when nothing was found.
 */
export async function showLocations(
  title: string,
  provider: string,
  location: vscode.Location,
): Promise<boolean | undefined> {
  const tree = await symbolTree();
  if (!tree) return undefined;
  const found = await findLocations(provider, location.uri, location.range.start);
  if (found.length === 0) return false;
  tree.setInput(new LocationsInput(title, provider, location, found));
  return true;
}

// ---- Hierarchies: Show Call Hierarchy (callers), Show Type Hierarchy (subtypes) ----

type HierarchyItem = vscode.CallHierarchyItem | vscode.TypeHierarchyItem;

interface HierarchyNode {
  item: HierarchyItem;
  /** For a caller: where it makes the call. */
  ranges?: readonly vscode.Range[];
}

type HierarchyKind = 'callHierarchy' | 'typeHierarchy';

async function prepare(kind: HierarchyKind, location: vscode.Location): Promise<HierarchyItem[]> {
  const command =
    kind === 'callHierarchy' ? 'vscode.prepareCallHierarchy' : 'vscode.prepareTypeHierarchy';
  const items = await vscode.commands.executeCommand<HierarchyItem[] | HierarchyItem | undefined>(
    command,
    location.uri,
    location.range.start,
  );
  return Array.isArray(items) ? items : items ? [items] : [];
}

async function children(kind: HierarchyKind, node: HierarchyNode): Promise<HierarchyNode[]> {
  if (kind === 'callHierarchy') {
    const calls = await vscode.commands.executeCommand<vscode.CallHierarchyIncomingCall[]>(
      'vscode.provideIncomingCalls',
      node.item,
    );
    return (calls ?? []).map((call) => ({ item: call.from, ranges: call.fromRanges }));
  }
  const types = await vscode.commands.executeCommand<vscode.TypeHierarchyItem[]>(
    'vscode.provideSubtypes',
    node.item,
  );
  return (types ?? []).map((item) => ({ item }));
}

/** The codicon of a kind of symbol: SymbolKind.EnumMember → "symbol-enum-member". */
function symbolIcon(kind: vscode.SymbolKind): vscode.ThemeIcon {
  const name = (vscode.SymbolKind[kind] ?? 'misc').replace(
    /[A-Z]/g,
    (letter, at: number) => `${at > 0 ? '-' : ''}${letter.toLowerCase()}`,
  );
  return new vscode.ThemeIcon(`symbol-${name}`);
}

class HierarchyInput implements SymbolTreeInput<HierarchyNode> {
  readonly contextValue = 'lineage.hierarchy';

  constructor(
    private readonly kind: HierarchyKind,
    readonly title: string,
    readonly location: vscode.Location,
    private found?: HierarchyItem[],
  ) {}

  async resolve(): Promise<SymbolTreeModel<HierarchyNode>> {
    const roots = (this.found ?? (await prepare(this.kind, this.location))).map((item) => ({
      item,
    }));
    this.found = undefined;
    const { kind } = this;
    return {
      message: undefined,
      provider: {
        getChildren: (node) => (node ? children(kind, node) : roots),
        getTreeItem(node) {
          const { item, ranges } = node;
          const treeItem = new vscode.TreeItem(
            item.name,
            roots.includes(node)
              ? vscode.TreeItemCollapsibleState.Expanded
              : vscode.TreeItemCollapsibleState.Collapsed,
          );
          if (item.detail) treeItem.description = item.detail;
          treeItem.iconPath = symbolIcon(item.kind);
          treeItem.command = openCommand(item.uri, ranges?.[0] ?? item.selectionRange);
          return treeItem;
        },
      },
    };
  }

  with(location: vscode.Location): HierarchyInput {
    return new HierarchyInput(this.kind, this.title, location);
  }
}

/**
 * Shows the callers, or the subtypes, of the symbol at `location` in the References view. Undefined
 * when VS Code has no References view; false when the symbol has no hierarchy.
 */
export async function showHierarchy(
  kind: HierarchyKind,
  location: vscode.Location,
): Promise<boolean | undefined> {
  const tree = await symbolTree();
  if (!tree) return undefined;
  const found = await prepare(kind, location);
  const first = found[0];
  if (!first) return false;
  const title = `${kind === 'callHierarchy' ? 'Callers' : 'Subtypes'} of ${first.name}`;
  tree.setInput(new HierarchyInput(kind, title, location, found));
  return true;
}
