# Lineage (working name)

Git blame, file and commit history, a commit graph, a merge tool, and a diff that compares code by its structure, inside VS Code.

Lineage is in early development. Everything below works and is tested, but settings and behavior may still change between versions.

## Features

The [user guide](docs/user-guide.md) describes each feature in full.

### Blame

- **Current line blame**: the line with the cursor shows who last changed it and when, at the end of the line and in the status bar. Hovering either shows the full commit message, with links to open that commit's changes to the file and to copy the commit's hash. Unsaved and uncommitted edits show as "You · Uncommitted changes". Commits listed in `.git-blame-ignore-revs`, such as bulk reformatting, are skipped.
- **File blame**: **Show File Blame** in the gear menu of the editor title (or **Lineage: Toggle File Blame**) shows who last changed every line, before the code. Each group of lines from one commit is labeled on its first line, and a thin bar shows each line's age: orange for today, through green, to dim blue for more than two years. Clicking a label opens the commit's page. Labels show the author's initials; clear **Initials only** in Lineage Settings to show the author's name and the date, in a column as wide as `lineage.blame.gutter.width`.
- **Authors above functions**: above each function, method, and class, a CodeLens names who last changed most of its lines, such as `Alice Ng +2 · edited`. `+2` means two other people changed it too, and `edited` that it has uncommitted or unsaved edits. Hovering it lists everyone with their line counts. It's off by default: check **Authors above functions** in Lineage Settings, in the gear menu of the editor title.

### History

- **Commits view** (in the Lineage sidebar): the current branch with its upstream status (`↑2 ↓1 · origin/main`), incoming commits, and the branch's commits, 50 at a time, with unpushed ones marked. Expand a commit to list its changed files; click a file to open its change. **View as Tree**, in the view's "…" menu, shows the files in their folders; the Changes, Branches, Worktrees, and Stashes views have it in their title bars. The filter button lists only the commits that the default branch, such as `main`, doesn't have. **Changes since main** then opens every file that differs on one page, uncommitted changes included.
- **Branches view**: the local branches, the current one first, with how far each is from its upstream branch (`↑2 ↓1 · origin/main`). Expand a branch to list its commits. Check out, compare, merge, rebase, rename, and delete branches; **Restore** brings a deleted branch back.
- **Worktrees view**: the repository's worktrees, with each one's branch, uncommitted changes, and the VS Code windows that have it open. Click a worktree to see in the Commits view what it has that `main` doesn't: its commits and all its changed files. Open a worktree in a new window, make one from a branch or with a new branch at the current commit (taking your uncommitted changes along if you want), and delete worktrees. **Switch Worktree…** lists them in a quick pick.
- **File History view**: the commits that changed the active file, following renames. Click a commit to open its change, or use the inline button to open the file at that commit.
- **Line History view**: the commits that changed the selected lines, following them back through older versions of the file. Click a commit to open its change at those lines, with Older / Newer through the same commits.
- **Function History view**: the commits that changed the function, method, or class at the cursor, following it when it moves or its name changes, in TypeScript, JavaScript, Python, and Scala files.
- **File History Chart** (in the bottom panel): the active file's commits on a time axis, one row per author, with dots sized by the lines each commit changed and bars for the lines added and deleted. Scroll to zoom, drag to move along the time axis, and click a commit to open its change.
- **Commit page**: the message, author and committer, hash, parents, the branches and tags that contain the commit, and the diff of every changed file on one scrolling page, with the file list on the side, whose width you can drag. Under each file, the list names the functions, classes, and methods the change added, removed, changed, or moved; click one to go to it. For a merge commit, **Compare with** switches between the first parent, the second parent, and **Conflict resolutions**: only the files where the merge differs from every parent.
- **Stepping through revisions**: **Open Previous Revision** in the gear menu of the editor title opens the file as it was at the last commit that changed it, keeping the cursor line. On a file at a commit, the ← and → buttons step through its history. **Lineage: Open Changes of the Line's Commit** opens the commit that last changed the cursor line.

### Diff viewer

