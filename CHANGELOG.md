# Changelog

All notable changes to Lineage are listed here.

## 0.13.0 (2026-04-16)

### Changed

- The Lineage output channel is a log with levels, written to a file too. At the Debug level, set with **Developer: Set Log Level…**, it has each step of showing the Changes view, to find out why the view stays blank. **Developer: Open Extension Logs Folder** has the file.

### Fixed

- The **Changes** view and Lineage's pages show their errors, with **Show Output**, instead of staying blank. The Lineage output channel has the whole error and where it happened. A page that fails to show itself has **Reload**.

## 0.12.0 (2026-04-16)

### Changed

- On commit, stash, and comparison pages, a long file's diff no longer has a scrollbar of its own next to the page's. The page's scrollbar and the wheel scroll through every line of every file; while the page scrolls through a long file, its diff stays below the file's name. Files that aren't drawn yet take about the room they'll need, so the scrollbar jumps less as you scroll.

### Fixed

- Diffs and commit, stash, and comparison pages no longer scroll on into empty space past their end, which moved the toolbar and the file list out of sight. This came with the hovers in 0.11.0.

## 0.11.0 (2026-04-15)

### Added

- Language features in the code of diffs and of commit, stash, and comparison pages, as in VS Code's editor: hover a name for its type and documentation, click it to mark its other uses, and Ctrl+click or Cmd+click it to go to its definition. The right-click menu and VS Code's keys have **Go to Definition** (F12), **Go to Declaration**, **Go to Type Definition**, **Go to Implementations** (Ctrl+F12 or Cmd+F12), **Go to References** (Shift+F12), **Find All References** (Shift+Alt+F12), **Find All Implementations**, **Show Call Hierarchy** (Shift+Alt+H), and **Show Type Hierarchy**. They work on both sides: a line that isn't in the working tree is answered from the file as it was in that side's version.
- **View as Tree** in the title bar of the **Changes**, **Branches**, **Worktrees**, and **Stashes** views, and in the "…" menu of the **Commits** view, shows their files in folders, as Source Control's **View as Tree** does, and **View as List** goes back. A folder with only one folder in it shares its row, such as `src/textkit`. In the Changes view, a folder's buttons and right-click menu act on all its files. Folders get the icons of your file icon theme. Each view has its own switch and each workspace remembers it; a new workspace starts with VS Code's `scm.defaultViewMode`.

### Changed

- Added and deleted files are no longer colored green or gray in diffs and on commit, stash, and comparison pages: every line is new or every line is gone, so the code shows in plain colors.
- On macOS, the right-click menu opens over the code of a side by side diff again, when you let go of the button without dragging.

## 0.10.0 (2026-04-14)

### Changed

- A new icon: lines of code beside a blame gutter that marks each line by its age, in the colors of Lineage's blame. The activity bar icon is no longer the same shape as Source Control's.

## 0.9.0 (2026-04-14)

### Added

- Committing from the **Changes** view, which is now arranged as VS Code's Source Control view: a message box, the commit button, and the files. The button commits the staged files, or, when nothing is staged, the selected files or all changes; they don't need to be staged. Its **⌄** menu has **Commit Selected Files**, **Commit All Changes**, **Amend Last Commit**, **Commit & Push**, **Commit & Sync**, and **Undo Last Commit**. `lineage.commitBox.enabled` turns the message box and the button off.
- **Commit Staged Changes**, **Commit All Changes**, and **Undo Last Commit** in the Command Palette, and **Commit Only These Files** in the right-click menu of the Changes view's files and groups.
- Several files can be selected in the Changes view. Stage, unstage, discard, and commit then act on all of them.

### Changed

- The green and blue of added and changed code in diffs are softer, with some gray in them. They were too bright.

## 0.8.0 (2026-04-11)

### Added

