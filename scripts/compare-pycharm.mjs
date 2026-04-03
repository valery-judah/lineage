// Compares PyCharm's side by side diff with Lineage's on the cases in test/fixtures/diff.
//
//   node scripts/compare-pycharm.mjs [--write] [case ...]
//
// A case is "language/name", or a prefix of one ("python/" or "python/key"). With no cases, it
// compares all of them. For each file it prints the changed blocks and the colored words that
// PyCharm shows, and the ones Lineage shows, or one list when they're the same. --write also saves
// PyCharm's list in each case's pycharm.txt.
//
// PyCharm's result comes from PyCharm's own diff code, run by scripts/pycharm-diff/PyCharmDiff.java
// with PyCharm's settings left at their defaults. It needs a local PyCharm or IntelliJ IDEA: the
// script looks in the usual places, or set PYCHARM_HOME to the app (the folder with Contents/ on a
// Mac, or the folder with lib/ and jbr/ elsewhere). Lineage's result is what the side by side view
// shows with its settings left at their defaults, from the engine and the view's own block code:
// formatting changes are hidden, and moved code is listed as "moved:".

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const projectRoot = resolve(import.meta.dirname, '..');
const fixturesDir = join(projectRoot, 'test/fixtures/diff');
const languageIds = {
  '.py': 'python',
  '.ts': 'typescript',
  '.tsx': 'typescriptreact',
  '.js': 'javascript',
  '.jsx': 'javascriptreact',
  '.scala': 'scala',
};
/** Cases where the file was renamed: the two differently named files are compared. */
const renamedCases = new Set(['python/rename-file']);

const args = process.argv.slice(2);
const write = args.includes('--write');
const filters = args.filter((arg) => !arg.startsWith('--'));

// PyCharm

function findIde() {
  const candidates = [
    process.env.PYCHARM_HOME,
    join(homedir(), 'Applications/PyCharm.app'),
    '/Applications/PyCharm.app',
    join(homedir(), 'Applications/PyCharm Professional Edition.app'),
    '/Applications/PyCharm Professional Edition.app',
    join(homedir(), 'Applications/PyCharm CE.app'),
    '/Applications/PyCharm CE.app',
    join(homedir(), 'Applications/IntelliJ IDEA.app'),
    '/Applications/IntelliJ IDEA.app',
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const home = existsSync(join(candidate, 'Contents/lib'))
      ? join(candidate, 'Contents')
      : candidate;
    const java = [join(home, 'jbr/Contents/Home/bin/java'), join(home, 'jbr/bin/java')].find(
      existsSync,
    );
    if (existsSync(join(home, 'lib/intellij.platform.util.diff.jar')) && java) {
      return { lib: join(home, 'lib'), java };
    }
  }
  throw new Error('PyCharm not found. Set PYCHARM_HOME to the PyCharm app.');
}

