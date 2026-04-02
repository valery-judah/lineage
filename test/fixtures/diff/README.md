# Diff fixtures

Each case is a folder `<language>/<case>/` with a `before/` and an `after/` folder. Most cases hold one file on each side. Cases about files (rename, add/delete, move across files) hold different files on each side.

`scripts/make-test-repos.mjs` turns these into the `structure-diff` test repo. The unit tests check that every file parses, and compare the engine's output for each case with the case's `expected.txt`. When the output changes on purpose, review the new output and update the files with `pnpm exec vitest run -u`. `test/unit/engine/diff-cases.test.ts` checks the expectations in the tables below directly.

Each case's `pycharm.txt` holds what PyCharm's diff shows for it, written by `scripts/compare-pycharm.mjs` (`pnpm run compare-pycharm`). [docs/pycharm-diff.md](../../../docs/pycharm-diff.md) compares PyCharm's diff with Lineage's on these cases. For the cases added with it, the last column of the tables describes PyCharm's diff.

A file name containing `.crlf.` is written with CRLF line endings, and `.crlf` is removed from its name. Biome doesn't format this folder, because many `before` files are unformatted on purpose.

## Common code structures

Edits that every language has, written in Python. They're in `python/`.

| Case | What changed | What a structure diff should show | What PyCharm shows |
|---|---|---|---|
| `insert-function` | `append()` added between `load()` and `save()`; it looks like `save()` | One function added | Same |
| `statements` | A statement added in one function, one removed in another, one replaced in a third | The three edits, each in its own block | Same blocks; `print("` → `log.info("read %d ` as one piece |
| `swap-lines` | Two pairs of neighboring lines swapped | Two moves | Each swap as a removed line and an added line |
| `operators` | `>` → `>=`, `limit` → `-limit`, `limit - score` wrapped in `abs()`, `<` → `<=`, a string changed | Only the characters added (`=`, `-`, `abs(`, `)`) and the new string | Same |
| `literals` | Numbers and strings changed in a dict, a list item added, a format string edited | Each changed value; `, "gamma"` added | Same |
| `rename-function` | `fetch()` → `download()` at its definition and two calls; `retries` → `attempts` | Only the renamed names | Same |
| `similar-lines` | A tuple added above a similar tuple, which changes | `("phone", "Phone", 15)` added; `created` → `created_at`, `Created` → `Created at`, `12` → `16` | The two lines as one changed piece, with words paired across them |
| `repeated-blocks` | Two functions with the same lines; only the second changes | `50` → `100` and a check added, in the second function only | Same |
| `split-join-lines` | A call split over lines with one argument changed; a generator joined into one line | `or "standard"` added; the rest is formatting | Most lines changed, with the line breaks and spaces colored |
| `extract-variable` | Two expressions moved into new variables | The new assignments, and the expressions replaced by the variables | Changed lines, with the words around the expressions colored |
| `rewrite-body` | A function body rewritten, with few lines kept | One changed block | One changed block |
| `nested-blocks` | A condition extended and an `else` branch added, four levels deep | `and not dry_run` added; the `else` branch added | Same |
| `call-arguments` | An argument added at the end of one call, one removed from the middle of another, two swapped in a third | The added, removed, and moved arguments, with no lone commas | `, config.tls` added, ` config.cache_ttl,` removed, and the swap as `config.queue_name, ` removed and `, config.queue_name` added |
| `long-lines` | A word and a value changed in a long f-string; `>` → `>=` in a long condition | Only the changed words | Same |
| `append-lines` | A line added at the end of three methods, and a method added at the end of the class | Each added line after the method's last line | Same |

## Python