- **Discard Changes** (↶) on unstaged files and on the **Unstaged** group in the Changes view. It asks first, then puts tracked files back to their staged versions and moves untracked files to the trash.
- In a side by side diff, dragging a side up or down with the right mouse button scrolls that side on its own, so you can line up code that isn't level. It moves past the top and bottom of the file too, so the diff of a short file can be dragged as well. The sides keep that distance while they scroll together, until a right-click without dragging, F7, or Shift+F7 lines them up again. On macOS, the right-click menu no longer opens over the code of a diff.
- In the Commit Graph, drag the lines between the columns to change the widths of the graph, the message, the author, the date, and the hash. Double-click a line for the default width. Lineage remembers the widths between sessions.
- Click a worktree in the Worktrees view to see in the Commits view how it differs from the default branch, such as `main`: the commits that `main` doesn't have, and every file that differs, with uncommitted changes and untracked files too. **Changes since main** opens all of them on one page or lists them one by one, and **New on main** lists the commits that the branch doesn't have yet. A filter button in the Commits view's title bar switches between the branch's own commits and all of them, also for this window's branch, and a home button goes back from another worktree to this window's. To compare with another branch, set `lineage.views.commits.baseBranch`.
- The Commit Graph highlights the branch of the worktree you click in the Worktrees view, and selects its last commit. `lineage.graph.followWorktree` turns this off.

### Changed

- Added code in diffs is a clean green and changed code a brighter blue. They're now Lineage's own colors, the same in every dark theme, with darker ones in light themes. Before, they came from the VS Code theme, and in most themes the green looked brown on a dark background.
- In file lists, a file whose change is all staged has a green **●** after its name, and one that's partly staged **◐**; hover the mark for how much. In the list of changed functions, classes, and methods, **A**, **D**, **M**, **R**, and **⇅** at the end of a row say added, removed, modified, renamed, and moved, and a definition with only formatting changes has its name in gray. The marks take the place of words, which took more room. Links follow VS Code's **Underline Links** setting.
- A click on a worktree in the Worktrees view shows its commits. It expanded the worktree before; now its arrow does, to list the changed files.
- In Markdown, plain text, reStructuredText, AsciiDoc, and LaTeX files, word changes on one line that are only a few short words apart are joined into one, so a rewritten sentence shows as one colored piece. Before, words both versions share, such as "the" and "a", split it into many small pieces, each with a thin bar on the other side.

### Fixed

- At the top or bottom of a side by side diff, and of the merge tool's panes, turning the wheel no longer makes the sides bounce in opposite directions. One side stopped a few pixels short of its end, so each turn of the wheel moved it there and the other side back. With **Align changes**, a side that can't scroll as far as the other, such as one with a sideways scrollbar, no longer pulls the other side back.
- In a wrapped line, the thin bars for words added or removed on the other side, and the color past the end of a changed line, cover only their own row. They spanned all the line's rows. A bar where a line wraps is at the start of the next row, before the word it goes with. Before, it was at the end of the row above.
- With word wrap off, the color past the end of a changed line reaches the right edge also when the view is scrolled to the right.
- In a tall panel, such as a maximized one, the Commit Graph's list fills the panel. It drew about 39 rows and left the rest empty until you scrolled. The list is also no longer empty when you scroll down, filter to no commits, and clear the filter.
- The Commits view stays on the last file's repository while no file is active, such as on a commit's page, as the other views do. Before, it went to the first repository of the window, which could be a worktree that only had a file open.

## 0.7.0 (2026-04-03)

### Added

- Word wrap in the diff viewer and on commit and comparison pages: **Word Wrap** in the gear menu, with **Off**, **On**, and **Same as the editor** (`lineage.diff.wordWrap`). **Same as the editor**, the default, follows VS Code's `diffEditor.wordWrap` and `editor.wordWrap`, including their settings for one language, so Markdown diffs wrap as they do in VS Code. **Alt+Z**, as in VS Code, switches word wrap on or off. Long lines wrap to the width of their pane, in both layouts, and a wrapped line's next rows start below its text, after its indentation. While lines wrap, side by side diffs aren't padded, even with **Align changes** on.

