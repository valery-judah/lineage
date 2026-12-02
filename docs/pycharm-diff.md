# PyCharm's diff compared with Lineage's

PyCharm's diff viewer and Lineage's were compared on every case in [`test/fixtures/diff`](../test/fixtures/diff/README.md): 78 files, in Python, TypeScript, JavaScript, and Scala. The cases range from one changed operator to rewritten functions. The comparison used PyCharm 2026.2.2 with its diff settings left at their defaults: **Do not ignore** whitespace, and **Highlight words**.

`pnpm run compare-pycharm` (`scripts/compare-pycharm.mjs`) runs PyCharm's own diff code from the PyCharm install, without opening PyCharm, and prints PyCharm's blocks and colored words next to Lineage's. Its output matched PyCharm's diff window on all six files that were checked by hand. Each case's `pycharm.txt` holds what PyCharm shows for it.

## How PyCharm compares two files

With its default settings, PyCharm's diff doesn't use the language's syntax. It compares lines, then the words inside each changed block. The code is in IntelliJ's open source `platform/util/diff` module (`ByLineRt.kt`, `ByWordRt.kt`, `ChunkOptimizer.kt`), called from `ComparisonManagerImpl.java`.

Lines:

1. Lines are first compared with their whitespace removed. Lines with 3 or fewer characters other than spaces, such as `}`, `});`, `]`, and blank lines, are left out of this first pass. The pass uses Myers' algorithm, the one Git uses by default, after dropping the lines that occur on one side only.
2. Between each two lines that the first pass matched, the lines left out are compared again, all of them this time.
3. A block that only adds or only removes lines is slid up or down where it can be, so that it starts or ends at a blank line, or else at a short line such as `}`.
4. Lines that matched with whitespace removed, but differ with it, become changed lines. So a line that was only indented differently is a changed line, with the added or removed spaces colored.

Words, in each block that has lines on both sides:

5. A word is a run of letters, digits, `_`, and characters outside ASCII. Spaces and punctuation aren't words. Each line break counts as a word.
6. Words are compared with the same algorithm. A changed piece is slid so that it starts and ends at spaces where it can.
7. Punctuation is compared only next to matched words: the characters after a matched word are compared with the characters after its partner. Punctuation between two changed words belongs to the change, so `t -= t` → `subtotal -= subtotal` is one colored piece.
8. Spaces at the start or end of a changed piece are left out only when both sides have them there. So an added word usually brings one space with it, as in `" and not dry_run"`.
9. A block with lines on one side only gets no word colors.

PyCharm doesn't look for moved code. With the default settings it hides nothing either: re-indented lines, line breaks that reformatting moved, and blank lines added or removed all show as changes. **Ignore formatting** in the gear menu uses the language to leave out whitespace between tokens.

## Results

| How Lineage's side by side view compares with PyCharm's     | Files |
| ----------------------------------------------------------- | ----- |
| Same blocks and same colored words                          | 18    |
| Same blocks; a colored piece starts or ends one space apart | 8     |
| Same blocks; the colored words differ                       | 23    |
| The blocks differ                                           | 29    |

Of the 15 cases written for common code structures, such as added and removed statements, changed operators and literals, renamed functions, and long lines, 13 have the same blocks in both, and 7 of those the same colored words too. All the blocks that still differ come from what Lineage does on purpose, or from how the two diffs treat blank lines. The comparison also found six problems in Lineage, now fixed, and the counts above are from after the fixes.

### Differences on purpose

- **Formatting.** Lineage hides indentation changes, lines that were split or joined, trailing commas, quote style, optional semicolons, Scala 3 `end` markers, and imports in a new order, unless **Show formatting changes** is on. PyCharm shows them as changed lines with the spaces and line breaks colored, and sorted imports as removed and added lines. In `split-join-lines`, Lineage colors only `or "standard"`; PyCharm colors most of the lines. Cases: `reformat` (3), `quote-style`, `reindent-brackets`, `whitespace`, `end-markers`, `split-join-lines`, `jsx-children`, `dedent-out-of-block`, `wrap-try` (2), `arrow-to-function`, `async-await`, `import-order` (2).
- **Moves.** Lineage shows moved code in purple at both places. PyCharm shows a removed block and an added block. Cases: `move-function` (2), `reorder-methods`, `reorder-members` (2), `swap-lines`, `extract-function`, `indent-into-block`.
- **Colored words.** Lineage colors each changed word or argument on its own, and PyCharm joins pieces that only punctuation or spaces separate. In `decorators`, PyCharm colors `)` → `, methods=["GET"])⏎@login_required` as one piece, where Lineage colors `, methods=["GET"]` and `@login_required`. In `for-comprehension`, PyCharm pairs `} yield` with the first new line of the `for`, where Lineage shows the new lines as added. Lineage's pieces are closer to the edit.
- **Spaces at the edges.** PyCharm's added pieces often start with a space (`" and not dry_run"`); Lineage's start at the word.

