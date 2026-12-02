// Blame for open documents, cached per document version.
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  type BlameCommit,
  blameFile,
  commitMessage,
  type FileBlame,
  UNCOMMITTED_SHA,
} from '../git/blame';
import { GitError, type GitRunner } from '../git/runner';
import type { GitApi, Repository } from '../git/vscode-git';
import { log } from '../log';
import { blameSettings } from './settings';

export interface DocumentBlame {
  /** The document version this blame describes. */
  version: number;
  root: string;
  /** Path relative to the repository root, with forward slashes. */
  path: string;
  blame: FileBlame;
  /** The user's `user.email`, to show their own commits as "You". */
  userEmail: string | undefined;
}

interface Entry {
  version: number;
  promise: Promise<DocumentBlame | undefined>;
  value?: DocumentBlame | undefined;
  settled: boolean;
}

export class BlameService implements vscode.Disposable {
  private readonly entries = new Map<string, Entry>();
  private readonly userEmails = new Map<string, Promise<string | undefined>>();
  private readonly messages = new Map<string, Promise<string>>();
  private readonly heads = new Map<string, string | undefined>();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<void>();

  /** Fires when cached blame was dropped, such as after a commit. */
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly git: GitRunner,
    private readonly gitApi: GitApi,
  ) {
    for (const repository of gitApi.repositories) this.watch(repository);
    this.disposables.push(
      // A file blamed before its repository was found has no blame cached: try again.
      gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        this.clear();
      }),
      vscode.workspace.onDidCloseTextDocument((document) =>
        this.entries.delete(document.uri.toString()),
      ),
      vscode.workspace.onDidChangeConfiguration((event) => {
        // Only these change what blame finds; the rest change how it's shown.
        if (
          event.affectsConfiguration('lineage.blame.useIgnoreRevsFile') ||
          event.affectsConfiguration('lineage.blame.maxLines')
        ) {
          this.clear();
        }
      }),
      this.changed,
    );
  }

  /** Blame for the document's current text, if already computed. */
  peek(document: vscode.TextDocument): DocumentBlame | undefined {
    const entry = this.entries.get(document.uri.toString());
    return entry?.version === document.version && entry.settled ? entry.value : undefined;
  }

  /**
   * Blame for the document's current text (unsaved edits count as uncommitted). Undefined when
   * the file isn't in a Git repository, is too large, or git fails.
   */
  get(document: vscode.TextDocument): Promise<DocumentBlame | undefined> {
    const key = document.uri.toString();
    const existing = this.entries.get(key);
    if (existing?.version === document.version) return existing.promise;

    const entry: Entry = {
      version: document.version,
      promise: this.compute(document),
      settled: false,
    };
    entry.promise.then((value) => {
      entry.value = value;
      entry.settled = true;
    });
    this.entries.set(key, entry);
    return entry.promise;
  }

  /** The full message of a commit, cached. */
  message(root: string, sha: string): Promise<string> {
    const key = `${root}\u0000${sha}`;
    let message = this.messages.get(key);
    if (!message) {
      message = commitMessage(this.git, root, sha);
      this.messages.set(key, message);
    }
    return message;
  }

  dispose(): void {
    for (const disposable of this.disposables) disposable.dispose();
  }

  private async compute(document: vscode.TextDocument): Promise<DocumentBlame | undefined> {
    if (document.uri.scheme !== 'file') return undefined;
    const settings = blameSettings();
    if (document.lineCount > settings.maxLines) return undefined;
    const repository = this.gitApi.getRepository(document.uri);
    if (!repository) return undefined;

    const root = repository.rootUri.fsPath;
    const relativePath = path.relative(root, document.uri.fsPath).split(path.sep).join('/');
    const version = document.version;
    const contents = document.getText();
    const userEmail = await this.userEmail(root);

    try {
      const blame = await blameFile(this.git, root, {
        path: relativePath,
        contents,
        useIgnoreRevsFile: settings.useIgnoreRevsFile,
      });
      return { version, root, path: relativePath, blame, userEmail };
    } catch (error) {
      // A file Git doesn't know yet: every line is uncommitted.
      if (error instanceof GitError && /no such path/i.test(error.stderr)) {
        return {
          version,
          root,
          path: relativePath,
          blame: allUncommitted(document, relativePath),
          userEmail,
        };
      }
      log(
        `git blame failed for ${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return undefined;
    }
  }

  private userEmail(root: string): Promise<string | undefined> {
    let email = this.userEmails.get(root);
    if (!email) {
      email = this.git.run(['config', '--get', 'user.email'], { cwd: root }).then(
        (output) => output.trim() || undefined,
        () => undefined,
      );
      this.userEmails.set(root, email);
    }
    return email;
  }

  /** Drops cached blame for a repository when HEAD moves to another commit. */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    this.heads.set(root, repository.state.HEAD?.commit);
    this.disposables.push(
      repository.state.onDidChange(() => {
        const head = repository.state.HEAD?.commit;
        if (head === this.heads.get(root)) return;
        this.heads.set(root, head);
        this.clear(root);
      }),
    );
  }

  private clear(root?: string): void {
    const prefix = root && vscode.Uri.file(root).toString();
    for (const key of [...this.entries.keys()]) {
      if (!prefix || key.startsWith(`${prefix}/`)) this.entries.delete(key);
    }
    this.changed.fire();
  }
}

function allUncommitted(document: vscode.TextDocument, relativePath: string): FileBlame {
  const commit: BlameCommit = {
    sha: UNCOMMITTED_SHA,
    uncommitted: true,
    author: '',
    authorEmail: '',
    authorTime: Date.now(),
    committer: '',
    committerEmail: '',
    committerTime: Date.now(),
    summary: 'Not committed yet',
    path: relativePath,
  };
  const lines = Array.from({ length: document.lineCount }, (_, index) => ({
    commit,
    originalLine: index + 1,
  }));
  return { lines, commits: new Map([[commit.sha, commit]]) };
}