## 0.6.0 (2026-04-03)

### Added

- A gear button in the editor title opens Lineage's menu for the file: **Show File Blame**, **Open Previous Revision**, **Lineage Settings…**, and **Turn Features On or Off…**. **Lineage Settings…** shows a checklist of the settings for what the editor shows: blame at the end of the line, in the status bar, and on hover, authors above functions, skipping the commits in `.git-blame-ignore-revs`, file blame's initials, age colors, and clicks, buttons for file blame and the previous revision, and commit or author dates. Its buttons open all of Lineage's settings in the Settings editor and the features checklist.
- The diff viewer opens the file in the editor at the line you're on. The file button in the toolbar, or F4 as in PyCharm, opens the working tree's file, also from an old commit's change: Lineage finds the same line in the working tree, past the lines added or removed since. The button after each side's name opens that side's version: the working tree's file, or a read-only copy at a commit, HEAD, a branch, a tag, or a stash. The line is the one you clicked, or the change F7 went to, or the middle of the view.
- Edit the working tree's file in the diff viewer. When the new side is the working tree, as in Compare with HEAD or the unstaged changes, click in it and type: the edits go into the file's document in VS Code, and the diff updates a moment after you stop typing. Undo, Enter, and Tab work as in the editor, and Ctrl+S or Cmd+S saves the file. Only the side by side layout can edit.

### Changed

- The file blame (person) and ← buttons are no longer in the editor title of files in the working tree. Both are in the new gear menu. To bring the buttons back, turn on `lineage.blame.gutter.showButton` and `lineage.revisions.showButton`, or check them in Lineage Settings. Files at a commit still show their ← and → buttons.
- File blame shows only the author's initials by default, in a column three characters wide. To show the author's name and the date, clear **Initials only** in Lineage Settings, or set `lineage.blame.gutter.style` to `full`. That style is now 30 characters wide (`lineage.blame.gutter.width`, was 40) and leaves out the commit message (`lineage.blame.gutter.format` is `${author}, ${ago}`), which the hover shows.
- The authors above functions are off by default. To show them, check **Authors above functions** in Lineage Settings, or turn on `lineage.codeLens.authors.enabled`.

## 0.5.0 (2026-04-03)

### Changed

- The Commit Graph's view options (the eye button) are now settings: `lineage.graph.showBranchesPanel`, `showCommitDetails`, `showTagNames`, `referencesOnLeft`, `showAuthorColumn`, `showDateColumn`, `showHashColumn`, `highlightMyCommits`, `dimMergeCommits`, and `highlightCurrentBranch`. Set them in the Settings editor or a workspace's settings, and every window uses the same ones. Choices made in the menu before this version go back to their defaults once.

## 0.4.1 (2026-04-03)

### Fixed

- When Git refuses to switch branches because of local changes, the message names every file in the way. When some of the files were staged and others weren't, it named only the first group.
- The message when switching to a branch fails names the branch as a branch: "Couldn’t switch to the branch old/experiment: …", where it said "switch to old/experiment".

## 0.4.0 (2026-04-03)

### Added

