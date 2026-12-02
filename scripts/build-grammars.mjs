// Copies the tree-sitter grammars (.wasm) into grammars/, from their npm packages or their
// GitHub releases (see scripts/grammar-sources.mjs). The files in grammars/ are committed, so a
// grammar only changes when this script is re-run.
//
// To update an npm grammar: bump its version in package.json, run `pnpm install`, then
// `pnpm run grammars`. To update a downloaded grammar: change its version and SHA-256 in
// scripts/grammar-sources.mjs, then run `pnpm run grammars`.

import { createHash } from 'node:crypto';
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { npmGrammars, releaseGrammars } from './grammar-sources.mjs';

const require = createRequire(import.meta.url);

await mkdir('grammars/licenses', { recursive: true });

for (const [pkg, files] of Object.entries(npmGrammars)) {
  const pkgDir = dirname(require.resolve(`${pkg}/package.json`));
  const { version } = require(`${pkg}/package.json`);
  for (const file of files) {
    await cp(join(pkgDir, file), join('grammars', file));
    console.log(`${file}  (${pkg}@${version})`);
  }
}

async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

for (const grammar of releaseGrammars) {
  const tag = `v${grammar.version}`;
  for (const [file, sha256] of Object.entries(grammar.files)) {
    const bytes = await download(`${grammar.repository}/releases/download/${tag}/${file}`);
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== sha256) {
      throw new Error(
        `${file} from ${grammar.name} ${tag} has SHA-256 ${actual}; expected ${sha256}`,
      );
    }
    await writeFile(join('grammars', file), bytes);
    console.log(`${file}  (${grammar.name} ${tag}, GitHub release)`);
  }
  const rawBase = grammar.repository.replace(
    'https://github.com/',
    'https://raw.githubusercontent.com/',
  );
  const license = await download(`${rawBase}/${tag}/${grammar.licenseFile}`);
  await writeFile(join('grammars/licenses', `${grammar.name}.txt`), license);
}
