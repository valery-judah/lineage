// Shows the diff viewer in a normal browser, without VS Code, for working on the viewer.
//
//   pnpm run build && pnpm run preview        then open http://localhost:5180
//
// The start page lists the diff fixture cases (test/fixtures/diff), plus the large file from the
// structure-diff test repo when it exists. Each one opens the viewer with the engine's real output,
// as a made-up commit compared with its parent ("&staging=unstaged" or "&staging=staged" adds the
// staging buttons and compares what those diffs compare).
// The changes page shows all uncommitted changes of that test repo on one page, as the commit page
// does; with "&commit" it also shows a made-up commit header with issue links, and with "&lists"
// the commit lists of comparing two branches of the history test repo, with "&merge" a made-up
// merge commit, and with "&staged" made-up staged counts. A diff with "&lines=12-20" (and
// "&oldLines=10-17") marks those lines as a line history's, with made-up Older / Newer. The
// conflicts page and the merge tool
// show the conflicts of the merge-conflict and rebase-conflict test repos ("&apply=false" opens
// the merge tool without applying the non-conflicting changes). The commit graph shows the graph
// and history test repos, and the File History Chart a file of the file-chart and history test
// repos. The sidebar's Changes view shows made-up files. The shared parts page shows the pills,
// states, hashes, file rows, links, counts, notices, and buttons of src/webview/shared in each of
// their states. The page stands in for the VS Code webview API and sets the CSS variables VS Code
// would set. Colors come from VS Code's built-in themes when VS Code is installed in the usual
// place (pick one on the start page), read with the extension's own theme loader.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const fixturesDir = join(root, 'test/fixtures/diff');
const webviewDir = join(root, 'dist/webview');
const testRepo = join(root, 'test/repos/structure-diff');
const largeFile = 'python/large/handlers.py';
const port = Number(process.env.PORT ?? 5180);

const vscodeThemes =
  process.env.VSCODE_THEMES ??
  '/Applications/Visual Studio Code.app/Contents/Resources/app/extensions/theme-defaults';

const { createEngine } = await import(pathToFileURL(join(root, 'out/engine.mjs')).href);
const { loadThemeFile } = await import(pathToFileURL(join(root, 'out/theme-file.mjs')).href);
const { iconCharacter, iconFor, parseIconTheme } = await import(
  pathToFileURL(join(root, 'out/icon-theme.mjs')).href
);
const { mergeViewChunks, chunkCounts, withUnixEndings } = await import(
  pathToFileURL(join(root, 'out/merge-data.mjs')).href
);
const { looseConflicts, readConflictedFiles, readConflictVersions, readOperation } = await import(
  pathToFileURL(join(root, 'out/conflict-state.mjs')).href
);
const engine = await createEngine({ grammarDir: join(root, 'grammars') });

const languageIds = {
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.scala': 'scala',
};
const conflictRepos = ['merge-conflict', 'rebase-conflict'];
const graphRepos = ['graph', 'history'];
const graphGit = await import(pathToFileURL(join(root, 'out/graph/graph/graph-git.mjs')).href);
const { commitDetails, refsContaining } = await import(
  pathToFileURL(join(root, 'out/graph/git/commits.mjs')).href
);
const { readChartCommits } = await import(
  pathToFileURL(join(root, 'out/graph/views/history-chart-data.mjs')).href
);
/** Files for the File History Chart: [test repo, file]. */
const chartFiles = [
  ['file-chart', 'src/ledger/report.py'],
  ['history', 'src/textkit/strings.py'],
];

// --- Cases ---------------------------------------------------------------------------------

