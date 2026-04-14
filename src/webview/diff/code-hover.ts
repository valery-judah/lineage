// The hover's content: the Markdown of each part, with its code blocks colored as the diff's code.
import type { HoverMarkdown, SyntaxTheme } from '../../protocol/messages';
import { renderMarkdown } from '../shared/markdown';
import { postMessage } from '../shared/vscode-api';
import { highlight, type TokenRun } from './syntax';

/** The theme the diff colors its code with; the hovers' code blocks use it too. */
let theme: SyntaxTheme | null = null;

export function setHoverTheme(next: SyntaxTheme | null | undefined): void {
  theme = next ?? null;
}

/** Names of languages in code blocks that aren't VS Code's language IDs. */
const LANGUAGE_IDS: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  jsx: 'javascriptreact',
  py: 'python',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  rs: 'rust',
  golang: 'go',
  'c++': 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  yml: 'yaml',
};

export function hoverDom(parts: readonly HoverMarkdown[]): HTMLElement {
  const dom = document.createElement('div');
  dom.className = 'code-hover';
  for (const part of parts) {
    const section = document.createElement('div');
    section.className = 'code-hover-part';
    // The renderer escapes all text, so the HTML has only the tags it made.
    section.innerHTML = renderMarkdown(part.value, {
      ...(part.supportThemeIcons && { themeIcons: true }),
      ...(part.supportHtml && { html: true }),
    });
    dom.append(section);
  }
  // Links open through the extension, which runs only the commands VS Code would.
  dom.addEventListener('click', (event) => {
    const link = (event.target as Element).closest('a');
    if (!link) return;
    event.preventDefault();
    event.stopPropagation();
    const href = link.getAttribute('href');
    if (href) postMessage({ type: 'openHoverLink', href });
  });
  for (const pre of dom.querySelectorAll<HTMLElement>('pre[data-lang]')) void colorBlock(pre);
  return dom;
}

async function colorBlock(pre: HTMLElement): Promise<void> {
  const code = pre.querySelector('code');
  const name = pre.dataset.lang?.toLowerCase();
  if (!code || !name) return;
  const text = code.textContent ?? '';
  let runs: readonly TokenRun[] = [];
  await highlight(text, LANGUAGE_IDS[name] ?? name, theme, {
    onRuns: (colored) => {
      runs = colored.slice();
    },
    isCancelled: () => false,
  });
  if (runs.length > 0) code.replaceChildren(...colored(text, runs));
}

/** The text as nodes: the colored runs in spans, the rest as plain text. */
function colored(text: string, runs: readonly TokenRun[]): Node[] {
  const nodes: Node[] = [];
  let at = 0;
  for (const run of runs) {
    if (run.from > at) nodes.push(document.createTextNode(text.slice(at, run.from)));
    const span = document.createElement('span');
    span.className = run.className;
    span.textContent = text.slice(run.from, run.to);
    nodes.push(span);
    at = run.to;
  }
  if (at < text.length) nodes.push(document.createTextNode(text.slice(at)));
  return nodes;
}
