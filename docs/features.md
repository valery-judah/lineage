# Feature list

A VS Code extension that shows Git history and authorship inside the editor, modeled on GitLens. The goal: see who changed a line, when, and why, without leaving the code.

Sections 1–9 come from GitLens. Sections 10–15 come from other paid Git and diff tools (Sublime Merge, Kaleidoscope, Beyond Compare, Araxis Merge, JetBrains IDEs, Tower, GitKraken Desktop, Graphite, SemanticDiff, SemanticMerge). The "Seen in" column names where each feature comes from.

Priorities:

- **P0**: first release. Without these, the product is not a GitLens analogue.
- **P1**: second release. Makes it a full daily tool.
- **P2**: later, or only if there is demand.

## 1. Blame in the editor

| Feature                | What it does                                                                                                                                 | P   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Current line blame     | Faint text at the end of the cursor's line: author, relative date, commit message. Shows "You, uncommitted" for changed lines.               | P0  |
| Blame hover            | Hovering the line shows the full commit: message, author, date, SHA, and actions (open diff, open commit details, copy SHA, open on remote). | P0  |
| Status bar blame       | Author and date of the current line in the status bar. Click opens commit details.                                                           | P0  |
| File blame annotations | Toggle full-file blame in the gutter, grouped by commit, with a color bar that shows the age of each line.                                   | P0  |
| CodeLens               | Above each function or class: who changed most of it, "+N" for others, "*" for uncommitted edits. Done (work queue item 6).                  | P1  |
| Heatmap annotations    | Gutter color showing how recently each line changed.                                                                                         | P1  |
| Changes annotations    | Highlight lines changed compared to the last commit or to another ref.                                                                       | P1  |

## 2. Navigating file revisions

| Feature                  | What it does                                                                                          | P   |
| ------------------------ | ----------------------------------------------------------------------------------------------------- | --- |
| Previous / next revision | Step back and forward through the file's history, keeping the cursor on the same line.                | P0  |
| Compare with...          | Diff the current file against: previous revision, working tree, HEAD, any branch, tag, or commit.     | P0  |
| Open line's commit       | Open the diff of the commit that last changed the current line.                                       | P0  |
| Open file at revision    | Open a read-only copy of the file as it was at a given commit.                                        | P0  |
| File history chart       | The file's commits on a time axis by author, with lines added and deleted. Done (work queue item 13). | P2  |
| Restore file             | Replace the working tree with the file from a chosen revision.                                        | P1  |

## 3. Sidebar views

| Feature            | What it does                                                                                                    | P   |
| ------------------ | --------------------------------------------------------------------------------------------------------------- | --- |
| File history       | Commits that touched the current file, following renames.                                                       | P0  |
| Commits            | History of the current branch, with ahead/behind counts against the upstream branch.                            | P0  |
| Changes since main | A branch's or worktree's commits that main doesn't have, and all changed files. Done (work queue item 22).      | P1  |
| Line history       | Commits that touched the selected lines. Done (work queue item 16).                                             | P1  |
| Branches           | Local branches with tracking status: switch, compare, merge, rebase, delete. Done (work queue item 19).         | P1  |
| Remotes            | Remotes and their branches. Actions: fetch, prune, open on remote.                                              | P1  |
| Stashes            | List stashes and their changes. Actions: apply, pop, drop. Done (work queue item 18).                           | P1  |
| Search and compare | Search commits by message, author, SHA, file, or changed code. Compare any two refs and list the changed files. | P1  |
| Tags               | List, create, delete, push tags.                                                                                | P2  |
| Worktrees          | List, create, open, delete worktrees. Done (work queue item 20).                                                | P2  |
| Contributors       | Authors with commit counts and their commits.                                                                   | P2  |

## 4. Commit details

