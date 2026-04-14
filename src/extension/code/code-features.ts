// VS Code's language features for the code a diff shows: the hover, the highlights of a symbol,
// and Go to Definition and the other navigation commands. Each asks the language providers through
// VS Code's vscode.execute… commands, about the document that has the place (see code-documents).
import * as vscode from 'vscode';
import type {
  CodeAnswer,
  CodeCommand,
  CodeHighlight,
  CodePlace,
  CodeQuery,
  HoverMarkdown,
  TextSpan,
  WebviewToExtension,
} from '../../protocol/messages';
import { gitErrorText as errorText, type GitRunner } from '../git/runner';
import { showError } from '../log';
import {
  type CodeDiff,
  codeDocuments,
  fromPosition,
  type ResolvedPlace,
  resolvePlace,
} from './code-documents';
import { type CodeLocation, pickLocation, toLocations } from './locations';
import { mapSpan } from './position-map';
import { showHierarchy, showLocations } from './symbol-tree';

/** What each command looks for, for its "No … found" note and its picker. */
const COMMANDS: Record<
  CodeCommand,
  { provider: string; noun: string; plural: string; title: string; action: string }
> = {
  definition: {
    action: 'Go to Definition',
    provider: 'vscode.executeDefinitionProvider',
    noun: 'definition',
    plural: 'definitions',
    title: 'Definitions',
  },
  declaration: {
    action: 'Go to Declaration',
    provider: 'vscode.executeDeclarationProvider',
    noun: 'declaration',
    plural: 'declarations',
    title: 'Declarations',
  },
  typeDefinition: {
    action: 'Go to Type Definition',
    provider: 'vscode.executeTypeDefinitionProvider',
    noun: 'type definition',
    plural: 'type definitions',
    title: 'Type Definitions',
  },
  implementation: {
    action: 'Go to Implementations',
    provider: 'vscode.executeImplementationProvider',
    noun: 'implementation',
    plural: 'implementations',
    title: 'Implementations',
  },
  references: {
    action: 'Go to References',
    provider: 'vscode.executeReferenceProvider',
    noun: 'reference',
    plural: 'references',
    title: 'References',
  },
  findAllReferences: {
    action: 'Find All References',
    provider: 'vscode.executeReferenceProvider',
    noun: 'reference',
    plural: 'references',
    title: 'References',
  },
  findAllImplementations: {
    action: 'Find All Implementations',
    provider: 'vscode.executeImplementationProvider',
    noun: 'implementation',
    plural: 'implementations',
    title: 'Implementations',
  },
  callHierarchy: {
    action: 'Show Call Hierarchy',
    provider: 'vscode.prepareCallHierarchy',
    noun: 'call hierarchy',
    plural: 'calls',
    title: 'Callers',
  },
  typeHierarchy: {
    action: 'Show Type Hierarchy',
    provider: 'vscode.prepareTypeHierarchy',
    noun: 'type hierarchy',
    plural: 'types',
    title: 'Subtypes',
  },
};

const NO_REFERENCES_VIEW =
  'This needs VS Code’s References view. Turn on its built-in extension, Reference Search View.';

/** A page's question about its code. */
export type CodeMessage = Extract<WebviewToExtension, { type: 'codeQuery' | 'codeCommand' }>;

/** Answers one panel's code queries and commands. */
export class CodeFeatures {
  /** The command links the last hover may run: VS Code runs only those of trusted Markdown. */
  private hoverLinks = new Set<string>();

  constructor(private readonly git: GitRunner) {}

  /** Answers a page's codeQuery or codeCommand; `diff` is undefined when the page has no folder. */
  async answer(diff: CodeDiff | undefined, message: CodeMessage): Promise<CodeAnswer> {
    if (!diff) return {};
    if (message.type === 'codeQuery') {
      // Queries run as the mouse moves: a language server that fails says nothing.
      return this.query(diff, message.query, message.place).catch(() => ({}));
    }
    return this.command(diff, message.command, message.place).catch((error: unknown) => {
      showError(`Couldn’t run ${COMMANDS[message.command].action}: ${errorText(error)}`, error);
      return {};
    });
  }

