// Where the tree-sitter grammars in grammars/ come from. scripts/build-grammars.mjs copies or
// downloads them, and scripts/third-party-notices.mjs lists their licenses.

/** npm packages in devDependencies → the .wasm files they ship. */
export const npmGrammars = {
  'tree-sitter-typescript': ['tree-sitter-typescript.wasm', 'tree-sitter-tsx.wasm'],
  'tree-sitter-python': ['tree-sitter-python.wasm'],
};

/**
 * Grammars downloaded from their GitHub releases, for grammars whose npm package is out of date.
 * Each .wasm file has the SHA-256 that GitHub lists for the release asset; the download fails
 * when the file doesn't match. The license file is saved as grammars/licenses/<name>.txt.
 */
export const releaseGrammars = [
  {
    name: 'tree-sitter-scala',
    version: '0.26.14',
    license: 'MIT',
    repository: 'https://github.com/tree-sitter/tree-sitter-scala',
    licenseFile: 'LICENSE',
    files: {
      'tree-sitter-scala.wasm': 'ad2a586a7f8d0ef83b4d2d51bbb06ab1e79e509bc2c81c8accb78f25fa295f3b',
    },
  },
];
