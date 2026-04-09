// Builds the extension host code and the diff engine worker into dist/.
// The webview is built separately by Vite (vite.config.ts).
//
//   node esbuild.mjs               development build
//   node esbuild.mjs --production  minified build for packaging
//   node esbuild.mjs --watch       rebuild on change
//   node esbuild.mjs --tests       also build integration tests into out/

import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';

const args = new Set(process.argv.slice(2));
const production = args.has('--production');
const watch = args.has('--watch');
const tests = args.has('--tests');

const require = createRequire(import.meta.url);

/** Copies the tree-sitter runtime and the grammars next to the worker bundle. */
async function copyWasmFiles() {
  await mkdir('dist/grammars', { recursive: true });
  const runtimeWasm = join(dirname(require.resolve('web-tree-sitter')), 'web-tree-sitter.wasm');
  await cp(runtimeWasm, 'dist/web-tree-sitter.wasm');
  for (const file of await readdir('grammars')) {
    if (file.endsWith('.wasm')) await cp(join('grammars', file), join('dist/grammars', file));
  }
}

/** @type {esbuild.BuildOptions} */
const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
};

/** @type {esbuild.BuildOptions[]} */
const builds = [
  {
    ...shared,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'dist/extension.js',
    format: 'cjs',
    external: ['vscode'],
    // Prefer packages' ES module builds: jsonc-parser's default (UMD) build loads its own files
    // with require() calls that esbuild can't follow, so they'd be missing from the bundle.
    mainFields: ['module', 'main'],
  },
  {
    // ESM, because web-tree-sitter finds its files through import.meta.url.
    ...shared,
    entryPoints: ['src/engine/worker.ts'],
    outfile: 'dist/engine-worker.mjs',
    format: 'esm',
    banner: {
      js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
    },
  },
];

if (!production) {
  // Development tools, not part of the extension: the diff engine's command-line tool
  // (`pnpm run diff`), and the engine, theme loaders, merge helpers, graph helpers, and the File
  // History Chart's data as modules for the viewer preview (`pnpm run preview`).
  builds.push(
    {
      ...shared,
      entryPoints: ['src/engine/cli.ts'],
      outfile: 'out/engine-cli.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: ['src/engine/index.ts'],
      outfile: 'out/engine.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: ['src/extension/theme/theme-file.ts'],
      outfile: 'out/theme-file.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: ['src/extension/theme/icon-theme.ts'],
      outfile: 'out/icon-theme.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: ['src/extension/merge/merge-data.ts'],
      outfile: 'out/merge-data.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: ['src/extension/merge/conflict-state.ts'],
      outfile: 'out/conflict-state.mjs',
      format: 'esm',
      packages: 'external',
    },
    {
      ...shared,
      entryPoints: [
        'src/extension/graph/graph-git.ts',
        'src/extension/git/commits.ts',
        'src/extension/views/history-chart-data.ts',
      ],
      outdir: 'out/graph',
      outExtension: { '.js': '.mjs' },
      format: 'esm',
      packages: 'external',
    },
  );
}

if (tests) {
  builds.push({
    ...shared,
    entryPoints: ['test/integration/**/*.test.ts'],
    outdir: 'out/test/integration',
    format: 'cjs',
    external: ['vscode', 'mocha'],
  });
}

// A production build starts from an empty dist/, so no files from development builds (such as
// source maps) end up in the package. Vite empties dist/webview itself.
if (production) await rm('dist', { recursive: true, force: true });

await copyWasmFiles();

if (watch) {
  for (const options of builds) {
    const context = await esbuild.context(options);
    await context.watch();
  }
} else {
  await Promise.all(builds.map((options) => esbuild.build(options)));
}