### Differences to decide on

- **Blank lines added or removed.** PyCharm shows them as added or removed lines. Lineage's structure diff doesn't report them, so they aren't colored (`block-kinds`, `word-changes`, `whitespace`). The **Ignore blank lines** setting only changes the line diff.
- **Which blank line goes with added code.** Next to an added block, the two diffs can pair different blank lines, so the block starts or ends one line apart (`class-members`). At the end of a file, PyCharm counts the empty line after the last line break as a line: its block takes in that line and leaves out the blank line above the new code, where Lineage's block takes in the blank line above (`syntax-error`, `block-kinds`, `move-across-files`).

### Problems found and fixed

1. **The wrong `elif` branch was paired** (`python/elif-chain`). An `elif` condition changed and an `elif` was added after it. Lineage paired the old `"FR"` branch with the new `"NL"` branch, and showed `"FR"` and `rate = 6.0` as moved into an added branch: short branches share many tokens (`elif`, `country`, `==`, `:`, `rate`, `=`). Now the code already paired inside two branches counts first, so the condition shows as changed and the `"NL"` branch as added.
2. **Swapped arguments left lone commas** (`python/call-arguments`). `Queue(config.queue_name, config.workers)` → `Queue(config.workers, config.queue_name)` also showed a `,` added and a `,` removed: the comma counted as moved because the arguments around it swapped. Now punctuation and keywords don't count as moved within their parent. Swapped names still show: `g(a, b)` → `g(b, a)` shows `b` removed and added.
3. **Extending a union or an operator chain showed moves** (`typescript/interface-fields`). `'new' | 'paid' | 'shipped'` → `… | 'cancelled'` showed `'shipped'` as moved, and `price + tax` → `price + tax + shipping` placed the new `+` between `price` and `tax`. The grammar nests the old union inside the new one, and the step that pairs code wrapped in a new block, such as a `try`, paired the old union with the new outer one. Now that step needs a wrapper between the two, so the old union keeps its identical partner and only `| 'cancelled'` shows as added. In this repository's own history, a commit that added one member to a long message union went from 64 reported changes to 3.
4. **Code that changed kind showed unchanged tokens as changed** (`javascript/var-to-const`, `scala/givens`). `function (req, res) {…}` → `(req, res) => {…}` showed the `)` and `}` as removed and added again, and `implicit val x … = …` → `given x … = …` showed `=` → `=` as updated. Now each language lists node types that can stand in for each other (function forms, `var` and `const` declarations, `val` and `given` definitions), and an update whose two sides have the same text is dropped.
5. **Wrapped code pulled in the line above** (`scala/collection-chain`). `.filter(_.paid)` added on its own line after `orders` showed as `orders` → `orders⏎ .filter(_.paid)`, so `orders` joined the block. A single token wrapped in new code wasn't paired with its copy inside it. Now it is, so only `.filter(_.paid)` shows as added, on its own line. The same goes for `limit` → `-limit`, `list` → `list[str]`, and `y` → `[stop, y]`.
6. **A new line above a similar one** (`python/similar-lines`). `("phone", "Phone", 15)` added above `("created", "Created", 12)`, which became `("created_at", "Created at", 16)`: Lineage paired the old tuple with the `phone` tuple. Now, when candidates tie on paired code and equal tokens, the one with more characters in common wins, so the `phone` tuple shows as added and `created` → `created_at`, `Created` → `Created at`, `12` → `16` as changed. PyCharm joins both lines into one changed piece here.

In the view, a line that keeps code of its own next to code that moved out of it now counts as a changed line. Before, the line counted as moved, so its block showed as added with no colored words (`python/extract-variable`, `typescript/named-imports`, `typescript/class-members`). Lines that moved whole stay purple.

## Repeating the comparison

```bash
pnpm run compare-pycharm
```

It needs PyCharm or IntelliJ IDEA installed. The script looks in `~/Applications` and `/Applications`, or uses `PYCHARM_HOME` when it's set. Pass cases to compare only those (`python/elif-chain`, or `scala/` for all Scala cases), and `--write` to update the `pycharm.txt` files after a PyCharm update. To see a case in PyCharm itself, open the `structure-diff` test repo in PyCharm: its uncommitted changes are the "after" version of every case.
