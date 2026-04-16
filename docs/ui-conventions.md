# UI conventions

How Lineage shows hashes, branches, people, dates, paths, and messages, so that every screen shows the same thing the same way. Follow these rules in new screens and new text. The helpers and shared parts named here do most of the work; use them instead of formatting a name by hand.

## Names on each surface

Each row is one kind of thing; each column is a surface. Webview pages can style freely. Sidebar rows and quick picks take plain text with one icon. Hovers and tooltips take Markdown with icons. Messages take plain text only.

| Kind                                  | Webview pages                                                                      | Sidebar and quick picks                                                      | Hovers and tooltips                                          | Messages                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| Branch                                | Pill; the current branch is filled                                                 | `main` with `↑2 ↓1 · origin/main · 4 days ago`                               | **main**, the current branch                                 | the branch feature/search                                             |
| Remote branch                         | Pill with a dashed border                                                          | `origin/main` with `4 days ago`                                              | **origin/main**                                              | the remote branch origin/main                                         |
| Tag                                   | Pill                                                                               | The commit's row, with `v1.1.0 · Bob Okafor, last year`                      | `v1.1.0` with a tag icon                                     | the tag v1.1.0                                                        |
| Detached HEAD                         | HEAD detached at `142711e`                                                         | Detached at 142711e                                                          | HEAD is detached at 142711e.                                 | HEAD is detached at 142711e.                                          |
| Commit                                | `142711e` Add docstrings · Alice Ng, 4 days ago                                    | Add docstrings with `Alice Ng, 4 days ago`                                   | `142711e` · Alice Ng, 4 days ago (Nov 28, 2026, 3:20 PM)     | the commit 142711e                                                    |
| Stash                                 | `stash@{0}` WIP: README badges                                                     | WIP: README badges with `main · 4 days ago`                                  | **stash@{0}** · main · 4 days ago (date)                     | the stash “WIP: README badges”                                        |
| Worktree                              | history-worktree                                                                   | history-worktree with `feature/search · ↑1`                                  | **history-worktree** and its path                            | the worktree history-worktree, with its full path in a modal's detail |
| Files on disk, index, HEAD            | Working Tree, Staged, HEAD                                                         | Working Tree                                                                 | The same words                                               | the working tree, staged changes                                      |
| Person                                | Alice Ng in lists; Alice Ng <alice@example.com> on pages about one commit          | Alice Ng, 4 days ago                                                         | Alice Ng <alice@example.com>                                 | Alice Ng                                                              |
| Date                                  | 4 days ago, with the exact date on hover; the exact date on pages about one commit | 4 days ago                                                                   | 4 days ago (Nov 28, 2026, 3:20 PM)                           | Rarely needed                                                         |
| Path                                  | strings.py with its folder in gray, and "renamed from utils.py"                    | strings.py with `src/textkit · +12 −3`                                       | src/textkit/strings.py, and "Renamed from …" on its own line | src/textkit/strings.py, from the repository root                      |
| File status                           | A M D R U ! in the colors of Source Control, with the word on hover                | VS Code's letters and colors, ! for a conflict                               | Modified, staged                                             | modified, added, deleted, renamed                                     |
| Line counts                           | +12 −3                                                                             | `+12 −3` after the folder                                                    | 12 lines added, 3 deleted                                    | 12 lines added, 3 deleted                                             |
| Ahead and behind                      | ↑2 ↓1 origin/main                                                                  | `↑2 ↓1 · origin/main`, "not published", or "origin/main is gone"             | Tracking origin/main: 2 commits to push, 1 to pull.          | 2 commits to push                                                     |
| Merge, rebase, and others in progress | Rebasing [feature/priority] onto [main], with "commit 1 of 3" below                | Rebasing feature/priority onto main with `commit 1 of 3 · 1 conflicted file` | The heading, then "Commit 1 of 3"                            | A rebase is in progress.                                              |

## Words

