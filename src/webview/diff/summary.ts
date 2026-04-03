// Short descriptions of a diff for toolbars and file headers.
import type { Change, DiffResult, DiffViewData, DiffViewSettings } from '../../protocol/messages';
import { plural } from '../../protocol/text';
import { endingChanges } from './lines';

export function modeLabel(result: DiffResult): string {
  return result.mode === 'structure' ? 'Structure diff' : 'Line diff';
}

export function modeTooltip(result: DiffResult): string {
  const timing = `Computed in ${result.durationMs.toFixed(0)} ms.`;
  if (result.mode === 'structure') return `Compared the code's syntax trees. ${timing}`;
  const reasons = {
    'unsupported-language': 'There is no grammar for this language yet.',
    'syntax-errors': 'One of the versions has syntax errors.',
    'too-large': 'The file is too large for the structure diff.',
  };
  const reason = result.fallbackReason ? reasons[result.fallbackReason] : '';
  return `Compared lines, then words. ${reason} ${timing}`;
}

/** Such as "2 changed, 1 added · 3 formatting hidden". */
export function summarize(data: DiffViewData, settings: DiffViewSettings): string {
  const changes: Change[] = data.result.changes;
  const formatting = changes.filter((c) => c.formatting).length;
  const counts = { moved: 0, updated: 0, added: 0, removed: 0 };
  for (const change of changes) if (!change.formatting) counts[change.kind]++;
  const endings = endingChanges(data, settings).after.length;
  const parts = [
    counts.moved && `${counts.moved} moved`,
    counts.updated && `${counts.updated} changed`,
    counts.added && `${counts.added} added`,
    counts.removed && `${counts.removed} removed`,
    endings && plural(endings, 'line ending'),
  ].filter(Boolean);
  const main = parts.length ? parts.join(', ') : 'No code changes';
  if (formatting === 0) return main;
  return `${main} · ${formatting} formatting ${settings.showFormatting ? 'shown' : 'hidden'}`;
}

/** "Line endings: CRLF → LF", noting whether they're ignored. Undefined when they're the same. */
export function lineEndingNote(result: DiffResult, settings: DiffViewSettings): string | undefined {
  if (!result.lineEndings) return undefined;
  const { before, after } = result.lineEndings;
  return `Line endings: ${before} → ${after}${settings.ignoreLineEndings ? ' (ignored)' : ''}`;
}