- A Worktrees view in the Lineage sidebar: the repository's worktrees, with each one's branch, uncommitted changes, a merge or rebase in progress, and the VS Code windows that have it open. Expand a worktree to list its changed files. Open a worktree in a new window, in this window, or in the workspace; make one from a branch, or with a new branch at the current commit, moving your uncommitted changes there if you want; and delete, lock, or repair worktrees. **Switch Worktree…** lists the worktrees in a quick pick, and the Branches view's right-click menu has **Open in New Worktree**. Each window keeps a small file in Lineage's storage folder that says which worktrees it has open, so the other windows can show them. A window whose worktree is deleted from another window offers to close. `lineage.views.worktrees.enabled` turns the view off, and `lineage.worktrees.openAfterCreate` says where a new worktree opens.
- A Branches view in the Lineage sidebar: the local branches, the current one first and the others by their last commit, with how far each is from its upstream branch and the other worktree that has it checked out. Expand a branch to list its commits, with unpushed and incoming ones marked as in the Commits view. Its inline buttons check out a branch and compare it with the current one; its right-click menu also makes, merges, rebases onto, renames, and deletes branches. After a branch is deleted, **Restore** brings it back with its upstream branch. `lineage.views.branches.enabled` turns the view off.
- A Line History view in the Lineage sidebar: the commits that changed the selected lines, newest first. Git follows the lines back through older versions of the file and across renames. Click a commit to open its change in the diff viewer at those lines, which are marked and kept visible, with Older / Newer through the same commits. Uncommitted changes to the lines are listed first. **Lineage: Show Line History** is in the editor's right-click menu, and `lineage.views.lineHistory.enabled` turns the view off.
- A Function History view in the Lineage sidebar: the commits that changed the function, method, or class at the cursor, in TypeScript, JavaScript, Python, and Scala files. It follows the function when it moves within the file, when its name changes, and across renames of the file, and stops at the commit that added it. Click a commit to open its change at the function, with Older / Newer through the same commits. **Lineage: Show Function History** is in the editor's right-click menu, and `lineage.views.functionHistory.enabled` turns the view off.
- A Stashes view in the Lineage sidebar: the repository's stashes, with the branch each one was made on. Click a stash to open its page with the diff of every file it changed, untracked files included, or expand it to list its files. Its inline buttons apply and pop a stash, and its right-click menu also drops it or makes a branch from it. **Stash Changes…** in its title bar stashes tracked files, also untracked files, or only staged changes. Before applying a stash or making a branch from it, Lineage checks that your changes and other files aren't in the way, since Git can otherwise apply part of a stash. `lineage.views.stashes.enabled` turns the view off.

### Changed