| Case | What changed | What a structure diff should show | What a line diff shows |
|---|---|---|---|
| `reformat` | Black-style reformatting: wrapped long lines, trailing commas, `if x: continue` split over two lines | No changes (trailing commas count as formatting) | Most of the file changed |
| `quote-style` | Single quotes → double quotes | No changes, or changes marked as style only | Every line with a string changed |
| `move-function` | `describe()` moved from the bottom to the top; its `return` line edited | One move, and one edit inside the moved function | One block deleted, one block added |
| `rename-local` | In `invoice_total()`: `lst` → `items`, `t` → `subtotal`. `most_expensive()` keeps `lst` | Two renames, limited to `invoice_total()` | 7 changed lines |
| `indent-into-block` | `log.warning(...)` and `delay *= 2` indented into the `if attempt < attempts:` block | Two statements moved into the `if` block. **Must not be hidden**: the behavior changed | 2 changed lines, which "ignore whitespace" wrongly hides |
| `reindent-brackets` | Continuation lines inside brackets re-indented | No changes | 4 changed lines |
| `import-order` | Imports sorted, `json` added, `save_records` removed, one line using `json` added | One import added, one removed, one line added. The changes of order count as formatting | All import lines changed |
| `wrap-try` | Two lines wrapped in `try`/`except`; `logging` setup added | `try`/`except` added around two unchanged statements | The wrapped lines show as deleted and added |
| `extract-function` | Validation block moved into a new `validate_order()` | New function containing the moved block; one call added | Most of the file changed |
| `comments` | Docstring and comments edited and added; code unchanged | Only comment and docstring changes | 4 changed lines |
| `add-parameter` | `send()` gets `cc=None`; one caller passes `cc` | Parameter added, `if cc:` block added, one argument added | 3 changed places |
| `keyword-arguments` | In two calls, a keyword argument added and the last one renamed: in the first call the new argument is in the middle, in the second it's right before the renamed one | One argument added and one renamed in each call. The commas and the other arguments don't change | One line added and one changed in the first call; one line replaced by two in the second |
| `reorder-methods` | Class methods reordered, no edits | Moves only | Blocks deleted and added |
| `syntax-error` | `after` has an unclosed bracket and a missing colon (code mid-edit), plus a new function | Parse errors reported; falls back to line diff or shows what it can | Normal line diff |
| `move-across-files` | `slugify()` moved from `utils.py` to `text.py`, with its `import re` | Move from one file to the other (P2) | Delete in one file, add in the other |
| `rename-file` | `helpers.py` → `formatting.py`, one default value changed | File renamed, one edit | Git detects the rename; one changed line |
| `add-delete-file` | `legacy_export.py` deleted, `csv_export.py` added | One file deleted, one added | Same |
| `whitespace` | Trailing spaces removed, blank lines between functions fixed | No changes | Several changed lines |
| `line-endings` | CRLF → LF, no other change | No changes, with a note that line endings changed | Every line changed |
| `block-kinds` | Lines added at the start and the end, a comment removed, a one-line docstring now three lines, a comment edited, two comment lines added, a blank line removed | Each block as PyCharm draws it: one-sided blocks get no word colors; the docstring's blank line stays outside the block; the edited comment shows the words added | 8 changed blocks, with the blank line |
| `word-changes` | Words added, removed, and replaced inside lines; a line added and a line removed inside changed blocks; lines removed at the start and the end; a blank line added | Only the words that differ, with the place on the other side of each added or removed piece ("TTL " added, "=60" added, a comment removed) | 9 changed blocks |
| `decorators` | A decorator argument changed, a decorator added, `@staticmethod` → `@classmethod` with `cls` added | Each edit | Same blocks; `)` → `, methods=["GET"])⏎@login_required` as one piece |
| `comprehensions` | A call and conditions added to comprehensions; a dict comprehension split over lines | The added parts; the split is formatting | Same blocks, with the line breaks colored |
| `f-strings` | Fields and format specs added inside f-strings | Only the added parts | Same |
| `type-hints` | Annotations added; `Optional[int]` → `int \| None` | The annotations added; `Optional[` removed and `]` → ` \| None` | Same blocks; `)` → `: int) -> User \| None` as one piece |
| `dedent-out-of-block` | A statement moved out of an `if`, an `else` branch removed, a `try` taken away | The moved statement and the removed `else`, `try`, and `except` lines; the indentation is formatting | Every line whose indentation changed, with the spaces colored |
| `dataclass-fields` | A field renamed and retyped, a type changed, a field added, `@dataclass(frozen=True)` | Each edit | Same blocks; `customer: str` → `customer_id: int` as one piece |
| `method-chain` | A pandas method chain: a call added, arguments added, the last call replaced | Each edit | Same blocks, with fewer and larger pieces |
| `match-statement` | A guard added to a `case`, and a `case` added | The guard and the new `case` | Same |
| `nested-literals` | Values changed and added in nested dicts and a list; one dict split over lines | The changed and added values; the split is formatting | Same blocks, with the line breaks colored |
| `elif-chain` | An `elif` condition changed, an `elif` added after it, an `if` turned into `if`/`elif` | `== "FR"` → `in ("FR", "BE")`, the `"NL"` branch added, and the new `if weight > 20` branch | Same |

The `structure-diff` repo also has `python/large/handlers.py`, generated by the script: about 12,000 lines, with a few edits, additions, and one deleted function. It checks speed and the size limit for the line diff fallback.

## TypeScript

