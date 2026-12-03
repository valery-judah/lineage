// Builds Git repositories for trying the extension by hand and for comparing it with other Git tools.
//
//   node scripts/make-test-repos.mjs [output-folder]      (default: test/repos)
//
// Each run deletes the output folder and builds it again. Commits use fixed authors and dates, so
// commit hashes are the same on every run. Your global Git config is ignored while building.
//
// Repos:
//   structure-diff   every case in test/fixtures/diff: "before" on main, "after" as uncommitted
//                    changes and as a commit on the `after` branch
//   history          blame, file history with a rename, a formatting commit in .git-blame-ignore-revs,
//                    tags, a stale branch, ahead/behind a remote, stashes (one with an untracked
//                    file), a worktree, and staged/unstaged/untracked changes
//   graph            develop/feature/release/hotfix branches with merges, a rebase, a revert,
//                    a cherry-pick, and a merge with a resolved conflict
//   file-chart       one file changed about 50 times by four people over two years, renamed once,
//                    with a busy week, for the File History Chart (src/ledger/report.py)
//   merge-conflict   a merge in progress: content conflicts, a modify/delete conflict, a clean file
//   rebase-conflict  a rebase stopped on a conflict
//   edge-cases       spaces and non-ASCII in file names, a symlink, a binary file, missing final
//                    newlines, a mode change, a submodule, detached HEAD
//   empty            no commits yet

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { devNull } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const projectRoot = resolve(import.meta.dirname, '..');
const outDir = resolve(process.argv[2] ?? join(projectRoot, 'test/repos'));
const fixturesDir = join(projectRoot, 'test/fixtures/diff');
const MARKER = '.made-by-make-test-repos';

const PEOPLE = {
  alice: { name: 'Alice Ng', email: 'alice@example.com' },
  bob: { name: 'Bob Okafor', email: 'bob@example.com' },
  carol: { name: 'Carol Diaz', email: 'carol@example.com' },
  dan: { name: 'Dan Kowalski', email: 'dan@example.com' },
};

/** Git date for the given local time in UTC+1, in Git's "<seconds> <offset>" form. */
function at(isoDate) {
  return `${Math.floor(Date.parse(`${isoDate}+01:00`) / 1000)} +0100`;
}

class Repo {
  constructor(dir) {
    this.dir = dir;
    this.person = PEOPLE.alice;
    this.date = at('2025-01-01T09:00:00');
  }

  static async init(name, { bare = false } = {}) {
    const repo = new Repo(join(outDir, name));
    await mkdir(repo.dir, { recursive: true });
    repo.git('init', '-q', '-b', 'main', ...(bare ? ['--bare'] : []));
    return repo;
  }

  /** Sets the author, committer, and date used by the next Git commands. */
  as(person, isoDate) {
    this.person = PEOPLE[person];
    this.date = at(isoDate);
    return this;
  }

