# User guide

How each feature works, in full. The [README](../README.md) has the short version.

## Blame

The line with the cursor shows who last changed it and when, at the end of the line and in the status bar. Hovering either shows the full commit message, with links to open that commit's changes to the file and to copy the commit's hash. Unsaved and uncommitted edits show as "You · Uncommitted changes", and commits listed in `.git-blame-ignore-revs` are skipped.

Lineage blames the file as it is in HEAD, then compares that with the editor's text: lines that match keep their commit, and the others are uncommitted. When added lines could go in more than one place, such as a blank line added next to another blank line, blame marks the same lines as VS Code's change bars in the gutter.

Settings are under `lineage.blame.*` (text templates, on/off switches, size limit); **Lineage: Toggle Current Line Blame** turns the line text on and off. In the templates, `${initials}` is the author's initials ("AN" for Alice Ng, "You" for your own lines), `${ago}` is the relative date ("3 days ago") and `${date}` the full one, written with `lineage.dates.format` when it's set, such as `YYYY-MM-DD HH:mm` or `ddd D MMM [at] HH:mm`. The same format is used for dates in commit tooltips, commit pages, and commit pickers.

`lineage.dates.source` chooses which date is shown everywhere: `authored` (when the change was written, the default) or `committed` (when the commit was made). For commits made separately from the change (a cherry-pick, a rebase, an amend), hovers, tooltips, and commit pages also name the other date and who committed it.

## Authors above functions

Above each function, method, and class, a CodeLens names who last changed most of its lines, such as `Alice Ng +2 · edited`: `+2` means two other people changed it too, and `edited` that it has uncommitted or unsaved edits. Hovering it lists everyone with their line counts; clicking it shows file blame. Blank lines don't count. TypeScript, JavaScript, Python, and Scala use Lineage's own parser; other languages use the outline their language extension provides. It's off by default: check **Authors above functions** in Lineage Settings (in the gear menu of the editor title), or turn on `lineage.codeLens.authors.enabled`.

## File blame

**Show File Blame** in the gear menu of the editor title (or **Lineage: Toggle File Blame**) shows who last changed every line, before the code. Each group of lines from one commit is labeled on its first line, and a thin bar between the labels and the code shows each line's age: orange for today, through green, to dim blue for more than two years. Hovering a label shows the commit with the same links, and clicking it opens the commit's page (for uncommitted lines, the diff against HEAD).

Labels show only the author's initials, such as "AN" for Alice Ng or "You" for your own lines, in a column three characters wide. To show more, clear **Initials only** in Lineage Settings, or set `lineage.blame.gutter.style` to `full`: labels then show the text of `lineage.blame.gutter.format` (the author and the date, such as "Alice Ng, 3 days ago") in a column `lineage.blame.gutter.width` characters wide (30). Add `${message}` to the format, and make the column wider, to also see the commit message. The age bar and the hover are the same in both styles.

VS Code doesn't report clicks on labels, so Lineage treats a click that puts the cursor at the start of a labeled line as a click on the label; labels on empty lines don't respond, since a click anywhere on an empty line looks the same. `lineage.blame.gutter.openCommitOnClick` turns this off. File blame updates as the file changes; settings are under `lineage.blame.gutter.*`.

## Lineage sidebar

