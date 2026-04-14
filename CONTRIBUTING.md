# Contributing

## Development setup

Needs Node.js 22.12 or later, Git 2.30 or later, and pnpm 12. If pnpm isn't installed, `npx -y pnpm@12.25.1` runs it without installing it; the commands below then start with `npx -y pnpm@12.25.1` in place of `pnpm`.

```bash
pnpm install
pnpm run build
```

## Commands

| Command                                               | What it does                                                                              |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `pnpm run build`                                      | Build the extension, the engine worker, and the webview into `dist/`                      |
| `pnpm run watch:extension` / `pnpm run watch:webview` | Rebuild on save                                                                           |
| `pnpm run typecheck`                                  | Type-check every part                                                                     |
| `pnpm run lint` / `pnpm run format`                   | Check / fix lint and formatting (Biome)                                                   |
| `pnpm test`                                           | Unit tests (Vitest)                                                                       |
| `pnpm run test:integration`                           | Build everything, then run tests inside VS Code. The first run downloads VS Code.         |
| `pnpm run grammars`                                   | Copy the tree-sitter grammars from their npm packages or GitHub releases into `grammars/` |
| `pnpm run package`                                    | Build a production `.vsix` (see [publishing](docs/publishing.md))                         |
| `pnpm run install-local`                              | Build a production `.vsix` and install it into VS Code; then reload VS Code windows       |
| `docker build --output type=local,dest=. .`           | Run every check and build the `.vsix` in Docker, the way CI does                          |
| `pnpm run test-repos`                                 | Rebuild the test Git repos in `test/repos/` (see below)                                   |
| `pnpm run test-repos:pack`                            | Pack the test repos into `lineage-test-repos-<version>.tar.gz` (see below)                |
| `pnpm run diff -- <old> <new>`                        | Run the diff engine on two files and print the changes                                    |
| `pnpm run compare-pycharm [case ...]`                 | Compare PyCharm's diff with Lineage's on the diff cases (see below)                       |
| `pnpm run preview`                                    | Show the webviews in a browser at http://localhost:5180 (see below)                       |

## Running the extension

Open this folder in VS Code and press F5. A second VS Code window opens with the extension loaded. Open a TypeScript or Python file from a Git repository there, and run **Lineage: Compare with HEAD** from the Command Palette.

To try blame on a repository with useful history, build the test repos (`pnpm run test-repos`) and start the **Run Extension (history test repo)** launch configuration instead: it opens `test/repos/history`, which has three authors, a renamed file, a reformatting commit listed in `.git-blame-ignore-revs`, and uncommitted changes. `src/textkit/strings.py` shows all of them.

Webview code is loaded when a panel opens, so after changing it, rebuild and reload the window that runs the extension.

## Test repos

`pnpm run test-repos` builds Git repos in `test/repos/` (not committed) for trying the extension and comparing it with other Git tools. The list of repos and what each one contains is at the top of `scripts/make-test-repos.mjs`. The diff cases and their expected results are in `test/fixtures/diff/README.md`.

`pnpm run compare-pycharm` runs PyCharm's own diff code on the diff cases and prints its blocks and colored words next to Lineage's. It needs PyCharm or IntelliJ IDEA installed, and finds it in `~/Applications` or `/Applications`, or through `PYCHARM_HOME`. [docs/pycharm-diff.md](docs/pycharm-diff.md) explains how PyCharm's diff works and what the comparison found.

Commands that change a test repo (merges, rebases, staging) leave it changed. Run `pnpm run test-repos` again to start over.

The script needs only Node.js and Git, so it builds the same repos on another computer: clone this repository and run `node scripts/make-test-repos.mjs <folder>`. Each release also has them as `lineage-test-repos-<version>.tar.gz`, for trying Lineage or showing it on a computer without Node.js: unpack it and open a folder in VS Code. `pnpm run test-repos:pack` makes the same archive. It leaves out the history repo's second worktree, since Git links worktrees with absolute paths; `README.txt` in the archive says how to add it back. The repos' remote and submodule use relative paths, so they work wherever the archive is unpacked.

## Webview preview

`pnpm run preview` serves the webviews outside VS Code, for working on them in a browser. Run `pnpm run build` first, and restart the preview after changing the engine, the theme loader, the merge or graph helpers, the File History Chart's data, or the preview script.

- The start page lists every diff fixture case (and the large file from the `structure-diff` test repo, if built); each opens the real viewer with the engine's output.
- If VS Code is installed in `/Applications`, the start page lets you pick one of its built-in themes, read with the extension's own theme loader. Elsewhere, set `VSCODE_THEMES` to VS Code's `extensions/theme-defaults` folder.
- **Changes page** shows all uncommitted changes of the `structure-diff` test repo the way a commit page shows a commit. **Changes page with staged counts** adds made-up staged counts to the first files.
- **Merge commit page** shows the changes under a made-up merge, with the parent buttons and the "resolved" and "vs" marks.
- **Comparison page** adds the commit lists of `old/experiment` and `main` from the `history` test repo. **Commit page** shows the changes under a made-up commit whose message has issue links.
- The conflicts page and the merge tool show the conflicts of the `merge-conflict` and `rebase-conflict` test repos; they don't change the repos. Add `&apply=false` to a merge tool address to open it without applying the non-conflicting changes. Add `&lines=12-20` (and `&oldLines=10-17`) to a diff's address to mark those lines as a line history does, with Older / Newer. The commit graph shows the `graph` and `history` test repos, and the File History Chart a file of the `file-chart` and `history` test repos.
- Add `&staging=unstaged` or `&staging=staged` to a viewer address to show the staging buttons; the messages they send appear in the browser console. Add `&list` to show the case as one file of a list of all cases, to try the ← and → file buttons and F7 past the last change.
- **Changes view** shows the sidebar's message box, commit button, and files with made-up changes: staged, with a message, unstaged, clean, with conflicts, while committing, 3,000 files, without the message box, and without a repository. What the buttons and menus would do appears in the browser console. VS Code's own menus don't open here: press Alt+A for **Amend Last Commit**.
- **Shared parts** shows the pills, hashes, people, dates, file rows, notices, and buttons of `src/webview/shared` in each of their states. Check a change to them there in a light, a dark, and a high contrast theme.
- Toolbar settings are kept in the browser's local storage.

## Continuous integration

The **CI** workflow (`.github/workflows/ci.yml`) runs on every push to `main` and on every pull request. It runs the Docker build from the `Dockerfile`: lint, type check, unit tests, the integration tests in VS Code, and the package. The `.vsix` it builds is kept with the run, under **Artifacts**.

To reproduce a CI failure on your computer, run the same build. It needs only Docker:

```bash
docker build --target checks .
```

Pushing a version tag runs the **Release** workflow (see [publishing](docs/publishing.md#each-release)).

## Project layout

See [docs/architecture.md](docs/architecture.md) for the tech stack, how the parts connect, and where each part lives.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/), such as `feat(graph): filter by date` or `fix(merge): keep CRLF line endings`. If you have the shared `agent-docs` link, its [commit conventions](agent-docs/conventions/commit-message-conventions.md) describe the full format.

## Pull requests

- Keep changes small and focused.
- Add or update tests for behavior changes.
- Make sure `pnpm run lint`, `pnpm run typecheck`, `pnpm test`, and `pnpm run build` pass.
- For a change to a webview, check it in the preview and in VS Code, in a light and a dark theme.
- When a change adds or changes a feature, update the [user guide](docs/user-guide.md), the [README](README.md) if the feature is listed there, and the Unreleased section of the [changelog](CHANGELOG.md).