- A short hash has 7 characters, from `shortSha` (`SHORT_SHA_LENGTH`). Never use Git's `--short`, whose length varies, and never show the full hash except on a commit's own page.
- A commit's ID is its "hash", never "SHA": **Copy Hash**.
- The files on disk are the Working Tree, as a name in a label or a pill, and "the working tree" in a sentence. Never "working copy".
- What a branch has that the default branch doesn't is called "since" and the default branch's name. **Changes since main** names the row in the Commits view, the page it opens, and the diff viewer's list of files.
- "You" stays where Lineage answers who changed a line: the blame text, the blame hover, and the authors CodeLens. Lists and pages show names.
- `*` after an author means someone else committed the change, such as a cherry-pick. The authors CodeLens marks uncommitted edits with `· edited`.

## Separators and symbols

- " · " joins separate facts (`joinFacts`).
- ", " joins an author and a date into one phrase: "Alice Ng, 4 days ago".
- "→" goes from one version to another: `main → Working Tree`.
- "…", one character, ends a command name that asks for more: **Switch Worktree…**.
- ✓ marks what this window is on: the current branch, and the worktree open in this window.

## Webview pages

- Spacing, type, corners, and heights come from the variables at the top of `src/webview/styles.css`: `--space-1` to `--space-7`, `--text-xs` to `--text-xl`, `--radius-*`, and `--height-*`. Colors come from the theme's `--vscode-*` variables, except the diff's green and blue, which are Lineage's own (`--diff-added-color` and `--diff-changed-color`): VS Code's default green for added code looks brown on a dark background. Where VS Code names a size, the variable takes VS Code's own, such as `--vscode-fontSize-label2` for `--text-xs`, with the same size as the fallback: VS Code gives webviews its sizes from version 1.149.
- The shared parts are in `src/webview/shared/`: `RefPill` and `VersionLabel` (`names.tsx`) for branches, tags, and versions; `StateMark` and `StateTag` (`states.tsx`) for states, such as ● for staged; `Hash`, `Person`, and `When` for a commit's hash, author, and date; `PathLabel`, `StatusLetter`, and `LineCounts` (`files.tsx`) for file rows; `FileIconMark` for a file's icon from VS Code's file icon theme; `Notice` for info, warnings, and errors; and `Button`, `Link`, `LinkButton`, and `SplitButton`, a main button with a **⌄** menu (`buttons.tsx`). `native-menu.ts` opens VS Code's own menus from a page.
- Branch and tag names inside sentences and headings are pills, such as the conflicts page's "Rebasing [feature/priority] onto [main]".
- Pages get versions as data: `Version` in `src/protocol/messages.ts`. `versionName`, `versionLabel`, `changesTitle`, and `operationParts` in `src/protocol/text.ts` name them.
- An error on a page is an error `Notice` that says what failed, gives Git's first error line, and has **Show Output**.
- Every page is inside `PageErrorBoundary` (`src/webview/shared/PageErrorBoundary.tsx`). When drawing the page, or a message handler of `onMessage`, fails, it shows "Couldn’t show this view:" with the error, **Show Output**, and **Reload**, and sends the error to the output channel. The extension side answers **Show Output** and that error with `receivePageMessage` (`src/extension/webviews/page-messages.ts`). An error that a page shows itself is written there with `logFailure` (`src/extension/log.ts`), which adds where it happened.
- The Lineage output channel is a `LogOutputChannel`. `log` writes at the Info level, `logError` and `logFailure` at Error, and `logDebug` at Debug, which is for steps that tell why something doesn't show. A page writes such steps with `pageLog` (`src/webview/shared/page-log.ts`); `logPageSteps` writes every page's size when it starts, its first frame, and its resizes.
- The preview's **Shared parts** page shows every shared part in each of its states. Check a change to them there in a light, a dark, and a high contrast theme.

## Objects in a line

Each kind of thing in a line of a webview page has one shape, so its shape says what it is:

- Rounded is a name: a branch, a tag, or another version.
- In a list row, a state is one mark after the name, in its color, with its word on hover, as VS Code's Explorer shows a file's letter: A, D, M, R, ⇅, ●, ◐.
- Square is a state of the whole page: the diff's mode.
- Filled is the one current thing: the current branch.
- The editor's font is for Git's own identifiers: hashes, status letters, and line counts.
- The link colors mean it opens something.

