// Prints the notes for a GitHub release: how to install the .vsix, then the version's section of
// CHANGELOG.md. The Release workflow runs it; it fails when the changelog has no such section.
//
//   node scripts/release-notes.mjs            the version in package.json
//   node scripts/release-notes.mjs 0.2.0

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = process.argv[2] ?? manifest.version;

/** The text under "## <version>" (the heading may go on, as in "## 0.2.0 (2026-12-02)"). */
function changelogSection(changelog, version) {
  const lines = changelog.split('\n');
  const start = lines.findIndex(
    (line) => line === `## ${version}` || line.startsWith(`## ${version} `),
  );
  if (start < 0) return undefined;
  const next = lines.findIndex((line, index) => index > start && line.startsWith('## '));
  return lines
    .slice(start + 1, next < 0 ? undefined : next)
    .join('\n')
    .trim();
}

const changes = changelogSection(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), version);
if (!changes) {
  console.error(`CHANGELOG.md has no "## ${version}" section.`);
  process.exit(1);
}

const vsix = `${manifest.name}-${version}.vsix`;
const testRepos = `${manifest.name}-test-repos-${version}.tar.gz`;
const repository = (manifest.repository?.url ?? '').replace(/^git\+/, '').replace(/\.git$/, '');
const vscodeVersion = (manifest.engines?.vscode ?? '').replace(/^\^/, '').replace(/\.0$/, '');

const notes = `## Installing

1. Download \`${vsix}\` from the assets below.
2. In VS Code, open the Extensions view, click **…** at the top, and choose **Install from VSIX…**. Or run:

   \`\`\`bash
   code --install-extension ${vsix}
   \`\`\`

3. Reload any VS Code windows that were already open.

The same file works on macOS, Windows, and Linux. It needs VS Code ${vscodeVersion} or later, Git 2.30 or later, and VS Code's built-in Git extension turned on.

## Test repositories

\`${testRepos}\` has Git repositories for trying Lineage and showing it: blame and file history, a commit graph, a merge and a rebase stopped on conflicts, every case of the structure diff, and files with unusual names. Unpack it, then open one of its folders in VS Code; \`README.txt\` says what each one shows. To start over, unpack it again.

## Changes

${changes}

The [user guide](${repository}/blob/v${version}/docs/user-guide.md) describes each feature in full.
`;

process.stdout.write(notes);
