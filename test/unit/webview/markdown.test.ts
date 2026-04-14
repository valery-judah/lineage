import { describe, expect, it } from 'vitest';
import { renderInline, renderMarkdown } from '../../../src/webview/shared/markdown';

const inline = (text: string, options = {}) => renderInline(text, options);

describe('renderMarkdown', () => {
  it('renders a TypeScript hover: a code block, then the docs', () => {
    const hover = [
      '```typescript',
      'function parse(text: string): Token<"a" | "b">[]',
      '```',
      'Splits *text* into tokens.',
      '',
      '*@param* `text` — what to split',
    ].join('\n');
    expect(renderMarkdown(hover)).toBe(
      '<pre data-lang="typescript"><code>function parse(text: string): Token&lt;&quot;a&quot; | &quot;b&quot;&gt;[]</code></pre>' +
        '<p>Splits <em>text</em> into tokens.</p>' +
        '<p><em>@param</em> <code>text</code> — what to split</p>',
    );
  });

  it('escapes HTML everywhere', () => {
    expect(renderMarkdown('<script>alert(1)</script> & <b>x</b>')).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;b&gt;x&lt;/b&gt;</p>',
    );
    expect(renderMarkdown('```\n<img src=x onerror=alert(1)>\n```')).toBe(
      '<pre><code>&lt;img src=x onerror=alert(1)&gt;</code></pre>',
    );
  });

  it('keeps a few tags without attributes when the hover allows HTML', () => {
    expect(renderMarkdown('a<br>b <b>c</b> <img src=x>', { html: true })).toBe(
      '<p>a<br>b <b>c</b> &lt;img src=x&gt;</p>',
    );
    // A tag with attributes is text; the lone </b> left after it does nothing in the page.
    expect(renderMarkdown('<b onclick="x()">c</b>', { html: true })).toBe(
      '<p>&lt;b onclick=&quot;x()&quot;&gt;c</b></p>',
    );
  });

  it('renders headings, rules, quotes, and code fenced with tildes', () => {
    expect(renderMarkdown('# Title\n---\n> quoted *text*\n\n~~~py\nx = 1\n~~~')).toBe(
      '<h1>Title</h1><hr><blockquote><p>quoted <em>text</em></p></blockquote>' +
        '<pre data-lang="py"><code>x = 1</code></pre>',
    );
  });

  it('renders tight, loose, nested, and numbered lists', () => {
    expect(renderMarkdown('- one\n- two\n  - inner')).toBe(
      '<ul><li>one</li><li>two<ul><li>inner</li></ul></li></ul>',
    );
    expect(renderMarkdown('- one\n\n- two')).toBe(
      '<ul><li><p>one</p></li><li><p>two</p></li></ul>',
    );
    expect(renderMarkdown('3. three\n4. four')).toBe(
      '<ol start="3"><li>three</li><li>four</li></ol>',
    );
  });

  it('joins a paragraph’s lines, and breaks them after two spaces or a backslash', () => {
    expect(renderMarkdown('one\ntwo  \nthree\\\nfour')).toBe('<p>one\ntwo<br>three<br>four</p>');
  });

  it('closes a code block at the end of the text', () => {
    expect(renderMarkdown('```ts\nlet x')).toBe('<pre data-lang="ts"><code>let x</code></pre>');
  });
});

describe('renderInline', () => {
  it('renders emphasis as CommonMark does', () => {
    expect(inline('**bold** and *em* and ***both***')).toBe(
      '<strong>bold</strong> and <em>em</em> and <em><strong>both</strong></em>',
    );
    expect(inline('~~gone~~')).toBe('<del>gone</del>');
    expect(inline('a * b * c')).toBe('a * b * c');
  });

  it('leaves underscores inside names alone', () => {
    expect(inline('snake_case_name and _em_')).toBe('snake_case_name and <em>em</em>');
  });

  it('renders code spans with any number of backticks', () => {
    expect(inline('`a` ``b ` c`` `unclosed')).toBe('<code>a</code> <code>b ` c</code> `unclosed');
    expect(inline('`*not em*`')).toBe('<code>*not em*</code>');
  });

  it('links only to the schemes hovers use', () => {
    expect(inline('[docs](https://example.com/a_b "Docs")')).toBe(
      '<a href="https://example.com/a_b" title="Docs">docs</a>',
    );
    expect(inline('[run](command:_typescript.openJsDocLink?%5B%5D)')).toBe(
      '<a href="command:_typescript.openJsDocLink?%5B%5D">run</a>',
    );
    expect(inline('[bad](javascript:alert(1))')).toBe('bad');
    expect(inline('<https://example.com>')).toBe(
      '<a href="https://example.com">https://example.com</a>',
    );
    expect(inline('![logo](https://example.com/logo.png)')).toBe('logo');
  });

  it('keeps entities and escaped characters', () => {
    expect(inline('a&nbsp;b &amp; c & d \\*e\\*')).toBe('a&nbsp;b &amp; c &amp; d *e*');
  });

  it('turns $(name) into a codicon only when the hover asks for it', () => {
    expect(inline('$(symbol-class) Parser', { themeIcons: true })).toBe(
      '<span class="codicon codicon-symbol-class"></span> Parser',
    );
    expect(inline('$(sync~spin)', { themeIcons: true })).toBe(
      '<span class="codicon codicon-sync codicon-modifier-spin"></span>',
    );
    expect(inline('$(symbol-class)')).toBe('$(symbol-class)');
  });
});