| Case | What changed | What a structure diff should show | What a line diff shows |
|---|---|---|---|
| `reformat` | Prettier-style wrapping, semicolons added, trailing commas | No changes (semicolons and trailing commas count as formatting) | Every line changed |
| `move-function` | `average()` moved to the top; `return 0` → `return Number.NaN` | One move, one edit inside it | Block deleted and added |
| `rename-local` | In `cartTotal()`: `arr` → `items`, `s` → `sum`. `itemCount()` keeps `arr` | Two renames, limited to `cartTotal()` | 7 changed lines |
| `import-order` | Imports sorted; two `node:fs/promises` imports merged into one | `readFile,` added and the old `readFile` import removed; the changes of order count as formatting | All import lines changed |
| `wrap-try` | Function body wrapped in `try`/`catch`; return type widened | `try`/`catch` added around three unchanged statements; return type edited | Whole body changed |
| `arrow-to-function` | Two arrow functions rewritten as function declarations | Declaration form changed; bodies unchanged (one expression body became a block) | Several lines changed |
| `jsx-props` | JSX attributes sorted and wrapped onto separate lines; `className` value changed | Attributes moved; one value changed | Whole element changed |
| `type-annotations` | Types added to parameters and returns; `factors` moved out of the function and typed | Annotations added; one move | Most lines changed |
| `reorder-members` | Interface fields and class methods reordered, no edits | Moves only | Blocks deleted and added |
| `braces` | An `if` block added inside a loop and one in a function, each next to another block's `}` | Each new `if` block as whole lines | Same |
| `object-literal` | Values changed and added in object and array literals; a parameter and a shorthand property added | Each edit | Same, apart from a space |
| `async-await` | A promise chain rewritten with `async`/`await` and `try`/`catch` | One changed block | One changed block |
| `interface-fields` | Interface fields renamed, made `readonly`, and added; a union type extended | Each edit; ` \| 'cancelled'` added | Same |
| `jsx-children` | An element wrapped in `<header>`, an attribute added with the element split over lines, a child added | The added lines and the attribute; the indentation is formatting | Changed lines with the indentation colored |
| `switch-cases` | A `case` added; a callback parameter renamed | The new `case`; `i` → `item` twice | Same blocks; `i) => i` → `item) => item` as one piece |
| `class-members` | Fields, a constructor, and a method added; `Date.now()` → `this.clock()` | Each addition; `Date.now` → `this.clock` | One changed block from `Date.now` to the end of `stop()` |
| `named-imports` | Names added to two import lists; a call's argument moved into a variable | `mkdir,` and `dirname,` added; the new lines | Same imports; the variable as one changed block |

## JavaScript

JavaScript files are compared with the TypeScript (TSX) grammar.

| Case | What changed | What a structure diff should show | What PyCharm shows |
|---|---|---|---|
| `var-to-const` | `var` → `const`, `function` callbacks → arrow functions, a call's argument changed, a string → a template string | Each edit, with no unchanged `)` or `}` shown as changed | The same edits |
| `callbacks` | A parameter added to a function and to a call; an array built differently | Each edit | Same, apart from a space |

## Scala

| Case | What changed | What a structure diff should show | What a line diff shows |
|---|---|---|---|
| `reformat` | scalafmt-style wrapping, semicolons removed, trailing commas added | No changes (semicolons and trailing commas count as formatting) | Most lines changed |
| `end-markers` | Scala 3 `end` markers added to an enum, a method, an extension, and an object | No changes (`end` markers count as formatting) | 4 added lines |
| `move-function` | `average()` moved to the top; `return 0.0` → `return Double.NaN` | One move, one edit inside it | Block deleted and added |
| `rename-local` | In `cartTotal()`: `xs` → `items`, `s` → `sum`. `itemCount()` keeps `xs` | Two renames, limited to `cartTotal()` | 5 changed lines |
| `reorder-members` | Trait members and class methods reordered, no edits | Moves only | Blocks deleted and added |
| `case-class` | A field's type wrapped in `Option[…]`, a field added, a method added, a value changed | Each edit | Same blocks |
| `match-cases` | A guard added to a `case`, and a `case` added | The guard and the new `case` | Same |
| `for-comprehension` | A parameter, a value definition, and a guard added to a `for` | The added lines; `orders` → `recent` | Same blocks; `} yield` paired with the first new line |
| `braces-to-indentation` | Scala 3: braces replaced by `:` and indentation | `{` → `:` and the removed `}` lines | Same, apart from a space |
| `collection-chain` | A call added to a method chain on its own line, a lambda rewritten, an argument changed | The added line as its own block; each edit | Same |
| `givens` | `implicit val` → `given`, `implicit` → `using` | Only the changed words | Same |
| `trait-methods` | Methods added to a trait and a class; a return type changed; a method body turned into a block | Each edit | Same blocks |
| `interpolation` | Text and fields added in `s"…"` and `f"…"` strings | The added parts | Same, apart from a space |
