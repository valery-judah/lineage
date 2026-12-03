import { describe, expect, it } from 'vitest';
import { indentColumns, wrapsLines } from '../../../src/webview/diff/wrap';

describe('indentColumns', () => {
  it('counts the spaces before the text', () => {
    expect(indentColumns('    return value', 4)).toBe(4);
    expect(indentColumns('return value', 4)).toBe(0);
  });

  it('takes a tab to the next multiple of the tab size', () => {
    expect(indentColumns('\treturn', 4)).toBe(4);
    expect(indentColumns('  \treturn', 4)).toBe(4);
    expect(indentColumns('\t\treturn', 2)).toBe(4);
    expect(indentColumns('\t  return', 8)).toBe(10);
  });

  it('is 0 for a line of only spaces and tabs', () => {
    expect(indentColumns('', 4)).toBe(0);
    expect(indentColumns('    ', 4)).toBe(0);
    expect(indentColumns('\t \t', 4)).toBe(0);
  });
});

describe('wrapsLines', () => {
  const editorWordWrap = { on: false, languages: { markdown: true } };

  it('follows the setting when it is on or off', () => {
    expect(wrapsLines({ wordWrap: 'on', editorWordWrap }, 'typescript')).toBe(true);
    expect(wrapsLines({ wordWrap: 'off', editorWordWrap }, 'markdown')).toBe(false);
  });

  it('follows VS Code for the file’s language when it is inherit', () => {
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap }, 'markdown')).toBe(true);
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap }, 'typescript')).toBe(false);
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap }, undefined)).toBe(false);
    const wraps = { on: true, languages: { 'git-commit': false } };
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap: wraps }, 'python')).toBe(true);
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap: wraps }, 'git-commit')).toBe(false);
  });

  it('ignores names that every object has', () => {
    expect(wrapsLines({ wordWrap: 'inherit', editorWordWrap }, 'constructor')).toBe(false);
  });
});