- The conflicts page lists conflicts that Git leaves without a merge, rebase, cherry-pick, or revert, such as when a stash doesn't apply cleanly. Before, it said there was nothing to merge.
- The current branch in the Commits view says "origin/main is gone" when its upstream branch was deleted on the remote, as the Branches view does. Its tooltip uses the Branches view's words: "Tracking origin/main: 2 commits to push, 1 to pull."
- A stash made on a detached HEAD shows the commit it was made on, such as `detached at 8c4fc0a`.
- Hashes in messages, titles, conflict names, and the commit graph are always 7 characters long; the graph showed 8.
- The diff viewer names the older side of a commit's change by the parent's own hash and subject, such as `b25af39 · Handle empty input in truncate()`, where it said `142711e^`. The newer side adds the commit's subject, author, and age. Commit pages name the parent the same way: `b25af39 → 142711e`.
- The files on disk are called Working Tree everywhere; the diff viewer said "Working copy". A side whose version doesn't have the file says "no file in this version", where it said "(file not there)".
- On a merge commit's **Conflict resolutions** page, the tooltip of a file's "vs second parent" tag gives the parent's subject too.
- A comparison page's toolbar shows the two versions once, such as `main → Working Tree`, where it repeated them after the title.
- Hashes on commit and comparison pages and in the commit graph's details lose the gray box VS Code drew around them.
- A file's line counts on commit and comparison pages say what they count on hover: "12 lines added, 3 deleted".
- The diff viewer names each side as the other pages do: branches and tags in colored pills, HEAD with the branch it's on (or "HEAD detached at 142711e"), and a commit's hash in gray. The side labels are larger, and the toolbar shows the file's name, then its folder in gray.
- Loading and empty texts in Lineage's pages are centered.
- Commit pages show the branches and tags that contain the commit, as pills. The parents' hashes are links to their pages, also on stash pages. **Copy SHA** and **Open on Remote** became icon buttons; the copy button's tooltip says **Copy Hash**.
- Comparison pages show branches and tags as pills in the toolbar and above the commit lists, with the current branch filled. A merge commit's **Compare with** buttons are pills.
- A renamed file in commit and comparison pages shows "renamed from utils.py" after its folder, and the line counts stay at the right end of the file list. Files in a commit page are separated by one line, where there were two.
- Errors in Lineage's pages show in a red box: a file whose diff can't be computed, and a commit graph or File History Chart that can't read the history.
- The commit graph's branch and tag labels use the pills of the other pages: each kind has its own color, where a label took the color of its line, and the current branch is filled.
- The commit graph's details show the hash with a copy button, the commit's age before its date, and the branches that contain it as pills, which wrap. A renamed file says where it came from.
- **Copy Commit SHA** is now called **Copy Commit Hash**.
- The File History Chart shows the file's name, hashes, and line counts as the other pages do.
- The conflicts page names the branches in its heading as pills, with the checked-out branch filled, and moves a rebase's step to the line below: "Commit 1 of 3 · 1 file with conflicts". The Yours and Theirs columns show what each side did with the letters and colors of file lists. When the page is narrow, the buttons wrap and the table scrolls sideways, where buttons were cut off.
- Tooltips in the Lineage sidebar have one layout: what the row is, its commit as hash, author, age, and date, the commit message, then other facts. A commit's tags, and who committed it when someone else wrote it, moved below the message.
- File rows in the Lineage sidebar look the same in every view: status letter, folder, line counts where the view counts them, and state. Their tooltips give the whole path and the status, and a renamed file's old path on a line of its own. A conflicted file in the Worktrees view has the letter "!" in VS Code's conflict color, where it had "M".
- The Incoming row in the Commits and Branches views shows "3 commits" after its name, where it said "Incoming (3)".
- The Commits view's row for a rebase in progress shows its step with the conflicts: "commit 1 of 3 · 1 conflicted file". The step was in the row's name.
- A branch checked out in another worktree names the worktree's folder in its tooltip, where it gave the full path.
- Branch pickers mark the current branch with a check mark and "current". HEAD's description names the branch it's on, and doesn't call a detached HEAD the current branch.
- The authors CodeLens says `edited` for uncommitted or unsaved edits, such as `Alice Ng +2 · edited`, where it showed `*`.
- Git's errors show in one line: what failed, then Git's first error line, with the files Git lists after it. **Show Output** opens the Lineage output channel with the command and Git's whole output; the commit graph's and the File History Chart's error notices have it too. Messages said "git … failed (exit code 1)" or showed all of Git's output.
- With no folder or no Git repository open, the Changes, Commits, Branches, Worktrees, and Stashes views say so and offer **Open Folder**, where they were empty.
- The tooltips of commits, branches, and worktrees in the sidebar end with **Open Changes** and **Copy Hash**. The blame hover's links say **Open Changes**, **Copy Hash**, and **Open on Remote**, where they said "Open changes", "Copy SHA", and "Open on remote".
- Titles of pickers and input boxes use Title Case, as VS Code does: **New Branch at 142711e**, **Compare with Commit**, **Rename Branch feature/search**. Messages name a file by its path from the repository root.
- Messages name the kind of thing first, without quotes: "Delete the branch feature/search?", "The branch main already exists.", "The commit 142711e isn't on origin yet". Text that people wrote, such as a stash's message, stays in quotes. Messages and setting descriptions use typographic apostrophes and ellipses.
- The merge tool's pane titles name the sides as the conflicts page does: "Yours · main", "Result · from the common ancestor", "Theirs · ddae264 Add priority field". They said "Changes from main" with a long description, which is now the tooltip.

### Fixed

- **Check Out** on a tag in the commit graph asked to switch to a commit and cut the tag's name to 7 characters. It now asks "Switch to the tag v1.1.0?".
- A comparison opened from a commit in the commit graph showed the commit's full hash in its title, labels, and commit lists. It now shows 7 characters.