| Feature              | What it does                                                                                                               | P   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | --- |
| Commit details panel | Message, author, date, changed files with line counts. Click a file to open its diff.                                      | P0  |
| Autolinks            | Turn issue references in commit messages (`#123`, `PROJ-123`) into links. Configurable patterns. Done (work queue item 7). | P1  |
| Pull request link    | Show the pull request that introduced a commit (needs the hosting service's API and sign-in).                              | P1  |

## 5. Commit graph

| Feature                  | What it does                                                                                                                                                       | P   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| Graph view               | Branches and merges drawn as a graph, with columns for message, author, date, SHA, and branch/tag labels. Loads more commits on scroll. Done (work queue item 12). | P1  |
| Graph actions            | Right-click a commit or branch: switch, create branch, cherry-pick, revert, reset, rebase, merge. Done (work queue item 12).                                       | P2  |
| Graph search and filters | Search inside the graph, jump to a ref, hide branches or remotes. Filters done (work queue item 12).                                                               | P2  |
| Scroll markers           | Marks on the scrollbar for HEAD, branches, and search results.                                                                                                     | P2  |

## 6. Running Git commands

| Feature                   | What it does                                                                                                                                            | P   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Guided Git commands       | Step-by-step pickers in the command palette for fetch, pull, push, switch, branch, merge, rebase, cherry-pick, reset, revert, stash, tag, and worktree. | P1  |
| Interactive rebase editor | A visual editor for `git rebase -i`: drag to reorder, choose pick / reword / squash / fixup / drop per commit.                                          | P1  |

## 7. Remote hosting services

| Feature             | What it does                                                                                                                                            | P   |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Open on remote      | Detect GitHub, GitLab, Bitbucket, Azure DevOps, and Gitea from the remote URL. Open the file, line range, commit, branch, or comparison in the browser. | P0  |
| Copy remote link    | Copy the same links to the clipboard.                                                                                                                   | P0  |
| Self-hosted remotes | Let users map custom domains to a service type.                                                                                                         | P1  |
| Pull request list   | Your open pull requests and ones waiting for your review, with status checks.                                                                           | P2  |

## 8. AI (optional, user supplies an API key)

| Feature                    | What it does                                      | P   |
| -------------------------- | ------------------------------------------------- | --- |
| Commit message             | Write a commit message from the staged changes.   | P2  |
| Explain commit             | Summarize what a commit or a set of changes does. | P2  |
| Changelog / PR description | Draft text from a range of commits.               | P2  |

## 9. Settings, performance, environments

| Feature             | What it does                                                                                           | P   |
| ------------------- | ------------------------------------------------------------------------------------------------------ | --- |
| Per-feature toggles | Every feature above can be turned off.                                                                 | P0  |
| Gear menu           | A gear in the editor title with file blame, the previous revision, and a checklist of settings.        | P1  |
| Text templates      | Configurable format for blame text and hovers, using tokens like `${author}`, `${date}`, `${message}`. | P0  |
| Date format         | Relative ("3 days ago") or absolute, with a custom format string.                                      | P0  |
| Unsaved files       | Blame stays correct while the file has unsaved edits.                                                  | P0  |
| Caching             | Cache blame and log results. Clear the cache when the file is saved, the index changes, or HEAD moves. | P0  |
| Size limits         | Skip or delay blame on very large files and repos so the editor stays responsive.                      | P0  |
| Ignore revisions    | Respect `.git-blame-ignore-revs` (skip bulk formatting commits).                                       | P1  |
| Multiple repos      | Multi-root workspaces, nested repos, and submodules.                                                   | P1  |
| Remote development  | Works over SSH, WSL, and dev containers (runs where Git runs).                                         | P1  |
| Keyboard shortcuts  | Default shortcuts for the main commands.                                                               | P1  |

## 10. Diff viewer

VS Code extensions can open the built-in diff editor, but they can't change how it looks or works. So every feature in this section needs our own diff viewer, built as a webview. The cost: the webview has none of VS Code's language features until we ask VS Code for them ourselves (hovers and navigation are done, work queue item 24; errors and autocomplete aren't), and editing inside it is our own code.

Because diff quality is a main reason for this project, the basic diff viewer is P0.

| Feature                               | What it does                                                                                     | Seen in                                 | P   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------- | --- |
| Side-by-side and inline modes         | Switch between the two with one key.                                                             | All of them                             | P0  |
| Word and character highlighting       | Highlight the exact words and characters that changed inside each changed line.                  | Kaleidoscope, Sublime Merge, JetBrains  | P0  |
| Syntax highlighting                   | Both sides colored by language.                                                                  | Sublime Merge, JetBrains                | P0  |
| Ignore whitespace, line endings, case | Toggles in the diff toolbar.                                                                     | Beyond Compare, Kaleidoscope, JetBrains | P0  |
| Collapse unchanged code               | Show a few lines of context around each change; expand the rest on click.                        | Kaleidoscope, Sublime Merge             | P0  |
| Whole-commit view                     | All changed files of a commit or comparison on one scrolling page, with a file list on the side. | Sublime Merge, Fork                     | P0  |
| Change navigation                     | Shortcuts for next/previous change and next/previous file.                                       | All of them                             | P0  |
| Change overview bar                   | A bar beside the scrollbar showing where the changes are in the file.                            | Beyond Compare, JetBrains               | P1  |
| Edit in diff                          | Edit the working-copy side directly in the diff.                                                 | JetBrains, Kaleidoscope                 | P1  |
| Word wrap                             | Wrap long lines in both modes. Done (work queue item 21).                                        | JetBrains                               | P1  |
| Language features                     | Hover, go to definition, references, and the hierarchies in the code. Done (work queue item 24). | JetBrains                               | P1  |
| Ignore rules                          | User-defined patterns for text to ignore, such as timestamps or version headers.                 | Beyond Compare                          | P2  |
| Manual alignment                      | Tell the diff which lines match when its automatic matching is wrong.                            | Beyond Compare, Araxis Merge            | P2  |
| Image diff                            | Side by side, overlay with a slider, and a difference view for images.                           | Kaleidoscope, Fork, Tower               | P2  |
| Folder compare                        | Compare two folders, or two refs, as a tree with added/removed/changed marks.                    | Beyond Compare, Kaleidoscope            | P2  |

## 11. Code structure diff

This is the main reason for the project. The diff parses both versions of a file and compares the syntax trees. It shows what changed in the code (a function added, an argument renamed, a block moved) and hides changes that don't change the code (reformatting, re-wrapped lines, new indentation).

| Feature                   | What it does                                                                                                                                                  | Seen in                                        | P   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | --- |
| Structure diff            | Compare files by syntax tree and highlight the changed expressions and tokens. Reformatting, re-wrapped lines, and indentation changes don't show as changes. | SemanticDiff, SemanticMerge, difftastic (free) | P0  |
| Line diff fallback        | Use a normal line diff for unsupported languages, files that don't parse, and very large files. The toolbar shows which mode is active.                       | difftastic                                     | P0  |
| Moved code (same file)    | Show moved code as a move, link the old and new places, and highlight only the edits inside it.                                                               | SemanticDiff, SemanticMerge                    | P0  |
| Rename detection          | Show a renamed variable or function as one rename, instead of a change at every place it's used.                                                              | —                                              | P1  |
| Change outline            | A list of the functions, classes, and methods that were added, removed, changed, or moved, with a link to each. Done (work queue item 14).                    | SemanticMerge                                  | P1  |
| Ignore import order       | Hide changes that only reorder imports. Done (work queue item 15).                                                                                            | JetBrains                                      | P1  |
| Function history          | Commits that changed a chosen function, following it when it moves inside the file. Done (work queue item 17).                                                | `git log -L` (built into Git), JetBrains       | P1  |
| Moved code (across files) | Detect a function moved from one file to another in the same commit.                                                                                          | SemanticMerge                                  | P2  |
| Structure merge           | Merge by syntax tree, so two people adding different functions at the same place don't get a conflict.                                                        | SemanticMerge, Mergiraf (free)                 | P2  |

How it works:

1. Parse both versions with tree-sitter. It runs as WebAssembly inside the extension and has grammars for over 100 languages.
2. Match the two trees with a tree-matching algorithm such as GumTree. It labels each node as unchanged, changed, moved, added, or removed.
3. Map the node changes back to text ranges for highlighting.
4. Staging still works on lines, because Git stores lines. The viewer maps each structural change to the lines it covers, and staging that change stages those lines.

Adding a language means adding its tree-sitter grammar and a small config file (which nodes are comments, which are imports, and so on). The first release supports TypeScript (including TSX) and Python. JavaScript comes almost for free, because the TypeScript grammar is built on the JavaScript one. Scala (2 and 3) came next. Its grammar is downloaded from the grammar's GitHub releases, because the npm package is older and parses less Scala 3 code; `scripts/grammar-sources.mjs` lists each grammar's source.

In Python, indentation is part of the code: changing it can move a line into or out of a block. The diff must show those changes. It hides only indentation changes that leave the syntax tree the same, such as re-indented lines inside brackets.

## 12. Staging and committing

| Feature                  | What it does                                                                                                  | Seen in                               | P   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------- | --- |
| Stage lines and hunks    | Click lines or hunks in the diff to stage, unstage, or discard them.                                          | Sublime Merge, Fork, Tower, JetBrains | P0  |
| Edit hunk before staging | Change the text that goes into the index without changing the file on disk.                                   | Sublime Merge                         | P2  |
| Commit                   | Commit the staged files, all changes, or only picked files; amend the last commit. Done (work queue item 23). | VS Code, JetBrains                    | P1  |
| Changelists              | Group uncommitted changes into named sets and commit each set separately.                                     | JetBrains                             | P2  |
| Shelve                   | Set aside single files or hunks, with finer control than `git stash`.                                         | JetBrains                             | P2  |
| Absorb fixes             | Fold staged fixes into the earlier commits they belong to.                                                    | git-absorb (free)                     | P2  |

## 13. Merge conflicts

VS Code has a built-in 3-way merge editor. We replace it only if our diff viewer is good enough to reuse for merging.

| Feature                       | What it does                                                                                                                               | Seen in                                               | P   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- | --- |
| Conflict list                 | Conflicted files with conflict counts, plus continue / abort for the merge, rebase, or cherry-pick in progress. Done (work queue item 11). | Tower, GitKraken Desktop                              | P1  |
| 3-way merge view              | Base, ours, theirs, and an editable result.                                                                                                | JetBrains, Kaleidoscope, Araxis Merge, Beyond Compare | P1  |
| Per-conflict actions          | Take ours, theirs, or both for each conflict, then edit the result.                                                                        | All of them                                           | P1  |
| Auto-resolve simple conflicts | Apply all non-conflicting changes from both sides with one click, leaving only true conflicts.                                             | JetBrains                                             | P1  |

## 14. Undo and recovery

| Feature          | What it does                                                                                                                            | Seen in                  | P   |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --- |
| Undo Git actions | Undo the last commit, branch delete, merge, rebase, reset, or checkout, using the reflog. The last commit is done (work queue item 23). | Tower, GitKraken Desktop | P1  |
| Safe discard     | Discarded changes are kept in a hidden stash for a while so they can be restored.                                                       | —                        | P2  |

## 15. Branch workflows and search

| Feature               | What it does                                                                                                                       | Seen in                  | P   |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | --- |
| Search query language | Search commits with filters such as `author:val path:src/*.ts "fix"`.                                                              | Sublime Merge            | P1  |
| Drag and drop         | Drag a branch onto another in the graph to merge, rebase, or push.                                                                 | GitKraken Desktop, Tower | P2  |
| Stacked branches      | Track branches built on top of each other, restack all of them after the bottom one changes, and open one pull request per branch. | Graphite                 | P2  |
| Git-flow presets      | Start and finish feature, release, and hotfix branches.                                                                            | Tower, SmartGit          | P2  |

## Work queue from the PyCharm review

Items found while comparing with PyCharm (see [pycharm-review.md](pycharm-review.md)), and later additions, in the order we build them. Each one is done when everything under "Done when" works and is tested.

### 1. Whitespace choices and blank lines in the diff (P1) — done

- **What:** "Ignore whitespace" becomes a choice: compare it, ignore it at line ends only (trailing spaces and tabs), or ignore all of it. A new option ignores blank lines that were added or removed.
- **Where:** the diff viewer's toolbar and the commit and comparison pages.
- **Settings:** `lineage.diff.ignoreWhitespace` becomes `none`, `trailing`, or `all` (the old `true` reads as `all`); new `lineage.diff.ignoreBlankLines`.
- **Details:** works in the line diff and the structure diff (whitespace inside strings and comments). Trailing means spaces and tabs before a line break or at the end of the file, not before a closing quote. Staging is not affected: it always applies the exact lines.
- **Done when:** a line that only gained trailing spaces shows no change with `trailing`; an added blank line shows no change with blank lines ignored; the engine has tests for both in both diff modes.

### 2. Authored or committed dates (P2) — done

- **What:** choose whether dates show when a change was written (author date) or when it was committed. They differ after a rebase, a cherry-pick, or an amend.
- **Where:** blame text and hovers, file blame, the Commits and File History views, commit pages, and pickers.
- **Settings:** `lineage.dates.source`: `authored` (default) or `committed`.
- **Done when:** a cherry-picked commit in the `graph` test repo shows its commit date everywhere with `committed`, and its author date with `authored`.

### 3. Commits view details (P1) — done

- **What:** tags next to the commits they point to, and a mark on commits whose committer isn't the author (cherry-picks, rebases, patches applied by someone else).
- **Where:** the Commits and File History views; the tooltip names the committer.
- **Done when:** the `history` repo shows its tags on the right commits, and the cherry-picked commit in `graph` is marked.

### 4. File blame opens the commit page (P1) — done

- **What:** clicking a file blame label opens that commit's page, as the Details link in the hover does.
- **Done when:** a click on a label in the gutter opens the commit page at that commit.
- **Notes:** VS Code doesn't report clicks on decorations, so a single click that puts the cursor at character 0 of a labeled line counts. Labels on empty lines don't respond. Setting `lineage.blame.gutter.openCommitOnClick` (on).

### 5. Next file after the last change (P1) — done

- **What:** in the single-file diff viewer, F7 at the last change (and Shift+F7 at the first) moves to the next (or previous) changed file, when the diff came from a list of files: a commit, a comparison, or the unstaged or staged changes.
- **Settings:** `lineage.diff.continueToNextFile` (default on).
- **Done when:** F7 steps through every change of every file of a commit opened from the commit page, and the toolbar says which file of how many is shown.
- **Notes:** as in PyCharm, the first F7 past the last change shows which file is next, and a second F7 opens it. Older / Newer leave the list. Binary files aren't in the list. The staged and unstaged files form one list, staged first, read from VS Code's Git extension when a file is opened.

### 6. Author CodeLens per function and class (P1) — done

- **What:** above each function, method, and class: the author who owns most of its lines, "+N" when others changed it too, and "*" when it has unsaved or uncommitted edits. Clicking it turns on file blame.
- **Where:** TypeScript, JavaScript, Python, and Scala files, using the syntax trees the engine already builds; other languages use VS Code's document symbols.
- **Settings:** `lineage.codeLens.authors.enabled` (off), and a switch in "Turn Features On or Off" and Lineage Settings.
- **Details:** reuses the cached blame of the file, so it costs one blame per file. Hidden for files over `lineage.blame.maxLines`.
- **Done when:** `strings.py` in the `history` repo shows the same authors as `git blame` for each function, and edits mark the function with "*".
- **Notes:** blank lines don't count, and uncommitted lines only add the "*"; on a tie, the author of the more recent change is named. Functions inside functions get no CodeLens. Files that were never committed show none.

### 7. Links to issues in commit messages (P1) — done

- **What:** issue IDs in commit messages become links: `#123` to the hosting service's issue or pull request, and patterns you set up, such as `PROJ-45` to Jira.
- **Where:** blame hovers, commit pages, and view tooltips.
- **Settings:** `lineage.autolinks.rules`: a list of `{ prefix or pattern, url }`, with `<num>` standing for the matched number. `#123` links to GitHub, GitLab, Gitea, or Bitbucket automatically when the remote is on one of them. `lineage.autolinks.enabled` (on), and a switch in "Turn Features On or Off".
- **Done when:** "(#31)" in the `history` repo links to the remote's pull request 31, and a configured `PROJ-` pattern links to its tracker.
- **Notes:** the setting was split into `lineage.autolinks.enabled` and `lineage.autolinks.rules`, since VS Code can't have both a list and a switch under one name. GitHub's and Gitea's `#123` links go to the issue page, which opens the pull request when 123 is one. GitLab also links `!123` to merge requests, and Azure DevOps links `#123` to work items and `!123` to pull requests. The remote comes from VS Code's Git extension, in the same order as remote links. IDs inside words, URLs, and HTML entities (`&#39;`) aren't linked. Rules with a `url` that isn't http or https are skipped and logged.

### 8. Commit lists on comparison pages (P1) — done

- **What:** comparing two branches also lists the commits only in the first and the commits only in the second, each opening its commit page.
- **Where:** the comparison page, above the files; and "Compare with Current Branch" for a branch in the branch picker.
- **Done when:** comparing `old/experiment` with `main` in the `history` repo lists 1 and 8 commits, as `git log main..old/experiment` and `git log old/experiment..main` do.
- **Notes:** "Compare with Current Branch" is a button on each branch and tag in the first list of "Compare Branches or Tags", and a command of its own (also in the Commits view's "…" menu). It compares the picked version (first) with the current branch (second). Each list shows the 200 newest commits and counts the rest. Comparing with the working tree lists the commits of HEAD. Commits opened from a list get a tab of their own, so the comparison stays open: commit pages and comparisons now use separate tabs. A comparison with no file differences but different commits still opens, with the lists only.

### 9. Merge commits against both parents (P1) — done

- **What:** a merge commit's page shows what the merge changed compared with each parent, and highlights files where the merge resolved a conflict (it differs from both parents).
- **Where:** the commit page, with a choice of "against first parent", "against second parent", or "conflict resolutions only" (like `git show --cc`).
- **Done when:** the merge commit with a resolved conflict in the `graph` repo shows `config.py` as a resolution, with all three versions.
- **Notes:** the choice is a row of buttons under the commit's details: one per parent (octopus merges get one for each), and "Conflict resolutions (N)", turned off when the merge resolved nothing. "Resolved" means what `git show --cc` shows: files where some part of the merge matches no parent. Files that merged cleanly from both sides don't count, though they differ from both parents. In the resolutions view each file is listed once per parent, tagged "vs first parent" and "vs second parent"; Open and the ← and → file buttons step through them. Against the second parent, the diff viewer has no Older / Newer, since file history follows first parents.

### 10. Partial staging shown in lists (P2) — done

- **What:** where Lineage lists working changes (a comparison with the working tree), each file shows how much of it is staged, such as "2 of 5 blocks staged".
- **Done when:** staging one block of a file updates its count in the open comparison page.
- **Notes:** the counts are about the file's uncommitted change (HEAD → working tree), whatever the comparison's first version is. Blocks are the hunks of `git diff -U0 HEAD`; a block is staged when the staged diff touches it and the unstaged diff doesn't, and partly staged when both do. Files with nothing staged get no tag, to keep lists quiet; untracked files aren't on the page. The counts are read again 300 ms after VS Code's Git extension reports a change, so staging from the terminal or the Source Control view updates them too. Unsaved edits aren't counted. The diffs on the page don't update; only the tags do.

### 11. Merge tool (P1, section 13) — done

- **What:** the conflict list and the three-way merge view from section 13, with what PyCharm does well:
  - Conflicted files with what each side did (modified, deleted, added), conflict counts, and Accept Ours / Accept Theirs per file.
  - A three-pane view: ours, the result (starting from the common ancestor), and theirs; per-block accept and ignore buttons; "Apply all non-conflicting changes" from one side or both.
  - Resolving a conflict word by word when the two sides changed different parts of the same lines, using the structure diff.
  - Continue and abort for the merge, rebase, or cherry-pick in progress.
- **Settings:** `lineage.merge.applyNonConflicting` (apply them when the view opens), `lineage.merge.resolveImports` (merge import lists automatically).
- **Details:** the file on disk changes only when you press Apply; closing the view leaves the file and its conflict markers as they were (PyCharm writes partial results, see the review).
- **Done when:** every conflict in the `merge-conflict` and `rebase-conflict` test repos can be resolved and the operation continued, and closing without Apply leaves `git status` and the files unchanged.
- **Notes:** **Lineage: Show Merge Conflicts** opens the conflicts page; so do the merge button on Source Control's Merge Changes group and the row that the Commits view shows while an operation is in progress. **Open in Merge Tool** is in the editor title of a conflicted file and in Source Control's right-click menu. The page lists each file with what each side did, its conflicts and one-sided changes, and Merge…, Accept Yours, and Accept Theirs; at the bottom, Resolve Simple Conflicts, Abort, Skip This Commit (rebases and cherry-picks), and Commit Merge / Continue Rebase, which Git runs with its prepared message. Files deleted on one side and binary files can only be taken whole. In the merge tool, » and « apply a block's change from that side (the second side of a conflict goes after the first), ✕ leaves it out, the ✦ wand in the result's gutter merges a conflict Lineage can merge, and typing inside an open block resolves it. Undo brings back a block's state with its text. Word-by-word merging compares words, not the syntax tree: a merge is offered when the two sides changed different words, and dropped when it adds syntax errors that yours doesn't have (checked with the parser, for TypeScript, JavaScript, Python, and Scala). Import lists merge for Python, TypeScript, and JavaScript. Apply with open blocks asks first, and keeps the common ancestor's text there. Both settings are on by default. Line endings: the tool shows "\n" and writes the file's own line endings back.

### 12. Commit graph (P1, section 5) — done

- **What:** PyCharm's Git log in VS Code's panel: the branches tree, the filters, the graph with labels and highlights, and the selected commit's files and details; with GitLens's right-click actions on commits and branches.
- **Done when:** the `graph` test repo shows every branch with its merges, the same order and labels as PyCharm's log; filtering by a branch shows only its commits; clicking a file in the details opens its change.
- **Notes:** the graph is a webview view (the Lineage tab in the panel), so it sits below the editor as PyCharm's Git tool window does. Commits come from `git log --date-order` over all branches, remote branches, tags, and HEAD (stashes are left out), 500 at a time. A commit's first parent continues its line; a line moves left when the branch next to it ends. Text, user, and path filters hide the lines, because commits between the shown ones are missing; branch and date filters keep them. Text that looks like the start of a SHA also finds that commit. View options are kept in the `lineage.graph.*` settings, which the View menu changes. Not built yet: PyCharm's "Long Edges" (hiding long lines), scroll markers, and dragging branches.

### 13. File History Chart (P2, section 2) — done

- **What:** GitLens's Visual File History in the panel: the active file's commits on a time axis, one row per author, with dots sized by the lines changed and bars for the lines added and deleted.
- **Done when:** `src/ledger/report.py` in the `file-chart` test repo shows its 49 commits by four authors across the rename; zooming in on August 2024 separates the busy week's commits; clicking a commit opens its change with Older / Newer.
- **Notes:** a webview view in its own panel tab, following the active editor like the File History view, and listing the same commits (merges that didn't change the file are left out). Line counts come from a second `git log --follow --numstat`, since Git can't print them with the file's status in one log. Zoom and the selection reset when the file changes, and stay when its history is read again after a commit.

### 14. Change outline (P1, section 11) — done

- **What:** the functions, classes, and methods a change added, removed, changed, or moved, each a link to its first change.
- **Where:** under each file in the file list of commit and comparison pages, and in a toolbar menu of the diff viewer.
- **Settings:** `lineage.diff.showOutline` (on), also a button at the top of the file list.
- **Done when:** the `structure-diff` test repo's changes page lists the changed methods of `cache.py` under `TTLCache`, `set` as removed, and `balance` and `history` in `account.py` as moved; clicking one scrolls to it.
- **Notes:** the engine lists both versions' definitions as the author CodeLens does (top-level functions and classes, and what's inside classes), pairs them by the structure diff's node pairs, so a renamed function stays one function, then by name inside the same class, and counts the changes inside each. A class with changed methods counts as changed and lists them under it. A definition moved with its class isn't marked as moved on its own. Only the structure diff has an outline: files with syntax errors and other languages have none, since their definitions can be missing or cut short. Removed definitions are listed where they would be in the new version. Interfaces, type aliases, and enums aren't listed, as in the CodeLens.

### 15. Ignore import order (P1, section 11) — done

- **What:** imports that only changed order count as formatting, like quote style, and are hidden unless formatting changes are shown.
- **Where:** the structure diff, so the diff viewer, commit and comparison pages, and the change outline's counts.
- **Settings:** none of its own; `lineage.diff.showFormatting` shows them.
- **Done when:** `python/import-order` shows only `import json` added, `, save_records` removed, and the new line in `main`, with "5 formatting hidden"; `typescript/import-order` shows only `readFile,` added and the old `readFile` import removed.
- **Notes:** a move counts when an import statement moved among the imports next to it (comments between them are fine), or a name moved inside an import's list (a "," next to it on both sides, so `a.b` → `b.a` still counts as a change). Such moves are kept however small they are; other moves of fewer than four nodes show as removed and added. Imports that only run a module (`import './setup'`) aren't counted, and other imports can't move past them. The imports of a reordered run are shown side by side in their new order, except those with edits inside, which stay next to their old versions. Python, TypeScript, JavaScript, and Scala name their import statements in their language settings (`importNodeTypes`). Re-exports (`export … from`) aren't counted.

### 16. Line history (P1, section 3) — done

- **What:** the commits that changed the selected lines, as GitLens's Line History view and PyCharm's Show History for Selection list them.
- **Where:** a Line History view in the Lineage sidebar, following the active editor's selection; **Lineage: Show Line History** in the editor's right-click menu.
- **Settings:** `lineage.views.lineHistory.enabled` (on).
- **Done when:** selecting `group_payouts` (lines 25–43) in `src/ledger/report.py` of the `file-chart` test repo lists its 11 commits, the oldest three from before the rename from `summary.py`; clicking one opens its change at the function, with the lines marked, and Older / Newer step through the 11 commits.
- **Notes:** `git log -L` finds the commits and each commit's lines, in its version and its parent's; the diff viewer starts at them, keeps them from being folded, and marks them with a bar. A merge that changed the lines in a way neither parent did is listed without lines, since Git shows no patch for it. In the working tree, the selection is mapped to HEAD's lines with the line diff that blame uses, so a changed line follows the line it replaced; selected lines with uncommitted changes add an **Uncommitted changes** item that compares the working tree with HEAD. The view only reads history while it's shown, waits for the selection to settle, and reads it again when HEAD moves.

### 17. Function history (P1, section 11) — done

- **What:** the commits that changed one function, method, or class, as JetBrains's Show History for Method lists them, following it when it moves within the file or its name changes.
- **Where:** a Function History view in the Lineage sidebar, following the function at the cursor; **Lineage: Show Function History** in the editor's right-click menu.
- **Settings:** `lineage.views.functionHistory.enabled` (on).
- **Done when:** with the cursor in `group_payouts` in `src/ledger/report.py` of the `file-chart` test repo, the view lists its 11 commits out of the file's 49, the oldest ones from before the rename from `summary.py`; clicking one opens its change at the function, marked on both sides.
- **Notes:** the view reads the file's history (`git log --follow`), and for each commit, newest first, finds the function by its name and class in the commit's version and its parent's, from the engine's outline. A commit whose two versions of the function have the same text didn't change it, so a commit that only moved it is left out. When the parent has no function with that name, the structure diff's outline says which definition it was (a new name, or a move into another class), and the view follows that one. It stops at the commit that added the function. Each version is read and parsed once, since a commit's version is usually the next commit's parent's. Merge commits aren't checked, as in the File History view. The diff viewer shows the function's lines with the same marks as a line history.

### 18. Stashes (P1, section 3) — done

- **What:** the repository's stashes and the files each one changed, as PyCharm's stash list and GitLens's Stashes view show them, with apply, pop, drop, a branch from a stash, and a command that stashes the current changes.
- **Where:** a Stashes view in the Lineage sidebar (collapsed at first), the stash's page (the commit page), and the diff viewer for one file.
- **Settings:** `lineage.views.stashes.enabled` (on).
- **Done when:** the `history` test repo's three stashes are listed with their branch and age; clicking one opens its page with its files; expanding one lists them, and a file opens in the diff viewer with ← and → through the others; "WIP: tests for words" lists `tests/test_strings.py` as untracked; Apply brings a stash's changes back and keeps it; Pop and Drop remove it.
- **Notes:** `git stash list -z` reads the list with each stash's parents: the commit it was made on, its index, and its untracked files when it has some. Tracked files are compared with the first parent; untracked files are the third parent's. The branch comes from the stash commit's own subject, which Git always writes as "On main: …" or "WIP on main: …", so a stash that `--autostash` left, listed as "autostash", has its branch too. Commands apply a stash by its SHA and drop it by its `refs/stash@{n}`, looked up just before, since the list shifts when stashes are made or dropped; the full name still works when a branch or tag is named `stash`. Pop is apply, then drop, and Create Branch runs the steps of `git stash branch` (check out, apply with `--index`, drop) one at a time, so a failure says which step failed. The view runs its commands one at a time, so a double click can't pop the next stash. Git puts a stash's untracked files back apart from its other changes, also after refusing the others, so before applying a stash with untracked files, and before making any branch, Lineage checks three things: that nothing is where its untracked files go (a file, or a file where a folder goes); that local edits don't touch the files it changed (deleted files and submodule checkouts don't count, as with Git); and that no untracked file is where it writes a file Git doesn't track now (compared without case when `core.ignorecase` is set). For a branch, files that the checkout removes don't count, and the stash's staged changes and other staged changes can't both be there. The files with conflicts are those that are unmerged after applying and weren't before. Git 2.34 doesn't put back the untracked files when there are conflicts, so the warning names those it left out. The conflicts page knows a stash's conflicts by Git's "Stashed changes" label in the conflict markers. Whether Git made a stash is read from the list before and after, so it works whatever language Git writes its messages in. With nothing staged, `git stash push --staged` fails, so that's checked first; when Git makes the stash but can't take all the changes out of the working tree, Lineage says so. The view reads the list again when VS Code's Git extension reports a change, and redraws only when the list differs. The staged choice needs Git 2.35, so it's left out with older Git.

### 19. Branches (P1, section 3) — done

- **What:** the local branches and how far each is from its upstream branch, as GitLens's Branches view and PyCharm's branches popup show them, with switch, create, rename, delete, merge, rebase, and compare.
- **Where:** a Branches view in the Lineage sidebar, after Commits (collapsed at first). Expanding a branch lists its commits, as the Commits view lists the current branch's.
- **Settings:** `lineage.views.branches.enabled` (on).
- **Done when:** the `history` test repo lists `main` first with ↑2 ↓1 against `origin/main`, then `feature/search` with ↑1 and the worktree it's checked out in, and `old/experiment` with no upstream; expanding `main` lists its commits with the two unpushed ones marked and an Incoming item with one commit; on a copy of the repo, Check Out, Merge, Rebase, Compare, Rename, and Delete work, and Restore brings a deleted branch back; switching to `feature/search` offers to open its worktree.
- **Notes:** one `git for-each-ref` over `refs/heads` reads every branch with its upstream branch, how far apart they are, the worktree that has it checked out, and its last commit. For-each-ref writes "ahead" and "behind" in English in any language, which `git branch -vv` doesn't. A branch's commits are listed as in the Commits view: its `git log`, the commits that aren't on its upstream branch marked, and Incoming from `branch..upstream`. Check Out, New Branch Here, Merge, Rebase, and Compare with Current Branch run the commit graph's commands. Git doesn't check out a branch that another worktree has checked out, so the view offers to open that worktree instead. Delete Branch checks what `git branch -d` checks: the commits not on the branch's upstream branch, or not on HEAD when it has none or it's gone. With none, it deletes the branch without asking; otherwise it asks, then deletes with `-D`. Before deleting, it reads the branch's commit and its `branch.<name>.*` settings, which `git branch -d` removes, so Restore can make the branch again as it was. The view reads the branches again when VS Code's Git extension reports a change and when files change under `refs/heads` or `refs/remotes`, or in `packed-refs`: the Git extension doesn't read the status again for those, so a branch made in a terminal wouldn't show. It redraws only when what Git lists differs. VS Code passes the selected branch to the view's title bar buttons too, so the title bar's New Branch… has a command of its own that starts at HEAD. Not built yet: push, pull, and fetch, which go with the Remotes view, and checking out with local changes in the way (PyCharm's Smart Checkout).

### 20. Worktrees (P2, section 3) — done

- **What:** the repository's worktrees, as GitLens's Worktrees view lists them, with each one's branch, uncommitted changes, and the VS Code windows that have it open. Make a worktree from a branch, or with a new branch at the current commit, and open it in a window; delete worktrees; and handle worktrees whose folder is gone.
- **Where:** a Worktrees view in the Lineage sidebar, after Branches (collapsed at first); **Switch Worktree…**, **New Worktree…**, and **New Branch in New Worktree…** in the Command Palette; **Open in New Worktree** in the Branches view's right-click menu.
- **Settings:** `lineage.views.worktrees.enabled` (on); `lineage.worktrees.openAfterCreate` (`newWindow`, `thisWindow`, or `prompt`).
- **Done when:** the `history` test repo lists `history` (this window, ↑2 ↓1) and `history-worktree` (`feature/search`, ↑1); a worktree made from a branch opens in a new window, and each window shows the other's worktree as open in another window, with the changes that window counts; deleting a worktree that another window has open says so, and that window then says the folder is gone and offers to close; a worktree whose folder was deleted shows "folder is missing", and Remove from Git's List removes it; after a window's process is killed, the other windows stop showing its worktrees as open.
- **Notes:** `git worktree list --porcelain -z` lists each worktree's folder, HEAD, branch, lock, and whether its folder is missing (`prunable`). Git before 2.36 has no `-z`, so the plain output is read instead, with the lock reason unquoted. The view watches the files Git changes in the shared `.git` folder (`worktrees/*`, each worktree's HEAD, index, lock, and merge, rebase, cherry-pick, revert, or bisect files, `refs/heads`, and `packed-refs`), so it updates after changes from any window or a terminal. Git doesn't record which windows have a worktree open, so each window writes a file to Lineage's global storage folder with its process ID, name, and open worktrees, with their changed and unsaved files (see [architecture.md](architecture.md#how-the-parts-connect)). Windows write when that changes and once a minute, and read when the files change, when they get focus, and once a minute. A file whose process has ended (checked with signal 0) or that is a day old is deleted, and a file not written for 5 minutes is ignored, which also covers a process ID that another program reuses. Changes in a worktree that a window has open are counted as VS Code's Git extension counts them. For the others, the view runs `git status`, 4 at a time, and keeps the count until a file changes in the worktree's Git folder or the window gets focus. New worktrees go through the Git extension's `createWorktree` when it has one, so VS Code's setup for new worktrees runs, and through `git worktree add` otherwise. Their folder is `<main folder>.worktrees/<branch>`, with `/` and other characters that can't be in file names changed to `-`, and `-2`, `-3`, and so on added when the folder is taken. Uncommitted changes move to a new branch's worktree with `git stash push --include-untracked` under a message with a random tag, then `git stash apply --index` of that stash's SHA in the new worktree, then a drop of the same stash, found again by its SHA. Both worktrees are at the same commit, so the stash applies cleanly; if a step fails, the changes stay in the stash. Delete runs `git worktree remove`, with `--force` for changes, untracked files, or a missing folder, and `--force` twice for a locked worktree. It reads the worktree and the window files again just before asking, since another window may have changed them. A window watches the folders of its own worktrees, also from the parent folder, because the events for a deleted folder's files may not come. Not built yet: asking another window to close before its worktree is deleted (Delete only says it's open there), moving unsaved edits, and worktrees of bare repositories, which are skipped.

### 21. Word wrap in the diff (P1, section 10) — done

- **What:** wrap long lines to the width of their pane, side by side and inline, as VS Code's diff editor and PyCharm's soft wraps do. A wrapped line's next rows start below its text, after its indentation.
- **Where:** the diff viewer and the commit and comparison pages: **Word Wrap** in the gear menu, and Alt+Z.
- **Settings:** `lineage.diff.wordWrap`: `off`, `on`, or `inherit` (the default), which follows VS Code's `diffEditor.wordWrap` and `editor.wordWrap`, including their settings for one language.
- **Done when:** with word wrap on, long lines wrap in both layouts with their next rows indented; the two sides of a side by side diff stay level while scrolling, after switching word wrap, and after the width changes; switching word wrap keeps the line at the top of the view.
- **Notes:** for `inherit`, the extension sends whether VS Code's diff editor wraps by default, and the languages whose own settings differ, found with `inspect(...).languageIds` (it includes the defaults that extensions contribute, such as Markdown's). Each diff looks up its file's language ID; Alt+Z sets `on` or `off` from what the diff on screen does. CodeMirror's `EditorView.lineWrapping`, in a compartment so it switches without making new editors. The indentation of each line in view is a line decoration whose padding moves every row right and whose negative text indent moves the first row back, capped at half the pane's width; the indentation itself can't wrap, so a long word after it doesn't leave a blank first row. The sides of an unpadded diff already matched through measured line heights, but the lines that come into view after a jump have estimated heights, so the old side is matched again once they're drawn, and again when the content changes size without scrolling. Not built yet: **Align changes** while lines wrap. Its blank lines are counted in lines and the sides scroll by the same pixel offset, so one wrapped line puts every line below it out of step; while lines wrap, side by side diffs aren't padded. Padding would need heights measured from both sides after each layout (as VS Code's diff editor and CodeMirror's merge view do). The merge tool doesn't wrap.

### 22. Changes since main (P1, section 3) — done

- **What:** what a branch or a worktree has that the default branch doesn't: its commits, and every file that differs, uncommitted and untracked ones too. Clicking a worktree shows it.
- **Where:** the Commits view, with a filter button for the branch's own commits or all of them, and a home button that goes back to this window's worktree; a click on a worktree in the Worktrees view; the comparison page and the diff viewer for the files; and the Commit Graph, which highlights the clicked worktree's branch.
- **Settings:** `lineage.views.commits.baseBranch` (empty: the default branch) and `lineage.graph.followWorktree` (on).
- **Done when:** with the `history` test repo open, clicking `history-worktree` shows `feature/search` with its two commits, **Changes since main** with `search.py`, and **New on main** with `main`'s two commits; an edited file and a new file in that worktree join the list, marked "uncommitted"; a commit made there, or on `main`, shows without a refresh; the home button goes back to `main`; with the graph open, the branch is highlighted there and its last commit is selected.
- **Notes:** the default branch is the one `refs/remotes/origin/HEAD` points to, or else `main` or `master`. A local branch that is only behind its upstream branch gives way to the upstream branch. The files come from `git diff` between the merge base and the files on disk, so `main`'s later changes don't show as undone, and untracked files are added from `git status`, with their lines counted by Lineage. A worktree row's click runs a command, so only its arrow expands it. VS Code's Git extension opens the repository of every file that an editor shows, so a file opened from another worktree makes that worktree one of the window's repositories; the window's own worktree is the one of its workspace folders. The picked worktree is kept for any file of the same repository, which worktrees of one repository show by sharing `git rev-parse --git-common-dir`. The view reads the commits and files again when the Worktrees view sees a change: in the shared `.git` folder, in a repository open in this window, in another window's file, or when this window gets focus. It redraws only when what it read differs. Commands on commits run in this window's worktree, also while the view shows another. Not built yet: a base branch for each branch, such as the branch it was made from, and the same two rows in the Branches view.

### 23. Committing (P1, section 12) — done

- **What:** commit from the Lineage sidebar as from VS Code's Source Control view: the staged files, or all changes when nothing is staged. Also only the files picked in the Changes view, staged or not, which VS Code can't do. Amend the last commit, and undo it.
- **Where:** the Changes view, arranged as VS Code's Source Control view: the message box, the commit button with its **⌄** menu, and the right-click menu of the files. Also the Command Palette.
- **Settings:** `lineage.commitBox.enabled` (on), and VS Code's `git.smartCommitChanges`, `git.promptToSaveFilesBeforeCommit`, `git.alwaysSignOff`, and `git.enableCommitSigning`.
- **Done when:** committing one file of the `history` repo leaves the other staged files staged, and picking the partly staged `src/textkit/__init__.py` under Staged Changes commits only its staged lines.
- **Notes:** `git commit --only` takes whole files from disk, so Lineage puts a commit of picked files together in a temporary index. A hook that refuses the commit leaves the real index as it was. A tree view can't have a message box in it, so the Changes view is a webview; it draws only the rows in view, and reads the icons of VS Code's file icon theme itself, folder icons too. **View as Tree** puts the files in folders as Source Control does: folders first, names compared as VS Code compares them, a folder with only one folder in it on one row with it, and without arrows when the icon theme hides them (`hidesExplorerArrows`). Each workspace keeps the choice in its state, as Source Control does, starting from `scm.defaultViewMode`. The Commits, Branches, Worktrees, and Stashes views have the same switch, each its own (in the Commits view's "…" menu, since its title bar is full), for the files of commits, stashes, worktrees, and Changes since main; their folder rows use a `lineage-folder:` URI, so the icon theme gives them folder icons and the working tree's Git colors stay off them. Commit & Push and Commit & Sync run VS Code's `git.push` and `git.sync` after the commit. Left out: empty commits, and skipping hooks.

### 24. Language features in the diff (P1, section 10) — done

- **What:** what VS Code's editor gives code, in the code that Lineage draws itself: the hover, marks on a name's other uses, Ctrl+click or Cmd+click to go to the definition, and the navigation commands: Go to Definition, Declaration, Type Definition, Implementations, and References, Find All References, Find All Implementations, and the call and type hierarchies.
- **Where:** the diff viewer and the commit, stash, and comparison pages: the right-click menu over code, VS Code's keys (F12, Ctrl+F12 or Cmd+F12, Shift+F12, Shift+Alt+F12, Shift+Alt+H) while a diff has focus, and the Command Palette.
- **Settings:** none. The keys can be changed in Keyboard Shortcuts.
- **Done when:** in `typescript/rename-local/cart.ts` of the `structure-diff` test repo, compared with HEAD: hovering `quantity` on either side shows `(property) CartItem.quantity: number`, and hovering `arr` or `s` on the old side's changed lines shows the old parameter and variable; F12 on the old side's `arr` selects its parameter on the old side; Shift+F12 on `CartItem` lists its 3 references, and picking one selects it in the diff; Find All References fills the References view; Show Call Hierarchy on `cartTotal` lists a caller added in another file (once TypeScript has that file open); F12 on `Math.round` opens `lib.es5.d.ts`; the commit page answers for each of its files.
- **Notes:** the webview sends the side, the line, and the character, and on a commit page the file's index. The extension asks VS Code's providers through the `vscode.execute…Provider` commands, so every language extension answers as it does in the editor. A language server knows the files in the working tree and the documents VS Code has open. So a place on a side that isn't the working tree is moved to the working tree's document with a histogram line diff, which also pairs changed lines whose text is the same but indented differently. A line that isn't in the working tree is asked of the side's commit as a `lineage-rev:` document instead. TypeScript answers for those; servers that read files from disk, such as Pylance, may not. Answers are moved back the same way: a result in the diff's own file is selected in the diff when a side has its line, and anything else opens in an editor. Hovers are Markdown, drawn by Lineage's own small renderer: HTML only for a few tags without attributes, and links only to web pages, files, and the commands the hover's provider trusts. Code blocks in hovers are colored with Shiki. More than one result shows in a quick pick by file, in place of VS Code's peek view, which a webview can't show. Its button, Find All, and the hierarchies use the built-in References view, through the API of the `vscode.references-view` extension. On macOS the right-click menu opens as the button goes down, when the right-drag that scrolls one side starts, so it's stopped then and opened when the button comes up without a drag. Not built yet: rename, code actions, completion, errors, semantic colors, the staged version's changed lines (there's no document for it), and the merge tool.

## Out of scope

These GitLens features depend on GitKraken's cloud account and servers, so they are not planned:

- Cloud Patches and Code Suggest (sharing changes without pushing)
- Workspaces (groups of repos synced to an account)
- Launchpad's cross-repo dashboard and Jira / Trello sync

## Git commands behind the P0 features

| Feature                      | Git command                                                     |
| ---------------------------- | --------------------------------------------------------------- |
| Line blame, file annotations | `git blame --porcelain` (with `--contents -` for unsaved files) |
| File history                 | `git log --follow --format=... -- <file>`                       |
| Commits view, ahead/behind   | `git log`, `git rev-list --left-right --count HEAD...@{u}`      |
| File at revision             | `git show <sha>:<path>`                                         |
| Commit details               | `git show --numstat --format=... <sha>`                         |
| Remote links                 | `git remote -v` plus URL patterns per hosting service           |
