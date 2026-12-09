// Builds a production .vsix from this checkout and installs it into VS Code, replacing the installed
// copy. Run "Developer: Reload Window" in open VS Code windows afterward to load it.
//
//   node scripts/install-local.mjs                  installs with the `code` command
//   CODE_CLI=code-insiders node scripts/install-local.mjs
//
// CODE_CLI names the editor's command-line tool: code, code-insiders, cursor, or a full path.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const vsix = join(root, `${manifest.name}-${manifest.version}.vsix`);
const cli = process.env.CODE_CLI || 'code';

function run(command, args) {
  console.log(`\n> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.error) {
    console.error(`Couldn't run ${command}: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const vsce = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'vsce.cmd' : 'vsce');
run(vsce, ['package', '--no-dependencies', '--out', vsix]);
run(cli, ['--install-extension', vsix, '--force']);

function git(args) {
  return spawnSync('git', args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
}

// Such as v0.7.0-2-g61d0993: 2 commits after the v0.7.0 tag, at commit 61d0993. "-dirty" at the
// end means the build includes uncommitted changes.
const build = git(['describe', '--tags', '--always', '--dirty']);
const subject = git(['log', '-1', '--format=%s']);
console.log(
  `\nInstalled ${manifest.publisher}.${manifest.name} ${manifest.version}, build ${build} (${subject}).`,
);
console.log('Run "Developer: Reload Window" in open VS Code windows to load it.');