  async query(diff: CodeDiff, query: CodeQuery, place: CodePlace): Promise<CodeAnswer> {
    const at = await resolvePlace(this.git, diff, place);
    if (!at) return {};
    const { uri } = at.document;
    if (query === 'hover') {
      const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider',
        uri,
        at.position,
      );
      return this.hoverAnswer(at, hovers ?? []);
    }
    if (query === 'highlights') {
      const highlights = await vscode.commands.executeCommand<vscode.DocumentHighlight[]>(
        'vscode.executeDocumentHighlights',
        uri,
        at.position,
      );
      return { highlights: (highlights ?? []).flatMap((item) => toHighlight(at, item)) };
    }
    const targets = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider',
      uri,
      at.position,
    );
    const first = targets?.[0];
    if (!first) return {};
    const origin =
      ('originSelectionRange' in first && first.originSelectionRange) ||
      at.document.getWordRangeAtPosition(at.position);
    const link = origin && mapSpan(toSpan(origin), at.map.backward);
    return link ? { link } : {};
  }

  /**
   * Runs a command. A result in the diff's own file, on a line a side shows, is shown there (the
   * answer's `show`); others open in the editor.
   */
  async command(diff: CodeDiff, command: CodeCommand, place: CodePlace): Promise<CodeAnswer> {
    const what = COMMANDS[command];
    const at = await resolvePlace(this.git, diff, place);
    if (!at) {
      return {
        note: 'This line isn’t the same in the working tree, so the language server can’t answer for it.',
      };
    }
    const word = at.document.getText(at.document.getWordRangeAtPosition(at.position));
    const notFound = word ? `No ${what.noun} found for “${word}”.` : `No ${what.noun} found.`;
    const location = new vscode.Location(at.document.uri, at.position);

    if (command === 'callHierarchy' || command === 'typeHierarchy') {
      const shown = await showHierarchy(command, location);
      if (shown === undefined) return { note: NO_REFERENCES_VIEW };
      return shown ? {} : { note: notFound };
    }
    if (command === 'findAllReferences' || command === 'findAllImplementations') {
      const shown = await showLocations(what.title, what.provider, location);
      if (shown !== undefined) return shown ? {} : { note: notFound };
      // Without VS Code's References view, the locations are picked from a list.
    }

    const results = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      what.provider,
      at.document.uri,
      at.position,
    );
    const locations = toLocations(results ?? []);
    if (locations.length === 0) return { note: notFound };
    const target =
      locations.length === 1
        ? locations[0]
        : await pickLocation(locations, {
            title: word ? `${what.title} of ${word}` : what.title,
            noun: what.noun,
            plural: what.plural,
            root: diff.root,
            current: location,
            ...(command !== 'definition' &&
              command !== 'declaration' &&
              command !== 'typeDefinition' && {
                showAll: () => showLocations(what.title, what.provider, location),
              }),
          });
    if (!target) return {};
    return this.goTo(diff, at, target);
  }

  /** Shows a location in the diff when a side has its line; else opens it in the editor. */
  private async goTo(diff: CodeDiff, at: ResolvedPlace, target: CodeLocation): Promise<CodeAnswer> {
    const span = toSpan(target.range);
    const targetUri = target.uri.toString();
    // The side the place is on first: the user stays in the version they read.
    const sides =
      at.side === 'before' ? (['before', 'after'] as const) : (['after', 'before'] as const);
    for (const side of sides) {
      for (const candidate of await codeDocuments(this.git, diff, side)) {
        if (candidate.document.uri.toString() !== targetUri) continue;
        const range = mapSpan(span, candidate.map.backward);
        if (range) return { show: { side, range } };
      }
    }
    await vscode.window.showTextDocument(target.uri, {
      selection: target.range,
      viewColumn: vscode.ViewColumn.Active,
    });
    return {};
  }

  private hoverAnswer(at: ResolvedPlace, hovers: vscode.Hover[]): CodeAnswer {
    const parts: HoverMarkdown[] = [];
    const links = new Set<string>();
    let range: TextSpan | undefined;
    for (const hover of hovers) {
      if (!range && hover.range) range = mapSpan(toSpan(hover.range), at.map.backward);
      for (const content of hover.contents) {
        const part = toMarkdown(content);
        if (part.value.trim() === '') continue;
        parts.push(part);
        if (content instanceof vscode.MarkdownString) {
          for (const link of trustedLinks(content)) links.add(link);
        }
      }
    }
    this.hoverLinks = links;
    return parts.length > 0 ? { hover: { parts, ...(range && { range }) } } : {};
  }

  /**
   * Opens a link of a hover: a web page, a file (at a line, with "#L12"), or a command of a
   * trusted hover.
   */
  async openHoverLink(href: string): Promise<void> {
    let uri: vscode.Uri;
    try {
      uri = vscode.Uri.parse(href, true);
    } catch {
      return;
    }
    if (uri.scheme === 'http' || uri.scheme === 'https' || uri.scheme === 'mailto') {
      await vscode.env.openExternal(uri);
    } else if (uri.scheme === 'command') {
      if (!this.hoverLinks.has(href)) return;
      await vscode.commands.executeCommand(uri.path, ...commandArguments(uri.query));
    } else if (uri.scheme === 'file' || uri.scheme === 'lineage-rev') {
      const line = /^L(\d+)(?:,(\d+))?/.exec(uri.fragment);
      const position = line
        ? new vscode.Position(Number(line[1]) - 1, Math.max(0, Number(line[2] ?? 1) - 1))
        : undefined;
      await vscode.window.showTextDocument(uri.with({ fragment: '' }), {
        viewColumn: vscode.ViewColumn.Active,
        ...(position && { selection: new vscode.Range(position, position) }),
      });
    }
  }
}

