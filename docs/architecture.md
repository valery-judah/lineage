# Tech stack and project layout

Terms used below:

- **Extension host**: the Node.js process where VS Code runs extensions. Most of our code runs here.
- **Webview**: a web page embedded in a VS Code panel. It can't call VS Code or Git directly; it only exchanges messages with the extension host. The diff viewer and commit details panel are webviews.

## Choices

| Area                          | Choice                                                                                                                                                                                                                                                                | Why                                                                                                                                                                                                                          |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform                      | VS Code extension, published to the VS Code Marketplace and Open VSX                                                                                                                                                                                                  | Open VSX makes it available in Cursor, Windsurf, and VSCodium.                                                                                                                                                               |
| Language                      | TypeScript, strict mode                                                                                                                                                                                                                                               | One language for every part. Standard for VS Code extensions.                                                                                                                                                                |
| Git access                    | Run the `git` command and parse its output. Requires Git 2.30 or later.                                                                                                                                                                                               | Same approach as GitLens and VS Code's own Git support. Pure JavaScript Git libraries (isomorphic-git) lack features and are slow at blame. Native bindings (nodegit) must be rebuilt for each platform and VS Code version. |
| Finding repos                 | VS Code's built-in Git extension API                                                                                                                                                                                                                                  | Gives the Git binary path and the list of open repos, so we don't duplicate that work.                                                                                                                                       |
| Code parser                   | web-tree-sitter (WebAssembly) with TypeScript, TSX, Python, and Scala grammars                                                                                                                                                                                        | WebAssembly runs on every platform, so one package works on macOS, Windows, and Linux.                                                                                                                                       |
| Tree matching                 | Our own TypeScript implementation of the GumTree algorithm                                                                                                                                                                                                            | No maintained JavaScript version exists. GumTree finds moved and renamed code; difftastic's algorithm doesn't find moves. If it's too slow on large files, we port the engine to Rust compiled to WebAssembly.               |
| Line diff                     | Our own histogram diff (the algorithm behind `git diff --histogram`), plus a token diff inside changed lines                                                                                                                                                          | Used for the fallback mode, for unsaved files, and to match blame to the editor's text, so it can't depend on Git.                                                                                                           |
| Where diffing runs            | A worker thread in the extension host                                                                                                                                                                                                                                 | Diffing a large file must not freeze VS Code.                                                                                                                                                                                |
| Webview UI                    | React                                                                                                                                                                                                                                                                 | The most widely known UI library, with ready-made parts such as virtual lists for long histories.                                                                                                                            |
| Icons                         | VS Code's codicons (`@vscode/codicons`), the icon font VS Code uses                                                                                                                                                                                                   | The webview buttons look like the rest of VS Code. Webviews can't use VS Code's own icons, so the font is bundled.                                                                                                           |
| Code panes in the diff viewer | CodeMirror 6                                                                                                                                                                                                                                                          | Draws only the visible lines, so large files stay fast. Supports custom highlights, blank spacer lines (to keep both sides aligned), and editing. Monaco would bring back VS Code's diff behavior and adds several MB.       |
| Syntax colors                 | Shiki with its JavaScript regex engine, colored with the user's current VS Code theme. The extension host reads the theme file (following `include`) and sends it to the webview. Grammars load on demand, one file each; large files are colored 400 lines at a time | Shiki uses the same TextMate grammars and theme format as VS Code, so colors in our diff match the editor. The JavaScript engine needs no WebAssembly in the webview.                                                        |
| Build                         | esbuild for the extension and worker; Vite for the webview                                                                                                                                                                                                            | Both are fast. Both rebuild on save during development (`watch` scripts).                                                                                                                                                    |
| Package manager               | pnpm                                                                                                                                                                                                                                                                  | Fast, and fails on dependencies that aren't declared.                                                                                                                                                                        |
| Lint and format               | Biome                                                                                                                                                                                                                                                                 | One fast tool for both.                                                                                                                                                                                                      |
| Tests                         | Vitest for unit tests; `@vscode/test-cli` for tests inside a real VS Code                                                                                                                                                                                             |                                                                                                                                                                                                                              |
| Packaging                     | `@vscode/vsce` for the Marketplace, `ovsx` for Open VSX                                                                                                                                                                                                               | Everything is bundled and the grammars are WebAssembly, so one `.vsix` file works on all platforms.                                                                                                                          |