The shapes follow VS Code's own, from its stylesheet (version 1.149), and GitHub's Primer (`BranchName`, `Label`, `CounterLabel`) for Git objects VS Code doesn't draw.

| Object             | What it marks                                                                                                                                          | Look                                                                                                                                                                                                                                          | Part                                              | As in VS Code                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| Name pill          | A branch, remote branch, tag, HEAD, Staged, Working Tree, stash, or worktree                                                                           | 18px tall and rounded, an icon and the name, a light fill and border in the ref's color. The current branch is filled; a remote is dashed.                                                                                                    | `RefPill`                                         | The Source Control Graph's branch labels       |
| State mark         | A state in a list row: A added, D removed, M modified, R renamed, and ⇅ moved for a definition in the outline; ● staged and ◐ partly staged for a file | One character after the name, semi-bold: letters in the editor's font, as a file's status letter, and ⇅, ●, and ◐ in VS Code's font. The diff's colors for a definition, Source Control's green for staged. Its word or sentence is on hover. | `StateMark`                                       | The letters of the Explorer and Source Control |
| State tag          | A state of the whole page: Structure diff, Line diff                                                                                                   | 16px tall and square, 2px corners, 11px text, a light gray fill and border                                                                                                                                                                    | `StateTag`                                        | The count badge with a long text               |
| Hash               | A commit                                                                                                                                               | 7 characters in the editor's font, 12px, gray; in the link colors when it opens the commit; a copy button after it on a commit's page                                                                                                         | `Hash`                                            | The Source Control Graph's hashes              |
| Link               | Something that opens: an issue ID, a hash, **Show all**                                                                                                | The link colors, brighter and underlined on hover, and underlined always when the user turns on `accessibility.underlineLinks`                                                                                                                | `Link` for a web page, `LinkButton` for an action | VS Code's links                                |
| Count              | A number or a place in a list: 2/5 files, an author's commits                                                                                          | Gray, with digits of one width                                                                                                                                                                                                                | The `count` class                                 | —                                              |
| File status        | A M D R C T U !                                                                                                                                        | The editor's font, semi-bold, in Source Control's colors                                                                                                                                                                                      | `StatusLetter`                                    | Source Control's letters                       |
| Person, date, path | Who, when, where                                                                                                                                       | Text: the name in the text color, and the email, exact date, or folder in gray                                                                                                                                                                | `Person`, `When`, `PathLabel`                     | A list row's name and its gray description     |

- A mark's meaning in a sentence goes in its tooltip: "2 of 5 changed blocks are staged."
- A definition whose only changes are formatting has no mark; its name is gray.
- A state that needs words to make sense, such as "vs first parent" and "resolved" on a merge commit's files, is gray text after the name, yellow for resolved.
- A keyboard key and inline code have no part yet. When a page needs one, use VS Code's: `keybindingLabel` colors in a box with a thicker bottom edge, and `textPreformat` colors in the editor's font.

## Sidebar rows, tooltips, and quick picks

Each kind of row puts the same facts in the same order. Counts go in the description, never in the label.

| Row      | Label                                   | Description, in this order                                                              |
| -------- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| Commit   | Subject                                 | tags · author, date                                                                     |
| Branch   | Name, ✓ when current                    | ↑2 ↓1 · upstream (or "not published", "origin/x is gone") · in history-worktree · date  |
| Worktree | Folder name, ✓ when open in this window | branch (or "detached at 142711e") · 3 changed · ↑2 ↓1 · rebasing · locked · this window |
| Stash    | Message                                 | branch · date                                                                           |
| File     | File name, with its status letter       | folder · +12 −3 (or "binary") · uncommitted, staged, partly staged, or conflict         |
| Group    | Incoming, Changes since main            | 2 files · 1 uncommitted, or 3 commits                                                   |
| Place    | The line's text                         | line 12, under a separator with the file's path; the count in the placeholder           |

