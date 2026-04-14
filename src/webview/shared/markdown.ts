// Markdown to HTML for the hovers of language servers: paragraphs, headings, lists, quotes, code
// blocks, rules, and inline code, links, emphasis, and VS Code's $(icon) marks. All other text is
// escaped, so the HTML has only the tags made here. Code blocks come out as
// <pre data-lang="…"><code>, for the page to color.

export interface MarkdownOptions {
  /** `$(name)` is a codicon. */
  themeIcons?: boolean;
  /** A few HTML tags without attributes are kept, such as <br> and <b>. */
  html?: boolean;
}

/** Link schemes that hovers may use; other links show as text. */
const LINK_SCHEMES = /^(https?|mailto|command|file|lineage-rev):/i;

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderMarkdown(source: string, options: MarkdownOptions = {}): string {
  return renderBlocks(source.replace(/\r\n?/g, '\n').split('\n'), options);
}

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?(.*)$/;
const ITEM = /^( {0,3})([-*+]|(\d{1,9})[.)])([ \t]+(.*))?$/;

function startsBlock(line: string): boolean {
  return (
    FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line)
  );
}

function renderBlocks(lines: readonly string[], options: MarkdownOptions): string {
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim() === '') {
      i++;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const indent = (fence[1] as string).length;
      const marker = fence[2] as string;
      const lang = fence[3] ?? '';
      const code: string[] = [];
      i++;
      while (i < lines.length) {
        const next = lines[i] as string;
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(next);
        if (
          close &&
          (close[1] as string)[0] === marker[0] &&
          (close[1] as string).length >= marker.length
        ) {
          i++;
          break;
        }
        code.push(next.replace(new RegExp(`^ {0,${indent}}`), ''));
        i++;
      }
      const langAttribute = lang ? ` data-lang="${escapeHtml(lang)}"` : '';
      out.push(`<pre${langAttribute}><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      const level = (heading[1] as string).length;
      out.push(`<h${level}>${renderInline(heading[2] ?? '', options)}</h${level}>`);
      i++;
      continue;
    }

    if (RULE.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && (lines[i] as string).trim() !== '') {
        const match = QUOTE.exec(lines[i] as string);
        quoted.push(match ? (match[1] as string) : (lines[i] as string));
        i++;
      }
      out.push(`<blockquote>${renderBlocks(quoted, options)}</blockquote>`);
      continue;
    }

    const item = ITEM.exec(line);
    if (item) {
      i = renderList(lines, i, options, out);
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length) {
      const next = lines[i] as string;
      if (next.trim() === '' || (paragraph.length > 0 && startsBlock(next))) break;
      paragraph.push(next);
      i++;
    }
    out.push(`<p>${renderInline(paragraph.join('\n').trim(), options)}</p>`);
  }
  return out.join('');
}

/** Renders the list that starts at line `start`; returns the line after it. */
function renderList(
  lines: readonly string[],
  start: number,
  options: MarkdownOptions,
  out: string[],
): number {
  const first = ITEM.exec(lines[start] as string) as RegExpExecArray;
  const ordered = first[3] !== undefined;
  const marker = (first[2] as string).slice(-1);
  const items: string[][] = [];
  let i = start;
  let loose = false;
  while (i < lines.length) {
    const match = ITEM.exec(lines[i] as string);
    if (!match || (match[3] !== undefined) !== ordered || (match[2] as string).slice(-1) !== marker)
      break;
    // The item's text starts after its marker; lines indented as far belong to it.
    const contentIndent = (match[1] as string).length + (match[2] as string).length + 1;
    const content = [match[5] ?? ''];
    i++;
    while (i < lines.length) {
      const next = lines[i] as string;
      if (next.trim() === '') {
        const after = lines[i + 1];
        if (after !== undefined && after.length - after.trimStart().length >= contentIndent) {
          content.push('');
          loose = true;
          i++;
          continue;
        }
        break;
      }
      const indent = next.length - next.trimStart().length;
      if (indent >= contentIndent) content.push(next.slice(contentIndent));
      else if (!startsBlock(next)) content.push(next.trimStart());
      else break;
      i++;
    }
    items.push(content);
    // A blank line between items makes the list loose; the next item must follow at once.
    if (i < lines.length && (lines[i] as string).trim() === '' && ITEM.test(lines[i + 1] ?? '')) {
      loose = true;
      i++;
    }
  }
  const tag = ordered ? 'ol' : 'ul';
  const number = Number(first[3]);
  const startAttribute = ordered && number !== 1 ? ` start="${number}"` : '';
  const rendered = items.map((content) => {
    const html = renderBlocks(content, options);
    // A tight list's items show their text without paragraph spacing.
    return `<li>${loose ? html : html.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`;
  });
  out.push(`<${tag}${startAttribute}>${rendered.join('')}</${tag}>`);
  return i;
}

// ---- Inline ----

const PUNCTUATION = /[!-/:-@[-`{-~\p{P}\p{S}]/u;
const isSpace = (char: string | undefined) => char === undefined || /\s/.test(char);
const isPunctuation = (char: string | undefined) => char !== undefined && PUNCTUATION.test(char);

/** A run of *, _, or ~ that may open or close emphasis. */
interface Delimiter {
  kind: 'delimiter';
  char: string;
  /** Characters not used for emphasis yet. */
  count: number;
  /** The run's first length, for the rule of 3. */
  length: number;
  canOpen: boolean;
  canClose: boolean;
  /** Tags written after the run's characters (opening) or before them (closing). */
  open: string[];
  close: string[];
}

type Piece = { kind: 'html'; html: string } | Delimiter;

const KEPT_TAGS = /^<\/?(b|i|em|strong|code|br|sub|sup|s|del|kbd|p|hr)\s*\/?>/i;

export function renderInline(text: string, options: MarkdownOptions): string {
  const pieces: Piece[] = [];
  const html = (value: string) => pieces.push({ kind: 'html', html: value });
  let i = 0;
  while (i < text.length) {
    const char = text[i] as string;
    const rest = text.slice(i);

    if (char === '\\') {
      const next = text[i + 1];
      if (next === '\n') {
        html('<br>');
        i += 2;
        continue;
      }
      if (next !== undefined && /[!-/:-@[-`{-~]/.test(next)) {
        html(escapeHtml(next));
        i += 2;
        continue;
      }
    }

    if (char === '`') {
      const run = /^`+/.exec(rest)?.[0] as string;
      const close = findCodeEnd(text, i + run.length, run.length);
      if (close >= 0) {
        let code = text.slice(i + run.length, close).replace(/\n/g, ' ');
        if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1);
        html(`<code>${escapeHtml(code)}</code>`);
        i = close + run.length;
      } else {
        html(run);
        i += run.length;
      }
      continue;
    }

    if (char === '!' && text[i + 1] === '[') {
      const link = parseLink(text, i + 1);
      if (link) {
        // Images can't load in the page; their text stands in for them.
        html(renderInline(link.label, options));
        i = link.end;
        continue;
      }
    }

    if (char === '[') {
      const link = parseLink(text, i);
      if (link) {
        const label = renderInline(link.label, options);
        if (LINK_SCHEMES.test(link.href)) {
          const title = link.title ? ` title="${escapeHtml(link.title)}"` : '';
          html(`<a href="${escapeHtml(link.href)}"${title}>${label}</a>`);
        } else {
          html(label);
        }
        i = link.end;
        continue;
      }
    }

    if (char === '<') {
      const auto = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(rest);
      if (auto && LINK_SCHEMES.test(auto[1] as string)) {
        const href = escapeHtml(auto[1] as string);
        html(`<a href="${href}">${href}</a>`);
        i += auto[0].length;
        continue;
      }
      const tag = options.html ? KEPT_TAGS.exec(rest) : null;
      if (tag) {
        html(tag[0].toLowerCase().replace(/\s+/g, ''));
        i += tag[0].length;
        continue;
      }
    }

    if (char === '&') {
      const entity = /^&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/.exec(rest);
      if (entity) {
        html(entity[0]);
        i += entity[0].length;
        continue;
      }
    }

    if (char === '$' && options.themeIcons) {
      const icon = /^\$\(([a-z0-9-]+)((?:~[a-z]+)*)\)/.exec(rest);
      if (icon) {
        const modifiers = (icon[2] ?? '')
          .split('~')
          .filter(Boolean)
          .map((modifier) => ` codicon-modifier-${modifier}`)
          .join('');
        html(`<span class="codicon codicon-${icon[1]}${modifiers}"></span>`);
        i += icon[0].length;
        continue;
      }
    }

    if (char === '*' || char === '_' || char === '~') {
      const run = new RegExp(`^\\${char}+`).exec(rest)?.[0] as string;
      const before = text[i - 1];
      const after = text[i + run.length];
      const leftFlanking =
        !isSpace(after) && (!isPunctuation(after) || isSpace(before) || isPunctuation(before));
      const rightFlanking =
        !isSpace(before) && (!isPunctuation(before) || isSpace(after) || isPunctuation(after));
      const underscore = char === '_';
      pieces.push({
        kind: 'delimiter',
        char,
        count: run.length,
        length: run.length,
        canOpen: leftFlanking && (!underscore || !rightFlanking || isPunctuation(before)),
        canClose: rightFlanking && (!underscore || !leftFlanking || isPunctuation(after)),
        open: [],
        close: [],
      });
      i += run.length;
      continue;
    }

    if (char === '\n') {
      // Two spaces before a line break make a hard break.
      const last = pieces.at(-1);
      if (last?.kind === 'html' && / {2,}$/.test(last.html)) {
        last.html = last.html.replace(/ +$/, '');
        html('<br>');
      } else {
        html('\n');
      }
      i++;
      continue;
    }

    // Plain text up to the next character that may mean something.
    const plain = /^[^\\`![<&$*_~\n]+/.exec(rest)?.[0] ?? char;
    html(escapeHtml(plain));
    i += plain.length;
  }

  matchEmphasis(pieces);
  return pieces
    .map((piece) =>
      piece.kind === 'html'
        ? piece.html
        : `${piece.close.join('')}${piece.char.repeat(piece.count)}${piece.open.join('')}`,
    )
    .join('');
}

/** The index of the closing backtick run of exactly `length`, or -1. */
function findCodeEnd(text: string, from: number, length: number): number {
  const pattern = /`+/g;
  pattern.lastIndex = from;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (match[0].length === length) return match.index;
  }
  return -1;
}

/** A link at `[`: its text, where it goes, and the index after it. */
function parseLink(
  text: string,
  start: number,
): { label: string; href: string; title?: string; end: number } | undefined {
  let depth = 0;
  let close = -1;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') {
      i++;
    } else if (char === '`') {
      const run = /^`+/.exec(text.slice(i))?.[0] as string;
      const end = findCodeEnd(text, i + run.length, run.length);
      if (end >= 0) i = end + run.length - 1;
    } else if (char === '[') {
      depth++;
    } else if (char === ']') {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0 || text[close + 1] !== '(') return undefined;
  const destination =
    /^\(\s*(?:<([^<>\n]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:\s+("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^)\\]|\\.)*\)))?\s*\)/.exec(
      text.slice(close + 1),
    );
  if (!destination) return undefined;
  const href = (destination[1] ?? destination[2] ?? '').replace(/\\([!-/:-@[-`{-~])/g, '$1');
  const title = destination[3]?.slice(1, -1);
  return {
    label: text.slice(start + 1, close),
    href,
    ...(title !== undefined && { title }),
    end: close + 1 + destination[0].length,
  };
}

/** Pairs the delimiter runs into emphasis, as CommonMark does, and records their tags. */
function matchEmphasis(pieces: Piece[]): void {
  const delimiters = pieces.filter((piece): piece is Delimiter => piece.kind === 'delimiter');
  for (let c = 0; c < delimiters.length; c++) {
    const closer = delimiters[c] as Delimiter;
    if (!closer.canClose) continue;
    while (closer.count > 0) {
      let opener: Delimiter | undefined;
      let o = c - 1;
      for (; o >= 0; o--) {
        const candidate = delimiters[o] as Delimiter;
        if (candidate.char !== closer.char || !candidate.canOpen || candidate.count === 0) continue;
        if (closer.char === '~') {
          if (candidate.count !== closer.count || closer.count > 2) continue;
        } else if (
          (candidate.canClose || closer.canOpen) &&
          (candidate.length + closer.length) % 3 === 0 &&
          !(candidate.length % 3 === 0 && closer.length % 3 === 0)
        ) {
          continue;
        }
        opener = candidate;
        break;
      }
      if (!opener) break;
      // Runs between the two can't pair across them anymore.
      for (let between = o + 1; between < c; between++) {
        const inner = delimiters[between] as Delimiter;
        inner.canOpen = false;
        inner.canClose = false;
      }
      const tag =
        closer.char === '~' ? 'del' : opener.count >= 2 && closer.count >= 2 ? 'strong' : 'em';
      const used = closer.char === '~' ? closer.count : tag === 'strong' ? 2 : 1;
      opener.count -= used;
      closer.count -= used;
      opener.open.unshift(`<${tag}>`);
      closer.close.push(`</${tag}>`);
    }
  }
}
