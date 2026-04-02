import { isTrailingComma, type LanguageConfig } from './config';

/** Scala 2 and Scala 3, including Scala 3's indentation syntax. */
export const scala: LanguageConfig = {
  name: 'scala',
  grammarFile: 'tree-sitter-scala.wasm',
  commentNodeTypes: ['comment', 'block_comment'],
  importNodeTypes: ['import_declaration'],
  outline: {
    definitions: {
      function_definition: 'function',
      // A `def` without a body, in a trait or an abstract class.
      function_declaration: 'function',
      class_definition: 'class',
      object_definition: 'class',
      trait_definition: 'class',
      enum_definition: 'class',
      package_object: 'class',
    },
    // `val f = (x: Int) => …`
    namedValues: ['val_definition', 'var_definition'],
    functionValues: ['lambda_expression'],
    // Annotations and modifiers are inside the definition node.
    wrappers: [],
    scopes: ['function_definition', 'lambda_expression'],
  },

  // Semicolons at the end of a line are optional, trailing commas are allowed before a closing
  // bracket on the next line, and Scala 3's `end` markers are optional.
  // There's no quote rule: 'x' is a Char, and "x" is a String.
  isFormattingToken(node) {
    return node.type === ';' || isTrailingComma(node) || node.type === 'end_marker';
  },

  interchangeableTypes: [['val_definition', 'var_definition', 'given_definition']],
};
