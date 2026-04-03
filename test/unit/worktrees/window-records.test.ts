import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parseRecord,
  processRunning,
  readRecords,
  recordsKey,
  STALE_MS,
  type WindowRecord,
  windowsWith,
  writeRecord,
} from '../../../src/extension/worktrees/window-records';

let dir: string;
// Files' own times are real, so the records are written now too.
const now = Date.now();

function record(id: string, overrides: Partial<WindowRecord> = {}): WindowRecord {
  return {
    id,
    pid: 100,
    name: id,
    updated: now,
    worktrees: [{ path: `/work/${id}`, changes: 1, unsaved: 0 }],
    ...overrides,
  };
}

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'lineage-windows-')), 'windows');
});

afterEach(() => {
  rmSync(join(dir, '..'), { recursive: true, force: true });
});

describe('writeRecord and readRecords', () => {
  it('reads back what windows wrote, leaving no temporary files', async () => {
    await writeRecord(dir, record('a'));
    await writeRecord(dir, record('b', { name: 'second' }));
    const records = await readRecords(dir, now, () => true);
    expect(records.map((each) => each.name).sort()).toEqual(['a', 'second']);
    expect(readdirSync(dir).sort()).toEqual(['a.json', 'b.json']);
  });

  it('deletes the file of a window whose process has ended', async () => {
    await writeRecord(dir, record('crashed', { pid: 7 }));
    await writeRecord(dir, record('running', { pid: 8 }));
    const records = await readRecords(dir, now, (pid) => pid === 8);
    expect(records.map((each) => each.id)).toEqual(['running']);
    expect(existsSync(join(dir, 'crashed.json'))).toBe(false);
  });

  it('leaves out a file not written for a while, but keeps it', async () => {
    await writeRecord(dir, record('asleep', { updated: now - STALE_MS - 1 }));
    expect(await readRecords(dir, now, () => true)).toEqual([]);
    expect(existsSync(join(dir, 'asleep.json'))).toBe(true);
  });

  it('deletes a file a day old, even when its process number is in use', async () => {
    await writeRecord(dir, record('old', { updated: now - 25 * 60 * 60_000 }));
    expect(await readRecords(dir, now, () => true)).toEqual([]);
    expect(existsSync(join(dir, 'old.json'))).toBe(false);
  });

  it('skips files that aren’t records, and deletes them once they’re a day old', async () => {
    await writeRecord(dir, record('good'));
    writeFileSync(join(dir, 'half.json'), '{"id": "half", "pid":');
    writeFileSync(join(dir, 'left.json.123.tmp'), '{}');
    const dayAgo = (now - 25 * 60 * 60_000) / 1000;
    utimesSync(join(dir, 'left.json.123.tmp'), dayAgo, dayAgo);
    const records = await readRecords(dir, now, () => true);
    expect(records.map((each) => each.id)).toEqual(['good']);
    expect(readdirSync(dir).sort()).toEqual(['good.json', 'half.json']);
  });

  it('reads no records from a folder that isn’t there', async () => {
    expect(await readRecords(join(dir, 'none'), now, () => true)).toEqual([]);
  });
});

describe('parseRecord', () => {
  it('keeps the well-formed worktrees and drops a record without its fields', () => {
    const text = JSON.stringify({
      id: 'a',
      pid: 1,
      updated: 2,
      worktrees: [{ path: '/w', changes: 0, unsaved: 1 }, { path: 3 }, null],
    });
    expect(parseRecord(text)).toEqual({
      id: 'a',
      pid: 1,
      name: '',
      updated: 2,
      worktrees: [{ path: '/w', changes: 0, unsaved: 1 }],
    });
    expect(parseRecord('{"id": "a"}')).toBeUndefined();
    expect(parseRecord('not json')).toBeUndefined();
  });
});

describe('processRunning', () => {
  it('tells a running process from one that has ended', () => {
    expect(processRunning(process.pid)).toBe(true);
    const ended = spawnSync(process.execPath, ['-e', '']).pid;
    expect(processRunning(ended)).toBe(false);
  });
});

describe('windowsWith and recordsKey', () => {
  it('finds the windows that have a worktree open', () => {
    const records = [
      record('a'),
      record('b', { worktrees: [{ path: '/work/a', changes: 2, unsaved: 3 }] }),
      record('c'),
    ];
    expect(
      windowsWith(records, '/work/a/').map(({ record, worktree }) => [record.id, worktree.unsaved]),
    ).toEqual([
      ['a', 0],
      ['b', 3],
    ]);
  });

  it('changes when what a window has open changes, not when it only wrote again', () => {
    const before = recordsKey([record('a'), record('b')]);
    expect(recordsKey([record('b', { updated: now + 60_000 }), record('a')])).toBe(before);
    expect(
      recordsKey([
        record('a', { worktrees: [{ path: '/work/a', changes: 2, unsaved: 0 }] }),
        record('b'),
      ]),
    ).not.toBe(before);
  });
});
