import type { MergeInfo, MergeView } from '../../protocol/messages';
import { parentName, plural, shortSha } from '../../protocol/text';
import { postMessage } from '../shared/vscode-api';

/** "First parent", "Second parent", …, "Parent 6". */
function parentLabel(index: number): string {
  const name = parentName(index);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function fileCount(count: number): string {
  return plural(count, 'file');
}

/** What the page shows now, in a sentence. */
function viewNote(merge: MergeInfo): string {
  if (merge.view === 'resolutions') {
    return `Only the ${fileCount(merge.resolvedCount)} where the merge differs from every parent, each compared with every parent.`;
  }
  const parent = merge.parents[merge.view];
  const resolved =
    merge.resolvedCount > 0
      ? ` The merge resolved ${fileCount(merge.resolvedCount)}, marked “resolved”.`
      : '';
  return `What changed from the ${parentName(merge.view)} (${parent ? shortSha(parent.sha) : ''}) to the merge.${resolved}`;
}

/**
 * A merge commit's comparisons: with each parent, or only the files the merge resolved (like
 * `git show --cc`).
 */
export function MergeChooser({ merge }: { merge: MergeInfo }) {
  const choose = (view: MergeView) => {
    if (view !== merge.view) postMessage({ type: 'mergeView', view });
  };
  return (
    <div className="merge-chooser">
      <div className="merge-buttons">
        <span className="muted">Compare with:</span>
        {merge.parents.map((parent, index) => (
          <button
            key={parent.sha}
            type="button"
            className="merge-button"
            aria-pressed={merge.view === index}
            title={`${shortSha(parent.sha)} · ${parent.summary}`}
            onClick={() => choose(index)}
          >
            {parentLabel(index)} <span className="hash">{shortSha(parent.sha)}</span>
          </button>
        ))}
        <button
          type="button"
          className="merge-button"
          aria-pressed={merge.view === 'resolutions'}
          disabled={merge.resolvedCount === 0}
          title={
            merge.resolvedCount === 0
              ? 'Every change came from one parent or the other: the merge resolved no conflicts.'
              : 'Only the files where the merge differs from every parent (resolved conflicts, and edits made during the merge), each compared with every parent'
          }
          onClick={() => choose('resolutions')}
        >
          Conflict resolutions ({merge.resolvedCount})
        </button>
      </div>
      <p className="muted merge-note">{viewNote(merge)}</p>
    </div>
  );
}