function toSpan(range: vscode.Range): TextSpan {
  return { start: fromPosition(range.start), end: fromPosition(range.end) };
}

function toHighlight(at: ResolvedPlace, highlight: vscode.DocumentHighlight): CodeHighlight[] {
  const span = mapSpan(toSpan(highlight.range), at.map.backward);
  if (!span) return [];
  const kind =
    highlight.kind === vscode.DocumentHighlightKind.Write
      ? 'write'
      : highlight.kind === vscode.DocumentHighlightKind.Read
        ? 'read'
        : 'text';
  return [{ ...span, kind }];
}

function toMarkdown(content: vscode.MarkdownString | vscode.MarkedString): HoverMarkdown {
  if (typeof content === 'string') return { value: content };
  if (content instanceof vscode.MarkdownString) {
    return {
      value: content.value,
      ...(content.supportThemeIcons && { supportThemeIcons: true }),
      ...(content.supportHtml && { supportHtml: true }),
    };
  }
  // The old form: code in a language.
  const fence = content.value.includes('```') ? '~~~' : '```';
  return { value: `${fence}${content.language}\n${content.value}\n${fence}` };
}

/** The command links of Markdown that VS Code would let run. */
function trustedLinks(markdown: vscode.MarkdownString): string[] {
  const trust = markdown.isTrusted;
  if (!trust) return [];
  const enabled = trust === true ? undefined : new Set(trust.enabledCommands);
  return [...markdown.value.matchAll(/\]\((command:[^)\s]+)/g)].flatMap((match) => {
    const href = match[1] as string;
    const command = href.slice('command:'.length).split('?')[0] as string;
    return !enabled || enabled.has(command) ? [href] : [];
  });
}

/** A command link's arguments: JSON in the query, one value or an array of them. */
function commandArguments(query: string): unknown[] {
  if (!query) return [];
  try {
    const value: unknown = JSON.parse(query);
    return Array.isArray(value) ? value : [value];
  } catch {
    return [];
  }
}
