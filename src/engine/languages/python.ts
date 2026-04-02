import { isTrailingComma, type LanguageConfig } from './config';

export const python: LanguageConfig = {
  name: 'python',
  grammarFile: 'tree-sitter-python.wasm',
  commentNodeTypes: ['comment'],
  importNodeTypes: ['import_statement', 'import_from_statement', 'future_import_statement'],
  outline: {
    definitions: { function_definition: 'function', class_definition: 'class' },
    wrappers: ['decorated_definition'],
    scopes: ['function_definition', 'lambda'],
  },

  // 'x' and "x" are the same string. Prefixes (f, r, b) and triple quotes still count.
  normalizeToken(type, text) {
    if (type === 'string_start' || type === 'string_end') {
      return { type, label: text.replaceAll("'", '"') };
    }
    return { type, label: text };
  },

  isFormattingToken(node) {
    if (node.type === 'line_continuation') return true;
    if (!isTrailingComma(node)) return false;
    // In a one-element tuple the comma is what makes it a tuple: (x,) is not (x).
    const parent = node.parent;
    if (parent?.type === 'tuple') return parent.children.filter((child) => child.named).length > 1;
    return true;
  },
};
