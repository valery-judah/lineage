// Command-line tool for trying the diff engine on two files.
//
//   pnpm run diff -- <before-file> <after-file> [--language <VS Code language id>] [--json]
//
// The language comes from the file extension unless --language is given.
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { createEngine } from './index';
import { formatDiff } from './render';

const languageByExtension: Record<string, string> = {
  '.py': 'python',
  '.ts': 'typescript',
  '.mts': 'typescript',
  '.cts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.jsx': 'javascriptreact',
  '.scala': 'scala',
  '.sc': 'scala',
  '.sbt': 'scala',
  '.mill': 'scala',
};

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { language: { type: 'string' }, json: { type: 'boolean', default: false } },
});
const [beforePath, afterPath] = positionals;
if (!beforePath || !afterPath) {
  console.error('Usage: pnpm run diff -- <before-file> <after-file> [--language <id>] [--json]');
  process.exit(2);
}

const languageId = values.language ?? languageByExtension[extname(afterPath)] ?? 'plaintext';
const [before, after] = await Promise.all([
  readFile(beforePath, 'utf8'),
  readFile(afterPath, 'utf8'),
]);
// The tool is built into out/, next to the project's grammars/ folder.
const engine = await createEngine({ grammarDir: join(import.meta.dirname, '..', 'grammars') });
const result = await engine.diff(languageId, before, after);

if (values.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  process.stdout.write(formatDiff(result, before, after));
  console.log(`(${result.changes.length} changes, ${result.durationMs.toFixed(1)} ms)`);
}