## 0.3.0 (2026-04-02)

### Added

- Commit and comparison pages name the functions, classes, and methods each file's change added, removed, changed, or moved, under the file in the file list. Click one to go to its first change. In the diff viewer, a toolbar button lists them for the file. This works for TypeScript, JavaScript, Python, and Scala. `lineage.diff.showOutline`, or the button at the top of the file list, turns the rows off.
- The structure diff counts imports in a new order as formatting, so sorted imports are hidden with the other formatting changes. An import added among them is shown on its own. Imports that only run a module, such as `import './setup'`, and imports moved past other code still show as moved.

### Changed

- Commit and comparison pages don't pad the side by side diff with blank lines any more, so they look like the diff viewer: shapes between the sides join each block's two sides. Each file's diff is in a box no taller than the page, and a longer file scrolls inside its box. **Align changes** is now in these pages' gear menu too, and brings back the padding.

### Fixed

- In the side by side diff, the old side couldn't be scrolled when the new side had nothing to scroll, such as a deleted file longer than the window. The wheel over the old side now scrolls it. The same goes for yours in the merge tool.
- In the structure diff, adding an argument to a call and renaming another one could pair the renamed argument with the added one. Every comma after the added argument then showed as changed, the renamed argument showed as added, and its lines joined into one changed block. Now the added argument shows as added and the renamed one as changed.
- In the structure diff, changing an `elif` condition and adding an `elif` after it could pair the old branch with the new one, and show the old branch's code as moved. Now the changed condition shows as changed and the new branch as added.
- In the structure diff, when two arguments, list items, or members swapped places, the comma or semicolon between them showed as removed and added. Now only the code that moved is shown.
- In the structure diff, adding a member at the end of a union type or an operator chain (`'a' | 'b'` → `'a' | 'b' | 'c'`, `price + tax` → `price + tax + shipping`) showed the old members as moved, or put the new operator in the wrong place. Now only the new member and its operator show as added.
- In the structure diff, turning a function into an arrow function, `var` into `const`, or `implicit val` into `given` showed unchanged `)`, `}`, and `;` as removed and added, or `=` as changed to `=`. Now only the words that changed show.
- In the structure diff, code wrapped in new code (`orders` → `orders.filter(…)` on the next line, `y` → `[stop, y]`) showed as one replaced piece, which could pull the line above into the change. Now only the new code shows as added.
- In the structure diff, a line added above a similar line that also changed, such as a new tuple above an edited tuple, could be paired with the edited line. Now the new line shows as added and the edited line as changed.
- In the side by side and inline diff, a line that kept code of its own after part of it moved elsewhere, such as an expression moved into a new variable, counted as moved code: its block showed as added, with no changed words colored. Now the line shows as changed.

## 0.2.0 (2026-04-02)

### Added

- A File History Chart in the panel: the active file's commits on a time axis, one row per author, with dots sized by the lines each commit changed and bars for the lines added and deleted. It zooms, pans, and opens a commit's change on click.
- Scala 2 and Scala 3 in the structure diff, the authors above functions and classes, and the merge tool's syntax check, and Scala colors in the diff and merge views. Optional semicolons, trailing commas, and Scala 3 `end` markers count as formatting.
- Marks on the diff viewer's scrollbars show where the changes are; clicking one goes there.
- The side by side diff of one file isn't padded with blank lines any more, as in PyCharm: the two sides scroll together and keep matching code level, shapes between them join each block's two sides, and a thin line shows where a block has no lines. **Align changes** in the gear menu (`lineage.diff.alignChanges`) brings back the padding. Commit and comparison pages always pad.
- The two sides of a side by side diff, and the three panes of the merge tool, scroll sideways together, as in PyCharm.
- The merge tool isn't padded with blank lines any more, as in PyCharm: shapes between the panes join each block's lines, a thin line shows where a block has no lines, and the panes scroll together through the lines that match. **Align changes** in its new gear menu brings back the padding; it's the same setting as the diff viewer's. Yours has its line numbers next to the strip, and each block's » « and ✕ buttons sit next to the line numbers, as in the diff viewer.
- Dragging the line next to the commit page's file list, between the two sides of a side by side diff, or next to the commit graph's branches panel and commit details, changes their widths, and the line between the commit graph's changed files and message changes their heights. A double-click on a line puts back the default size. Lineage remembers the sizes between sessions.
- A Changes view in the Lineage sidebar, as PyCharm's Commit window shows it with its staging area on: the staged files and the unstaged ones in two groups, with a partly staged file in both. Clicking a file opens its staged or unstaged diff; + and − stage or unstage a file or a whole group. `lineage.views.changes.enabled` turns it off.

