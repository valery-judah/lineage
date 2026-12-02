// Syntax highlighting with Shiki: the TextMate grammars VS Code uses, colored with the user's
// VS Code theme. Grammars load on demand, one file each.
import { type Extension, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view';
import {
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
  type LanguageRegistration,
} from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { SyntaxTheme } from '../../protocol/messages';

type GrammarModule = Promise<{ default: LanguageRegistration[] }>;

/** VS Code language ID → grammar. */
const grammars: Record<string, () => GrammarModule> = {
  python: () => import('shiki/langs/python.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  typescriptreact: () => import('shiki/langs/tsx.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  javascriptreact: () => import('shiki/langs/jsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsonc: () => import('shiki/langs/jsonc.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  dockerfile: () => import('shiki/langs/dockerfile.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
};

/** Files with more lines than this aren't highlighted, to keep the viewer responsive. */
export const MAX_HIGHLIGHT_LINES = 30_000;

let highlighter: Promise<HighlighterCore> | undefined;
const loadedGrammars = new Map<string, Promise<string>>();
const loadedThemes = new Map<string, Promise<string>>();

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  return highlighter;
}

/** Loads the grammar for a language. Resolves to Shiki's name for it, or undefined if there's none. */
function loadGrammar(shiki: HighlighterCore, languageId: string): Promise<string> | undefined {
  const load = grammars[languageId];
  if (!load) return undefined;
  let loaded = loadedGrammars.get(languageId);
  if (!loaded) {
    loaded = load().then(async (module) => {
      await shiki.loadLanguage(...module.default);
      // A grammar file lists the grammars it embeds first and its own grammar last.
      return (module.default.at(-1) as LanguageRegistration).name;
    });
    loadedGrammars.set(languageId, loaded);
  }
  return loaded;
}

/** Loads the theme. Without one (it couldn't be read), uses VS Code's default light or dark theme. */
function loadTheme(shiki: HighlighterCore, theme: SyntaxTheme | null): Promise<string> {
  const key = theme ? JSON.stringify(theme) : `default-${isLightPage() ? 'light' : 'dark'}`;
  let loaded = loadedThemes.get(key);
  if (!loaded) {
    const name = `theme-${loadedThemes.size}`;
    loaded = (async () => {
      if (theme) {
        await shiki.loadTheme({ ...theme, name, type: theme.type, tokenColors: theme.tokenColors });
      } else {
        const module = isLightPage()
          ? await import('shiki/themes/light-plus.mjs')
          : await import('shiki/themes/dark-plus.mjs');
        await shiki.loadTheme({ ...module.default, name });
      }
      return name;
    })();
    loadedThemes.set(key, loaded);
  }
  return loaded;
}

/** VS Code marks the webview's body with the kind of theme in use. */
function isLightPage(): boolean {
  const classes = document.body.classList;
  return classes.contains('vscode-light') || classes.contains('vscode-high-contrast-light');
}

export interface TokenRun {
  from: number;
  to: number;
  className: string;
}

/** Lines colored per step. Between steps the browser gets a turn, so scrolling stays smooth. */
const LINES_PER_STEP = 400;

export interface HighlightOptions {
  /** Called with all runs colored so far: after the first step (the top of the file) and at the end. */
  onRuns(runs: TokenRun[]): void;
  /** Checked between steps; return true to stop (the panes were replaced). */
  isCancelled(): boolean;
}

/**
 * Colors `code` (lines joined with "\n") in steps. Does nothing when the language has no grammar
 * or the file is too large.
 */
export async function highlight(
  code: string,
  languageId: string,
  theme: SyntaxTheme | null,
  options: HighlightOptions,
): Promise<void> {
  const shiki = await getHighlighter();
  const grammar = loadGrammar(shiki, languageId);
  if (!grammar) return;
  const [lang, themeName] = await Promise.all([grammar, loadTheme(shiki, theme)]);
  const lines = code.split('\n');
  if (lines.length > MAX_HIGHLIGHT_LINES || options.isCancelled()) return;

  const defaultColor = shiki.getTheme(themeName).fg.toLowerCase();
  const runs: TokenRun[] = [];
  let state: GrammarState | undefined;
  let offset = 0;
  for (let first = 0; first < lines.length; first += LINES_PER_STEP) {
    const chunk = lines.slice(first, first + LINES_PER_STEP).join('\n');
    const tokens = shiki.codeToTokensBase(chunk, {
      lang,
      theme: themeName,
      ...(state && { grammarState: state }),
    });
    state = shiki.getLastGrammarState(tokens);
    for (const line of tokens) {
      for (const token of line) {
        const color = token.color?.toLowerCase();
        const fontStyle = token.fontStyle ?? 0;
        if ((!color || color === defaultColor) && fontStyle <= 0) continue;
        const from = offset + token.offset;
        const to = from + token.content.length;
        if (to > from) runs.push({ from, to, className: tokenClass(color, fontStyle) });
      }
    }
    offset += chunk.length + 1;

    const done = first + LINES_PER_STEP >= lines.length;
    if (first === 0 || done) options.onRuns(runs);
    if (done) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (options.isCancelled()) return;
  }
}

// One CSS class per color and font style, defined in a <style> element, so CodeMirror can merge
// neighbouring marks of the same class.
const classes = new Map<string, string>();
let styleSheet: HTMLStyleElement | undefined;

function tokenClass(color: string | undefined, fontStyle: number): string {
  const key = `${color ?? ''}|${fontStyle}`;
  let className = classes.get(key);
  if (!className) {
    className = `cm-syntax-${classes.size}`;
    classes.set(key, className);
    const rules = [
      color && `color: ${color}`,
      fontStyle & 1 && 'font-style: italic',
      fontStyle & 2 && 'font-weight: bold',
      fontStyle & 4 && 'text-decoration: underline',
      fontStyle & 8 && 'text-decoration: line-through',
    ].filter(Boolean);
    styleSheet ??= document.head.appendChild(document.createElement('style'));
    styleSheet.textContent += `.${className} { ${rules.join('; ')} }\n`;
  }
  return className;
}

const setSyntax = StateEffect.define<DecorationSet>();

const syntaxField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    let next = value.map(transaction.changes);
    for (const effect of transaction.effects) if (effect.is(setSyntax)) next = effect.value;
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export const syntaxExtension: Extension = syntaxField;

const marks = new Map<string, Decoration>();

/** Replaces the syntax colors shown in `view`. */
export function applySyntax(view: EditorView, runs: readonly TokenRun[]): void {
  const ranges = runs.map((run) => {
    let mark = marks.get(run.className);
    if (!mark) {
      mark = Decoration.mark({ class: run.className });
      marks.set(run.className, mark);
    }
    return mark.range(run.from, run.to);
  });
  view.dispatch({ effects: setSyntax.of(Decoration.set(ranges, true)) });
}