- A view that can show more than one worktree names the worktree's folder after its title, then what its list is limited to: `history-worktree · since main`.
- The Changes view is a webview that looks like VS Code's Source Control view, with its names for the groups, **Staged Changes** and **Changes**, and their counts in badges. Its **View as Tree** indents each level of folders by 18px, the width of a folder's arrow and the gap after it, as the Commit Graph's branches do.
- `fileRow` in `src/extension/views/items.ts` builds every file row of the tree views, and `folderItem` in `src/extension/views/file-folders.ts` every folder row of View as Tree. In a tree, a file row leaves out its folder. `src/protocol/file-tree.ts` puts files in folders for the tree views and the Changes view alike.
- `rowTooltip` in `src/extension/views/tooltip.ts` builds every tooltip, in one order: what the row is, the commit as hash, author, age, and date, the commit's message, facts as sentences, then **Open Changes** and **Copy Hash** for a row with a commit.
- `pickRef` in `src/extension/revisions/pick.ts` lists branches and tags: icon and name, facts in the description, the subject in the detail. The current branch has a check mark and says "current"; HEAD's description never calls a detached HEAD the current branch.
- With no folder or no Git repository open, the repository views show the `viewsWelcome` text from `package.json`, with **Open Folder**.

## Messages

Notifications, modal dialogs, prompts, and progress titles show plain text, next to VS Code's own messages.

- Say the kind, then the name, without quotes: "Delete the branch feature/search?", "The branch main already exists.". Free text goes in curly double quotes: a stash's message, a name you typed that isn't valid, or a Git command.
- Hashes have 7 characters. Paths start at the repository root. A worktree goes by its folder name, with its full path in a modal's detail.
- Use ’ and “ ”, and … as one character. Git's own text stays as Git wrote it. `test/unit/text/typography.test.ts` fails on a straight apostrophe or "..." in the strings, templates, and JSX text of `src/` and in `package.json`.
- Messages are sentences and end with a period or a question mark. Titles, placeholders, and buttons have no final punctuation.
- Buttons and the titles of pickers and input boxes use Title Case, as VS Code does: **New Branch at 142711e**, **Abort Cherry-Pick**. Prompts, placeholders, and messages use sentence case.
- A Git error is one line: what failed and its name, a colon, then Git's first error line without "error:" or "fatal:", from `gitErrorText`: "Couldn’t delete the branch fix: the branch 'fix' is not fully merged". Show it with `showError` from `src/extension/log.ts`, which writes the command and Git's whole output (`errorDetails`) to the Lineage output channel and adds **Show Output**. When you rethrow a Git error inside your own, keep it as the cause: `new Error(text, { cause: error })`. Never show "git … failed (exit code N)".
- A modal question names the thing; its detail says what happens and what can't be undone; its button repeats the verb: "Delete the branch feature/search?" with **Delete**.
- Use one wording for each situation: "HEAD is detached at 142711e." (`detachedSentence`), "Open a folder with a Git repository first.", "anymore", "Couldn’t …". Plurals come from `plural`: "1 file", "2 files", never "file(s)".

## Helpers

- `src/protocol/text.ts`, shared by the extension and the webviews: `shortSha`, `refLabel`, `plural`, `capitalize`, `joinFacts`, `splitPath`, `renamedFrom`, `lineCountsText`, `versionName`, `versionLabel`, `changesTitle`, `parentName`, `sideName`, `operationParts`, `operationStep`, `operationHeading`, and `conflictsHeadingParts`.
- `src/extension/text/`: dates (`shownTime`, `relativeTime`, `absoluteDate`), people (`separateCommitNote`, `initials`), a detached HEAD (`detachedLabel`, `detachedDescription`, `detachedSentence`), tracking (`aheadBehind`, `trackingDescription`, `trackingSentence`), and operations (`operationDescription`, `operationSentence`, `operationTitle`).
- `src/extension/git/runner.ts`: `gitErrorText` and `errorDetails`. `src/extension/log.ts`: `log`, `showError`, and `showLog`.
