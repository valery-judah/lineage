import { isTrailingComma, type LanguageConfig } from './config';

export const typescript: LanguageConfig = {
  name: 'typescript',
  grammarFile: 'tree-sitter-typescript.wasm',
  commentNodeTypes: ['comment'],
  importNodeTypes: ['import_statement'],
  outline: {
    definitions: {
      function_declaration: 'function',
      generator_function_declaration: 'function',
      method_definition: 'function',
      class_declaration: 'class',
      abstract_class_declaration: 'class',
    },
    namedValues: ['variable_declarator', 'public_field_definition'],
    functionValues: ['arrow_function', 'function_expression', 'function', 'generator_function'],
    wrappers: ['export_statement', 'lexical_declaration', 'variable_declaration'],
    scopes: [
      'function_declaration',
      'generator_function_declaration',
      'method_definition',
      'arrow_function',
      'function_expression',
      'function',
      'generator_function',
    ],
  },

  // Single and double quotes are the same string.
  normalizeToken(type, text) {
    if (type === "'") return { type: '"', label: '"' };
    return { type, label: text };
  },

  // Semicolons are optional (automatic semicolon insertion); trailing commas are allowed everywhere.
  isFormattingToken(node) {
    return node.type === ';' || isTrailingComma(node);
  },

  interchangeableTypes: [
    [
      'function_declaration',
      'function_expression',
      'arrow_function',
      'generator_function',
      'generator_function_declaration',
    ],
    ['variable_declaration', 'lexical_declaration'],
  ],
};

/** TSX also parses JavaScript and JSX, because the TypeScript grammar is built on the JavaScript one. */
export const tsx: LanguageConfig = {
  ...typescript,
  name: 'tsx',
  grammarFile: 'tree-sitter-tsx.wasm',
};
