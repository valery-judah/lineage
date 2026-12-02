// Author CodeLens: above each function, method, and class, who wrote most of it. Uses the file's
// cached blame, and the engine's syntax tree for where functions start and end (VS Code's
// document symbols for languages the engine has no grammar for).
import * as vscode from 'vscode';
import type { OutlineItem } from '../../engine/api';
import type { EngineClient } from '../engine-client';
import { isOn } from '../features';
import { log } from '../log';
import type { BlameService } from './blame-service';
import { blockAuthors, blockAuthorsTitle, blockAuthorsTooltip } from './block-authors';

export const AUTHORS_SETTING = 'lineage.codeLens.authors.enabled';

/** Shows file blame for the document the CodeLens is in. */
export const SHOW_FILE_BLAME_COMMAND = 'lineage.codeLens.showFileBlame';

export class AuthorCodeLens implements vscode.CodeLensProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  private readonly disposables: vscode.Disposable[] = [];
  /** The last outline per document, so a blame change doesn't parse the file again. */
  private readonly outlines = new Map<string, { version: number; items: OutlineItem[] }>();

  readonly onDidChangeCodeLenses = this.changed.event;

  constructor(
    private readonly blame: BlameService,
    private readonly engine: EngineClient,
  ) {
    this.disposables.push(
      this.changed,
      blame.onDidChange(() => this.changed.fire()),
      vscode.workspace.onDidCloseTextDocument((document) =>
        this.outlines.delete(document.uri.toString()),
      ),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration(AUTHORS_SETTING) ||
          event.affectsConfiguration('lineage.blame.maxLines')
        ) {
          this.changed.fire();
        }
      }),
    );
  }

  async provideCodeLenses(
    document: vscode.TextDocument,
    token: vscode.CancellationToken,
  ): Promise<vscode.CodeLens[]> {
    if (!isOn(AUTHORS_SETTING) || document.uri.scheme !== 'file') return [];
    const documentBlame = await this.blame.get(document);
    if (!documentBlame || token.isCancellationRequested) return [];
    const { lines, commits } = documentBlame.blame;
    // A file that was never committed: everything is new, so there's no one to name.
    if (![...commits.values()].some((commit) => !commit.uncommitted)) return [];

    const items = await this.outline(document);
    if (token.isCancellationRequested) return [];
    const lenses: vscode.CodeLens[] = [];
    for (const item of items) {
      const block = blockAuthors(
        lines,
        item.startLine,
        item.endLine,
        (line) => line >= document.lineCount || document.lineAt(line).isEmptyOrWhitespace,
        documentBlame.userEmail,
      );
      const title = blockAuthorsTitle(block);
      if (!title) continue;
      lenses.push(
        new vscode.CodeLens(new vscode.Range(item.startLine, 0, item.startLine, 0), {
          title: `$(person) ${title}`,
          tooltip: blockAuthorsTooltip(block),
          command: SHOW_FILE_BLAME_COMMAND,
          arguments: [document.uri],
        }),
      );
    }
    return lenses;
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Functions, methods, and classes of the document's current text. */
  private async outline(document: vscode.TextDocument): Promise<OutlineItem[]> {
    const key = document.uri.toString();
    const cached = this.outlines.get(key);
    if (cached?.version === document.version) return cached.items;
    const version = document.version;
    let items: OutlineItem[];
    try {
      items =
        (await this.engine.request('outline', {
          languageId: document.languageId,
          text: document.getText(),
        })) ?? (await symbolOutline(document.uri));
    } catch (error) {
      log(
        `Outline failed for ${document.uri.fsPath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    }
    this.outlines.set(key, { version, items });
    return items;
  }
}

const CLASS_KINDS = new Set([vscode.SymbolKind.Class]);
const FUNCTION_KINDS = new Set([
  vscode.SymbolKind.Function,
  vscode.SymbolKind.Method,
  vscode.SymbolKind.Constructor,
]);

/**
 * The outline from the language's document symbols, for languages the engine can't parse. Like
 * the engine's: functions inside functions are left out.
 */
async function symbolOutline(uri: vscode.Uri): Promise<OutlineItem[]> {
  const symbols = await vscode.commands.executeCommand<
    (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined
  >('vscode.executeDocumentSymbolProvider', uri);
  const items: OutlineItem[] = [];
  const visit = (
    list: readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[],
    inClass: boolean,
  ) => {
    for (const symbol of list) {
      const range = 'range' in symbol ? symbol.range : symbol.location.range;
      const isClass = CLASS_KINDS.has(symbol.kind);
      const isFunction = FUNCTION_KINDS.has(symbol.kind);
      if (isClass || isFunction) {
        items.push({
          kind: isClass ? 'class' : inClass ? 'method' : 'function',
          name: symbol.name,
          startLine: range.start.line,
          endLine: range.end.line,
        });
      }
      if (!isFunction && 'children' in symbol) visit(symbol.children, inClass || isClass);
    }
  };
  visit(symbols ?? [], false);
  return items.sort((a, b) => a.startLine - b.startLine);
}
