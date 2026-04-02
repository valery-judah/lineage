// Packs the test repos (see make-test-repos.mjs) into lineage-test-repos-<version>.tar.gz, for
// trying Lineage and showing it on a computer that doesn't have this project. The Release
// workflow attaches the archive to each release.
//
//   node scripts/pack-test-repos.mjs [output-folder]      (default: the current folder)
//
// The second worktree of the history repo is left out: Git links worktrees with absolute paths,
// so it wouldn't work after unpacking somewhere else. README.txt in the archive says how to add
// it back.

import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { devNull, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const outDir = resolve(process.argv[2] ?? '.');
const manifest = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'));
const folder = `${manifest.name}-test-repos`;
const archive = join(outDir, `${folder}-${manifest.version}.tar.gz`);
const repository = (manifest.repository?.url ?? '').replace(/^git\+/, '').replace(/\.git$/, '');

const README = `Test repositories for Lineage ${manifest.version}

Git repositories for trying Lineage (${repository}) and showing it.
Open a folder in VS Code with Lineage installed. To start over after changing a repository,
unpack the archive again.

  structure-diff   every case of the structure diff: the old versions committed on main, the new
                   ones as uncommitted changes and as a commit on the "after" branch
  history          blame, file history with a rename, a formatting commit that blame skips, tags,
                   a stale branch, ahead of and behind its remote, stashes, and staged, unstaged,
                   and untracked changes (src/textkit/strings.py shows most of them)
  graph            develop, feature, release, and hotfix branches with merges, a rebase, a revert,
                   a cherry-pick, and a merge with a resolved conflict
  file-chart       one file changed about 50 times by four people over two years
                   (src/ledger/report.py), for the File History Chart
  merge-conflict   a merge in progress: content conflicts, a modify/delete conflict, a clean file
  rebase-conflict  a rebase stopped on a conflict
  edge-cases       spaces and non-ASCII in file names, a symlink, a binary file, missing final
                   newlines, a mode change, a submodule, a detached HEAD
  empty            no commits yet
  history-origin.git
                   the remote of the history repo, and the submodule of edge-cases

The history repo also has feature/search checked out in a second worktree where it was made. Git
links worktrees with absolute paths, so the archive leaves it out. To add it back, run this in
the folder that holds the repositories:

  git -C history worktree add ../history-worktree feature/search
`;

const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
  });

const work = await mkdtemp(join(tmpdir(), 'lineage-test-repos-'));
try {
  const repos = join(work, folder);
  execFileSync(process.execPath, [join(projectRoot, 'scripts/make-test-repos.mjs'), repos], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  await rm(join(repos, 'history-worktree'), { recursive: true, force: true });
  git(join(repos, 'history'), 'worktree', 'prune');
  await rm(join(repos, '.made-by-make-test-repos'), { force: true });
  await writeFile(join(repos, 'README.txt'), README);
  // COPYFILE_DISABLE keeps macOS's tar from adding "._" files with file attributes.
  execFileSync('tar', ['-czf', archive, '-C', work, folder], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
  });
  console.log(archive);
} finally {
  await rm(work, { recursive: true, force: true });
}