## How the parts connect

```
VS Code editor
   │
Extension host (Node.js) ────────── git command
   │        │
   │        └── Worker thread: diff engine (tree-sitter + GumTree + line diff)
   │
   │  messages (types in src/protocol)
   │
Webview (React + CodeMirror + Shiki): diff viewer, commit details
```

Opening a diff:

1. The extension host gets both versions of the file: from Git (`git show <sha>:<path>`) or from the unsaved editor.
2. It sends both texts to the worker. The worker returns a list of changes: text ranges on each side, each marked added, removed, changed, or moved, with moved code linked to its new place.
3. The extension host sends the texts and the changes to the webview, which draws them. It sends each side's version as data, such as a commit's hash, subject, and author, and the webview words it with the helpers in `src/protocol/text.ts`, so all pages name versions the same way.
4. When the user stages a change, the webview sends the change back. The extension host turns it into the lines it covers and runs `git apply --cached` with a patch for those lines.

Committing picked files:

1. The Changes view (`src/extension/views/changes-view.ts`) lists what VS Code's Git extension reports. It's a webview, since a tree view can't have a message box in it. Its page (`src/webview/changes-list`) keeps the selection and sends the picked files; its menus are VS Code's own, opened through `data-vscode-context`, and `CommitBox` makes the commit.
2. `src/extension/git/commit.ts` copies the index to a temporary file in the `.git` folder, and sets it back to HEAD there. It adds the picked files: a staged version from the real index, or the file from disk.
3. It runs `git commit` with `GIT_INDEX_FILE` set to that file, so hooks see exactly what's committed.
4. After the commit, it sets only the committed files to HEAD in the real index. When the commit fails, the real index hasn't changed.

Language features in the diff's code:

1. The webview sends a place in its code: the side, the line, and the character, and on a commit page the file's index. It asks for hovers, the marks on a name's other uses, and the Ctrl or Cmd link as the pointer and the cursor move. The navigation commands come from the right-click menu, VS Code's keys, or the Command Palette; the keys and the palette ask the active panel's webview for its cursor first.
2. `src/extension/code/` finds a document that a language server can answer for: the working tree's file, with the place moved there by a line diff of the side's text, or, for a line that isn't there, the side's version of the file as a `lineage-rev:` document.
3. It runs VS Code's `vscode.execute…Provider` commands on that document, and moves the answers back to the side. A result that a side of the diff has is selected there; others open in an editor, a quick pick, or the References view.

Showing the worktrees that other windows have open:

1. Each VS Code window with the Worktrees view on writes a JSON file to `windows/` in Lineage's global storage folder (`context.globalStorageUri`): its process ID, its name, and the worktrees it has open, with their changed and unsaved files. It writes to a temporary file and renames it, so other windows never read half a file. It writes when what it has open changes and once a minute, and deletes the file when it closes.
2. Each window watches that folder and reads the other files when they change, when it gets focus, and once a minute. It deletes a file whose process has ended or that is a day old, and ignores a file that hasn't been written for 5 minutes.
3. The Worktrees view also watches Git's files in the `.git` folder that all worktrees share: `worktrees/*`, each worktree's HEAD, index, lock, and merge or rebase state, and `refs/heads`. They change when any window or a terminal makes, deletes, or locks a worktree, or switches its branch.

## Project layout

One package, with each part in its own folder and its own `tsconfig.json`. The engine's `tsconfig.json` doesn't include VS Code's types, so importing `vscode` from the engine fails the build. That keeps the engine testable on its own, and later usable as a command-line tool.

