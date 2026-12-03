// Which worktrees the VS Code windows running Lineage have open. This window writes its own file
// (see window-records.ts) when what it has open changes and once a minute, and deletes it when it
// closes. It reads the other windows' files when they change, when it gets focus, and once a
// minute, which is when files left by windows that crashed are found. It also tells when a
// worktree this window has open is deleted, such as from another window.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { isOn } from '../features';
import type { GitApi, Repository, RepositoryState } from '../git/vscode-git';
import { isInside } from '../git/worktrees';
import { log } from '../log';
import {
  HEARTBEAT_MS,
  type OpenWorktree,
  readRecords,
  recordsKey,
  removeRecordSync,
  type WindowRecord,
  writeRecord,
} from './window-records';

/** The setting that turns the Worktrees view on, and with it this window's file. */
export const WORKTREES_SETTING = 'lineage.views.worktrees.enabled';

/** Waits for a burst of edits or status updates to end before writing the file. */
const WRITE_DELAY_MS = 500;
const READ_DELAY_MS = 200;

export class OpenWindows implements vscode.Disposable {
  private readonly id = randomUUID();
  private readonly changed = new vscode.EventEmitter<void>();
  /** Fires when what the other windows have open changes. */
  readonly onDidChange = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watched = new Set<string>();
  /** Folders this window had open that were deleted, so each is reported once. */
  private readonly reported = new Set<string>();
  private others: WindowRecord[] = [];
  private othersKey = '[]';
  private writtenKey = '';
  private writeTimer: ReturnType<typeof setTimeout> | undefined;
  private readTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeat: ReturnType<typeof setInterval> | undefined;
  private disposed = false;

