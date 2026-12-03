// Text that people read uses ’ for an apostrophe and … for an ellipsis: "doesn’t" and "Merge…".
// This test reads the strings, templates, and JSX text of every source file, and the text in
// package.json, and fails on a straight apostrophe between letters or three dots after a word.
// Three dots between two values, as in Git's "main...feature", are left alone.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Language, type Node, Parser } from 'web-tree-sitter';

const projectRoot = resolve(import.meta.dirname, '../../..');

/** What's wrong with a piece of text that people read, or undefined. `{}` stands for a value. */
function typographyProblem(text: string): string | undefined {
  if (/(?:[A-Za-z]|\{\})\\?'[A-Za-z]/.test(text)) return 'straight apostrophe, use ’';
  if (/\.\.\.(?=$|[\s"'`<)])/.test(text)) return 'three dots, use …';
  return undefined;
}

/** The literal text of a string, a template (with `{}` for each value), or JSX text. */
function literalText(node: Node): string {
  if (node.type === 'jsx_text') return node.text;
  if (node.type === 'string') return node.text.slice(1, -1);
  return node.children
    .slice(1, -1)
    .map((child) => (child.type === 'template_substitution' ? '{}' : child.text))
    .join('');
}

/** Every string, template, and JSX text in the tree, with its line. */
function texts(node: Node, found: { line: number; text: string }[] = []) {
  if (node.type === 'string' || node.type === 'template_string' || node.type === 'jsx_text') {
    found.push({ line: node.startPosition.row + 1, text: literalText(node) });
    // A template's values can hold strings of their own.
    if (node.type !== 'template_string') return found;
  }
  for (const child of node.children) texts(child, found);
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every string in a JSON value. */
function jsonStrings(value: unknown, path: string, found: { path: string; text: string }[]) {
  if (typeof value === 'string') found.push({ path, text: value });
  else if (value && typeof value === 'object') {
    // Object.entries gives an array's items with their indexes as keys.
    for (const [key, item] of Object.entries(value)) jsonStrings(item, `${path}/${key}`, found);
  }
  return found;
}

describe('typographyProblem', () => {
  it('finds straight apostrophes and three dots after a word', () => {
    expect(typographyProblem('The file doesn’t exist.')).toBeUndefined();
    expect(typographyProblem("The file doesn't exist.")).toBe('straight apostrophe, use ’');
    expect(typographyProblem("Can\\'t")).toBe('straight apostrophe, use ’');
    expect(typographyProblem("{}'s commits")).toBe('straight apostrophe, use ’');
    expect(typographyProblem('Merge…')).toBeUndefined();
    expect(typographyProblem('Merge...')).toBe('three dots, use …');
    expect(typographyProblem('Loading... please wait')).toBe('three dots, use …');
  });

  it('leaves code alone', () => {
    expect(typographyProblem('{}...{}')).toBeUndefined();
    expect(typographyProblem('HEAD...@{upstream}')).toBeUndefined();
    expect(typographyProblem("git log 'a'")).toBeUndefined();
  });
});

describe('text people read', () => {
  let parsers: { ts: Parser; tsx: Parser };

  beforeAll(async () => {
    await Parser.init();
    const load = async (file: string) => {
      const parser = new Parser();
      parser.setLanguage(await Language.load(readFileSync(join(projectRoot, 'grammars', file))));
      return parser;
    };
    parsers = {
      ts: await load('tree-sitter-typescript.wasm'),
      tsx: await load('tree-sitter-tsx.wasm'),
    };
  });

  it('uses ’ and … in the source', () => {
    const problems: string[] = [];
    for (const file of sourceFiles(join(projectRoot, 'src'))) {
      const parser = file.endsWith('.tsx') ? parsers.tsx : parsers.ts;
      const tree = parser.parse(readFileSync(file, 'utf8'));
      if (!tree) throw new Error(`Couldn’t parse ${file}`);
      for (const { line, text } of texts(tree.rootNode)) {
        const problem = typographyProblem(text);
        if (problem) problems.push(`${relative(projectRoot, file)}:${line} ${problem}: ${text}`);
      }
      tree.delete();
    }
    expect(problems).toEqual([]);
  });

  it('uses ’ and … in package.json', () => {
    const manifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
    const problems = jsonStrings(
      { description: manifest.description, contributes: manifest.contributes },
      '',
      [],
    ).flatMap(({ path, text }) => {
      const problem = typographyProblem(text);
      return problem ? [`${path} ${problem}: ${text}`] : [];
    });
    expect(problems).toEqual([]);
  });
});