- For TypeScript, JavaScript, Python, and Scala, the diff compares code by its structure: it finds moved code and links both places, and hides formatting-only changes (quote style, trailing commas, the order of imports) unless you turn them on. A toolbar button lists the functions, classes, and methods with changes. Other languages, and files with syntax errors, get a line diff.
- As in PyCharm, the two sides of a file's diff aren't padded: they scroll together, and shapes between them join each block's two sides. On a commit page, the page's one scrollbar scrolls through each file's diff, which stays below the file's name meanwhile. Drag a side with the right mouse button to scroll it on its own. **Align changes** in the gear menu pads them with blank lines instead. **F7** / **Shift+F7** move between changes, and when the diff was opened from a list of files (a commit, a comparison, or your staged or unstaged changes), F7 at the last change moves on to the next file.
- The toolbar uses VS Code's icons, laid out as in PyCharm: ↑ ↓ for changes, ← → for files, a button that opens the file in the editor, a button that collapses unchanged code, side by side or inline (also **Alt+I**), and a gear menu for what the comparison ignores (whitespace, blank lines, letter case, line endings) and for word wrap, which follows VS Code's by default (also **Alt+Z**). Drag the line between the two sides to change their widths.
- Changes are colored as in PyCharm: changed lines blue on both sides, added lines green, removed lines gray, moved code purple. Marks on the scrollbars show where the changes are.
- Code is colored with your current VS Code theme, using the same grammars as the editor.
- The code has the editor's language features, on both sides: hover a name for its type and documentation, Ctrl+click or Cmd+click it to go to its definition, and use **Go to Definition** (F12), **Go to References** (Shift+F12), **Find All References**, **Go to Implementations**, **Go to Type Definition**, and the call and type hierarchies from the right-click menu or with VS Code's keys.
- **Lineage: Compare with HEAD / Previous Revision / Branch or Tag… / Commit…** open the viewer for the active file against those versions. The comparison with HEAD includes unsaved edits and updates as you type.
- Open the file in the editor from the diff, at the line you're on: the toolbar button (or **F4**, as in PyCharm) opens the working tree's file, also from an old commit's change, and the button after each side's name opens that side's version, read-only for a commit.
- Edit the working tree's file in the diff, side by side: the edits go into the file in VS Code, and the diff updates as you type. Save with Ctrl+S or Cmd+S.

### Staging and committing

- The **Changes** view in the Lineage sidebar is arranged as VS Code's Source Control view: a message box, the commit button, and the staged and unstaged files, as a list or, with **View as Tree**, in their folders. Click a file to open its diff; **+** and **−** stage or unstage a file or a whole group, and **Discard Changes** undoes the unstaged changes of a file or of all files. Select several files to act on all of them.
- The commit button says what it commits: the staged files, or, when nothing is staged, the files you selected or all changes. So you can commit a few files without staging them. Its **⌄** menu has **Amend Last Commit**, **Commit & Push**, **Commit & Sync**, and **Undo Last Commit**.
- **Lineage: Open Unstaged Changes** and **Open Staged Changes** open the diff viewer for the active file (also in the editor's "…" menu and the Source Control view's right-click menu).
- Each changed block has buttons between the two sides, as in PyCharm: **«** stages it and **»** discards it, and in staged changes **»** unstages it. Moved code is staged or discarded at both places at once.
- Select lines and use **Stage Lines**, **Discard Lines**, or **Unstage Lines** to act on those lines only. Discarding edits the file in the editor, so Undo brings the lines back.
- The **Stashes** view in the Lineage sidebar lists the repository's stashes with their branch and age. Click one to open its page, or expand it to list its files. Apply, pop, drop, or make a branch from a stash, and stash your changes from the view's title bar.

### Comparing branches and tags

- **Lineage: Compare Branches or Tags (All Files)…** shows every changed file between two branches, tags, or HEAD, or between one of them and the working tree.
- Above the files, the page lists the commits only in the first version and the commits only in the second.
- In a comparison with the working tree, each file says how much of its change is staged.

### Commit Graph

- The Lineage tab in the bottom panel (**Lineage: Show Commit Graph**, or the graph button in the Commits view) shows every branch's commits with the lines between them, newest first.
- Branch, remote branch, and tag labels sit next to each commit message. The current commit has a ring, merge commits are dimmed, the current branch's commits are highlighted, and your own commits are bold. Click a worktree in the Worktrees view to highlight its branch instead.
- On the left, branches and tags in folders with a search box; clicking one shows only its commits. Above the list: filters by text or hash (with regular expressions and match case), branch, user, date, and paths.
- On the right, the selected commit's changed files and its message, people, and the branches that contain it. Drag the lines next to the side panels, between the files and the message, or between the list's columns (graph, message, author, date, and hash), to change their sizes.
- Right-click a commit to compare it, switch to it, create a branch or tag there, cherry-pick or revert it, or reset the current branch to it. Right-click a branch to check it out, merge it into the current branch, rebase the current branch onto it, compare it, or delete it.

### Merge conflicts