```
.
├── package.json              extension manifest, scripts, all dependencies
├── tsconfig.base.json        shared compiler settings
├── esbuild.mjs               builds the extension and the worker
├── vite.config.mts           builds the webview
├── biome.json
├── Dockerfile                the Linux environment that CI checks and packages the extension in
├── .github/workflows/        CI on every push and pull request; a GitHub release for each version tag
├── media/                    activity bar icon and Marketplace icon
├── docs/                     architecture, feature list, PyCharm review, publishing steps
├── src/
│   ├── extension/            runs in the extension host
│   │   ├── extension.ts      activate / deactivate, command registration
│   │   ├── features.ts       the on/off switch of each feature
│   │   ├── engine-client.ts  starts the diff engine worker and talks to it
│   │   ├── git/              runs git, parses its output, repo state, file watchers, cache
│   │   ├── blame/            line blame, hover, status bar, file blame, author CodeLens
│   │   ├── revisions/        previous/next revision, compare with..., comparisons of branches
│   │   ├── views/            sidebar views (changes with its commit box, commits, branches, worktrees, stashes, and file, line, and function history) and the File History Chart
│   │   ├── worktrees/        worktree commands, and the files that tell each window which worktrees the others have open
│   │   ├── staging/          stage, unstage, and discard blocks and lines; which files a commit takes
│   │   ├── graph/            commit graph view and its right-click commands
│   │   ├── merge/            conflicts page, three-way merge, merge tool
│   │   ├── remotes/          links for GitHub, GitLab, Bitbucket, Azure DevOps, Gitea; issue links
│   │   ├── text/             text that several views share: dates, people, a detached HEAD, upstream status, operations in progress
│   │   ├── theme/            reads the current color theme and file icon theme for the webviews
│   │   ├── code/             language features in the webviews' code: hovers, go to definition, references, hierarchies
│   │   └── webviews/         opens the diff viewer, commit page, and other webview panels
│   ├── engine/               diff engine; no VS Code imports
│   │   ├── parse/            loads web-tree-sitter and grammars
│   │   ├── match/            GumTree tree matching
│   │   ├── line/             histogram line diff, token diff
│   │   ├── languages/        per-language settings: typescript.ts, python.ts, scala.ts
│   │   └── worker.ts         worker thread entry point
│   ├── webview/              React app; runs in the webview
│   │   ├── diff/             diff viewer: CodeMirror panes, move links, toolbar, settings menu, hovers and code navigation
│   │   ├── changes/          commit page and comparison page: every changed file on one page
│   │   ├── changes-list/     Changes view in the sidebar: message box, commit button, and files
│   │   ├── graph/            commit graph: lanes, rows, branches panel, details
│   │   ├── history-chart/    File History Chart: rows by author, time axis, zoom
│   │   ├── merge/            conflicts page and three-pane merge tool
│   │   ├── parts/            a page of the shared parts in each of their states, which only the preview opens
│   │   └── shared/           theme colors, message client, popup menu, Markdown for hovers, toolbar buttons, lines to drag between columns, and the parts every page uses: branch and tag pills, hashes, people, dates, file rows, notices, buttons
│   └── protocol/             message types, the limits of the sizes set by dragging, and text helpers (short hashes, plurals, paths, version names), shared by the extension host and the webview
├── grammars/                 tree-sitter .wasm files, copied from npm packages or GitHub releases by scripts/build-grammars.mjs and committed
├── test/
│   ├── unit/                 Vitest: engine, git output parsers, templates, remote links, merge, graph
│   ├── fixtures/diff/        before/after file pairs with the expected changes
│   └── integration/          tests that run inside VS Code
└── scripts/                  build grammars, build test repos, preview the webviews in a browser, collect third-party licenses, write release notes
```

## Not supported

- VS Code for the Web (vscode.dev). It has no `git` command.
- JetBrains IDEs and other editors.

## Main risks

1. **GumTree speed in TypeScript.** Large files may be slow. Mitigation: run in the worker, fall back to the line diff above a size limit, port to Rust if needed. The diff fixtures double as a benchmark.
2. **Keeping both sides aligned.** With moved code, the two CodeMirror panes need spacer lines and lines drawn between them. This is most of the diff viewer's work.
3. **Staging structural changes.** Git stages lines, so a structural change that shares a line with another change can't be staged alone. The viewer must show when that happens.

## Before publishing

"GitLens" is a GitKraken trademark, so the extension needs its own name before it goes on the Marketplace. The working name is "Lineage" (command IDs `lineage.*`, publisher `lineage-dev`). Renaming means changing `package.json`, the command IDs in `src/extension/extension.ts`, and the extension ID in `test/integration/extension.test.ts`. The release steps are in [publishing.md](publishing.md).
