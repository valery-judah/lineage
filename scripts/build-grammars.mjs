// Copies the tree-sitter grammars (.wasm) from their npm packages into grammars/.
// The files in grammars/ are committed, so a grammar only changes when this script is re-run.
// To update a grammar: bump its version in package.json, run `pnpm install`, then `pnpm run grammars`.

import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** npm package → .wasm files it ships */
const grammars = {
  'tree-sitter-typescript': ['tree-sitter-typescript.wasm', 'tree-sitter-tsx.wasm'],
  'tree-sitter-python': ['tree-sitter-python.wasm'],
};

await mkdir('grammars', { recursive: true });

for (const [pkg, files] of Object.entries(grammars)) {
  const pkgDir = dirname(require.resolve(`${pkg}/package.json`));
  const { version } = require(`${pkg}/package.json`);
  for (const file of files) {
    await cp(join(pkgDir, file), join('grammars', file));
    console.log(`${file}  (${pkg}@${version})`);
  }
}
