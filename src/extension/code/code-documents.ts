// The documents VS Code's language features are asked about for a place in a diff: the file in
// the working tree, which language servers know best, when the place's line is the same there;
// else the file as it was in the side's commit (a lineage-rev document), which they know less.
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  CodePlace,
  DiffInput,
  DiffSide,
  DiffSideName,
  TextPosition,
} from '../../protocol/messages';
import type { GitRunner } from '../git/runner';
import { revisionUri } from '../revisions/revision-documents';
import { commitName, resolveCommit } from '../webviews/editor-targets';
import { codeLines, identityMap, type PositionMap, positionMap } from './position-map';

/** One diff, as the language features need it. */
export interface CodeDiff {
  /** The repository's folder. */
  root: string;
  /** The file's path in the working tree (differs from the diff's after a rename). */
  workingPath: string;
  input: DiffInput;
  /**
   * The side that the viewer edits: its pane follows the open document, so its positions are the
   * document's, also before the diff of the latest edits comes back.
   */
  live?: DiffSideName;
}

/** A document that has a side's code, and how positions move between the two. */
export interface CodeDocument {
  document: vscode.TextDocument;
  /** forward: side → document; backward: document → side. */
  map: PositionMap;
}

/** A place, moved to a document that has it. */
export interface ResolvedPlace extends CodeDocument {
  side: DiffSideName;
  position: vscode.Position;
}

/** Maps between a side and the working tree's document, kept while both stay the same. */
const workingMaps = new WeakMap<DiffSide, { key: string; map: PositionMap }>();
/** The commit SHA of a side, once resolved. */
const shas = new WeakMap<DiffSide, Promise<string | undefined>>();

/** The working tree's file of the diff, when it's there. */
export function workingUri(diff: CodeDiff): vscode.Uri | undefined {
  const file = path.join(diff.root, diff.workingPath);
  const open = vscode.workspace.textDocuments.find(
    (document) => document.uri.scheme === 'file' && document.uri.fsPath === file,
  );
  if (open) return open.uri;
  return existsSync(file) ? vscode.Uri.file(file) : undefined;
}

/** The side's file in its commit, for sides that are commits. */
async function revisionDocument(
  git: GitRunner,
  diff: CodeDiff,
  side: DiffSide,
): Promise<vscode.TextDocument | undefined> {
  const name = commitName(side.version);
  if (!name || side.missing) return undefined;
  let sha = shas.get(side);
  if (!sha) {
    sha = resolveCommit(git, diff.root, name).catch(() => undefined);
    shas.set(side, sha);
  }
  const resolved = await sha;
  if (!resolved) return undefined;
  const uri = revisionUri({
    root: diff.root,
    sha: resolved,
    path: side.path ?? diff.input.path,
    workingPath: diff.workingPath,
  });
  return vscode.workspace.openTextDocument(uri);
}

/**
 * The documents that have the side's code, in the order to ask them: the working tree's file,
 * then the side's commit.
 */
export async function codeDocuments(
  git: GitRunner,
  diff: CodeDiff,
  sideName: DiffSideName,
): Promise<CodeDocument[]> {
  const side = diff.input[sideName];
  if (side.missing) return [];
  const documents: CodeDocument[] = [];
  const uri = workingUri(diff);
  if (uri) {
    const document = await vscode.workspace.openTextDocument(uri);
    documents.push({ document, map: workingMap(diff, sideName, document) });
  }
  const revision = await revisionDocument(git, diff, side).catch(() => undefined);
  if (revision) documents.push({ document: revision, map: identityMap });
  return documents;
}

function workingMap(
  diff: CodeDiff,
  sideName: DiffSideName,
  document: vscode.TextDocument,
): PositionMap {
  if (diff.live === sideName) return identityMap;
  const side = diff.input[sideName];
  const key = `${document.uri.toString()}#${document.version}`;
  const cached = workingMaps.get(side);
  if (cached?.key === key) return cached.map;
  const text = document.getText();
  const map = text === side.text ? identityMap : positionMap(codeLines(side.text), codeLines(text));
  workingMaps.set(side, { key, map });
  return map;
}

/** The first document that has the place's line, with the place moved there. */
export async function resolvePlace(
  git: GitRunner,
  diff: CodeDiff,
  place: CodePlace,
): Promise<ResolvedPlace | undefined> {
  for (const candidate of await codeDocuments(git, diff, place.side)) {
    const moved = candidate.map.forward(place);
    if (moved) return { ...candidate, side: place.side, position: toPosition(moved) };
  }
  return undefined;
}

export const toPosition = (position: TextPosition) =>
  new vscode.Position(position.line, position.character);

export const fromPosition = (position: vscode.Position): TextPosition => ({
  line: position.line,
  character: position.character,
});
