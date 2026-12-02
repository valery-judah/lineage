// Writes dist/ThirdPartyNotices.txt: the license of every npm package whose code goes into the .vsix.
// That is each package in `dependencies` (bundled into dist/), the packages they depend on,
// and the tree-sitter grammars that grammars/ is copied from or built on.
// `pnpm run build:prod` runs it, so the file matches the installed versions.

import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = process.argv[2] ?? join(root, 'dist', 'ThirdPartyNotices.txt');

/** The packages that scripts/build-grammars.mjs copies .wasm files from. */
const grammarPackages = ['tree-sitter-typescript', 'tree-sitter-python'];

/** Finds a package's folder the way Node does: in node_modules of `fromDir` or of a folder above it. */
function findPackage(name, fromDir) {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(candidate)) return realpathSync(dirname(candidate));
    if (dirname(dir) === dir) return undefined;
  }
}

const packages = new Map(); // "name@version" → { name, version, dir, manifest }

/**
 * Adds a package and the packages it depends on.
 * For a grammar package only other grammars count: the .wasm file is built from them,
 * and its other dependencies only build the native Node module, which isn't shipped.
 */
function add(name, fromDir, optional, grammar = false) {
  // Type packages hold no code.
  if (name.startsWith('@types/')) return;
  const dir = findPackage(name, fromDir);
  if (!dir) {
    if (optional) return;
    throw new Error(`Can't find the package ${name} from ${fromDir}`);
  }
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const key = `${manifest.name}@${manifest.version}`;
  if (packages.has(key)) return;
  packages.set(key, { name: manifest.name, version: manifest.version, dir, manifest });
  const deps = [
    ...Object.keys(manifest.dependencies ?? {}).map((dep) => [dep, false]),
    ...Object.keys(manifest.optionalDependencies ?? {}).map((dep) => [dep, true]),
  ];
  for (const [dep, depOptional] of deps) {
    if (grammar && !dep.startsWith('tree-sitter-')) continue;
    add(dep, dir, depOptional, grammar);
  }
}

const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
for (const name of Object.keys(own.dependencies ?? {})) add(name, root, false);
for (const name of grammarPackages) add(name, root, false, true);

function licenseText(dir) {
  const files = readdirSync(dir)
    .filter((file) => /^(licen[cs]e|copying|notice)(\.(md|txt))?$/i.test(file))
    .sort();
  return files.map((file) => readFileSync(join(dir, file), 'utf8').trim()).join('\n\n');
}

function homepage(manifest) {
  const repo =
    typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
  return manifest.homepage ?? repo?.replace(/^git\+/, '').replace(/\.git$/, '');
}

const sections = [...packages.values()]
  .sort((a, b) => a.name.localeCompare(b.name))
  .map(({ name, version, dir, manifest }) => {
    const text = licenseText(dir);
    if (!text)
      throw new Error(`${name}@${version} has no license file; add its license text by hand`);
    const lines = [`${name} ${version}`, `License: ${manifest.license ?? 'see below'}`];
    const url = homepage(manifest);
    if (url) lines.push(url);
    return `${lines.join('\n')}\n\n${text}`;
  });

const rule = `\n\n${'-'.repeat(72)}\n\n`;
const header = [
  `${own.displayName} includes the following third-party software.`,
  'Each one is listed with its version and license.',
].join('\n');

writeFileSync(out, `${header}${rule}${sections.join(rule)}\n`);
console.log(`Wrote ${packages.size} licenses to ${out}`);