  git(...args) {
    return execFileSync('git', args, {
      cwd: this.dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: devNull,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_TERMINAL_PROMPT: '0',
        GIT_EDITOR: 'true',
        GIT_AUTHOR_NAME: this.person.name,
        GIT_AUTHOR_EMAIL: this.person.email,
        GIT_AUTHOR_DATE: this.date,
        GIT_COMMITTER_NAME: this.person.name,
        GIT_COMMITTER_EMAIL: this.person.email,
        GIT_COMMITTER_DATE: this.date,
      },
    }).trim();
  }

  /** Runs a Git command that is expected to fail, such as a merge that stops on conflicts. */
  gitExpectingFailure(...args) {
    try {
      this.git(...args);
    } catch {
      return;
    }
    throw new Error(`Expected "git ${args.join(' ')}" to fail in ${this.dir}`);
  }

  async write(path, content) {
    const file = join(this.dir, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }

  async read(path) {
    return readFile(join(this.dir, path), 'utf8');
  }

  async edit(path, from, to) {
    const text = await this.read(path);
    if (!text.includes(from)) throw new Error(`"${from}" not found in ${path}`);
    await this.write(path, text.replace(from, to));
  }

  async remove(path) {
    await rm(join(this.dir, path), { recursive: true, force: true });
  }

  /** Stages everything and commits. Returns the new commit's hash. */
  commit(message) {
    this.git('add', '-A');
    this.git('commit', '-q', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }
}

// ---------------------------------------------------------------------------------------------
// structure-diff

async function copyFixtures(side, repo) {
  for (const language of await readdir(fixturesDir, { withFileTypes: true })) {
    if (!language.isDirectory()) continue;
    for (const testCase of await readdir(join(fixturesDir, language.name), {
      withFileTypes: true,
    })) {
      if (!testCase.isDirectory()) continue;
      const sideDir = join(fixturesDir, language.name, testCase.name, side);
      if (!existsSync(sideDir)) continue;
      for (const file of await readdir(sideDir)) {
        let name = file;
        let content = await readFile(join(sideDir, file), 'utf8');
        if (name.includes('.crlf.')) {
          name = name.replace('.crlf.', '.');
          content = content.replace(/\r?\n/g, '\r\n');
        }
        await repo.write(join(language.name, testCase.name, name), content);
      }
    }
  }
}

/** A large Python file. "after" edits some functions, adds lines to others, and deletes one. */
function largePythonFile(side) {
  const lines = [
    '"""Generated by scripts/make-test-repos.mjs to test diff speed on a large file."""',
  ];
  for (let i = 0; i < 1500; i++) {
    if (side === 'after' && i === 1000) continue;
    lines.push('', '', `def handler_${i}(event):`, `    """Handle event type ${i}."""`);
    if (side === 'after' && i % 300 === 7) lines.push(`    print("handler ${i} called")`);
    lines.push(`    value = event.get("field_${i}", ${i})`);
    lines.push(
      side === 'after' && i % 250 === 3
        ? '    if value is None or value < 0:'
        : '    if value is None:',
    );
    lines.push('        return None', `    return {"id": ${i}, "value": value * ${(i % 7) + 1}}`);
  }
  return `${lines.join('\n')}\n`;
}

async function makeStructureDiff() {
  const repo = await Repo.init('structure-diff');
  await repo.write(
    'README.md',
    `# structure-diff test repo

- \`main\`: the "before" version of every case. The "after" version is in the working tree as uncommitted changes.
- \`after\` branch: the "after" version, committed.

CASES.md describes each case and what a structure diff should show.
`,
  );
  await repo.write('CASES.md', await readFile(join(fixturesDir, 'README.md'), 'utf8'));
  await copyFixtures('before', repo);
  await repo.write('python/large/handlers.py', largePythonFile('before'));
  repo.as('alice', '2026-10-01T10:00:00').commit('Base versions of all diff cases');

  repo.git('switch', '-q', '-c', 'after');
  for (const language of await readdir(fixturesDir, { withFileTypes: true })) {
    if (language.isDirectory()) await repo.remove(language.name);
  }
  await copyFixtures('after', repo);
  await repo.write('python/large/handlers.py', largePythonFile('after'));
  repo.as('bob', '2026-10-02T15:30:00').commit('Changed versions of all diff cases');

  repo.git('switch', '-q', 'main');
  repo.git('restore', '--source=after', '--worktree', '--', '.');
  // Mark the new files as intended to be added, so Git tools list them as added (and the
  // renamed file as renamed) rather than as untracked files.
  const newFiles = repo
    .git('ls-files', '--others', '--exclude-standard')
    .split('\n')
    .filter(Boolean);
  repo.git('add', '--intent-to-add', '--', ...newFiles);
}

// ---------------------------------------------------------------------------------------------
// history

async function makeHistory() {
  const repo = await Repo.init('history');
  const pkg = 'src/textkit';

  repo.as('alice', '2025-01-06T09:30:00');
  await repo.write('README.md', '# textkit\n\nSmall helpers for working with text.\n');
  await repo.write('pyproject.toml', '[project]\nname = "textkit"\nversion = "0.1.0"\n');
  await repo.write(`${pkg}/__init__.py`, 'from .utils import normalize, words\n');
  await repo.write(
    `${pkg}/utils.py`,
    `def normalize( text ):
    return ' '.join( text.split() ).lower()


def words(text):
    return normalize(text).split(' ')
`,
  );
  repo.commit('Initial commit');

  repo.as('bob', '2025-02-10T14:12:00');
  await repo.write(`${pkg}/__init__.py`, 'from .utils import count_words, normalize, words\n');
  await repo.write(
    `${pkg}/utils.py`,
    `${await repo.read(`${pkg}/utils.py`)}

def count_words(text):
    counts={}
    for word in words(text):
        counts[word]=counts.get(word,0)+1
    return counts
`,
  );
  repo.commit('Add word counting (#12)');

  repo.as('carol', '2025-03-03T11:05:00');
  await repo.edit(
    `${pkg}/utils.py`,
    `def normalize( text ):
    return`,
    `import unicodedata


def normalize( text ):
    text = unicodedata.normalize('NFKC', text)
    return`,
  );
  repo.commit(
    'Fix unicode handling in normalize (PROJ-7)\n\nCombined characters were counted as two words.',
  );

  repo.git('switch', '-q', '-c', 'old/experiment');
  repo.as('alice', '2025-03-10T15:00:00');
  await repo.write(
    `${pkg}/utils.py`,
    `${await repo.read(`${pkg}/utils.py`)}

def stem(word):
    for suffix in ('ing', 'ed', 's'):
        if word.endswith(suffix):
            return word[: -len(suffix)]
    return word
`,
  );
  repo.commit('Experiment: naive stemming');
  repo.git('switch', '-q', 'main');

  repo.as('alice', '2025-04-14T16:40:00');
  repo.git('mv', `${pkg}/utils.py`, `${pkg}/strings.py`);
  await repo.write(`${pkg}/__init__.py`, 'from .strings import count_words, normalize, words\n');
  repo.commit('Rename utils.py to strings.py');

  repo.as('bob', '2025-05-20T10:00:00');
  await repo.write(
    `${pkg}/strings.py`,
    `import unicodedata


def normalize(text):
    text = unicodedata.normalize("NFKC", text)
    return " ".join(text.split()).lower()


def words(text):
    return normalize(text).split(" ")


def count_words(text):
    counts = {}
    for word in words(text):
        counts[word] = counts.get(word, 0) + 1
    return counts
`,
  );
  const reformat = repo.commit('Reformat with black');

  repo.as('bob', '2025-06-02T09:15:00');
  await repo.write(
    '.git-blame-ignore-revs',
    `# Formatting-only commits, skipped by: git blame --ignore-revs-file .git-blame-ignore-revs
# Reformat with black
${reformat}
`,
  );
  repo.commit('Skip the black reformat in blame');

  repo.as('carol', '2025-08-19T15:30:00');
  await repo.edit(`${pkg}/strings.py`, 'import unicodedata\n', 'import re\nimport unicodedata\n');
  await repo.write(
    `${pkg}/strings.py`,
    `${await repo.read(`${pkg}/strings.py`)}

def slugify(text):
    slug = re.sub(r"[^a-z0-9]+", "-", normalize(text))
    return slug.strip("-")
`,
  );
  await repo.write(
    `${pkg}/__init__.py`,
    'from .strings import count_words, normalize, slugify, words\n',
  );
  await repo.edit('pyproject.toml', '0.1.0', '1.0.0');
  repo.commit('Add slugify (#31)');
  repo.git('tag', '-a', 'v1.0.0', '-m', 'Version 1.0.0');

  repo.as('alice', '2025-10-01T12:00:00');
  await repo.edit(
    `${pkg}/strings.py`,
    'import re\n',
    'import re\nfrom collections import Counter\n',
  );
  await repo.edit(
    `${pkg}/strings.py`,
    `    counts = {}
    for word in words(text):
        counts[word] = counts.get(word, 0) + 1
    return counts`,
    '    return Counter(words(text))',
  );
  repo.commit('Speed up word counting');

  repo.as('bob', '2026-01-15T17:45:00');
  await repo.write(
    `${pkg}/strings.py`,
    `${await repo.read(`${pkg}/strings.py`)}

def truncate(text, length, suffix="…"):
    return text if len(text) <= length else text[: length - len(suffix)] + suffix
`,
  );
  await repo.write(
    `${pkg}/__init__.py`,
    'from .strings import count_words, normalize, slugify, truncate, words\n',
  );
  await repo.edit('pyproject.toml', '1.0.0', '1.1.0');
  repo.commit('Add truncate()');
  repo.git('tag', 'v1.1.0');

  // A local bare repo serves as "origin", so fetch and push work without a network. The path is
  // relative, so the repos still work when moved or unpacked somewhere else (see
  // pack-test-repos.mjs); Git reads it from the repo's top folder.
  const origin = await Repo.init('history-origin.git', { bare: true });
  repo.git('remote', 'add', 'origin', '../history-origin.git');
  repo.git('push', '-q', '-u', 'origin', 'main');
  repo.git('push', '-q', 'origin', '--tags');
  // A second remote with a GitHub URL, for building "open on remote" links. Nothing is fetched from it.
  repo.git('remote', 'add', 'upstream', 'https://github.com/example-org/textkit.git');

  repo.git('switch', '-q', '-c', 'feature/search');
  repo.as('alice', '2026-11-24T10:00:00');
  await repo.write(
    `${pkg}/search.py`,
    `from .strings import normalize


def find_all(text, query):
    haystack = normalize(text)
    needle = normalize(query)
    positions = []
    start = haystack.find(needle)
    while start != -1:
        positions.append(start)
        start = haystack.find(needle, start + 1)
    return positions
`,
  );
  repo.commit('Add search module');
  repo.git('push', '-q', '-u', 'origin', 'feature/search');
  repo.as('alice', '2026-11-26T11:30:00');
  await repo.edit(
    `${pkg}/search.py`,
    'def find_all(text, query):',
    'def find_all(text, query, whole_word=False):',
  );
  await repo.edit(
    `${pkg}/search.py`,
    `        positions.append(start)
`,
    `        end = start + len(needle)
        if not whole_word or _is_word_boundary(haystack, start, end):
            positions.append(start)
`,
  );
  await repo.write(
    `${pkg}/search.py`,
    `${await repo.read(`${pkg}/search.py`)}

def _is_word_boundary(text, start, end):
    before = start == 0 or not text[start - 1].isalnum()
    after = end == len(text) or not text[end].isalnum()
    return before and after
`,
  );
  repo.commit('Search: add whole-word option');
  repo.git('switch', '-q', 'main');

  // Someone else pushes a commit to origin/main, so local main ends up behind by one.
  const otherClone = new Repo(join(outDir, '.tmp-other-clone'));
  repo.git('clone', '-q', origin.dir, otherClone.dir);
  otherClone.as('bob', '2026-11-25T09:00:00');
  await otherClone.write(
    'README.md',
    `${await otherClone.read('README.md')}
## Usage

    from textkit import slugify
    slugify("Hello, World!")  # "hello-world"
`,
  );
  otherClone.commit('Add usage example to README');
  otherClone.git('push', '-q', 'origin', 'main');
  await rm(otherClone.dir, { recursive: true, force: true });
  repo.git('fetch', '-q', 'origin');

  // Two local commits that aren't pushed: main is 2 ahead and 1 behind origin/main.
  repo.as('carol', '2026-11-20T13:00:00');
  await repo.edit(
    `${pkg}/strings.py`,
    '    return text if len(text) <= length else text[: length - len(suffix)] + suffix',
    `    if not text or len(text) <= length:
        return text
    return text[: length - len(suffix)] + suffix`,
  );
  repo.commit('Handle empty input in truncate()');
  repo.as('alice', '2026-11-28T16:20:00');
  await repo.edit(
    `${pkg}/strings.py`,
    'def normalize(text):\n',
    'def normalize(text):\n    """Lowercase the text and collapse whitespace."""\n',
  );
  await repo.edit(
    `${pkg}/strings.py`,
    'def words(text):\n',
    'def words(text):\n    """Split normalized text into words."""\n',
  );
  repo.commit('Add docstrings');

  // Three stashes. The oldest also has a file Git didn't track yet.
  repo.as('alice', '2026-11-28T18:00:00');
  await repo.edit(
    'pyproject.toml',
    'version = "1.1.0"\n',
    'version = "1.1.0"\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n',
  );
  await repo.write(
    'tests/test_strings.py',
    'from textkit.strings import words\n\n\ndef test_words():\n    assert words("Hello,  World") == ["hello,", "world"]\n',
  );
  repo.git('stash', 'push', '-q', '--include-untracked', '-m', 'WIP: tests for words');
  repo.as('alice', '2026-11-29T10:00:00');
  await repo.edit(
    `${pkg}/strings.py`,
    'return normalize(text).split(" ")',
    'return re.findall(r"\\w+", normalize(text))',
  );
  repo.git('stash', 'push', '-q', '-m', 'WIP: regex tokenizer');
  await repo.edit(
    'README.md',
    '# textkit\n',
    '# textkit\n\n![tests](https://img.shields.io/badge/tests-passing-green)\n',
  );
  repo.git('stash', 'push', '-q', '-m', 'WIP: README badges');

  // feature/search checked out in a second worktree. Git links worktrees with absolute paths, so
  // pack-test-repos.mjs leaves it out.
  repo.git('worktree', 'add', '-q', join(outDir, 'history-worktree'), 'feature/search');

  // Working tree: unstaged, staged, partly staged, and untracked changes.
  await repo.edit(`${pkg}/strings.py`, 'suffix="…"', 'suffix="..."');
  await repo.write(
    'README.md',
    `${await repo.read('README.md')}\n## Install\n\n    pip install textkit\n`,
  );
  repo.git('add', 'README.md');
  await repo.write(
    `${pkg}/__init__.py`,
    `${await repo.read(`${pkg}/__init__.py`)}\n__version__ = "1.1.0"\n`,
  );
  repo.git('add', `${pkg}/__init__.py`);
  await repo.write(
    `${pkg}/__init__.py`,
    `${await repo.read(`${pkg}/__init__.py`)}__all__ = ["count_words", "normalize", "slugify", "truncate", "words"]\n`,
  );
  await repo.write('notes.txt', 'Ideas:\n- a tokenizer for CJK text\n');
}

// ---------------------------------------------------------------------------------------------
// graph

async function makeGraph() {
  const repo = await Repo.init('graph');
  let day = 0;
  /** Each step is one day after the previous one. */
  const step = (person) => {
    const date = new Date(Date.UTC(2026, 1, 2 + day++, 9, 0, 0)).toISOString().slice(0, 19);
    return repo.as(person, date);
  };

  step('alice');
  await repo.write('README.md', '# graph\n\nA repo with many branches and merges.\n');
  await repo.write(
    'app.py',
    `from config import load_config


def main():
    config = load_config()
    print("starting with", config)


if __name__ == "__main__":
    main()
`,
  );
  repo.commit('Initial commit');
  step('bob');
  await repo.write(
    'config.py',
    `import json
from pathlib import Path


def load_config(path="config.json"):
    return json.loads(Path(path).read_text())
`,
  );
  repo.commit('Add config loading');

  repo.git('switch', '-q', '-c', 'develop');
  step('carol');
  await repo.write(
    'log.py',
    'import sys\n\n\ndef log(message):\n    print(message, file=sys.stderr)\n',
  );
  const addLogging = repo.commit('Add logging');
  step('alice');
  await repo.write(
    'metrics.py',
    'COUNTERS = {}\n\n\ndef increment(name, amount=1):\n    COUNTERS[name] = COUNTERS.get(name, 0) + amount\n',
  );
  repo.commit('Add metrics');

  repo.git('switch', '-q', '-c', 'feature/login');
  step('bob');
  await repo.write(
    'login.py',
    'def login_form():\n    return {"fields": ["username", "password"]}\n',
  );
  repo.commit('Add login form');
  step('bob');
  await repo.write(
    'login.py',
    `${await repo.read('login.py')}\n\ndef validate_password(password):\n    return len(password) >= 12\n`,
  );
  repo.commit('Validate passwords');
  step('carol');
  await repo.edit('login.py', '"password"]', '"password", "remember_me"]');
  repo.commit('Add "remember me" option');

  repo.git('switch', '-q', 'develop');
  step('alice');
  await repo.edit('metrics.py', 'COUNTERS = {}\n', 'COUNTERS = {}\nSAMPLE_RATE = 0.1\n');
  const tuneMetrics = repo.commit('Tune metrics sampling');
  step('bob');
  repo.git(
    'merge',
    '-q',
    '--no-ff',
    '-m',
    "Merge branch 'feature/login' into develop",
    'feature/login',
  );

  repo.git('switch', '-q', '-c', 'feature/export');
  step('carol');
  await repo.write(
    'export.py',
    'import csv\nimport sys\n\n\ndef export_csv(rows):\n    csv.writer(sys.stdout).writerows(rows)\n',
  );
  repo.commit('Add CSV export');
  step('carol');
  await repo.edit('export.py', 'import csv\n', 'import csv\nimport json\n');
  await repo.write(
    'export.py',
    `${await repo.read('export.py')}\n\ndef export_json(rows):\n    json.dump(rows, sys.stdout)\n`,
  );
  repo.commit('Add JSON export');

  repo.git('switch', '-q', 'develop');
  step('bob');
  await repo.edit('log.py', 'import sys\n', 'import sys\nimport time\n');
  await repo.edit('log.py', 'print(message,', `print(f"[{time.strftime('%H:%M:%S')}] {message}",`);
  repo.commit('Fix log format');

  // Rebase feature/export onto develop, then fast-forward develop.
  repo.git('switch', '-q', 'feature/export');
  step('carol');
  repo.git('rebase', '-q', 'develop');
  repo.git('switch', '-q', 'develop');
  repo.git('merge', '-q', '--ff-only', 'feature/export');

  step('alice');
  repo.git('revert', '--no-edit', tuneMetrics);

  repo.git('switch', '-q', '-c', 'release/1.0');
  step('alice');
  await repo.write('VERSION', '1.0.0\n');
  repo.commit('Bump version to 1.0.0');
  repo.git('switch', '-q', 'main');
  step('alice');
  repo.git('merge', '-q', '--no-ff', '-m', 'Release 1.0.0', 'release/1.0');
  repo.git('tag', '-a', 'v1.0.0', '-m', 'Version 1.0.0');
  repo.git('switch', '-q', 'develop');
  step('alice');
  repo.git('merge', '-q', '--no-ff', '-m', 'Merge release/1.0 back into develop', 'release/1.0');
  repo.git('branch', '-q', '-d', 'release/1.0');

  repo.git('switch', '-q', '-c', 'hotfix/empty-config', 'main');
  step('bob');
  await repo.edit(
    'config.py',
    '    return json.loads(Path(path).read_text())',
    '    text = Path(path).read_text()\n    return json.loads(text) if text.strip() else {}',
  );
  const hotfix = repo.commit('Fix crash on empty config file');
  repo.git('switch', '-q', 'main');
  step('bob');
  repo.git(
    'merge',
    '-q',
    '--no-ff',
    '-m',
    "Merge branch 'hotfix/empty-config'",
    'hotfix/empty-config',
  );
  repo.git('tag', '-a', 'v1.0.1', '-m', 'Version 1.0.1');
  repo.git('branch', '-q', '-d', 'hotfix/empty-config');
  repo.git('switch', '-q', 'develop');
  step('carol');
  repo.git('cherry-pick', '-x', hotfix);

  repo.git('switch', '-q', '-c', 'feature/payments');
  step('carol');
  await repo.write(
    'payments.py',
    'class PaymentProvider:\n    def charge(self, amount, currency):\n        raise NotImplementedError\n',
  );
  repo.commit('Add payment provider interface');
  step('bob');
  await repo.write(
    'payments.py',
    `${await repo.read('payments.py')}

class CardProvider(PaymentProvider):
    def charge(self, amount, currency):
        return {"status": "ok", "amount": amount, "currency": currency}
`,
  );
  repo.commit('Add card provider stub');
  step('bob');
  const configBase = await repo.read('config.py');
  const paymentSettings =
    '\n\ndef payment_settings(config):\n    return config.get("payment", {})\n';
  await repo.write('config.py', configBase + paymentSettings);
  repo.commit('Read payment settings from config');

  // develop adds a function at the same place, so merging develop into the feature branch conflicts.
  repo.git('switch', '-q', 'develop');
  step('alice');
  const databaseUrl =
    '\n\ndef database_url(config):\n    return config.get("database_url", "sqlite:///app.db")\n';
  await repo.write('config.py', configBase + databaseUrl);
  repo.commit('Add database_url setting');
  repo.git('switch', '-q', 'feature/payments');
  step('bob');
  repo.gitExpectingFailure('merge', 'develop');
  await repo.write('config.py', configBase + databaseUrl + paymentSettings);
  repo.git('add', 'config.py');
  repo.git('commit', '-q', '--no-edit');

  // An old branch that was never merged.
  repo.git('switch', '-q', '-c', 'feature/plugins', addLogging);
  step('bob');
  await repo.write(
    'plugins.py',
    'PLUGINS = []\n\n\ndef register(plugin):\n    PLUGINS.append(plugin)\n    return plugin\n',
  );
  repo.commit('Try a plugin system');

  repo.git('switch', '-q', 'develop');
}

// ---------------------------------------------------------------------------------------------
// merge-conflict

async function makeMergeConflict() {
  const repo = await Repo.init('merge-conflict');

  repo.as('alice', '2026-09-01T10:00:00');
  await repo.write('README.md', '# pricing\n\nPrice calculations.\n');
  await repo.write(
    'pricing.py',
    `TAX_RATE = 0.2


def price_with_tax(price):
    return round(price * (1 + TAX_RATE), 2)


def bulk_discount(quantity):
    if quantity >= 100:
        return 0.1
    if quantity >= 10:
        return 0.05
    return 0.0


def final_price(price, quantity):
    discount = bulk_discount(quantity)
    return price_with_tax(price * quantity * (1 - discount))
`,
  );
  await repo.write(
    'shipping.py',
    'def shipping_cost(weight_kg):\n    if weight_kg <= 1:\n        return 4.99\n    return 4.99 + (weight_kg - 1) * 1.5\n',
  );
  await repo.write(
    'plugins.py',
    `REGISTRY = {}


def register(name):
    def decorator(func):
        REGISTRY[name] = func
        return func
    return decorator
`,
  );
  repo.commit('Initial commit');

  repo.git('switch', '-q', '-c', 'feature/discounts');
  repo.as('carol', '2026-09-03T10:00:00');
  await repo.edit('pricing.py', 'TAX_RATE = 0.2\n', 'TAX_RATE = 0.2\nCURRENCY = "EUR"\n');
  await repo.edit(
    'pricing.py',
    'def bulk_discount(quantity):',
    'def bulk_discount(quantity, loyal=False):',
  );
  await repo.edit('pricing.py', '        return 0.1\n', '        return 0.15 if loyal else 0.1\n');
  await repo.edit(
    'pricing.py',
    'def final_price(price, quantity):',
    'def final_price(price, quantity, loyal=False):',
  );
  await repo.edit('pricing.py', 'bulk_discount(quantity)\n', 'bulk_discount(quantity, loyal)\n');
  await repo.edit(
    'README.md',
    'Price calculations.',
    'Price calculations, including loyalty discounts.',
  );
  repo.commit('Add loyalty discount and currency');
  repo.as('carol', '2026-09-04T10:00:00');
  await repo.remove('shipping.py');
  repo.commit('Remove shipping.py (moved to the shipping service)');
  repo.as('carol', '2026-09-05T10:00:00');
  await repo.write(
    'plugins.py',
    `${await repo.read('plugins.py')}

@register("json")
def export_json(rows):
    import json
    return json.dumps(rows)
`,
  );
  repo.commit('Add JSON export plugin');

  repo.git('switch', '-q', 'main');
  repo.as('bob', '2026-09-03T15:00:00');
  await repo.edit('pricing.py', 'TAX_RATE = 0.2\n', 'TAX_RATE = 0.21\n');
  await repo.edit(
    'pricing.py',
    '    if quantity >= 100:\n        return 0.1\n',
    '    if quantity >= 50:\n        return 0.08\n',
  );
  repo.commit('Raise tax rate and lower bulk threshold');
  repo.as('bob', '2026-09-04T15:00:00');
  await repo.edit('shipping.py', 'return 4.99\n', 'return 5.49\n');
  await repo.edit('shipping.py', 'return 4.99 +', 'return 5.49 +');
  repo.commit('Raise base shipping cost');
  repo.as('bob', '2026-09-05T15:00:00');
  await repo.write(
    'plugins.py',
    `${await repo.read('plugins.py')}

@register("csv")
def export_csv(rows):
    return "\\n".join(",".join(map(str, row)) for row in rows)
`,
  );
  repo.commit('Add CSV export plugin');

  repo.as('alice', '2026-09-08T10:00:00');
  repo.gitExpectingFailure('merge', 'feature/discounts');
}

// ---------------------------------------------------------------------------------------------
// rebase-conflict

async function makeRebaseConflict() {
  const repo = await Repo.init('rebase-conflict');

  repo.as('alice', '2026-10-10T10:00:00');
  await repo.write(
    'todo.py',
    `def add(todos, title):
    todos.append({"title": title, "done": False})
    return todos


def complete(todos, index):
    todos[index]["done"] = True
    return todos


def pending(todos):
    return [todo for todo in todos if not todo["done"]]
`,
  );
  repo.commit('Initial commit');

  repo.git('switch', '-q', '-c', 'feature/priority');
  repo.as('carol', '2026-10-11T10:00:00');
  await repo.edit('todo.py', 'def add(todos, title):', 'def add(todos, title, priority=0):');
  await repo.edit('todo.py', '"done": False})', '"done": False, "priority": priority})');
  repo.commit('Add priority field');
  repo.as('carol', '2026-10-13T10:00:00');
  await repo.edit(
    'todo.py',
    '    return [todo for todo in todos if not todo["done"]]',
    `    open_todos = [todo for todo in todos if not todo["done"]]
    return sorted(open_todos, key=lambda todo: todo["priority"], reverse=True)`,
  );
  repo.commit('Sort pending todos by priority');
  repo.as('carol', '2026-10-14T10:00:00');
  await repo.write('README.md', '# todo\n\nA to-do list with priorities.\n');
  repo.commit('Add README');

  repo.git('switch', '-q', 'main');
  repo.as('bob', '2026-10-12T10:00:00');
  await repo.write('todo.py', `import time\n\n\n${await repo.read('todo.py')}`);
  await repo.edit('todo.py', '"done": False})', '"done": False, "created": time.time()})');
  repo.commit('Store creation time');

  repo.git('switch', '-q', 'feature/priority');
  repo.as('carol', '2026-10-15T10:00:00');
  repo.gitExpectingFailure('rebase', 'main');
}

// ---------------------------------------------------------------------------------------------
// edge-cases

// Two different 1×1 PNG images.
const PNG_A =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const PNG_B =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

async function makeEdgeCases() {
  const repo = await Repo.init('edge-cases');

  repo.as('alice', '2026-11-02T10:00:00');
  await repo.write('.gitattributes', '*.png binary\n');
  await repo.write(
    'src/name with spaces.py',
    'def hello():\n    return "spaces in the file name"\n',
  );
  await repo.write('src/ünïcödé.py', 'def hello():\n    return "non-ASCII file name"\n');
  await repo.write('docs/日本語.md', '# 日本語\n\nA file name in Japanese.\n');
  await repo.write('no_newline.py', 'x = 1\ny = 2');
  await repo.write('gains_newline.py', 'value = 42');
  const numbers = Array.from({ length: 1000 }, (_, i) => i).join(', ');
  await repo.write('long_line.py', `NUMBERS = [${numbers}]\n`);
  await repo.write('empty.py', '');
  await repo.write('run.sh', '#!/bin/sh\necho hello\n');
  await chmod(join(repo.dir, 'run.sh'), 0o644);
  await repo.write('logo.png', Buffer.from(PNG_A, 'base64'));
  await symlink('src/name with spaces.py', join(repo.dir, 'latest.py'));
  repo.commit('Add files with unusual names and contents');

  repo.as('bob', '2026-11-03T10:00:00');
  await repo.edit(
    'src/name with spaces.py',
    'spaces in the file name',
    'still spaces in the file name',
  );
  await repo.write('no_newline.py', 'x = 1\ny = 3');
  await repo.write('gains_newline.py', 'value = 42\n');
  await repo.write('logo.png', Buffer.from(PNG_B, 'base64'));
  await chmod(join(repo.dir, 'run.sh'), 0o755);
  repo.commit('Edit files, replace the image, make run.sh executable');

  // The history repo's origin as a submodule. Its URL is relative to this repo's folder, so the
  // repos still work when moved; Git writes absolute ones to the local configs, which are made
  // relative too.
  repo.as('carol', '2026-11-04T10:00:00');
  repo.git(
    '-c',
    'protocol.file.allow=always',
    'submodule',
    'add',
    '-q',
    '../history-origin.git',
    'vendor/textkit',
  );
  repo.git('config', 'submodule.vendor/textkit.url', '../history-origin.git');
  execFileSync('git', ['config', 'remote.origin.url', '../../../history-origin.git'], {
    cwd: join(repo.dir, 'vendor/textkit'),
    env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
  });
  repo.commit('Add textkit as a submodule');

  repo.git('checkout', '-q', '--detach');
}

// ---------------------------------------------------------------------------------------------
// file-chart

/** A random number generator that gives the same numbers on every run. */
function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

async function makeFileChart() {
  const repo = await Repo.init('file-chart');
  const random = seededRandom(7);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const between = (min, max) => min + Math.floor(random() * (max - min + 1));

  const verbs = ['total', 'average', 'group', 'filter', 'count', 'rank', 'sort', 'match'];
  const nouns = ['sales', 'refunds', 'invoices', 'taxes', 'payouts', 'accounts', 'fees', 'orders'];
  const fields = ['amount', 'quantity', 'discount', 'tax', 'shipping', 'balance'];
  const bodyLine = () =>
    `        value = row.${pick(fields)} ${pick(['*', '+', '-'])} ${between(1, 99)}`;
  /** The file's functions, in order: a name and its body lines. */
  const functions = [];
  const unusedName = () => {
    for (;;) {
      const name = `${pick(verbs)}_${pick(nouns)}`;
      if (!functions.some((fn) => fn.name === name)) return name;
    }
  };
  const addFunction = (size) => {
    const fn = { name: unusedName(), body: Array.from({ length: size }, bodyLine) };
    functions.splice(between(0, functions.length), 0, fn);
    return fn.name;
  };
  const text = () =>
    `"""Reports over ledger rows."""\n\n${functions
      .map(
        (fn) =>
          `def ${fn.name}(rows):\n    result = []\n    for row in rows:\n${fn.body.join('\n')}\n        result.append(value)\n    return result\n`,
      )
      .join('\n\n')}`;

  let file = 'src/ledger/summary.py';
  let time = Date.parse('2024-01-08T10:00:00Z');
  const people = ['alice', 'alice', 'alice', 'bob', 'bob', 'carol', 'carol', 'dan'];
  const commitAs = async (person, message) => {
    repo.as(person, new Date(time).toISOString().slice(0, 19));
    await repo.write(file, text());
    repo.commit(message);
  };

  await repo.write('README.md', '# ledger\n\nReports over ledger rows.\n');
  await repo.write('src/ledger/__init__.py', 'from . import summary\n');
  for (let i = 0; i < 3; i++) addFunction(between(2, 5));
  await commitAs('alice', 'Start the ledger reports');

  for (let step = 1; step <= 48; step++) {
    // A busy week in August 2024: six commits in five days, by Bob and Carol.
    const busy = step >= 18 && step <= 23;
    time += busy ? between(10, 20) * 3_600_000 : between(4, 26) * 86_400_000;
    const person = busy ? pick(['bob', 'carol']) : pick(people);
    let message;
    if (step === 12) {
      repo.git('mv', 'src/ledger/summary.py', 'src/ledger/report.py');
      await repo.write('src/ledger/__init__.py', 'from . import report\n');
      file = 'src/ledger/report.py';
      message = 'Rename summary.py to report.py';
    } else if (step === 30) {
      const names = [addFunction(8), addFunction(10), addFunction(12)];
      message = `Add ${names.join(', ')}`;
    } else if (step === 41) {
      const removed = functions.splice(0, 2).map((fn) => fn.name);
      message = `Remove ${removed.join(' and ')}`;
    } else if (random() < 0.3 || functions.length < 3) {
      message = `Add ${addFunction(between(2, 6))}`;
    } else {
      const fn = pick(functions);
      const at = between(0, fn.body.length - 1);
      fn.body.splice(at, between(1, 2), ...Array.from({ length: between(1, 3) }, bodyLine));
      message = pick([`Fix rounding in ${fn.name}`, `Simplify ${fn.name}`, `Speed up ${fn.name}`]);
    }
    await commitAs(person, message);
  }
}

// ---------------------------------------------------------------------------------------------

async function makeEmpty() {
  const repo = await Repo.init('empty');
  await repo.write('hello.py', 'print("hello")\n');
}

async function prepareOutDir() {
  if (existsSync(outDir)) {
    if (!existsSync(join(outDir, MARKER))) {
      throw new Error(
        `${outDir} exists and wasn't made by this script. Delete it or pick another folder.`,
      );
    }
    await rm(outDir, { recursive: true, force: true });
  }
  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, MARKER),
    'Made by scripts/make-test-repos.mjs. Deleted and rebuilt on every run.\n',
  );
}

function summary(name) {
  const repo = new Repo(join(outDir, name));
  const branch = repo.git('rev-parse', '--abbrev-ref', 'HEAD');
  const changes = repo.git('status', '--porcelain').split('\n').filter(Boolean).length;
  return `${name.padEnd(16)} on ${branch}, ${changes} changed file(s)`;
}

await prepareOutDir();
await makeStructureDiff();
await makeHistory();
await makeGraph();
await makeFileChart();
await makeMergeConflict();
await makeRebaseConflict();
await makeEdgeCases();
await makeEmpty();

console.log(`Test repos in ${outDir}:`);
for (const name of [
  'structure-diff',
  'history',
  'graph',
  'file-chart',
  'merge-conflict',
  'rebase-conflict',
  'edge-cases',
]) {
  console.log(`  ${summary(name)}`);
}
console.log('  empty            no commits');