### Changed

- The side by side diff is laid out as PyCharm's: both line number columns sit in the middle, with a button for each changed block next to them, as in PyCharm with its staging area on. In unstaged changes, « stages the block and » discards it; in staged changes, » unstages it. The inline view has ✓ to stage and ↶ to discard or unstage. They replace the +, ↶ and − buttons.
- Unstaged and staged diffs call the index "Staged", as PyCharm does. Stepping from file to file goes through the staged files, then the unstaged ones, in one list.
- The diff colors follow PyCharm: in side by side mode, a block with lines on both sides is blue on both sides, a block that only adds lines is green, and one that only removes lines is gray. The inline view shows old lines gray and new lines green.
- Inside a changed block, the diff colors only the words that differ, also inside comments and strings (`ttl` → `ttl=60` colors `=60`), and a thin bar on the other side shows where added or removed words would be, as in PyCharm. A word change that goes past the end of a line is colored to the right edge. Blocks that only add or only remove lines no longer color their words.
- The diff viewer, commit page, and merge tool toolbars use VS Code's icons, laid out as in PyCharm: ↑ ↓ for changes, ← 2/5 files → for files, and icon buttons for collapsing unchanged code, side by side or inline, and the settings menu. The collapse switch is no longer repeated in the settings menu. The commit graph's toolbar, branch tree, and branch and tag labels use VS Code's icons too, with an eye button for the view options as in PyCharm.

### Fixed

- In the side by side diff, blank lines in a changed block weren't colored, though the shape between the sides covered them.
- In the diff, a blank line next to a changed docstring could be paired with a blank line inside the docstring, which pulled unchanged lines into the changed block.
- Blame marks the same added lines as VS Code's change bars in the gutter. When blank lines were added next to other blank lines, blame could say an added line was committed and call an old blank line next to it uncommitted.

## 0.1.0 (2026-04-02)

The first release.

### Added

- Blame for the current line, in the status bar, and for the whole file, with age colors and commit hovers. Commits in `.git-blame-ignore-revs` are skipped.
- A compact style for file blame that shows only the author's initials, and an `${initials}` placeholder for blame text.
- Authors above functions, methods, and classes.
- Commits and File History views, and a commit page that shows every changed file on one page. Merge commits can be compared with either parent, or shown as conflict resolutions only.
- A diff viewer that compares TypeScript, JavaScript, and Python by structure, finds moved code, and hides formatting-only changes. Other languages get a line diff.
- Staging, unstaging, and discarding of blocks and selected lines from the diff viewer.
- Comparisons of branches, tags, and the working tree, with the commits only on each side.
- A commit graph in the panel, with branch and tag filters, text, user, date, and path filters, commit details, and right-click actions for commits and branches.
- A conflicts page and a three-pane merge tool that applies one-sided changes, merges import lists, and merges conflicts word by word.
- Links to GitHub, GitLab, Bitbucket, Azure DevOps, and Gitea for files, commits, branches, and comparisons, and issue links in commit messages.
- A switch for each feature, in the settings and in **Lineage: Turn Features On or Off…**.