/** PyCharm's blocks for each pair of [before, after] texts. */
function pycharmDiffs(pairs) {
  const { lib, java } = findIde();
  const dir = mkdtempSync(join(tmpdir(), 'compare-pycharm-'));
  const files = pairs.flatMap(([before, after], i) => {
    const paths = [join(dir, `${i}.before`), join(dir, `${i}.after`)];
    writeFileSync(paths[0], before);
    writeFileSync(paths[1], after);
    return paths;
  });
  const program = join(projectRoot, 'scripts/pycharm-diff/PyCharmDiff.java');
  const output = execFileSync(java, ['--class-path', join(lib, '*'), program, ...files], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(output).map((blocks) =>
    blocks.map(({ lines: [start1, end1, start2, end2], words }) => ({
      kind: start1 === end1 ? 'added' : start2 === end2 ? 'removed' : 'changed',
      before: { start: start1, end: end1 },
      after: { start: start2, end: end2 },
      words: words?.map(([s1, e1, s2, e2]) => ({
        kind: s1 === e1 ? 'added' : s2 === e2 ? 'removed' : 'changed',
        before: [s1, e1],
        after: [s2, e2],
      })),
    })),
  );
}

// Lineage

/** The engine and the view's block code, bundled from the sources for Node. */
async function loadLineage() {
  const outfile = join(projectRoot, 'out/compare-pycharm-lineage.mjs');
  await esbuild.build({
    stdin: {
      contents: `
        export { createEngine } from './src/engine/index.ts';
        export { layoutPanes } from './src/webview/diff/layout.ts';
        export { diffBlocks, endingChanges, realLineCount } from './src/webview/diff/lines.ts';
      `,
      resolveDir: projectRoot,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    outfile,
    logLevel: 'warning',
  });
  return import(pathToFileURL(outfile).href);
}

/** Lineage's blocks for one file, in the same form as PyCharm's. */
async function lineageDiff(lineage, engine, languageId, before, after) {
  const result = await engine.diff(languageId, before, after);
  const data = {
    path: 'file',
    languageId,
    before: { version: { kind: 'head' }, text: before },
    after: { version: { kind: 'workingTree' }, text: after },
    result,
  };
  const layouts = lineage.layoutPanes(data);
  const endings = lineage.endingChanges(data, { ignoreLineEndings: false });
  const lineCounts = {
    before: lineage.realLineCount(before, layouts.before.doc),
    after: lineage.realLineCount(after, layouts.after.doc),
  };
  const blocks = lineage
    .diffBlocks(layouts, result.alignment, endings, lineCounts)
    .map((block) => ({ ...block, words: block.kind === 'changed' ? [] : undefined }));

  const lineOf = { before: lineStarts(before), after: lineStarts(after) };
  /** The block whose lines hold the word's first character, on a side where it has text. */
  const blockOf = (word) =>
    blocks.find((block) =>
      ['before', 'after'].some((side) => {
        const [start, end] = word[side];
        if (start === undefined || (start === end && word.kind !== 'changed')) return false;
        const line = lineAt(lineOf[side], start);
        return line >= block[side].start && line < block[side].end;
      }),
    );
  const outside = [];
  for (const change of result.changes) {
    // Hidden unless "Show formatting changes" is on.
    if (change.formatting) continue;
    const moved = change.kind === 'moved';
    const pieces = moved ? [change] : (change.parts ?? [change]);
    for (const piece of pieces) {
      const word = {
        kind: moved ? 'moved' : piece.kind === 'updated' ? 'changed' : piece.kind,
        before: piece.before
          ? [piece.before.start, piece.before.end]
          : [piece.anchor, piece.anchor],
        after: piece.after ? [piece.after.start, piece.after.end] : [piece.anchor, piece.anchor],
      };
      const block = blockOf(word);
      if (block?.words) block.words.push(word);
      else if (!block && moved) outside.push(word);
    }
  }
  for (const block of blocks) block.words?.sort(byPosition);
  return { blocks, outside };
}

/** Words in the order they appear: by their place on the after side, then on the before side. */
function byPosition(a, b) {
  return (
    (a.after[0] ?? Number.POSITIVE_INFINITY) - (b.after[0] ?? Number.POSITIVE_INFINITY) ||
    (a.before[0] ?? Number.POSITIVE_INFINITY) - (b.before[0] ?? Number.POSITIVE_INFINITY)
  );
}

// Output

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineAt(starts, offset) {
  let line = 0;
  while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
  return line;
}

/** 1-based lines "4", "4-6", or "—" when the range is empty. */
function lineRange({ start, end }) {
  if (start === end) return '—';
  return end - start === 1 ? `${start + 1}` : `${start + 1}-${end}`;
}

function quote(text) {
  const shown = text.length > 60 ? `${text.slice(0, 28)}…${text.slice(-28)}` : text;
  return JSON.stringify(shown).replaceAll('\\n', '⏎');
}

/** Lines describing blocks and their words. */
function describe(blocks, texts, outside = []) {
  const starts = { before: lineStarts(texts.before), after: lineStarts(texts.after) };
  const at = (side, offset) => {
    const line = lineAt(starts[side], offset);
    return `${line + 1}:${offset - (starts[side][line] ?? 0) + 1}`;
  };
  const word = (w) => {
    const [s1, e1] = w.before;
    const [s2, e2] = w.after;
    const text1 = texts.before.slice(s1, e1);
    const text2 = texts.after.slice(s2, e2);
    if (w.kind === 'added') return `+ ${at('after', s2)} ${quote(text2)}`;
    if (w.kind === 'removed') return `- ${at('before', s1)} ${quote(text1)}`;
    const label = w.kind === 'changed' ? '~' : `${w.kind}:`;
    return `${label} ${at('before', s1)} ${quote(text1)} → ${at('after', s2)} ${quote(text2)}`;
  };
  const lines = [];
  for (const block of blocks) {
    lines.push(`${block.kind.padEnd(8)} ${lineRange(block.before)} → ${lineRange(block.after)}`);
    for (const w of block.words ?? []) lines.push(`    ${word(w)}`);
  }
  for (const w of outside) lines.push(`(no block) ${word(w)}`);
  return lines;
}

// Cases

function caseNames() {
  return readdirSync(fixturesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((language) =>
      readdirSync(join(fixturesDir, language.name), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${language.name}/${entry.name}`),
    )
    .filter((name) => filters.length === 0 || filters.some((filter) => name.startsWith(filter)))
    .sort();
}

/** The files of a case that exist on both sides: [name, before, after], with "\n" line breaks. */
function filePairs(caseName) {
  const read = (side) => {
    const dir = join(fixturesDir, caseName, side);
    if (!existsSync(dir)) return new Map();
    return new Map(
      readdirSync(dir)
        .sort()
        .map((file) => [
          file.replace('.crlf.', '.'),
          readFileSync(join(dir, file), 'utf8').replace(/\r\n?/g, '\n'),
        ]),
    );
  };
  const before = read('before');
  const after = read('after');
  if (renamedCases.has(caseName)) {
    const [[name1, text1]] = before;
    const [[name2, text2]] = after;
    return [[`${name1} → ${name2}`, text1, text2, extname(name2)]];
  }
  return [...before.keys()]
    .filter((name) => after.has(name))
    .map((name) => [name, before.get(name), after.get(name), extname(name)]);
}

const cases = caseNames().map((name) => ({ name, files: filePairs(name) }));
const allFiles = cases.flatMap((c) => c.files);
const pycharm = pycharmDiffs(allFiles.map(([, before, after]) => [before, after]));
const lineage = await loadLineage();
const engine = await lineage.createEngine({ grammarDir: join(projectRoot, 'grammars') });

/** Blocks with the spaces and line breaks at the ends of their words left out. */
function withoutEdgeSpaces(blocks, texts) {
  const trim = (side, [start, end]) => {
    if (start === undefined) return [start, end];
    const text = texts[side];
    let from = start;
    let to = end;
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    return from === to ? [start, start] : [from, to];
  };
  return blocks.map((block) => ({
    ...block,
    words: block.words
      ?.map((w) => ({ ...w, before: trim('before', w.before), after: trim('after', w.after) }))
      .filter((w) => w.before[0] !== w.before[1] || w.after[0] !== w.after[1])
      .map((w) => ({
        ...w,
        kind:
          w.kind !== 'changed'
            ? w.kind
            : w.before[0] === w.before[1]
              ? 'added'
              : w.after[0] === w.after[1]
                ? 'removed'
                : 'changed',
      })),
  }));
}

/** How Lineage's view of a file compares with PyCharm's. */
function verdict(theirs, ours, texts) {
  const same = (a, b) => a.join('\n') === b.join('\n');
  if (same(describe(theirs, texts), describe(ours.blocks, texts, ours.outside))) return 'same';
  const outline = (blocks) =>
    describe(
      blocks.map((block) => ({ ...block, words: [] })),
      texts,
    );
  if (!same(outline(theirs), outline(ours.blocks))) return 'different blocks';
  const trimmed = (blocks) => describe(withoutEdgeSpaces(blocks, texts), texts);
  if (ours.outside.length === 0 && same(trimmed(theirs), trimmed(ours.blocks))) {
    return 'same blocks, words differ in spaces only';
  }
  return 'same blocks, different words';
}

const counts = new Map();
const summary = [];
let index = 0;
for (const testCase of cases) {
  const saved = [];
  for (const [name, before, after, extension] of testCase.files) {
    const texts = { before, after };
    const theirBlocks = pycharm[index++];
    const theirs = describe(theirBlocks, texts);
    const ours = await lineageDiff(
      lineage,
      engine,
      languageIds[extension] ?? 'plaintext',
      before,
      after,
    );
    const mine = describe(ours.blocks, texts, ours.outside);
    saved.push(`# ${name}`, ...theirs, '');
    const result = verdict(theirBlocks, ours, texts);
    counts.set(result, (counts.get(result) ?? 0) + 1);
    summary.push(`${result.padEnd(42)} ${testCase.name}: ${name}`);
    console.log(`\n## ${testCase.name}: ${name} (${result})`);
    if (result === 'same') {
      for (const line of theirs) console.log(`  ${line}`);
      if (theirs.length === 0) console.log('  (no changes)');
      continue;
    }
    console.log('PyCharm:');
    for (const line of theirs) console.log(`  ${line}`);
    if (theirs.length === 0) console.log('  (no changes)');
    console.log('Lineage:');
    for (const line of mine) console.log(`  ${line}`);
    if (mine.length === 0) console.log('  (no changes)');
  }
  if (write && saved.length > 0) {
    writeFileSync(
      join(fixturesDir, testCase.name, 'pycharm.txt'),
      `${[
        '# What PyCharm shows for this case: written by scripts/compare-pycharm.mjs.',
        '# Each block: its kind and its lines before → after. Under it, the colored words:',
        '# ~ changed, + added, - removed, with line:column.',
        '',
        ...saved,
      ]
        .join('\n')
        .trimEnd()}\n`,
    );
  }
}
console.log('\n## Summary\n');
for (const line of summary) console.log(line);
console.log('');
for (const [result, count] of counts) console.log(`${String(count).padStart(4)}  ${result}`);