function caseNames() {
  return ['javascript', 'python', 'scala', 'typescript'].flatMap((language) =>
    readdirSync(join(fixturesDir, language), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${language}/${entry.name}`),
  );
}

/** File name → text for one side of a case; ".crlf." files get CRLF line endings. */
function readSide(caseName, side) {
  const dir = join(fixturesDir, caseName, side);
  const files = new Map();
  if (!existsSync(dir)) return files;
  for (const file of readdirSync(dir).sort()) {
    const text = readFileSync(join(dir, file), 'utf8');
    if (file.includes('.crlf.'))
      files.set(file.replace('.crlf.', '.'), text.replace(/\r?\n/g, '\r\n'));
    else files.set(file, text);
  }
  return files;
}

/**
 * The file pairs of a case: [label, before, after, file name, the before side's file name]. A side
 * without the file is undefined. A renamed file is one pair.
 */
function filePairs(caseName) {
  if (caseName === 'repo/large') {
    const before = execFileSync('git', ['-C', testRepo, 'show', `HEAD:${largeFile}`], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return [[largeFile, before, readFileSync(join(testRepo, largeFile), 'utf8'), largeFile]];
  }
  const before = readSide(caseName, 'before');
  const after = readSide(caseName, 'after');
  if (caseName.endsWith('/rename-file')) {
    const [[beforeName, beforeText]] = before;
    const [[afterName, afterText]] = after;
    return [[`${beforeName} → ${afterName}`, beforeText, afterText, afterName, beforeName]];
  }
  return [...new Set([...before.keys(), ...after.keys()])]
    .sort()
    .map((name) => [name, before.get(name), after.get(name), name]);
}

// --- Themes --------------------------------------------------------------------------------

/** VS Code's built-in themes: id → { path, type }. Empty when VS Code isn't found. */
function builtInThemes() {
  const manifest = join(vscodeThemes, 'package.json');
  if (!existsSync(manifest)) return new Map();
  const themes = JSON.parse(readFileSync(manifest, 'utf8')).contributes?.themes ?? [];
  return new Map(
    themes.map((theme) => [
      theme.id ?? theme.label,
      {
        path: join(vscodeThemes, theme.path),
        type: theme.uiTheme === 'vs' || theme.uiTheme === 'hc-light' ? 'light' : 'dark',
      },
    ]),
  );
}

async function loadTheme(id) {
  const entry = builtInThemes().get(id);
  if (!entry) return null;
  const file = await loadThemeFile(entry.path, {
    read: (location) => readFile(location, 'utf8'),
    resolve: (from, relative) => join(dirname(from), relative),
  });
  for (const warning of file.warnings) console.warn(warning);
  return { name: id, type: entry.type, colors: file.colors, tokenColors: file.tokenColors };
}

/** CSS variables for the theme's colors, named the way VS Code names them for webviews. */
function themeVariables(theme) {
  if (!theme) return '';
  return Object.entries(theme.colors)
    .map(([key, value]) => `--vscode-${key.replaceAll('.', '-')}: ${value};`)
    .join('\n  ');
}

// --- Pages ---------------------------------------------------------------------------------

function indexPage(themeId) {
  const themes = [...builtInThemes().keys()];
  const themeLinks = themes.length
    ? themes
        .map((id) =>
          id === themeId
            ? `<b>${escapeHtml(id)}</b>`
            : `<a href="/?theme=${encodeURIComponent(id)}">${escapeHtml(id)}</a>`,
        )
        .join(' · ')
    : 'VS Code not found; using the viewer’s built-in colors.';
  const cases = [...caseNames(), ...(existsSync(join(testRepo, largeFile)) ? ['repo/large'] : [])];
  const items = cases
    .flatMap((caseName) =>
      caseName === 'repo/large'
        ? [[caseName, 0, `${largeFile} from the structure-diff test repo`]]
        : filePairs(caseName).map(([label], index) => [caseName, index, label]),
    )
    .map(([caseName, index, label]) => {
      const href = `/view?case=${encodeURIComponent(caseName)}&file=${index}&theme=${encodeURIComponent(themeId)}`;
      return `<li><a href="${href}">${caseName}</a> <span>${escapeHtml(label)}</span></li>`;
    })
    .join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Diff viewer preview</title>
<style>body{font:14px -apple-system,sans-serif;background:#1e1e1e;color:#ccc;padding:16px}a{color:#4daafc}span{color:#888}</style>
</head><body><h1>Diff viewer preview</h1><p>Theme: ${themeLinks}</p>
<p><a href="/changes?theme=${encodeURIComponent(themeId)}">Changes page</a> <span>all uncommitted changes of the structure-diff test repo</span></p>
<p><a href="/changes?staged&theme=${encodeURIComponent(themeId)}">Changes page with staged counts</a> <span>the same changes, with made-up staged counts on the first files</span></p>
<p><a href="/changes?merge&theme=${encodeURIComponent(themeId)}">Merge commit page</a> <span>the same changes under a made-up merge, with the parent buttons and the “resolved” and “vs” marks</span></p>
<p><a href="/changes?lists&theme=${encodeURIComponent(themeId)}">Comparison page</a> <span>the same changes with the commit lists of old/experiment and main from the history test repo</span></p>
<p><a href="/changes?commit&theme=${encodeURIComponent(themeId)}">Commit page</a> <span>the same changes under a made-up commit whose message has issue links</span></p>
${graphRepos
  .filter((repo) => existsSync(join(root, 'test/repos', repo)))
  .map(
    (repo) =>
      `<p><a href="/graph?repo=${repo}&theme=${encodeURIComponent(themeId)}">Commit graph (${repo})</a> <span>every branch of the ${repo} test repo, with filters and commit details</span></p>`,
  )
  .join('\n')}
${chartFiles
  .filter(([repo]) => existsSync(join(root, 'test/repos', repo)))
  .map(
    ([repo, file]) =>
      `<p><a href="/history-chart?repo=${repo}&theme=${encodeURIComponent(themeId)}">File History Chart (${repo})</a> <span>${file} by author over time</span></p>`,
  )
  .join('\n')}
${conflictRepos
  .filter((repo) => existsSync(join(root, 'test/repos', repo)))
  .map(
    (repo) =>
      `<p><a href="/conflicts?repo=${repo}&theme=${encodeURIComponent(themeId)}">Conflicts page (${repo})</a> <span>the conflicted files of the ${repo} test repo; Merge… opens the merge tool</span></p>`,
  )
  .join('\n')}
<p>Changes view: ${Object.keys(changesListStates)
    .map(
      (state) =>
        `<a href="/changes-list?state=${state}&theme=${encodeURIComponent(themeId)}">${state}</a>`,
    )
    .join(
      ' · ',
    )} <span>the sidebar’s message box, commit button, and files, with made-up changes</span></p>
<p><a href="/parts?theme=${encodeURIComponent(themeId)}">Shared parts</a> <span>pills, states, hashes, file rows, links, counts, notices, and buttons in each of their states</span></p>
<ul>${items}</ul></body></html>`;
}

/** HEAD of a test repo, with the branch it's on, as the extension sends it. */
function headOf(repo) {
  try {
    const branch = execFileSync('git', ['-C', repo, 'symbolic-ref', '--quiet', '--short', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    return branch ? { kind: 'head', branch } : { kind: 'head' };
  } catch {
    return { kind: 'head' };
  }
}

/**
 * The versions a case compares: a made-up commit and its parent, or with `staging`, what the
 * staging diffs compare. The large file is the test repo's HEAD and working tree.
 */
function diffVersions(caseName, staging) {
  if (staging === 'unstaged') return [{ kind: 'staged' }, { kind: 'workingTree' }];
  if (staging === 'staged') return [headOf(testRepo), { kind: 'staged' }];
  if (caseName === 'repo/large') return [headOf(testRepo), { kind: 'workingTree' }];
  const commit = sampleCommit();
  return [
    { kind: 'commit', sha: sampleParent.sha, subject: sampleParent.summary },
    {
      kind: 'commit',
      sha: commit.sha,
      subject: commit.message.split('\n')[0],
      author: commit.author,
      ago: commit.ago,
    },
  ];
}

/** The viewer's data for one file of a case, compared with the given engine options. */
async function viewData(caseName, fileIndex, options, staging) {
  const pair = filePairs(caseName)[fileIndex];
  if (!pair) return undefined;
  const [, before, after, fileName, beforeName] = pair;
  const languageId = languageIds[extname(fileName)] ?? 'plaintext';
  const result = await engine.diff(languageId, before ?? '', after ?? '', options);
  const [beforeVersion, afterVersion] = diffVersions(caseName, staging);
  return {
    path: `${caseName}/${fileName}`,
    languageId,
    before: {
      version: beforeVersion,
      ...(beforeName && { path: `${caseName}/${beforeName}` }),
      ...(before === undefined && { missing: true }),
      text: before ?? '',
    },
    after: {
      version: afterVersion,
      ...(after === undefined && { missing: true }),
      text: after ?? '',
    },
    result,
    // The extension's rule (editorTargets): a side opens unless it's staged or has no file.
    // Opening goes to the console, with the lines the viewer sends.
    editorTargets: {
      workingTree: true,
      before: before !== undefined && beforeVersion.kind !== 'staged',
      after: after !== undefined && afterVersion.kind !== 'staged',
    },
    // The working tree's file can be edited; the page diffs the edited text again (see /rediff).
    ...(afterVersion.kind === 'workingTree' &&
      after !== undefined && { editable: { seq: 0, tabSize: 4, insertSpaces: true } }),
  };
}

const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * A page that runs the webview. `script` stands in for the extension: it defines `onReady()`
 * and `onEngineOptionsChange()`, which send messages with `send(message)`. Settings stay in
 * localStorage, standing in for VS Code's lineage.diff.* settings.
 */
function webviewPage(title, view, theme, script) {
  const bodyClass = theme?.type === 'light' ? 'vscode-light' : 'vscode-dark';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="/webview.css">
<style>
:root {
  --vscode-font-family: -apple-system, BlinkMacSystemFont, sans-serif;
  --vscode-font-size: 13px;
  --vscode-editor-font-family: Menlo, Monaco, "Courier New", monospace;
  --vscode-editor-font-size: 12px;
  --vscode-editor-background: #1e1e1e;
  --vscode-editor-foreground: #d4d4d4;
  --vscode-foreground: #cccccc;
  --vscode-descriptionForeground: rgba(204, 204, 204, 0.7);
  --vscode-editorLineNumber-foreground: #858585;
  --vscode-editor-selectionBackground: #264f78;
  --vscode-panel-border: rgba(128, 128, 128, 0.35);
  --vscode-badge-background: #616161;
  --vscode-badge-foreground: #ffffff;
  --vscode-button-background: #0078d4;
  --vscode-button-foreground: #ffffff;
  --vscode-button-secondaryBackground: #3a3d41;
  --vscode-button-secondaryForeground: #cccccc;
  --vscode-button-secondaryHoverBackground: #45494e;
  --vscode-diffEditor-insertedTextBackground: rgba(156, 204, 44, 0.2);
  --vscode-diffEditor-removedTextBackground: rgba(255, 0, 0, 0.2);
  --vscode-diffEditor-insertedLineBackground: rgba(155, 185, 85, 0.2);
  --vscode-diffEditor-removedLineBackground: rgba(255, 0, 0, 0.2);
  --vscode-diffEditor-diagonalFill: rgba(204, 204, 204, 0.2);
  --vscode-charts-purple: #b180d7;
  --vscode-list-activeSelectionBackground: #04395e;
  --vscode-list-inactiveSelectionBackground: rgba(128, 128, 128, 0.25);
  --vscode-list-hoverBackground: rgba(128, 128, 128, 0.15);
  ${themeVariables(theme)}
}
</style></head>
<body class="${bodyClass}" data-view="${view}"><div id="root"></div>
<script>
const theme = ${json(theme)};
const defaults = {
  layout: 'sideBySide',
  collapseUnchanged: true,
  contextLines: 3,
  showFormatting: false,
  ignoreWhitespace: 'none',
  ignoreBlankLines: false,
  ignoreCase: false,
  ignoreLineEndings: true,
  continueToNextFile: true,
  alignChanges: false,
  wordWrap: 'inherit',
  // VS Code's defaults.
  editorWordWrap: { on: false, languages: { markdown: true } },
  showOutline: true,
};
let settings = { ...defaults, ...JSON.parse(localStorage.getItem('lineage.diff') ?? '{}') };
// Before it was a choice, ignoreWhitespace was true or false.
if (typeof settings.ignoreWhitespace === 'boolean') {
  settings.ignoreWhitespace = settings.ignoreWhitespace ? 'all' : 'none';
}
// Before it was a choice, wordWrap was true or false.
if (typeof settings.wordWrap === 'boolean') settings.wordWrap = settings.wordWrap ? 'on' : 'off';
// The sizes set by dragging the lines between columns.
let paneSizes = JSON.parse(localStorage.getItem('lineage.paneSizes') ?? '{}');
// The diffs shown, by file index (the diff viewer's under "viewer"), for the code answers below.
const shownDiffs = new Map();
const send = (message) => {
  if (message.type === 'showDiff') shownDiffs.set('viewer', message.data);
  if (message.type === 'fileDiff' && message.diff.status === 'ready') {
    shownDiffs.set(message.index, message.diff.data);
  }
  window.postMessage(message, '*');
};
/** Each word of a line, with where it starts and ends. */
const wordsOf = (text) =>
  [...text.matchAll(/[\\w$]+/g)].map((match) => ({
    word: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
const span = (line, word) => ({
  start: { line, character: word.start },
  end: { line, character: word.end },
});
/** The word at a place of a shown diff, with its range and the side's lines. */
function wordAt(place) {
  const data = shownDiffs.get(place.file ?? 'viewer');
  const lines = (data?.[place.side]?.text ?? '').split(/\\r\\n|\\r|\\n/);
  const word = wordsOf(lines[place.line] ?? '').find(
    (each) => each.start <= place.character && place.character <= each.end,
  );
  return word && { word: word.word, span: span(place.line, word), lines };
}
/** Every place of a word in a side's lines. */
const placesOf = (word, lines) =>
  lines.flatMap((text, line) =>
    wordsOf(text)
      .filter((each) => each.word === word)
      .map((each) => span(line, each)),
  );
const FENCE = '\\x60\\x60\\x60';
/**
 * Stands in for VS Code's language features: a hover for any word, its other places as
 * highlights, and Go to Definition to its first place in the same side. Other commands find nothing.
 */
function answerCode(message) {
  const found = wordAt(message.place);
  let answer = {};
  if (message.type === 'codeQuery' && found) {
    if (message.query === 'hover') {
      const code = FENCE + 'typescript\\n(preview) const ' + found.word + ': Map<string, number[]>\\n' + FENCE;
      const docs =
        'A preview hover for *' + found.word + '*, with \\x60code\\x60, **bold**, a ' +
        '[link](https://example.com), and $(symbol-variable) an icon.\\n\\n' +
        '*@param* \\x60text\\x60 — what to split';
      answer = {
        hover: {
          parts: [{ value: code }, { value: docs, supportThemeIcons: true }],
          range: found.span,
        },
      };
    } else if (message.query === 'highlights') {
      answer = {
        highlights: placesOf(found.word, found.lines).map((place, index) => ({
          ...place,
          kind: index === 0 ? 'write' : 'read',
        })),
      };
    } else if (message.query === 'link') {
      answer = { link: found.span };
    }
  } else if (message.type === 'codeCommand') {
    if (!found) answer = { note: 'No definition found.' };
    else if (message.command === 'definition') {
      const first = placesOf(found.word, found.lines)[0];
      answer = first ? { show: { side: message.place.side, range: first } } : {};
    } else answer = { note: 'No ' + message.command + ' found for “' + found.word + '” in the preview.' };
  }
  setTimeout(() => send({ type: 'codeAnswer', id: message.id, answer }), 30);
}
// VS Code's keybindings of the code commands: F12, Ctrl+F12 (Cmd+F12), and Shift+F12.
window.addEventListener('keydown', (event) => {
  if (event.key !== 'F12') return;
  event.preventDefault();
  const command = event.shiftKey
    ? 'references'
    : event.metaKey || event.ctrlKey
      ? 'implementation'
      : 'definition';
  send({ type: 'requestCodeCommand', command });
});
const engineQuery = () =>
  \`&ignoreWhitespace=\${settings.ignoreWhitespace}&ignoreCase=\${settings.ignoreCase}\` +
  \`&ignoreBlankLines=\${settings.ignoreBlankLines}\`;
${script}
window.acquireVsCodeApi = () => ({
  postMessage(message) {
    if (message.type === 'ready') {
      setTimeout(() => {
        send({ type: 'theme', theme });
        send({ type: 'settings', settings });
        send({ type: 'paneSizes', sizes: paneSizes });
        void onReady();
      });
    } else if (message.type === 'changeSettings') {
      const before = settings;
      settings = { ...settings, ...message.settings };
      localStorage.setItem('lineage.diff', JSON.stringify(settings));
      send({ type: 'settings', settings });
      const engineKeys = ['ignoreWhitespace', 'ignoreCase', 'ignoreBlankLines'];
      if (engineKeys.some((key) => before[key] !== settings[key])) {
        void onEngineOptionsChange();
      }
    } else if (message.type === 'savePaneSizes') {
      paneSizes = message.sizes;
      localStorage.setItem('lineage.paneSizes', JSON.stringify(paneSizes));
      send({ type: 'paneSizes', sizes: paneSizes });
    } else if (message.type === 'codeQuery' || message.type === 'codeCommand') {
      answerCode(message);
    } else if (typeof onOtherMessage === 'function' && onOtherMessage(message)) {
      // Handled by the page's script.
    } else {
      console.log('Message to the extension', message);
    }
  },
  getState() {},
  setState() {},
});
</script>
<script type="module" src="/webview.js"></script>
</body></html>`;
}

/**
 * `staging` ("unstaged" or "staged") shows the staging buttons; their messages go to the console.
 * `list` shows the case as one file of a list of every case (each case's first file), so ↑ File,
 * ↓ File, and F7 past the last change move between cases.
 */
/** "12-20" (from 1, inclusive) → lines [11, 20), as `followedLines` has them. */
function lineRange(value) {
  const match = /^(\d+)-(\d+)$/.exec(value ?? '');
  return match ? { start: Number(match[1]) - 1, end: Number(match[2]) } : undefined;
}

/** What a line history adds to a diff, for `&lines` and `&oldLines`; empty without them. */
function lineHistoryData(lines, oldLines) {
  const after = lineRange(lines);
  const before = lineRange(oldLines);
  if (!after && !before) return {};
  return {
    followedLines: { ...(before && { before }), ...(after && { after }) },
    history: {
      of: 'lines',
      index: 2,
      count: 5,
      sha: 'a'.repeat(40),
      author: 'Alice Ng',
      summary: 'Change the followed lines',
      hasOlder: true,
      hasNewer: true,
    },
  };
}

async function viewPage(caseName, fileIndex, themeId, staging, list, followed = {}) {
  if (!filePairs(caseName)[fileIndex]) return undefined;
  if (list) {
    const cases = caseNames();
    return webviewPage(
      caseName,
      'diff',
      await loadTheme(themeId),
      `const cases = ${json(cases)};
let listIndex = Math.max(0, cases.indexOf(${json(caseName)}));
let start;
const position = () => ({
  title: 'Fixture cases',
  index: listIndex + 1,
  count: cases.length,
  ...(listIndex > 0 && { previousPath: cases[listIndex - 1] }),
  ...(listIndex < cases.length - 1 && { nextPath: cases[listIndex + 1] }),
});
const sendDiff = async () => {
  const url = '/data?case=' + encodeURIComponent(cases[listIndex]) + '&file=0' + engineQuery();
  const data = await (await fetch(url)).json();
  send({ type: 'showDiff', data: { ...data, fileList: position(), ...(start && { start }) } });
};
const onReady = sendDiff;
const onEngineOptionsChange = sendDiff;
function onOtherMessage(message) {
  if (message.type !== 'openListFile') return false;
  listIndex = Math.min(cases.length - 1, Math.max(0, listIndex + message.direction));
  start = message.start;
  void sendDiff();
  return true;
}`,
    );
  }
  const stagingInfo =
    staging === 'unstaged' || staging === 'staged' ? { kind: staging, version: 1 } : null;
  const dataUrl = `/data?case=${encodeURIComponent(caseName)}&file=${fileIndex}${stagingInfo ? `&staging=${staging}` : ''}`;
  return webviewPage(
    caseName,
    'diff',
    await loadTheme(themeId),
    `const staging = ${json(stagingInfo)};
const followed = ${json(followed)};
let shown;
let editTimer;
const showDiff = (data) => {
  shown = data;
  send({ type: 'showDiff', data: { ...data, ...followed, ...(staging && { staging }) } });
};
const sendDiff = async () => showDiff(await (await fetch(${json(dataUrl)} + engineQuery())).json());
const onReady = sendDiff;
const onEngineOptionsChange = sendDiff;
// Stands in for the file's document: applies the viewer's edits and diffs the text again.
function onOtherMessage(message) {
  if (message.type !== 'edit' || !shown) return false;
  let text = shown.after.text;
  const starts = [0];
  for (const match of text.matchAll(/\\r\\n|\\r|\\n/g)) starts.push(match.index + match[0].length);
  const offset = (position) => (starts[position.line] ?? text.length) + position.character;
  for (const change of [...message.changes].reverse()) {
    text = text.slice(0, offset(change.from)) + change.text + text.slice(offset(change.to));
  }
  const edited = {
    ...shown,
    after: { ...shown.after, version: { kind: 'workingTree', unsaved: true }, text },
    editable: { ...shown.editable, seq: message.seq },
  };
  shown = edited;
  clearTimeout(editTimer);
  editTimer = setTimeout(async () => {
    const body = JSON.stringify({ languageId: edited.languageId, before: edited.before.text, after: text });
    const response = await fetch('/rediff?' + engineQuery().slice(1), { method: 'POST', body });
    showDiff({ ...shown, result: (await response.json()).result });
  }, 250);
  return true;
}`,
  );
}

// --- Changes page: the structure-diff test repo's uncommitted changes --------------------------

/** Changed files between HEAD and the working tree, in the form the changes page uses. */
function repoChanges() {
  const run = (...args) =>
    execFileSync('git', ['-C', testRepo, 'diff', '-M', '-z', 'HEAD', ...args], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  const tokens = run('--name-status').split('\0');
  const files = [];
  for (let i = 0; i < tokens.length; ) {
    const status = tokens[i]?.charAt(0);
    if (!status) {
      i++;
    } else if (status === 'R' || status === 'C') {
      files.push({ status, previousPath: tokens[i + 1], path: tokens[i + 2] });
      i += 3;
    } else {
      files.push({ status, path: tokens[i + 1] });
      i += 2;
    }
  }
  const counts = new Map();
  const numTokens = run('--numstat').split('\0');
  for (let i = 0; i < numTokens.length; ) {
    const [added, deleted, path] = (numTokens[i] ?? '').split('\t');
    if (!added) {
      i++;
      continue;
    }
    const lines = added === '-' ? {} : { added: Number(added), deleted: Number(deleted) };
    if (path === '') {
      counts.set(numTokens[i + 2], lines);
      i += 3;
    } else {
      counts.set(path, lines);
      i += 1;
    }
  }
  return files.map((file) => ({ ...file, ...counts.get(file.path) }));
}

async function repoFileDiff(index, options) {
  const file = repoChanges()[index];
  if (!file) return undefined;
  if (file.added === undefined) return { status: 'binary' };
  const before =
    file.status === 'A'
      ? ''
      : execFileSync('git', ['-C', testRepo, 'show', `HEAD:${file.previousPath ?? file.path}`], {
          encoding: 'utf8',
          maxBuffer: 64 * 1024 * 1024,
        });
  const after = file.status === 'D' ? '' : readFileSync(join(testRepo, file.path), 'utf8');
  const languageId = languageIds[extname(file.path)] ?? 'plaintext';
  const result = await engine.diff(languageId, before, after, options);
  return {
    status: 'ready',
    data: {
      path: file.path,
      languageId,
      before: {
        version: { kind: 'head' },
        ...(file.previousPath && { path: file.previousPath }),
        ...(file.status === 'A' && { missing: true }),
        text: before,
      },
      after: {
        version: { kind: 'workingTree' },
        ...(file.status === 'D' && { missing: true }),
        text: after,
      },
      result,
    },
  };
}

/** The made-up commit's parent. */
const sampleParent = { sha: '9cce04e5a1b2c3d4e5f60718293a4b5c6d7e8f90', summary: 'Add normalize' };

/** A made-up commit for the commit page's header, with issue IDs linked as the extension does. */
function sampleCommit() {
  const message =
    'Fix unicode handling in normalize (PROJ-7, #12)\n\nCombined characters were counted as two words.\nFollows up on #9.\n';
  const ids = [
    ['PROJ-7', 'https://jira.example.com/browse/PROJ-7'],
    ['#12', 'https://github.com/example-org/textkit/issues/12'],
    ['#9', 'https://github.com/example-org/textkit/issues/9'],
  ];
  return {
    sha: '903041312c4e2b0cfa3a5c0b6f3d1e2a7b8c9d0e',
    parents: [sampleParent.sha],
    author: 'Alice Ng',
    authorEmail: 'alice@example.com',
    date: 'Jan 12, 2026',
    ago: '3 months ago',
    message,
    messageLinks: ids.map(([id, url]) => {
      const start = message.indexOf(id);
      return { start, end: start + id.length, url };
    }),
    refs: [
      { kind: 'branch', name: 'main', current: true },
      { kind: 'branch', name: 'feature/search' },
      { kind: 'remote', name: 'origin/main' },
      { kind: 'tag', name: 'v1.1.0' },
    ],
  };
}

const historyRepo = join(root, 'test/repos/history');

/** Commits in `ref` that `otherRef` doesn't have, from the history test repo. */
function historyCommitList(ref, otherRef) {
  const output = execFileSync(
    'git',
    ['-C', historyRepo, 'log', '--format=%H%x1f%s%x1f%an%x1f%at', `${otherRef}..${ref}`, '--'],
    { encoding: 'utf8' },
  );
  const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const commits = output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, summary, author, time] = line.split('\x1f');
      const date = new Date(Number(time) * 1000);
      const days = Math.round((date.getTime() - Date.now()) / 86_400_000);
      return {
        sha,
        summary,
        author,
        ago: relative.format(days, 'day'),
        date: date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }),
      };
    });
  return {
    version: { kind: 'branch', name: ref, ...(ref === 'main' && { current: true }) },
    otherVersion: { kind: 'branch', name: otherRef, ...(otherRef === 'main' && { current: true }) },
    commits,
    total: commits.length,
  };
}

/**
 * The commit lists of comparing old/experiment with main in the history test repo, when that
 * repo exists.
 */
function sampleCommitLists() {
  if (!existsSync(historyRepo)) return undefined;
  return [historyCommitList('old/experiment', 'main'), historyCommitList('main', 'old/experiment')];
}

/**
 * Turns the made-up commit into a merge: two parents, the first file marked as resolved, and the
 * second marked as compared with the second parent (the diffs stay the test repo's).
 */
function asMerge(commit, files) {
  const parents = [
    {
      sha: 'd3d6163a1b2c3d4e5f60718293a4b5c6d7e8f901',
      summary: 'Read payment settings from config',
    },
    { sha: '18393412c4e2b0cfa3a5c0b6f3d1e2a7b8c9d0e1', summary: 'Add database_url setting' },
  ];
  const [first, second] = files;
  if (first) first.resolved = true;
  if (second) {
    second.parentIndex = 1;
    second.before = { kind: 'commit', sha: parents[1].sha, subject: parents[1].summary };
  }
  return {
    commit: { ...commit, parents: parents.map((parent) => parent.sha) },
    merge: { parents, view: 0, resolvedCount: 1 },
  };
}

/** Made-up staged counts for the first files: partly, fully, and some blocks staged. */
function sampleStaged(files) {
  const samples = [
    { blocks: 3, staged: 1, partly: 1 },
    { blocks: 1, staged: 1, partly: 0 },
    { blocks: 4, staged: 0, partly: 1 },
    { blocks: 5, staged: 0, partly: 0 },
  ];
  return files.map((_, index) => samples[index] ?? null);
}

async function changesPage(themeId, { withCommit, withLists, withMerge, withStaged }) {
  const lists = withLists ? sampleCommitLists() : undefined;
  const files = repoChanges();
  const commit = withCommit || withMerge ? sampleCommit() : undefined;
  const page = commit && (withMerge ? asMerge(commit, files) : { commit });
  const parent = page?.merge?.parents[0] ?? sampleParent;
  const data = {
    versions: page
      ? {
          before: { kind: 'commit', sha: parent.sha, subject: parent.summary },
          after: { kind: 'commit', sha: page.commit.sha },
        }
      : { before: headOf(testRepo), after: { kind: 'workingTree' } },
    files,
    ...page,
    ...(lists && { commitLists: lists }),
    ...(withStaged && { staged: sampleStaged(files) }),
  };
  return webviewPage(
    'Changes',
    'changes',
    await loadTheme(themeId),
    `const page = ${json(data)};
const sendFiles = async () => {
  for (const [index] of page.files.entries()) {
    const diff = await (await fetch('/changes/file?index=' + index + engineQuery())).json();
    send({ type: 'fileDiff', index, diff });
  }
};
const onReady = () => {
  send({ type: 'showChanges', data: page });
  return sendFiles();
};
const onEngineOptionsChange = sendFiles;`,
  );
}

// --- Merge tool: the conflicts of the merge-conflict and rebase-conflict test repos -------------

/** Runs git in a test repo, the way the extension's GitRunner does. */
function repoGit(repo) {
  const cwd = join(root, 'test/repos', repo);
  return {
    run: async (args) =>
      execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  };
}

/**
 * The operation and the sides of a test repo's conflicts, as the extension sends them: the
 * operation in progress, or the changes applied with conflicts. Nothing when there are neither.
 */
async function conflictSides(git, cwd, operation, files) {
  if (operation) {
    const { ours, theirs, ...info } = operation;
    return { operation: info, ours, theirs };
  }
  return files.length > 0 ? looseConflicts(git, cwd, files) : {};
}

const syntaxCheck = (languageId) => async (text) => {
  const summary = await engine.parse(languageId, text);
  return summary ? summary.hasErrors : undefined;
};

async function conflictsData(repo) {
  const git = repoGit(repo);
  const cwd = join(root, 'test/repos', repo);
  const [operation, files] = await Promise.all([
    readOperation(git, cwd),
    readConflictedFiles(git, cwd),
  ]);
  const infos = [];
  for (const file of files) {
    const info = { path: file.path, ours: file.ours, theirs: file.theirs };
    if (file.ours !== 'deleted' && file.theirs !== 'deleted') {
      const { versions } = withUnixEndings(await readConflictVersions(git, cwd, file.path));
      const languageId = languageIds[extname(file.path)] ?? 'plaintext';
      Object.assign(
        info,
        chunkCounts(await mergeViewChunks(versions, languageId, syntaxCheck(languageId))),
      );
    }
    infos.push(info);
  }
  return {
    repository: repo,
    files: infos,
    ...(await conflictSides(git, cwd, operation, files)),
  };
}

async function conflictsPage(themeId, repo) {
  const data = await conflictsData(repo);
  return webviewPage(
    'Conflicts',
    'conflicts',
    await loadTheme(themeId),
    `const page = ${json(data)};
const onReady = () => send({ type: 'showConflicts', data: page });
const onEngineOptionsChange = () => {};
function onOtherMessage(message) {
  if (message.type !== 'openConflict') return false;
  location.href = '/merge?repo=${repo}&theme=${encodeURIComponent(themeId)}&file=' + encodeURIComponent(message.path);
  return true;
}`,
  );
}

async function mergePage(themeId, repo, path, settings) {
  const git = repoGit(repo);
  const cwd = join(root, 'test/repos', repo);
  const operation = await readOperation(git, cwd);
  const { versions } = withUnixEndings(await readConflictVersions(git, cwd, path));
  const languageId = languageIds[extname(path)] ?? 'plaintext';
  const data = {
    path,
    languageId,
    ...(await conflictSides(git, cwd, operation, [{ path }])),
    base: versions.base,
    oursText: versions.ours,
    theirsText: versions.theirs,
    chunks: await mergeViewChunks(versions, languageId, syntaxCheck(languageId)),
    ...settings,
  };
  return webviewPage(
    `Merge: ${path}`,
    'merge',
    await loadTheme(themeId),
    `const page = ${json(data)};
const onReady = () => send({ type: 'showMerge', data: page });
const onEngineOptionsChange = () => {};`,
  );
}

// --- Commit graph: the graph and history test repos --------------------------------------------

const shortDate = (time) => new Date(time).toISOString().slice(0, 16).replace('T', ' ');

async function graphData(repo, filters, limit) {
  const git = repoGit(repo);
  const cwd = join(root, 'test/repos', repo);
  const { commits, hasMore } = await graphGit.readGraphCommits(git, cwd, filters, limit);
  const refs = await graphGit.readGraphRefs(git, cwd);
  const inHead = await graphGit.headCommits(git, cwd, limit + 1);
  const shown = new Set(commits.map((commit) => commit.sha));
  return {
    repository: repo,
    root: cwd,
    commits: commits.map((commit) => ({
      sha: commit.sha,
      parents: commit.parents,
      author: commit.author,
      authorEmail: commit.authorEmail,
      ...(commit.committer !== commit.author && { committer: commit.committer }),
      date: shortDate(commit.authorTime),
      summary: commit.summary,
    })),
    refs: refs.refs,
    ...(refs.head && { head: refs.head }),
    inHead: inHead.filter((sha) => shown.has(sha)),
    userEmail: 'alice@example.com',
    hasMore,
    filters,
    lines: !graphGit.filtersHideCommits(filters),
    authors: [...new Set(commits.map((commit) => commit.author))].sort(),
  };
}

async function graphDetails(repo, sha) {
  const git = repoGit(repo);
  const cwd = join(root, 'test/repos', repo);
  const [details, branches] = await Promise.all([
    commitDetails(git, cwd, sha),
    refsContaining(git, cwd, sha, { tags: false }),
  ]);
  const days = Math.round((details.authorTime - Date.now()) / 86_400_000);
  return {
    sha: details.sha,
    parents: details.parents,
    message: details.message,
    author: details.author,
    authorEmail: details.authorEmail,
    date: shortDate(details.authorTime),
    ago: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(days, 'day'),
    branches,
    files: details.files,
  };
}

async function graphPage(themeId, repo) {
  return webviewPage(
    `Commit graph: ${repo}`,
    'graph',
    await loadTheme(themeId),
    `let filters = {};
let limit = 500;
// Stands in for VS Code's lineage.graph.* settings (the defaults in package.json).
const graphDefaults = {
  showBranchesPanel: true,
  showCommitDetails: true,
  showTagNames: false,
  referencesOnLeft: false,
  showAuthorColumn: true,
  showDateColumn: true,
  showHashColumn: false,
  highlightMyCommits: true,
  dimMergeCommits: true,
  highlightCurrentBranch: true,
};
let graphSettings = { ...graphDefaults, ...JSON.parse(localStorage.getItem('lineage.graph') ?? '{}') };
const sendGraph = async () => {
  const url = '/graph/data?repo=${repo}&limit=' + limit + '&filters=' + encodeURIComponent(JSON.stringify(filters));
  send({ type: 'showGraph', data: await (await fetch(url)).json() });
};
const onReady = () => {
  send({ type: 'graphSettings', settings: graphSettings });
  return sendGraph();
};
const onEngineOptionsChange = () => {};
function onOtherMessage(message) {
  if (message.type === 'changeGraphSettings') {
    graphSettings = { ...graphSettings, ...message.settings };
    localStorage.setItem('lineage.graph', JSON.stringify(graphSettings));
    send({ type: 'graphSettings', settings: graphSettings });
  } else if (message.type === 'graphFilter') {
    filters = message.filters;
    limit = 500;
    void sendGraph();
  } else if (message.type === 'graphLoadMore') {
    limit += 500;
    void sendGraph();
  } else if (message.type === 'graphRefresh') {
    void sendGraph();
  } else if (message.type === 'graphSelectCommit') {
    if (!message.sha) send({ type: 'graphDetails', details: undefined });
    else
      fetch('/graph/details?repo=${repo}&sha=' + message.sha)
        .then((response) => response.json())
        .then((details) => send({ type: 'graphDetails', details }));
  } else {
    return false;
  }
  return true;
}`,
  );
}

// --- File History Chart: a file of the file-chart and history test repos ----------------------

async function historyChartData(repo, file) {
  const cwd = join(root, 'test/repos', repo);
  const { commits } = await readChartCommits(repoGit(repo), cwd, file, {
    locale: 'en-US',
    source: 'authored',
    format: '',
  });
  return { path: file, root: cwd, commits, locale: 'en-US' };
}

async function historyChartPage(themeId, repo, file) {
  return webviewPage(
    `File History Chart: ${repo}`,
    'historyChart',
    await loadTheme(themeId),
    `const page = ${json(await historyChartData(repo, file))};
const onReady = () => send({ type: 'showHistoryChart', data: page });
const onEngineOptionsChange = () => {};
function onOtherMessage(message) {
  if (message.type !== 'historyChartOpen') return false;
  console.log('Open the change of', message.sha);
  return true;
}`,
  );
}

// --- The sidebar's Changes view: made-up files --------------------------------------------------

const STAGED = ['M README.md', 'A src/textkit/slugs.py'];
const UNSTAGED = [
  'M src/textkit/strings.py',
  'D src/textkit/old_helpers.py',
  'R src/textkit/text/wrapping.py src/textkit/text/wrap.py',
  'M package.json',
  'U notes.txt',
];

/** The view in each state: [its files, other data, the message]. A file is "status path old-path". */
const changesListStates = {
  staged: [STAGED, UNSTAGED],
  message: [STAGED, UNSTAGED, {}, 'feat(strings): add slugs\n\nUsed in the reports.'],
  unstaged: [[], UNSTAGED],
  clean: [[], []],
  conflicts: [STAGED, UNSTAGED, { conflicts: 2 }, 'Merge branch feature/search'],
  running: [STAGED, UNSTAGED, { running: true }, 'Fix typos'],
  many: [[], Array.from({ length: 3000 }, (_, i) => `M src/generated/part${i % 40}/file${i}.ts`)],
  'list-only': [STAGED, UNSTAGED, { commitBox: false }],
  tree: [STAGED, UNSTAGED, { viewMode: 'tree' }],
  'tree-many': [
    [],
    Array.from({ length: 3000 }, (_, i) => `M src/generated/part${i % 40}/file${i}.ts`),
    { viewMode: 'tree' },
  ],
  'no-repository': undefined,
};

/** VS Code's default file icon theme, whose files the preview serves at /file-icons. */
const iconThemeDir = join(vscodeThemes, '../theme-seti/icons');
/** Enough of VS Code's languages for the made-up files. */
const iconLanguages = { '.py': 'python', '.ts': 'typescript', '.md': 'markdown', '.json': 'json' };

async function fileIcons(paths, colors) {
  const text = await readFile(join(iconThemeDir, 'vs-seti-icon-theme.json'), 'utf8').catch(
    () => '',
  );
  const theme = parseIconTheme(text);
  const icons = {};
  const byPath = {};
  if (!theme) return { byPath, icons: { icons, fonts: [] } };
  for (const path of paths) {
    const id = iconFor(theme, path, iconLanguages[extname(path)] ?? 'plaintext', colors);
    const { fontCharacter, fontColor } = theme.definitions.get(id);
    byPath[path] = id;
    icons[id] = {
      character: iconCharacter(fontCharacter),
      color: fontColor,
      font: 'file-icons-seti',
      size: '150%',
    };
  }
  const source = 'url("/file-icons/seti.woff") format("woff")';
  const fonts = [{ name: 'file-icons-seti', source, weight: 'normal', style: 'normal' }];
  return { byPath, icons: { icons, fonts } };
}

async function changesListPage(themeId, state) {
  const theme = await loadTheme(themeId);
  const [staged, unstaged, other, message = ''] = changesListStates[state] ?? [[], []];
  const files = [
    ...staged.map((row) => ['staged', row]),
    ...unstaged.map((row) => ['unstaged', row]),
  ].map(([kind, row]) => {
    const [status, path, previousPath] = row.split(' ');
    return { kind, status, path, ...(previousPath && { previousPath }) };
  });
  const { byPath, icons } = await fileIcons(
    files.map((file) => file.path),
    theme?.type === 'light' ? 'light' : 'dark',
  );
  const data = changesListStates[state] && {
    root: '/repo',
    files: files.map((file) => ({ ...file, icon: byPath[file.path] })),
    icons,
    // VS Code's default icon theme has no folder icons.
    folderIcons: {},
    viewMode: 'list',
    commitBox: true,
    branch: 'main',
    trackedOnly: false,
    conflicts: 0,
    remote: true,
    running: false,
    lastCommit: {
      sha: '142711e0c3b7f5a1d2e4968b7c5d3f1a0b9e8d7c',
      subject: 'Add docstrings to the string helpers',
    },
    ...other,
  };
  return webviewPage(
    `Changes view: ${state}`,
    'changesList',
    theme,
    `const page = ${json(data ?? null)};
// The size and color of a view in the sidebar.
Object.assign(document.documentElement.style, {
  width: '300px',
  height: '420px',
  background: 'var(--vscode-sideBar-background, #181818)',
});
let draft = { message: ${json(message)}, amend: false };
const show = () => send(page ? { type: 'showChangesList', data: page, draft } : { type: 'showNoRepository' });
const onReady = show;
const onEngineOptionsChange = () => {};
// VS Code opens a menu here; the preview says which one.
addEventListener('contextmenu', (event) => {
  const element = event.target.closest('[data-vscode-context]');
  if (!element) return;
  event.preventDefault();
  console.log('Menu at', event.clientX, event.clientY, element.dataset.vscodeContext);
});
function onOtherMessage(message) {
  if (message.type === 'commitDraft') {
    // As the extension does: Amend with an empty box fills in the last commit's message.
    const turned = message.draft.amend !== draft.amend;
    draft = message.draft;
    if (turned) {
      const { subject } = page.lastCommit;
      if (draft.amend && !draft.message.trim()) draft.message = subject;
      else if (!draft.amend && draft.message === subject) draft.message = '';
      show();
    }
  } else if (message.type === 'changesAction') {
    console.log(message.action, message.files.join(', '));
  } else if (message.type === 'commit') {
    console.log('Commit', message.scope, message.files.join(', '), JSON.stringify(message.draft));
  } else return false;
  return true;
}
// For the menu's Amend Last Commit, which VS Code's menu sends: press A with Alt.
addEventListener('keydown', (event) => {
  if (event.altKey && event.code === 'KeyA') {
    event.preventDefault();
    onOtherMessage({ type: 'commitDraft', draft: { ...draft, amend: !draft.amend } });
  }
});`,
  );
}

/** The engine options in a /data or /changes/file request. */
function engineOptions(url) {
  const whitespace = url.searchParams.get('ignoreWhitespace');
  return {
    ignoreWhitespace:
      whitespace === 'true'
        ? 'all'
        : whitespace === 'trailing' || whitespace === 'all'
          ? whitespace
          : 'none',
    ignoreCase: url.searchParams.get('ignoreCase') === 'true',
    ignoreBlankLines: url.searchParams.get('ignoreBlankLines') === 'true',
  };
}

function escapeHtml(text) {
  return text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
  );
}

const contentTypes = { '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json' };

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const themeId = url.searchParams.get('theme') ?? 'Dark Modern';
  try {
    if (url.pathname === '/') {
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(indexPage(themeId));
      return;
    }
    if (url.pathname === '/changes') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(
        await changesPage(themeId, {
          withCommit: url.searchParams.has('commit'),
          withLists: url.searchParams.has('lists'),
          withMerge: url.searchParams.has('merge'),
          withStaged: url.searchParams.has('staged'),
        }),
      );
      return;
    }
    if (url.pathname.startsWith('/graph')) {
      const repo = url.searchParams.get('repo') ?? 'graph';
      if (!graphRepos.includes(repo)) throw new Error(`Unknown repo: ${repo}`);
      if (url.pathname === '/graph') {
        response
          .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          .end(await graphPage(themeId, repo));
      } else {
        const body =
          url.pathname === '/graph/data'
            ? await graphData(
                repo,
                JSON.parse(url.searchParams.get('filters') ?? '{}'),
                Number(url.searchParams.get('limit') ?? 500),
              )
            : await graphDetails(repo, url.searchParams.get('sha') ?? 'HEAD');
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      }
      return;
    }
    if (url.pathname === '/parts') {
      const page = webviewPage(
        'Shared parts',
        'parts',
        await loadTheme(themeId),
        'const onReady = () => {};\nconst onEngineOptionsChange = () => {};',
      );
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
      return;
    }
    if (url.pathname.startsWith('/file-icons/')) {
      const font = await readFile(join(iconThemeDir, basename(url.pathname)));
      response.writeHead(200, { 'content-type': 'font/woff' }).end(font);
      return;
    }
    if (url.pathname === '/changes-list') {
      const state = url.searchParams.get('state') ?? 'staged';
      if (!(state in changesListStates)) throw new Error(`Unknown state: ${state}`);
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(await changesListPage(themeId, state));
      return;
    }
    if (url.pathname === '/history-chart') {
      const repo = url.searchParams.get('repo') ?? 'file-chart';
      const entry = chartFiles.find(([name]) => name === repo);
      if (!entry) throw new Error(`Unknown repo: ${repo}`);
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(await historyChartPage(themeId, repo, entry[1]));
      return;
    }
    if (url.pathname === '/conflicts' || url.pathname === '/merge') {
      const repo = url.searchParams.get('repo') ?? 'merge-conflict';
      if (!conflictRepos.includes(repo)) throw new Error(`Unknown repo: ${repo}`);
      const page =
        url.pathname === '/conflicts'
          ? await conflictsPage(themeId, repo)
          : await mergePage(themeId, repo, url.searchParams.get('file') ?? '', {
              applyNonConflicting: url.searchParams.get('apply') !== 'false',
              resolveImports: true,
            });
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
      return;
    }
    if (url.pathname === '/changes/file') {
      const diff = await repoFileDiff(
        Number(url.searchParams.get('index') ?? 0),
        engineOptions(url),
      );
      if (diff) {
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(diff));
        return;
      }
    }
    if (url.pathname === '/rediff' && request.method === 'POST') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const result = await engine.diff(
        body.languageId,
        body.before,
        body.after,
        engineOptions(url),
      );
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ result }));
      return;
    }
    if (url.pathname === '/data') {
      const data = await viewData(
        url.searchParams.get('case') ?? '',
        Number(url.searchParams.get('file') ?? 0),
        engineOptions(url),
        url.searchParams.get('staging'),
      );
      if (data) {
        response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data));
        return;
      }
    }
    if (url.pathname === '/view') {
      const page = await viewPage(
        url.searchParams.get('case') ?? '',
        Number(url.searchParams.get('file') ?? 0),
        themeId,
        url.searchParams.get('staging'),
        url.searchParams.has('list'),
        lineHistoryData(url.searchParams.get('lines'), url.searchParams.get('oldLines')),
      );
      if (page) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
        return;
      }
    }
    const file = join(webviewDir, url.pathname.replace(/^\/+/, ''));
    if (file.startsWith(webviewDir) && existsSync(file)) {
      response
        .writeHead(200, {
          'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
        })
        .end(readFileSync(file));
      return;
    }
    response.writeHead(404).end('Not found');
  } catch (error) {
    response.writeHead(500).end(String(error?.stack ?? error));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Diff viewer preview: http://localhost:${port}`);
});