- **Lineage: Show Merge Conflicts** (also on Source Control's Merge Changes group, and in the Commits view during a merge, rebase, cherry-pick, or revert) lists the conflicted files with what each side did to them, also those a stash left when it didn't apply cleanly. From there: **Merge…**, **Accept Yours**, **Accept Theirs**, **Resolve Simple Conflicts**, **Abort**, **Skip This Commit**, and **Commit Merge** / **Continue Rebase**.
- The merge tool shows yours │ the result │ theirs, with shapes between the panes that join each block's lines, as in the diff. The result starts from the common ancestor with the changes only one side made already applied, and conflicts in import lists merged.
- **»** / **«** apply a block from that side and **✕** leaves it out. **✦** merges a conflict where the two sides changed different words, unless that would add syntax errors. You can edit the result directly, and Undo brings back a block's state with its text.
- **Apply** writes the result and marks the file resolved. **Cancel**, or closing the tab, leaves the file as it was.

### Links to remote services

- **Open File on Remote** / **Copy Remote File Link** (also in the editor's right-click menu) link to the selected lines. There are also commands for commits, branches, the repository, and comparisons.
- Works with GitHub (including GitHub Enterprise), GitLab, Bitbucket, Azure DevOps, and Gitea (including Codeberg and Forgejo). Map self-hosted servers in `lineage.remotes.customHosts`.
- Issue IDs in commit messages, such as `#123`, become links in blame hovers, on commit pages, and in sidebar tooltips. Add your own IDs, such as Jira keys, in `lineage.autolinks.rules`:

  ```json
  "lineage.autolinks.rules": [
    { "prefix": "PROJ-", "url": "https://mycorp.atlassian.net/browse/PROJ-<num>" }
  ]
  ```

## Requirements

- VS Code 1.107 or later, on the desktop. VS Code for the Web (vscode.dev) isn't supported, since it has no `git` command.
- Git 2.30 or later.
- VS Code's built-in Git extension, turned on. Lineage uses it to find Git and your repositories.

## Settings

Every setting is under **Lineage** in the Settings editor. **Lineage Settings…** in the gear menu of the editor title has checkboxes for the ones about the editor: blame at the end of the line, in the status bar, and on hover, authors above functions, file blame's initials, age colors, and clicks, buttons for file blame and the previous revision next to the gear, and which date to show. The main groups:

| Settings              | What they control                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `lineage.blame.*`     | Current line, status bar, and file blame: on/off switches, text templates, width, compact style, age colors                     |
| `lineage.dates.*`     | Date format (such as `YYYY-MM-DD HH:mm`), and whether to show the authored or the committed date                                |
| `lineage.diff.*`      | Diff layout, word wrap, aligning changes, collapsing unchanged code, what the comparison ignores, F7 moving on to the next file |
| `lineage.graph.*`     | Commit Graph: the side panels, columns, tag names, and highlights                                                               |
| `lineage.merge.*`     | What the merge tool applies when it opens                                                                                       |
| `lineage.remotes.*`   | Whether file links point to a commit or a branch, and self-hosted servers                                                       |
| `lineage.autolinks.*` | Issue links in commit messages                                                                                                  |
| `lineage.views.*`     | Which views the sidebar shows, and the branch that the Commits view compares with                                               |

### Turning features off

**Lineage: Turn Features On or Off…** (also in the "…" menu of the Lineage views) shows a checklist of the features. A feature that's off disappears from buttons, menus, views, and the Command Palette. Each one is also a setting, such as `lineage.graph.enabled` or `lineage.codeLens.authors.enabled`.

## Privacy

Lineage runs `git` on your computer and sends nothing over the network. It doesn't fetch, pull, or push, and it collects no usage data. A link to a remote service opens in your browser only when you click it.

## Known limitations

- The structure diff covers TypeScript, JavaScript, Python, and Scala. Other languages get a line diff.
- Staging selected lines needs UTF-8 files. Files in other encodings can only be staged as a whole file.
- In the Commit Graph, the lines between commits are hidden while a text, user, or path filter leaves commits out.
- VS Code doesn't report clicks on file blame labels, so Lineage treats a click that puts the cursor at the start of a labeled line as a click on the label. Labels on empty lines don't respond. `lineage.blame.gutter.openCommitOnClick` turns this off.

## License

Lineage is released under the [MIT License](LICENSE). The licenses of the libraries it includes are in `dist/ThirdPartyNotices.txt` inside the installed extension.

## Contributing

Build steps, tests, and the project layout are in [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/](docs/README.md). Changes between versions are in [CHANGELOG.md](CHANGELOG.md).
