// Plain-text rendering of a diff result, for tests and the command-line tool.
import type { Change, DiffResult, TextRange } from './api';
import { splitLines } from './text';

export function formatDiff(
  result: Omit<DiffResult, 'durationMs'>,
  before: string,
  after: string,
): string {
  const header = [`mode: ${result.mode}`];
  if (result.fallbackReason) header.push(`fallback: ${result.fallbackReason}`);
  if (result.lineEndings)
    header.push(`line endings: ${result.lineEndings.before} → ${result.lineEndings.after}`);

  const beforePositions = new Positions(before);
  const afterPositions = new Positions(after);
  const lines = result.changes.flatMap((change) => [
    formatChange(change, before, after, beforePositions, afterPositions),
    // The words that differ inside an update, indented under it.
    ...(change.parts ?? []).map(
      (part) => `  ${formatChange(part, before, after, beforePositions, afterPositions)}`,
    ),
  ]);
  return `${header.join(', ')}\n${lines.join('\n')}${lines.length ? '\n' : ''}`;
}

function formatChange(
  change: Change,
  before: string,
  after: string,
  beforePositions: Positions,
  afterPositions: Positions,
): string {
  const kind = `${change.kind}${change.formatting ? ' (formatting)' : ''}`.padEnd(22);
  const where = `${beforePositions.format(change.before).padEnd(13)} → ${afterPositions.format(change.after).padEnd(13)}`;
  const beforeText = change.before && snippet(before, change.before);
  const afterText = change.after && snippet(after, change.after);
  let what: string;
  if (change.kind === 'updated') what = `${beforeText} → ${afterText}`;
  else if (change.kind === 'moved') what = beforeText ?? '';
  else what = beforeText ?? afterText ?? '';
  return `${kind}${where}  ${what}`.trimEnd();
}

function snippet(text: string, range: TextRange, maxLength = 50): string {
  const flat = text.slice(range.start, range.end).replace(/\s+/g, ' ').trim();
  const short = flat.length > maxLength ? `${flat.slice(0, maxLength - 1)}…` : flat;
  return JSON.stringify(short);
}

/** Converts offsets to 1-based line:column. */
class Positions {
  private readonly starts: number[];

  constructor(text: string) {
    this.starts = splitLines(text).starts;
  }

  format(range: TextRange | undefined): string {
    if (!range) return '—';
    const start = this.at(range.start);
    const end = this.at(range.end);
    return start.line === end.line
      ? `${start.line}:${start.column}-${end.column}`
      : `${start.line}:${start.column}-${end.line}:${end.column}`;
  }

  private at(offset: number): { line: number; column: number } {
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - (this.starts[lo] ?? 0) + 1 };
  }
}