  constructor(
    private readonly dir: string,
    private readonly gitApi: GitApi,
  ) {
    const writeSoon = () => this.writeSoon();
    const readSoon = () => this.readSoon();
    for (const repository of gitApi.repositories) this.watch(repository);
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(dir), '*.json'),
    );
    this.disposables.push(
      this.changed,
      gitApi.onDidOpenRepository((repository) => {
        this.watch(repository);
        writeSoon();
      }),
      gitApi.onDidCloseRepository(writeSoon),
      // Also fires when a file's unsaved state changes.
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        if (document.uri.scheme === 'file') writeSoon();
      }),
      vscode.workspace.onDidSaveTextDocument(writeSoon),
      vscode.workspace.onDidCloseTextDocument(writeSoon),
      vscode.workspace.onDidChangeNotebookDocument(writeSoon),
      vscode.workspace.onDidSaveNotebookDocument(writeSoon),
      vscode.window.onDidChangeWindowState(({ focused }) => {
        if (focused) readSoon();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(WORKTREES_SETTING)) this.start();
      }),
      watcher,
      watcher.onDidCreate(readSoon),
      watcher.onDidChange(readSoon),
      watcher.onDidDelete(readSoon),
    );
    this.start();
  }

  /** The other windows' records, as last read. */
  get records(): readonly WindowRecord[] {
    return this.others;
  }

  /** Reads the other windows' files now. */
  async refresh(): Promise<readonly WindowRecord[]> {
    await this.read();
    return this.others;
  }

  /** The worktrees open in this window, with their changes as the Git extension counts them. */
  openHere(): { path: string; changes: number }[] {
    return this.gitApi.repositories.map((repository) => ({
      path: repository.rootUri.fsPath,
      changes: changeCount(repository.state),
    }));
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    clearTimeout(this.readTimer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  /** Writes this window's file while the Worktrees view is on, and deletes it when it's off. */
  private start(): void {
    if (!isOn(WORKTREES_SETTING)) {
      this.stop();
      return;
    }
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      void this.write(true);
      this.readSoon();
    }, HEARTBEAT_MS);
    void this.write(true).then(() => this.read());
  }

  private stop(): void {
    clearInterval(this.heartbeat);
    clearTimeout(this.writeTimer);
    this.heartbeat = undefined;
    this.writtenKey = '';
    try {
      removeRecordSync(this.dir, this.id);
    } catch (error) {
      log(`Couldn’t delete this window’s file: ${String(error)}`);
    }
  }

  private record(): WindowRecord {
    const worktrees: OpenWorktree[] = this.openHere().map((open) => ({ ...open, unsaved: 0 }));
    const count = (uri: vscode.Uri) => {
      if (uri.scheme !== 'file') return;
      // The deepest worktree that holds the file: a worktree's folder can be inside another's.
      let owner: OpenWorktree | undefined;
      for (const worktree of worktrees) {
        if (!isInside(uri.fsPath, worktree.path)) continue;
        if (!owner || worktree.path.length > owner.path.length) owner = worktree;
      }
      if (owner) owner.unsaved++;
    };
    for (const document of vscode.workspace.textDocuments) {
      if (document.isDirty) count(document.uri);
    }
    for (const notebook of vscode.workspace.notebookDocuments) {
      if (notebook.isDirty) count(notebook.uri);
    }
    return {
      id: this.id,
      pid: process.pid,
      name: vscode.workspace.name ?? '',
      updated: Date.now(),
      worktrees,
    };
  }

  private writeSoon(): void {
    if (!this.heartbeat) return;
    clearTimeout(this.writeTimer);
    this.writeTimer = setTimeout(() => void this.write(false), WRITE_DELAY_MS);
  }

  /** Writes this window's file when what it says has changed; always, for the heartbeat. */
  private async write(always: boolean): Promise<void> {
    if (this.disposed || !this.heartbeat) return;
    const record = this.record();
    const key = recordsKey([record]);
    if (!always && key === this.writtenKey) return;
    this.writtenKey = key;
    await writeRecord(this.dir, record).catch((error: unknown) => {
      this.writtenKey = '';
      log(`Couldn’t write this window’s file: ${String(error)}`);
    });
  }

  private readSoon(): void {
    clearTimeout(this.readTimer);
    this.readTimer = setTimeout(() => void this.read(), READ_DELAY_MS);
  }

  private async read(): Promise<void> {
    const records = await readRecords(this.dir).catch((): WindowRecord[] => []);
    if (this.disposed) return;
    this.others = records.filter((record) => record.id !== this.id);
    const key = recordsKey(this.others);
    if (key === this.othersKey) return;
    this.othersKey = key;
    this.changed.fire();
  }

  /**
   * Writes the file again when the repository's changes do, and tells when its folder is
   * deleted. The folder is watched from its parent too: when a folder is deleted, the events for
   * the files in it may not come.
   */
  private watch(repository: Repository): void {
    const root = repository.rootUri.fsPath;
    if (this.watched.has(root)) return;
    this.watched.add(root);
    const watchers = [
      vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(repository.rootUri, '.git'),
      ),
      vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(vscode.Uri.file(path.dirname(root)), path.basename(root)),
      ),
    ];
    this.disposables.push(repository.state.onDidChange(() => this.writeSoon()));
    for (const watcher of watchers) {
      this.disposables.push(
        watcher,
        watcher.onDidDelete(() => this.reportIfGone(root)),
      );
    }
  }

  private reportIfGone(root: string): void {
    setTimeout(() => {
      if (this.disposed || this.reported.has(root) || existsSync(root)) return;
      this.reported.add(root);
      const close = 'Close Window';
      void vscode.window
        .showWarningMessage(
          `The worktree ${path.basename(root)} was deleted. Its folder, ${root}, is gone.`,
          close,
        )
        .then((choice) => {
          if (choice === close) void vscode.commands.executeCommand('workbench.action.closeWindow');
        });
    }, READ_DELAY_MS);
  }
}

/** Files with uncommitted changes, as VS Code's Git extension lists them: each file once. */
export function changeCount(state: RepositoryState): number {
  const files = new Set<string>();
  const groups = [
    state.mergeChanges ?? [],
    state.indexChanges,
    state.workingTreeChanges,
    state.untrackedChanges ?? [],
  ];
  for (const group of groups) for (const change of group) files.add(change.uri.fsPath);
  return files.size;
}
