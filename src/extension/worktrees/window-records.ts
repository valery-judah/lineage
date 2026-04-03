// Files in which each VS Code window running Lineage lists the worktrees it has open, with their
// uncommitted and unsaved files. Git doesn't know which window has a worktree open, so windows
// share that through these files: one file per window, which only that window writes, in a
// folder that all windows of a VS Code profile share. No VS Code imports, so it can be tested.

import { rmSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { samePath } from '../git/worktrees';

export interface WindowRecord {
  /** Made anew each time a window's extension host starts. */
  id: string;
  /** The process number of the window's extension host. */
  pid: number;
  /** The window's name: its folder's or workspace's name. */
  name: string;
  /** When the window last wrote its file, in milliseconds since 1970. */
  updated: number;
  worktrees: OpenWorktree[];
}

export interface OpenWorktree {
  /** The worktree's folder. */
  path: string;
  /** Files with uncommitted changes, as VS Code's Git extension counts them. */
  changes: number;
  /** Files with edits the window hasn't saved. */
  unsaved: number;
}

/** How often a window writes its file again, to show it's still running. */
export const HEARTBEAT_MS = 60_000;

/** A file not written for this long is left out: its window may be stuck or gone. */
export const STALE_MS = 5 * 60_000;

/** A file this old is deleted, even when its process number is in use again. */
const ABANDONED_MS = 24 * 60 * 60_000;

function fileOf(dir: string, id: string): string {
  return path.join(dir, `${id}.json`);
}

/**
 * Writes the window's file. It's written to a file of its own first and then renamed, so another
 * window never reads half of it.
 */
export async function writeRecord(dir: string, record: WindowRecord): Promise<void> {
  await mkdir(dir, { recursive: true });
  const file = fileOf(dir, record.id);
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(record));
  await rename(temporary, file);
}

/** Deletes the window's file. Synchronous, for when the extension host is shutting down. */
export function removeRecordSync(dir: string, id: string): void {
  rmSync(fileOf(dir, id), { force: true });
}

/**
 * The files of the windows that are running. A file whose process has ended was left by a window
 * that closed without deleting it, such as after a crash: it's deleted. A file older than
 * STALE_MS is left out but kept, as its window may only be asleep.
 */
export async function readRecords(
  dir: string,
  now = Date.now(),
  running: (pid: number) => boolean = processRunning,
): Promise<WindowRecord[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const records: WindowRecord[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const record = name.endsWith('.json')
      ? parseRecord(await readFile(file, 'utf8').catch(() => ''))
      : undefined;
    if (!record) {
      // A file a window didn't finish writing, or isn't ours to read: deleted once it's old.
      const info = await stat(file).catch(() => undefined);
      if (info && now - info.mtimeMs > ABANDONED_MS) await rm(file, { force: true });
      continue;
    }
    const age = now - record.updated;
    if (!running(record.pid) || age > ABANDONED_MS) {
      await rm(file, { force: true });
      continue;
    }
    if (age <= STALE_MS) records.push(record);
  }
  return records;
}

/** Reads a window's file, or undefined when it isn't one. */
export function parseRecord(text: string): WindowRecord | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Partial<WindowRecord>;
  if (
    typeof record.id !== 'string' ||
    typeof record.pid !== 'number' ||
    typeof record.updated !== 'number' ||
    !Array.isArray(record.worktrees)
  ) {
    return undefined;
  }
  const worktrees = record.worktrees.filter(
    (worktree): worktree is OpenWorktree =>
      !!worktree &&
      typeof worktree.path === 'string' &&
      typeof worktree.changes === 'number' &&
      typeof worktree.unsaved === 'number',
  );
  return {
    id: record.id,
    pid: record.pid,
    name: typeof record.name === 'string' ? record.name : '',
    updated: record.updated,
    worktrees,
  };
}

/**
 * True while a process with this number runs as this user. A window that crashed leaves its file
 * behind, and its process is gone.
 */
export function processRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // ESRCH: no such process. EPERM: another user's process, so not one of our windows.
    return false;
  }
}

/** The windows that have the worktree open, with what each has open there. */
export function windowsWith(
  records: readonly WindowRecord[],
  folder: string,
): { record: WindowRecord; worktree: OpenWorktree }[] {
  const found: { record: WindowRecord; worktree: OpenWorktree }[] = [];
  for (const record of records) {
    const worktree = record.worktrees.find((open) => samePath(open.path, folder));
    if (worktree) found.push({ record, worktree });
  }
  return found;
}

/** What the records say, without the times they were written, to tell when that changes. */
export function recordsKey(records: readonly WindowRecord[]): string {
  return JSON.stringify(
    [...records]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(({ updated: _updated, ...rest }) => rest),
  );
}