- **Changes**: a message box, the commit button, and the files with staged and unstaged changes, arranged as in VS Code's Source Control view. See [Staging](#staging) and [Committing](#committing).
- **Commits**: the current branch with its upstream status (`↑2 ↓1 · origin/main`, "not published", or "is gone" when its upstream branch was deleted on the remote), incoming commits, and the branch's commits (unpushed ones marked), 50 at a time. Tagged commits show a tag icon and their tags first, and an author with "*" means someone else made the commit (a cherry-pick or an applied patch; the tooltip says who). Expand a commit to list its changed files with their status in that commit; click a file to open its change. The view can also show another worktree's branch, and only what a branch has that `main` doesn't. See [Changes since main](#changes-since-main).
- **Branches**: the local branches with how far each is from its upstream branch. See [Branches](#branches).
- **Worktrees**: the repository's worktrees, with each one's branch, changes, and the windows that have it open. See [Worktrees](#worktrees).
- **Stashes**: the repository's stashes, with the branch each one was made on and its age. See [Stashes](#stashes).
- **File History**: the commits that changed the active file, following renames; the version on screen is marked. Click a commit to open its change (with Older / Newer); the inline button opens the file at that commit.
- **Line History**: the commits that changed the lines selected in the active editor. See [Line history](#line-history).
- **Function History**: the commits that changed the function, method, or class at the cursor. See [Function history](#function-history).

The views' tooltips have one layout: what the row is, then its commit (hash, author, age, and date), then the commit message, then other facts. The tooltip of a commit, a branch, or a worktree ends with **Open Changes**, which opens the commit's page, and **Copy Hash**. A file row shows the file's status letter in the colors of Source Control, with "!" for a conflict, then its folder; its tooltip gives the whole path and the status.

**View as Tree**, the tree button in the title bar of the Changes, Branches, Worktrees, and Stashes views and an item of the Commits view's "…" menu, shows the files of a commit, a stash, a worktree, or **Changes since main** in their folders, as Source Control's **View as Tree** does; **View as List** goes back. A folder that has only one folder in it shares its row with it, such as `src/textkit`, and a file in a folder doesn't repeat the folder. Each view has its own switch, and each workspace remembers it; a new workspace starts with VS Code's `scm.defaultViewMode`. In the Changes view, a folder's buttons and right-click menu act on all its files (see [Staging](#staging)). With no folder or no Git repository open, the Changes, Commits, Branches, Worktrees, and Stashes views say so and offer **Open Folder**.

## Changes since main

The Commits view can show how a branch differs from the repository's default branch, such as `main`: the commits that `main` doesn't have, and every file that differs.

- Click a worktree in the Worktrees view. The Commits view shows that worktree's branch, and starts with only the commits that `main` doesn't have. The view's title names the worktree, such as "history-worktree · since main".
- For the branch open in this window, click the filter button in the Commits view's title bar (**Show Only This Branch's Commits**).

The filter button switches between the branch's own commits and all of them. Lineage remembers the choice in each workspace: one for this window's branch, which starts with all commits, and one for the worktrees you click.

While only the branch's own commits are listed, two rows come before them:

- **Changes since main** counts the files that differ from where the branch left `main`, with uncommitted changes and untracked files too. Click it to see all the changes on one page. Above the files, the page lists the commits only in `main` and the commits only in the branch, as [comparisons](#comparisons) do. Expand it to list the files, with the lines each one adds and removes, and "uncommitted" or "conflict" for a file with changes that aren't committed. Click a file to open its diff, where ← and → move through the other files. The inline button opens the file.
- **New on main** lists the commits on `main` that the branch doesn't have yet. What they change isn't in **Changes since main**.

When the view shows another worktree than this window's, the home button in its title bar (**Show This Window's Commits**) goes back. Otherwise the view stays on the worktree, also while you open files of the same repository. It goes back by itself when the worktree is deleted, and follows the active editor's file again when you open one from another repository.

The default branch is the one `origin` points to, or else `main` or `master`. When your local `main` has nothing of its own but is behind `origin/main`, Lineage compares with `origin/main`, so commits you merged from there don't count as the branch's. `lineage.views.commits.baseBranch` names another branch to compare with, such as `develop`. On the default branch itself there's nothing to compare, and the view lists all its commits.

The view updates when the branch, `main`, or the worktree's files change. For a worktree that no window has open, it reads edited files again when this window gets focus.

## Line history

The **Line History** view lists the commits that changed the selected lines, newest first, as `git log -L` finds them: Git follows the lines back through older versions of the file, across renames, and into both sides of merges. With nothing selected, it shows the history of the cursor's line. The view follows the selection as it changes, and its title shows the file and lines, such as `report.py:25–43`. **Lineage: Show Line History** (also in the editor's right-click menu) opens the view.

Click a commit to open its change in the diff viewer at the followed lines. A bar next to the line numbers marks those lines on each side, and they stay visible when unchanged code is collapsed. **Older** and **Newer** step through the commits that changed the lines. The inline button opens the file as it was at that commit, with the lines selected, so the view then follows them from that commit back.

When the selected lines have changes that aren't committed, the view lists **Uncommitted changes** first, which compares the working tree with HEAD. The history follows the committed version of the lines: a changed line follows the line it replaced, and a new line has no history. In a file at a commit (from the File History view or the ← button), the history starts at that commit.

## Function history

The **Function History** view lists the commits that changed the function, method, or class at the cursor, newest first, in TypeScript, JavaScript, Python, and Scala files. It follows the function through the file's history, across renames of the file. When a commit changed the function's name, or moved it into another class, the view keeps following it under its old name, as the structure diff pairs the two, and the commit's tooltip says "Renamed from" the old name. A commit that only moved the function within the file isn't listed. The commit that added the function is the last one. A method is named with its class, such as `TTLCache.set`, and the view's title shows it.

The view follows the cursor and reads the history again only when the cursor moves to another function. A long history takes a moment: the view says how many commits it has read. Click a commit to open its change at the function, which is marked and kept visible, with Older and Newer through the same commits. The inline button opens the file at that commit with the function selected. When the function has changes that aren't committed, **Uncommitted changes** comes first. **Lineage: Show Function History** (also in the editor's right-click menu) opens the view.

## Branches

The **Branches** view in the Lineage sidebar lists the local branches: the current one first, with a check mark, then the others by their last commit, newest first. It starts collapsed; click its title to open it. Each branch shows how far it is from its upstream branch, such as `↑2 ↓1 · origin/main` (2 commits to push, 1 to pull), "not published" when it has no upstream branch, or "is gone" when its upstream branch was deleted on the remote. Then come the worktree that has the branch checked out, if it's another one, and the age of its last commit. The tooltip adds the last commit and the worktree's folder.

- Expand a branch to list its commits, 50 at a time, as the Commits view lists the current branch's: commits that aren't pushed yet are marked, and **Incoming** lists the commits on the upstream branch that the branch doesn't have. Expand a commit to list its files.
- **Check Out** (the first inline button) checks out the branch. Git checks out a branch in only one worktree at a time, so for a branch checked out in another worktree, Lineage offers to open that worktree in a new window. When your changes are in the way, Git's message names the files.
- **Compare with Current Branch** (the second inline button) opens the comparison page: the commits only on each branch, and the files that differ.
- The right-click menu also has **New Branch Here…**, **Open in New Worktree**, **Merge into Current Branch**, **Rebase Current Branch onto This…**, **Compare with Working Tree**, **Show in Commit Graph**, **Rename…**, and **Delete Branch**. A merge or rebase that stops on conflicts offers the conflicts page.
- **Open in New Worktree** checks the branch out in a new folder and opens it. See [Worktrees](#worktrees).
- **Delete Branch** deletes a branch right away when its commits are on its upstream branch, or on HEAD when it has none, as `git branch -d` does. Otherwise it says how many of its commits aren't there, and asks first. After deleting, the message has **Restore**, which makes the branch again at the same commit, with its upstream branch and other settings.
- **New Branch…** in the view's title bar makes a branch where the current branch is, and checks it out.

The view follows the repository of the active editor's file, and reads the branches again when they change, also after `git branch` or `git fetch` in a terminal. `lineage.views.branches.enabled` turns it off.

## Worktrees

A worktree is another folder of the same repository, with another branch checked out. With a worktree for each branch, you can work on two branches at once, each in its own VS Code window.

The **Worktrees** view in the Lineage sidebar lists the repository's worktrees: the ones this window has open first, then the main worktree, then the others by their branch's last commit, newest first. It starts collapsed. Each worktree shows its branch (or `detached at 8c4fc0a`), the number of files with uncommitted changes, how far the branch is from its upstream branch (`↑2 ↓1`), a merge, rebase, cherry-pick, revert, or bisect in progress, "locked", and where it's open: "this window", "open in another window", or "open in 2 other windows". The icon shows the same: a check mark for this window, two windows for another window, a lock, or a warning when the folder is missing. The tooltip adds the folder, the last commit, and the names of the windows that have the worktree open, with their unsaved files.

- Click a worktree to see its commits in the Commits view, and everything that differs from `main`. See [Changes since main](#changes-since-main). The Commit Graph highlights its branch too.
- Expand a worktree with its arrow to list its changed files, marked "staged", "partly staged", or "conflict". A conflicted file has the letter "!". Click a file to compare it with the worktree's HEAD. The inline button opens the file.
- **Open in New Window** (the inline button) opens the worktree in a new VS Code window. If a window has it open already, VS Code brings that window to the front. The right-click menu also has **Show Commits**, which does the same as a click, **Open in This Window**, **Add to Workspace**, **Open in Integrated Terminal**, **Reveal in Finder** (**Reveal in File Explorer** on Windows, **Open Containing Folder** on Linux), **Compare with Current Branch**, **Lock…**, **Unlock**, and **Delete Worktree…**.
- **New Worktree…** (the **+** button in the view's title bar) lists the local branches that no worktree has checked out, and the remote branches that have no local branch of the same name. For a remote branch, Git makes a local branch that tracks it. **New Branch…** at the top of the list makes a new branch, as below.
- **New Branch in New Worktree…** (in the view's "…" menu) makes a branch at the current commit, in a new worktree. If you have uncommitted changes, it asks whether to move them to the new worktree. Lineage moves them with a stash: it stashes them here, applies the stash in the new worktree, then drops the stash. If a step fails, the changes stay in the stash. Unsaved edits don't move, so save your files first.
- **Switch Worktree…** (in the view's "…" menu and the Command Palette) lists the worktrees as the view does. Pick one to open it in a new window, or use its buttons to open it in this window or add it to the workspace. The two items at the top make a new worktree.

New worktrees go in a folder next to the main one: for a repository in `~/code/app`, a worktree for `feature/login` goes in `~/code/app.worktrees/feature-login`. When VS Code's Git extension can make worktrees, Lineage asks it to, so the extension's own setup for new worktrees runs too. `lineage.worktrees.openAfterCreate` says where a new worktree opens: `newWindow` (the default), `thisWindow`, or `prompt`, which asks each time and also offers to add it to the workspace.

**Delete Worktree…** asks first and says what will be lost: the folder with all its files, also the ones Git ignores; files with uncommitted changes; and unsaved files in a window that has the worktree open. It also says when the worktree is locked. The branch stays: the message after deleting has **Delete Branch**, which works as in the Branches view. The main worktree, and a worktree this window has open, can't be deleted.

A worktree whose folder Git can't find shows "folder is missing". If you moved the folder, **Repair…** asks where it is now and tells Git. **Remove from Git's List…** removes the worktree from Git's list, and the branch stays. If the folder is on a drive that isn't connected, use **Lock…** instead: Git keeps a locked worktree in its list.

The view stays up to date in two ways:

- Git keeps each worktree's HEAD, staging, and lock in the main worktree's `.git` folder, which all worktrees share. The view watches those files, so it updates when a worktree is made, deleted, or locked, or switches branch, from any window or from a terminal. For a worktree that no window has open, the view counts the changed files with `git status`, and counts again when this window gets focus.
- Git doesn't know which windows have which worktree open, so each VS Code window keeps a small file in Lineage's storage folder. The file lists the worktrees the window has open, with their changed and unsaved files. A window writes its file when that changes and once a minute, and deletes it when it closes. The other windows read the files when they change. When a window crashes, the others delete its file once they see its process has ended, and ignore a file that hasn't been written for 5 minutes.

When another window deletes a worktree that this window has open, this window says so and offers to close. `lineage.views.worktrees.enabled` turns off the view and the window files.

## Commit page

Clicking a commit (or **Details** in a blame hover) opens the commit page: message, author and committer, hash, parents, the branches and tags that contain the commit, and the diff of every changed file on one scrolling page, with the file list on the side (hidden when the panel is narrow). Drag the line at the list's right edge to make it wider or narrower; double-click the line to go back to the default width. Click a file in the list to scroll to it; **Alt+↓** / **Alt+↑** move between files and **F7** / **Shift+F7** between changes across files. A file's **Open** button shows its change in the diff viewer, with Older / Newer. Hovers, go to definition, and the other commands of the [diff viewer](#diff-viewer) work in each file's diff.

The copy button after the hash copies the whole hash, and the globe button opens the commit on the remote. Click a parent's hash to open the parent's page. Branches and tags show as pills: blue for branches (filled for the current one), purple and dashed for remote branches, and orange for tags. Past ten, the page says how many more there are, and hovering the count names them.

Under each file, the list names the functions, classes, and methods the change added, removed, changed, or moved, for TypeScript, JavaScript, Python, and Scala files; methods are listed under their class. The icon's color says what happened, as in the diff: green for added, gray for removed, blue for changed, and purple for moved. A mark at the end of the row says what happened: **A** for added, **D** for removed, **M** for modified, **R** for renamed (a renamed function shows its old name too), and **⇅** for moved; hover it for the word. A definition whose only changes are formatting has its name in gray. Click one to scroll to its first change, or to its first line when it was added, removed, or only moved. Changes inside a function nested in another function count for the outer one, and a definition whose only changes are formatting is listed only while formatting changes are shown. The cube button at the top of the list (`lineage.diff.showOutline`) shows or hides these rows. Files compared by lines (other languages, and files with syntax errors) have no rows.

For a merge commit, **Compare with** switches between the merge's changes against its first parent (the default), against its second parent, and **Conflict resolutions**: only the files where the merge differs from every parent (conflicts it resolved, and edits made during the merge, as `git show --cc` shows them), each compared with every parent, so you see all three versions. Those files are marked "resolved" in the other views too.

## Staging

The **Changes** view in the Lineage sidebar lists the files with staged changes under **Staged Changes**, and the files with unstaged changes (untracked ones too) under **Changes**. A file with staged and unstaged changes is in both. Without staged files, only **Changes** shows. Each file has its icon, folder, and status letter. Click a file to open its staged or unstaged diff. The buttons of a row show when the mouse is on it: **+** stages a file, **−** unstages it, and the same buttons on a group act on all its files. **Discard Changes** (↶), on an unstaged file or on the **Changes** group, asks first, then puts each file back to its staged version, or to the last commit's version when nothing is staged; a deleted file comes back. This can't be undone. Untracked files move to the trash. Unsaved edits in an open editor stay. The view follows the repository of the active editor's file, and updates when VS Code's Git extension sees a change. **+** stages the file as it's saved.

**View as Tree**, the tree button in the view's title bar, shows the files in their folders, as Source Control's **View as Tree** does; **View as List** goes back. A folder that has only one folder in it shares its row with it, such as `src/textkit`. Click a folder to close or open it. Its buttons and right-click menu act on all its files: **+** on a folder stages everything in it. Folders get the icons of your file icon theme, when it has folder icons. Each workspace remembers its choice, and a new one starts with VS Code's `scm.defaultViewMode`.

Select several files with Cmd or Ctrl and a click, or a range with Shift. The buttons and the right-click menu of a selected file then act on all the selected files they fit: **+** on one of them stages the unstaged ones. With the keyboard, the arrow keys move, Shift and an arrow key selects, Enter opens the diff, Left and Right close and open a group or a folder (or move to the row it's in, or to its first row), and Cmd+A or Ctrl+A selects every file that shows.

**Lineage: Open Unstaged Changes** (Staged → Working Tree) and **Open Staged Changes** (HEAD → Staged) open the diff viewer for the active file; they're also in the editor's "…" menu and in the right-click menu of files in the Source Control view. **Staged** is the index, as PyCharm names it, and **Working Tree** is the files on disk.

Each changed block has buttons between the two sides, as in PyCharm with its staging area on. Each one copies the block from one side to the other: in unstaged changes, **«** next to the new side's line numbers stages the block, and **»** next to the old side's numbers discards it (puts the staged version back in the file). In staged changes, **»** unstages it (puts HEAD's version back in the index). The inline view has **↶** (discard or unstage) on the block's first line and **✓** (stage) on its first new line. Moved code is staged, unstaged, or discarded at both places at once. Select lines in the diff and use **Stage Lines**, **Discard Lines**, or **Unstage Lines** to act on those lines only; picking a changed line in the side-by-side view picks its old and new version together. **Stage File**, **Discard File** (asks first), and **Unstage File** act on the whole file.

Discarding edits the file in the editor, so Undo brings the lines back. Picking lines needs UTF-8 files; other encodings can only be staged as a whole file. The diff updates when the index or the file changes.

## Committing

The **Changes** view has a message box and a commit button above its files, as VS Code's Source Control view does. What the button commits depends on what's staged and selected, and its label says it:

| Button                      | When                                            | What it commits                                                             |
| --------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------- |
| **Commit**                  | Something is staged                             | The staged versions. Unstaged changes stay.                                 |
| **Commit 3 Selected Files** | Nothing is staged, several files are selected   | Only those files, as they are on disk. No staging needed.                   |
| **Commit All**              | Nothing is staged, at most one file is selected | Every changed file as it is on disk, untracked ones too. No staging needed. |

Cmd+Enter or Ctrl+Enter in the box presses the button. Without a message, the button asks for one. The message can have several lines, and the box grows with it. It's kept until it's committed, for each repository, also when VS Code restarts.

The **⌄** button next to it has the other ways to commit:

- **Commit Staged Changes**, **Commit Selected Files**, and **Commit All Changes** commit just that, whatever the button says. Other staged files stay staged when you commit selected ones.
- **Amend Last Commit** changes the last commit instead of making a new one. See below.
- **Commit & Push** and **Commit & Sync** commit what the button says, then push, or pull and push, as VS Code's own commands do. They show when the repository has a remote.
- **Undo Last Commit** takes the last commit off the branch, leaves its changes staged, and puts its message back in the box, unless you've written something there.

A file selected under **Staged Changes** goes in with its staged version, and one selected under **Changes** goes in as it is on disk. So for a partly staged file, the row you pick decides. Right-click a file, a group, or a selection and choose **Commit Only These Files** to commit it, also when it's a single file.

After **Amend Last Commit**, a line under the box names the commit, and an empty box gets its message to edit. The button then says **Amend Commit**. With nothing staged, it's **Amend Message**, which changes only the message, or **Amend with 3 Selected Files**. The **⌄** menu has **Amend with All Changes**. **×** goes back to making a new commit. Amend also turns itself off when another commit becomes the last one, such as after switching branches.

The view's "…" menu and the Command Palette have **Commit Staged Changes**, **Commit All Changes**, and **Undo Last Commit** too. While the Changes view is closed or its message box is turned off, the commit commands ask for a message.

Lineage asks first when:

- A file to commit has unsaved edits, since Git commits the files on disk: **Save and Commit** or **Commit Without Saving**. Staged versions go in as they are, without asking.
- The commit to amend or undo is already on a remote branch, or the commit to undo is a merge.

Git makes the commits, so hooks, signing, and your Git settings work as in a terminal. When a hook refuses a commit, the message stays in the box and what was staged stays as it was. **Show Output** on the error has the hook's whole output. After a merge, a squash, or a cherry-pick that's waiting for a commit, the box has the message Git prepared. Files with unresolved conflicts have to be resolved first, and during a merge or a cherry-pick, only everything that's staged can be committed, not single files.

These settings of VS Code's Git extension also apply here: `git.smartCommitChanges` (with `tracked`, Commit All leaves out untracked files), `git.promptToSaveFilesBeforeCommit` (`never` turns off the question about unsaved edits), `git.alwaysSignOff`, and `git.enableCommitSigning`. `lineage.commitBox.enabled` turns off the message box and the button, and leaves the list of files.

## Stashes

The **Stashes** view in the Lineage sidebar lists the repository's stashes, newest first, with the branch each one was made on (or `detached at 8c4fc0a` for a stash made on a detached HEAD) and how long ago. It starts collapsed; click its title to open it. A stash made without a message shows Git's own, such as "WIP on main: b84f157 Add docstrings".

- Click a stash to open its page: the commit page, with the stash's message and the diff of every file it changed, compared with the commit it was made on. Untracked files it took are listed last, with the status U.
- Expand a stash to list its files. Click a file to open its change in the diff viewer, where ← and → move through the stash's other files.
- **Apply** (the first inline button) puts the stash's changes back in the working tree and keeps the stash. **Pop** (the second) does the same and drops the stash.
- The right-click menu also has **Create Branch from Stash…**, which makes a branch at the commit the stash was made on, checks it out, applies the stash there, and drops it, and **Drop Stash…**, which deletes the stash after asking.
- **Stash Changes…** in the view's title bar asks what to stash: changes to tracked files, also untracked files, or only staged changes (Git 2.35 or later). Then it asks for a message; leave it empty for Git's own. When there's nothing to stash, it says so. Git can't always take all the changes out of the working tree, such as staged changes when unstaged edits touch the same lines. It still makes the stash then, and Lineage says that some changes are still in the working tree too.

Git puts a stash's untracked files back apart from its other changes, so it can apply part of a stash. Before applying one, Lineage checks that your changes and other files aren't in the way, and when they are, it applies nothing and names the files to commit, stash, move, or delete first. **Create Branch from Stash…** checks the same before it makes the branch, and also asks you to commit or unstage your staged changes when the stash has staged changes of its own. Git has a few more cases, such as a file renamed since the stash that you changed; if Git still puts back some files then, the message names them.

When applying, popping, or making a branch leaves conflicts, a warning names up to three of the files and offers the conflicts page. Git keeps a stash that didn't apply cleanly, so drop it once the conflicts are resolved. Git 2.34 doesn't put back a stash's untracked files when other files have conflicts; the warning then names them and says to keep the stash, which still has them.

The view follows the repository of the active editor's file, and reads the list again when the repository changes, such as after `git stash` in a terminal. `lineage.views.stashes.enabled` turns it off.

## Errors

When Git fails, the message says what failed and gives Git's first error line, such as "Couldn’t delete the branch fix: the branch 'fix' is not fully merged". When Git lists files after that line, the message names the first three. **Show Output** opens the Lineage output channel, which has the command and Git's whole output. The commit graph and the File History Chart have **Show Output** in their error notices too.

When the Changes view can't list the changes, it shows the error in place of the files, and the output channel has the whole error with where it happened. When a view or a page of Lineage fails to show itself, it shows "Couldn’t show this view" with the error, **Show Output**, and **Reload**, which draws it again, instead of staying blank.

### Logs

The Lineage output channel is a log, and VS Code also writes it to a file. To get more detail, such as when a view stays blank without an error, run **Developer: Set Log Level…**, choose **Lineage**, then **Debug**. The log then also has each step of showing the Changes view: when it opens, is shown, or is hidden; what it sent to its page and whether the page got it; and the page's size when it starts, when it first draws, and after each resize. Do what went wrong again, then run **Developer: Open Extension Logs Folder**: the file is `lineage-dev.lineage/Lineage.log`. Each window has its own folder, and VS Code keeps the logs of the last few sessions. Set the level back to **Info** afterwards.

## Gear menu and Lineage Settings

The gear button in the editor title opens Lineage's menu for the file:

- **Show File Blame**, or **Hide File Blame** while it's shown. See [File blame](#file-blame).
- **Open Previous Revision**. See [Revisions](#revisions).
- **Lineage Settings…**, described below.
- **Turn Features On or Off…**. See [Turning features off](#turning-features-off).

To also have file blame and **Open Previous Revision** as buttons next to the gear (a person and ←), check **File blame button** and **Previous revision button** in Lineage Settings, or turn on `lineage.blame.gutter.showButton` and `lineage.revisions.showButton`. On a file at a commit, the ← and → buttons always show.

**Lineage Settings…** shows a checklist of the settings for what the editor shows. Check or clear boxes and press Enter to apply them:

| Box                                    | Setting                                                           |
| -------------------------------------- | ----------------------------------------------------------------- |
| Current line blame                     | `lineage.blame.currentLine.enabled`                               |
| Status bar blame                       | `lineage.blame.statusBar.enabled`                                 |
| Blame hover                            | `lineage.blame.hover.enabled`                                     |
| Authors above functions                | `lineage.codeLens.authors.enabled`                                |
| Skip commits in .git-blame-ignore-revs | `lineage.blame.useIgnoreRevsFile`                                 |
| Initials only                          | `lineage.blame.gutter.style`: `compact` when checked, else `full` |
| Age colors                             | `lineage.blame.gutter.ageColors`                                  |
| Open the commit on click               | `lineage.blame.gutter.openCommitOnClick`                          |
| File blame button                      | `lineage.blame.gutter.showButton`                                 |
| Previous revision button               | `lineage.revisions.showButton`                                    |
| Commit dates                           | `lineage.dates.source`: `committed` when checked, else `authored` |

The two buttons at the top of the list open all of Lineage's settings in the Settings editor and the features checklist (see the next section), and keep the boxes you changed. A setting that the workspace sets is changed in the workspace's settings. To hide the gear, right-click it and hide it, as with VS Code's other editor title buttons. Lineage Settings… and Turn Features On or Off… are also in the Command Palette.

## Turning features off

**Lineage: Turn Features On or Off…** (also in the gear menu of the editor title and the "…" menu of the Lineage views) shows a checklist of the features. Each one is also a setting:

| Setting                                 | Feature                              |
| --------------------------------------- | ------------------------------------ |
| `lineage.blame.currentLine.enabled`     | Blame at the end of the current line |
| `lineage.blame.statusBar.enabled`       | Blame in the status bar              |
| `lineage.blame.hover.enabled`           | Commit details on hover              |
| `lineage.blame.gutter.enabled`          | File blame                           |
| `lineage.codeLens.authors.enabled`      | Authors above functions              |
| `lineage.revisions.enabled`             | Stepping through revisions           |
| `lineage.views.changes.enabled`         | Changes view                         |
| `lineage.views.commits.enabled`         | Commits view                         |
| `lineage.views.branches.enabled`        | Branches view                        |
| `lineage.views.worktrees.enabled`       | Worktrees view                       |
| `lineage.views.stashes.enabled`         | Stashes view                         |
| `lineage.views.fileHistory.enabled`     | File History view                    |
| `lineage.views.lineHistory.enabled`     | Line History view                    |
| `lineage.views.functionHistory.enabled` | Function History view                |
| `lineage.remotes.enabled`               | Links to remote services             |
| `lineage.autolinks.enabled`             | Issue links                          |
| `lineage.staging.enabled`               | Staging and committing               |
| `lineage.commitBox.enabled`             | Message box and commit button        |
| `lineage.graph.enabled`                 | Commit Graph                         |
| `lineage.fileHistoryChart.enabled`      | File History Chart                   |
| `lineage.merge.enabled`                 | Conflicts page and merge tool        |

A feature that's off disappears from buttons, menus, views, and the Command Palette.

## Comparisons

**Lineage: Compare Branches or Tags (All Files)…** (also the compare button in the Commits view) shows the same page as a commit for any two branches, tags, or HEAD, or for one of them and the working tree. In its first list, the current branch has a check mark and says "current", and the compare button next to a branch or tag compares it with the current branch right away; **Lineage: Compare Branch or Tag with Current Branch (All Files)…** (also in the Commits view's "…" menu) does the same.

**Changes since main** in the Commits view opens the same page for all that a branch changes, with its untracked files too. See [Changes since main](#changes-since-main).

The toolbar names the two versions, with branches and tags as pills. Above the files, the page lists the commits only in the first version and the commits only in the second, as `git log second..first` and `git log first..second` list them (for the working tree, the commits of HEAD). Each list shows the 200 newest and counts the rest. Clicking a commit opens its page in a tab of its own, so the comparison stays open.

When the comparison is with the working tree, each file with staged changes has a green mark after its name: **●** when all of its change is staged, **◐** when part of it is. Hovering the mark says how much, such as "2 of 5 changed blocks are staged" (blocks of its uncommitted change, as `git diff` counts them), and how many blocks are partly staged (with staged and unstaged lines). The marks update when you stage or unstage, in Lineage or anywhere else; they count saved files only.

## Commit Graph

The Lineage tab in the panel (**Lineage: Show Commit Graph**, or the graph button in the Commits view) shows every branch's commits with the lines between them, newest first, as PyCharm's Git log shows them. Each line has its own color; the current commit has a ring, merge commits are dimmed, the current branch's commits have a background, and your own commits are bold. Branch, remote branch, and tag labels sit next to the message as pills in the colors the other pages use, with the current branch filled. In a narrow view, the labels are cut first, so the message keeps its room.

- **Left**: the branches and tags in folders (`feature/…`), with a search box; clicking one shows only its commits.
- **Above the list**: **Text or hash** (with buttons for regular expressions and for matching case), **Branch**, **User**, **Date**, and **Paths** filters. While a text, user, or path filter leaves commits out, the lines are hidden, since they wouldn't be true.
- **Right**: the selected commit's changed files (click one to open its change), then its message, hash (with a button to copy it), people, date, labels, and the branches that contain it.
- **View options** (the eye button) turns the side panels, tag names, labels on the left, the Author, Date, and Hash columns, and each highlight on or off.

The view options are saved in the `lineage.graph.*` settings, so you can also set them in the Settings editor or in a workspace's settings. Pointing at an option in the menu shows its setting's name.

| Setting                                | View option                                      | Default |
| -------------------------------------- | ------------------------------------------------ | ------- |
| `lineage.graph.showBranchesPanel`      | Branches panel on the left                       | on      |
| `lineage.graph.showCommitDetails`      | Selected commit's files and message on the right | on      |
| `lineage.graph.showTagNames`           | Tag names (off: only the tag icon)               | off     |
| `lineage.graph.referencesOnLeft`       | Branch and tag labels before the message         | off     |
| `lineage.graph.showAuthorColumn`       | Author column                                    | on      |
| `lineage.graph.showDateColumn`         | Date column                                      | on      |
| `lineage.graph.showHashColumn`         | Hash column                                      | off     |
| `lineage.graph.highlightMyCommits`     | Your commits in bold                             | on      |
| `lineage.graph.dimMergeCommits`        | Merge commits dimmed                             | on      |
| `lineage.graph.highlightCurrentBranch` | Current branch's commits with a background       | on      |

Drag the line next to a side panel to make it wider or narrower, or the line between the changed files and the message to share the height differently; double-click a line to go back to the default size. Lineage remembers the sizes between sessions.

The columns of the list can be dragged too. The lines between them show when you point at them: after the graph, and before the author, the date, and the hash. The message takes the room the other columns leave, so dragging the line before the author also makes the message wider or narrower. The message keeps at least 160 pixels; to give a column more room than that allows, make another one narrower first. The graph is only as wide as its lines need. Past 16 lines side by side it's cut, unless you drag it wider. Double-click a line to go back to the column's default width.

Double-click or Enter opens the commit's page; ↑ and ↓ move the selection; 500 more commits load when you scroll to the end.

Right-click a commit to open it, compare it with HEAD or the working tree, switch to it, create a branch or tag there, cherry-pick or revert it, reset the current branch to it (soft, mixed, hard, or keep), copy its hash, or open it on the remote. Right-click a branch label or a branch in the panel to check it out, branch from it, merge it into the current branch, rebase the current branch onto it, compare it with the current branch, or delete it. A cherry-pick, revert, merge, or rebase that stops on conflicts offers the conflicts page.

When you click a worktree in the Worktrees view, the graph gives that worktree's branch the background instead of the current branch, and selects its last commit. The graph doesn't open on its own for this, and `lineage.graph.followWorktree` turns it off. The home button in the Commits view goes back to the current branch.

**Show in Commit Graph** in the right-click menu of the Commits, File History, Line History, and Function History views selects a commit there. `lineage.graph.enabled` turns the graph off.

## File History Chart

The File History Chart tab in the panel (**Lineage: Show File History Chart**, or the chart button in the File History view) shows the commits that changed the active file, following renames, on a time axis. It follows the active editor, as the File History view does.

- Each author has a row, with the author who made the most commits at the top. The number after the name counts their commits. Pointing at a name highlights that author's commits.
- Each commit is a dot in its author's row. A dot's area grows with the lines the commit changed; binary files get an empty circle. When the editor shows an older version of the file, its commit is selected and has a dashed outline.
- Under the rows, a bar for each commit shows the lines it added (up, green) and deleted (down, red), scaled to the commits in view.
- Pointing at a dot or bar shows the commit's message, hash, author, date, and line counts. Clicking it opens the commit's change to the file in the diff viewer, with Older / Newer.

Scrolling over the chart zooms the time axis around the pointer, and scrolling sideways or dragging moves along it. **Show All**, double-click, or **0** shows the whole history again. With the chart focused, ← and → select the previous and next commit, Home and End the first and last, Enter opens the selected commit's change, and + and − zoom.

Right-click a commit to open its page, show it in the Commit Graph, or copy its hash. Dates follow `lineage.dates.source`. `lineage.fileHistoryChart.enabled` turns the chart off.

## Merge conflicts

**Lineage: Show Merge Conflicts** (also the merge button on Source Control's Merge Changes group, and the row the Commits view shows during a merge, rebase, cherry-pick, or revert) lists the conflicted files, what each side did to them, and how many conflicts and one-sided changes each has. The heading names the branches as pills, such as "Rebasing feature/priority onto main", and the line below it says which commit of a rebase is being applied. Each file shows what each side did with the letters and colors of file lists: "M Modified". It also lists conflicts that Git leaves without a merge, rebase, cherry-pick, or revert, such as when a stash doesn't apply cleanly. Then there's nothing to abort or continue. For a stash, Yours is your branch and Theirs is the stash; the page names Theirs "the stash" when Git's conflict markers in a file show it, and "the applied changes" otherwise, such as when one side deleted the file.

- **Merge…** opens the merge tool.
- **Accept Yours** / **Accept Theirs** take one side's whole file (or delete it, if that side deleted it).
- At the bottom: **Resolve Simple Conflicts** merges every file whose conflicts Lineage can all merge by itself, **Abort**, **Skip This Commit** (rebases and cherry-picks), and **Commit Merge** / **Continue Rebase**, which run with Git's prepared message.

The merge tool (also **Open in Merge Tool** in a conflicted file's editor title and in Source Control's right-click menu) shows yours │ the result │ theirs. Each pane's title names its side as the conflicts page does: "Yours · main", "Theirs · ddae264 Add priority field". As in the diff viewer, the panes aren't padded with blank lines: shapes in the strips between them join each block's lines in one pane to its lines in the next, a thin line shows where a block has no lines, and the three panes scroll together, keeping matching code level, also sideways. Yours has its line numbers after its text, next to the strip, and no scrollbar of its own; the wheel over it scrolls all three. **Align changes** in the gear menu (`lineage.diff.alignChanges`, shared with the diff viewer) pads the panes instead, so every block sits side by side. The result starts from the common ancestor, with the changes only one side made already applied (`lineage.merge.applyNonConflicting`) and conflicts in import lists merged (`lineage.merge.resolveImports`).

Next to the line numbers of yours and theirs, **»** / **«** apply a block's change from that side (in a conflict, the second side goes after the first) and **✕** leaves it out; the **✦** in the result's gutter merges a conflict where the two sides changed different words, unless that would add syntax errors. You can edit the result; typing inside an open block resolves it, and Undo brings back a block's state with its text. **F7** / **Shift+F7** move between open blocks. **Apply** writes the result and marks the file resolved; **Cancel** (or closing the tab) leaves the file as it was.

## Remote links

Lineage links to GitHub (including GitHub Enterprise), GitLab, Bitbucket, Azure DevOps, and Gitea (including Codeberg and Forgejo):

- **Lineage: Open File on Remote** / **Copy Remote File Link** (also in the editor's right-click menu) link to the selected lines.
- **Open Commit on Remote** / **Copy Remote Commit Link** (also in blame hovers, the commit page, and right-click menus of commits in the sidebar).
- **Open Branch on Remote** / **Copy Remote Branch Link**.
- **Open Repository on Remote** (globe button in the Commits view).
- **Open Comparison on Remote…** compares another branch on the remote with the current one.

The remote is the current branch's upstream remote, then `origin`, then any other remote on a known service. File links point to a commit, so they keep working after the branch moves; if your latest commits aren't pushed, the link uses the newest commit the remote has and says so. Set `lineage.remotes.linkTo` to `branch` to link to the branch instead, and map self-hosted servers whose names don't say which service they run in `lineage.remotes.customHosts`, such as `{ "git.mycorp.com": "gitlab" }`.

## Issue links

Issue IDs in commit messages are links in blame hovers, on commit pages, and in the tooltips of the Lineage sidebar. `#123` opens issue or pull request 123 on GitHub, Gitea, or Bitbucket (GitHub and Gitea show the pull request when 123 is one); on GitLab `#123` is an issue and `!123` a merge request, and on Azure DevOps `#123` is a work item and `!123` a pull request. The service is found the same way as for remote links.

Add your own IDs, such as Jira keys, in `lineage.autolinks.rules`: `[{ "prefix": "PROJ-", "url": "https://mycorp.atlassian.net/browse/PROJ-<num>" }]` links `PROJ-45`. `<num>` stands for the number after the prefix. For IDs a prefix can't describe, give a regular expression as `pattern` instead; `<num>` is then its first group, or the whole match. Add `"ignoreCase": true` to match other letter cases. Your rules come first, so a `#` rule replaces the service's links. `lineage.autolinks.enabled` turns the links off.

## Revisions

**Open Previous Revision** in the gear menu of the editor title (also **Lineage: Open Previous Revision**) opens the file as it was at the last commit that changed it, keeping the cursor line; on a file at a commit, the ← and → buttons step through its history and another button opens the file in the working tree. Tabs read like `strings.py (b84f157)`.

**Lineage: Compare with HEAD / Previous Revision / Branch or Tag… / Commit…** open the diff viewer against those versions; **Lineage: Open Changes of the Line's Commit** opens the commit that last changed the cursor line, and **Lineage: Open File at Commit…** picks any commit from the file's history. When the diff viewer shows one commit's change (also from blame), **Older** and **Newer** step through the commits that changed the file, following renames.

## Diff viewer

The comparison with HEAD uses the active file's current text (including unsaved edits) and updates as you type. The viewer highlights added, removed, changed, and moved code, keeps both sides scrolling together, hides formatting-only changes unless you turn them on, and moves between changes with F7 / Shift+F7. Clicking moved code jumps to its other location.

Above each side, the viewer names its version as the other pages do: HEAD with the branch it's on (or the commit, when HEAD is detached), Staged, Working Tree ("Working Tree · unsaved" with unsaved edits), a branch or tag in a colored pill, or a commit's hash and subject. The newer side of a commit's change also has the author and age, such as `142711e · Add docstrings · Alice Ng, 4 days ago`, and the older side is the parent's own hash and subject. A renamed file adds its old path to the older side, and a side whose version doesn't have the file says "no file in this version".

In side by side mode, the two line number columns sit next to each other in the middle, as in PyCharm: the old side's numbers are after its text. Between them, a shape joins each changed block's lines on the old side to its lines on the new side. When the diff scrolls on its own, the old side has no scrollbar; the wheel scrolls both sides from either one. When the new side can't scroll, such as the empty new side of a deleted file, the wheel over the old side scrolls the old side. Scrolling sideways also moves both sides, on commit pages too; a side with shorter lines stops at its end.

To scroll one side on its own, drag it up or down with the right mouse button. The text moves with the pointer, and the other side stays where it is. A side can be dragged past the top and bottom of its file, which leaves blank space there, until about two lines of it are still in view; so you can also drag a short file, or one whose unchanged code is hidden, that has little or nothing to scroll. This helps where matching code isn't level, such as next to a long block the other side doesn't have. Afterward, the two sides keep that distance while they scroll together. A right-click without dragging lines them up again, keeping the side you clicked where it is; so do F7, Shift+F7, and picking a function or class in the outline. On macOS, where the right-click menu opens as soon as the button goes down, it opens over the code of a diff when you let go of the button instead, and only if you didn't drag. This works where the diff scrolls on its own: in the diff viewer, and in a file's box on commit and comparison pages.

The diff of one file isn't padded with blank lines, as in PyCharm. The two sides scroll together and keep matching code level with each other, so a side passes over a block the other side doesn't have. Where a block has no lines on one side, a thin line on that side shows where its lines would be, and the shape fans out from it. **Align changes** in the gear menu (`lineage.diff.alignChanges`) pads the sides with blank lines instead, so every block sits side by side and its shape is a straight band. On commit and comparison pages, each file's diff is in a box as tall as the file, but no taller than the page below the file's header. The page has one scrollbar: while the page scrolls through a longer file, its box stays below the file's header and the file's lines scroll in it, so the scrollbar and the wheel go through every line of every file. The marks of the file's changes are at the box's right edge. With **Align changes**, the page pads every diff instead, and each diff is as tall as its file.

Long lines can wrap to the width of their pane, in both layouts and on commit and comparison pages. **Word Wrap** in the gear menu (`lineage.diff.wordWrap`) has three choices: **Off**, **On**, and **Same as the editor**, the default. **Same as the editor** wraps lines when VS Code's diff editor would: it follows `diffEditor.wordWrap`, or `editor.wordWrap` when that is `inherit`, including their settings for one language. VS Code wraps Markdown files by default, so Markdown diffs wrap and code doesn't until you change those settings. Any `editor.wordWrap` value but `off` wraps at the pane's edge. **Alt+Z**, as in VS Code, switches to **Off** when the lines on screen wrap and to **On** when they don't; on a commit page, that's the file at the top. A wrapped line's next rows start below its text, after its indentation, but no further than the middle of the pane. While lines wrap, side by side diffs aren't padded even with **Align changes** on, since the padding is counted in lines and a wrapped line is taller than one; **Align changes** is dimmed in the menu while the lines of the diff wrap. The two sides still scroll together and keep matching code level. Their text areas can differ in width, so they can wrap the same line at different places, and matching code can then be a row or two apart in parts of the view. When the width changes, such as when you drag the line between the sides, the side you scrolled last stays and the other side moves to match.

The colors are PyCharm's. The green and the blue are Lineage's own and the same in every dark theme, with darker ones in light themes; the gray and the purple come from your VS Code theme. In side by side mode, a block with lines on both sides is blue on both sides, with the replaced words in a stronger blue; words added or removed inside it are green or gray. A block that only adds lines is green, one that only removes lines is gray, and moved code is purple. Every line of a block is colored, blank lines too, so the colors cover the same lines as the shape between the sides. The inline view shows old lines gray and new lines green. Added and deleted files aren't colored, since every line is new or every line is gone; the side without the file says "no file in this version".

Inside a block with lines on both sides, only the words that differ are colored, also inside comments and strings: `ttl` → `ttl=60` colors `=60`. Where words were added or removed on one side, a thin bar on the other side shows where they would be. A word change that goes on past the end of a line is colored to the right edge, and a line added or removed inside such a block is colored edge to edge. Blocks that only add or only remove lines have no word colors. In Markdown, plain text, reStructuredText, AsciiDoc, and LaTeX files, changes on one line that are only a few short words apart are joined into one, so a rewritten sentence is one colored piece: two changes join when at most 8 characters other than spaces are between them and one of them is at least 10 characters long. Marks show where each side's changes are in the whole file, on the new side's scrollbar and at the old side's left edge; click one to go there.

TypeScript, JavaScript, Python, and Scala are compared by structure; other languages, and files with syntax errors, get a line diff. In Scala, optional semicolons, trailing commas, and Scala 3 `end` markers count as formatting. Imports in a new order count as formatting too, such as after sorting them: an import that moved among the imports next to it, or a name that moved inside an import's list (`{ writeFile, readFile }` → `{ readFile, writeFile }`). The imports are then shown side by side in their new order, so an import added among them is colored on its own. Imports that only run a module, such as `import './setup'`, keep their order: moving one, or moving another import past one, shows as moved code, since it can change what the program does. So does an import moved past other code or into a function. For these languages, the cube button in the toolbar, with a number, lists the functions, classes, and methods with changes, as the file list of a commit page does; click one to go to it. VS Code has no built-in Scala language, so Lineage registers `.scala`, `.sc`, `.sbt`, and `.mill` files as Scala. If Metals or the Scala Syntax extension is installed, VS Code combines their registration with Lineage's.

When the diff was opened from a list of files (a commit or stash page, a file in the Commits or Stashes view, a comparison page, or the unstaged or staged changes), the toolbar shows ← and → buttons around the file's place in the list, such as **2/5 files**, and F7 at the last change says which file is next; a second F7 opens it at its first change. Shift+F7 at the first change goes back the same way, to the previous file's last change. Binary files are left out of the list. For staged and unstaged changes, the list has the staged files and then the unstaged ones, each by path, as the Changes view lists them, so a partly staged file is in it twice. `lineage.diff.continueToNextFile` turns off moving on with F7 (the file buttons stay).

The toolbar uses VS Code's icons and is laid out as PyCharm's. On the left: ↑ and ↓ for changes, ← and → for files, Older and Newer for commits, the file button that opens the file in the editor, and the collapse button (two chevrons), which hides unchanged code except a few lines around each change; click a hidden block to show it. Then the file's name, its folder in gray, and the diff mode, and on the right the summary, the side by side and inline buttons (also **Alt+I**), and the gear menu. The menu holds what the comparison ignores (whitespace at line ends or all of it, blank lines, letter case, line endings), whether formatting changes are shown, whether changes are aligned, word wrap, and whether F7 goes on to the next file. The commit page has the same controls.

The file button after Older and Newer (VS Code's "go to file" icon), or **F4** as in PyCharm, opens the file from the working tree in the editor, at the line you're on in the diff: the line you clicked, if it's still on screen; else the change F7 or Shift+F7 last went to, until you scroll; else the line in the middle of the view. When neither side is the working tree, such as for a commit's change, Lineage finds the same line in the working tree with a line diff, so lines added or removed since then don't throw it off. The same button after each side's name opens that side's version at that line: the working tree's file, or a read-only copy of the file at a commit, HEAD, a branch, a tag, or a stash, in a tab such as `strings.py (b84f157)`. The staged version has no button. The file opens in the diff's editor group, and the diff stays open in its tab. F4 is a VS Code keybinding of the command **Lineage: Open File in Working Tree**, so you can change it in Keyboard Shortcuts. It works while the diff viewer has focus; elsewhere F4 keeps its other uses, such as going to the next search result.

When the new side is the working tree's file, you can edit it in the diff: in a comparison of the file with HEAD, a branch, a commit, or the last change (Compare with Previous), and in the diff of unstaged changes. Click in the new side and type. The edits go into the file's document in VS Code, as if you typed in its editor, so the file has unsaved changes and its editor shows them. The diff is computed again a moment after you stop typing. Enter keeps the line's indentation, Tab and Shift+Tab indent and outdent with the file's tab size and spaces or tabs, and Ctrl+Z or Cmd+Z undoes. Save with Ctrl+S or Cmd+S while the diff viewer is the active tab (the command **Lineage: Save Edited File**), or in the file's editor. Only the side by side layout can edit; Alt+I switches to it from the inline layout. The old side and diffs of two commits are read-only.

The code in the diff has the language features of VS Code's editor, from the language extensions you have installed. Hover a name to see its type and documentation. Click a name to mark its other uses in the file; uses that change it have a stronger color. Hold Ctrl (Cmd on macOS) to underline a name, and Ctrl+click or Cmd+click it to go to its definition. The right-click menu has **Go to Definition** (F12), **Go to Declaration**, **Go to Type Definition**, **Go to Implementations** (Ctrl+F12, Cmd+F12 on macOS), **Go to References** (Shift+F12), **Find All References** (Shift+Alt+F12), **Find All Implementations**, **Show Call Hierarchy** (Shift+Alt+H), and **Show Type Hierarchy**. The keys work while the diff has focus, and the commands are in the Command Palette then too. They work on both sides, in both layouts, and on commit, stash, and comparison pages.

When the result is in the same file and a side of the diff has its line, the diff selects it there; otherwise the file opens in an editor. When there's more than one result, a list shows them by file, in place of VS Code's peek view; the button at its top shows them in the References view. **Find All References**, **Find All Implementations**, and the two hierarchies show in the References view, as in the editor. When nothing is found, a note under the cursor says so.

Language servers answer for files in the working tree. For a line on a side that isn't the working tree, Lineage finds the same line in the working tree with a line diff, also when only its indentation changed. A line that isn't in the working tree is answered from the file as it was in that side's version, so the old name of a renamed variable still goes to its old declaration. Some language servers know less about such an old version than about the working tree, or don't answer for it. The staged version's changed lines have no answers. The merge tool doesn't have these features.

In side by side mode, drag the line between the two sides to give one side more room; double-click it to split the width in half again. On the commit page, every file's diff follows the same line. Lineage remembers this split and the file list's width for every diff and commit page, also after VS Code restarts.

These options are saved in the `lineage.diff.*` settings, so every diff and commit page uses them; `lineage.diff.contextLines` sets how many unchanged lines stay around each change. Code is colored with your current VS Code theme (including `editor.tokenColorCustomizations`), using the same TextMate grammars as VS Code.
