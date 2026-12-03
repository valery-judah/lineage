import { describe, expect, it } from 'vitest';
import { indentColumns } from '../../../src/webview/diff/wrap';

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
