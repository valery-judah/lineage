// Read-only documents with a file's text at a commit, under the "lineage-rev" URI scheme.
import * as vscode from 'vscode';
import { shortSha } from '../../protocol/text';
import type { GitRunner } from '../git/runner';

export const REVISION_SCHEME = 'lineage-rev';

export interface RevisionRef {
  /** Repository root on disk. */
  root: string;
  /** Full commit SHA. */
  sha: string;
  /** The file's path in that commit, relative to the root. */
  path: string;
  /** The file's path in the working tree, used to find its history (differs after a rename). */
  workingPath: string;
}

/**
 * The URI's path is the file's path, so VS Code picks the language from the extension. The query
 * holds the rest; `label` is shown in tab titles through the resourceLabelFormatters entry in
 * package.json ("strings.py (b84f157)").
 */
export function revisionUri(ref: RevisionRef): vscode.Uri {
  return vscode.Uri.from({
    scheme: REVISION_SCHEME,
    path: `/${ref.path}`,
    query: JSON.stringify({ ...ref, label: shortSha(ref.sha) }),
  });
}

export function parseRevisionUri(uri: vscode.Uri): RevisionRef | undefined {
  if (uri.scheme !== REVISION_SCHEME) return undefined;
  try {
    const { root, sha, path, workingPath } = JSON.parse(uri.query) as Partial<RevisionRef>;
    if (!root || !sha || !path || !workingPath) return undefined;
    return { root, sha, path, workingPath };
  } catch {
    return undefined;
  }
}

/** Serves the text of `lineage-rev` documents with `git show`. A commit's text never changes. */
export class RevisionDocumentProvider implements vscode.TextDocumentContentProvider {
  constructor(private readonly git: GitRunner) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const ref = parseRevisionUri(uri);
    if (!ref) throw new Error(`Not a revision document: ${uri.toString()}`);
    return this.git.run(['show', `${ref.sha}:${ref.path}`], { cwd: ref.root });
  }
}
