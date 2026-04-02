import { useState } from 'react';
import type { GraphCommitDetails, GraphRef } from '../../protocol/messages';
import { graphDetailsSplit } from '../../protocol/pane-sizes';
import { linkedPieces, messageRanges, type TextRange } from '../changes/message';
import { Sash } from '../shared/Sash';
import { postMessage } from '../shared/vscode-api';
import { RefLabels } from './GraphRow';

const STATUS_NAMES: Record<string, string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
};

/** Part of the message, with issue IDs as links. */
function LinkedText({ details, range }: { details: GraphCommitDetails; range: TextRange }) {
  let at = range.start;
  return linkedPieces(details.message, range, details.messageLinks).map((piece) => {
    const key = at;
    at += piece.text.length;
    return piece.url ? (
      <a key={key} className="graph-link" href={piece.url} title={piece.url}>
        {piece.text}
      </a>
    ) : (
      <span key={key}>{piece.text}</span>
    );
  });
}

/** How many branches are named before "Show all". */
const BRANCHES_SHOWN = 4;

interface Props {
  details: GraphCommitDetails | undefined;
  refs: readonly GraphRef[];
  root: string;
  color: string;
}

/**
 * The selected commit: its changed files, then its message and details, with a line between them
 * to drag.
 */
export function GraphDetails({ details, refs, root, color }: Props) {
  const [allBranches, setAllBranches] = useState(false);
  if (!details) {
    return (
      <aside className="graph-details empty">
        <p className="muted">Select a commit to see its changes.</p>
      </aside>
    );
  }
  const { summary, body } = messageRanges(details.message);
  const branches = allBranches ? details.branches : details.branches.slice(0, BRANCHES_SHOWN);
  const merge = details.parents.length > 1;
  return (
    <aside className="graph-details">
      <section className="graph-files" aria-label="Changed files">
        <div className="graph-section-title">
          {details.files.length === 1 ? '1 file' : `${details.files.length} files`}
          {merge && <span className="muted"> · compared with the first parent</span>}
        </div>
        {details.files.map((file, index) => {
          const slash = file.path.lastIndexOf('/');
          return (
            <button
              key={file.path}
              type="button"
              className="graph-file"
              title={`${STATUS_NAMES[file.status] ?? file.status}: ${file.previousPath ? `${file.previousPath} → ` : ''}${file.path}. Click to open the change.`}
              onClick={() => postMessage({ type: 'graphOpenFile', sha: details.sha, index })}
            >
              <span className={`file-status status-${file.status}`}>{file.status}</span>
              <span className="graph-file-name">{file.path.slice(slash + 1)}</span>
              {slash > 0 && (
                <span className="muted graph-file-dir">{file.path.slice(0, slash)}</span>
              )}
            </button>
          );
        })}
      </section>
      <Sash
        className="graph-details-split-sash"
        size="graphDetailsSplit"
        label="Height of the changed files"
        orientation="horizontal"
        measure={(y, sash) => {
          const details = sash.parentElement?.getBoundingClientRect();
          return details ? graphDetailsSplit(y - details.top, details.height) : 0.5;
        }}
      />
      <section className="graph-commit" aria-label="Commit">
        <p className="graph-commit-summary">
          <LinkedText details={details} range={summary} />
        </p>
        {body.end > body.start && (
          <p className="graph-commit-body">
            <LinkedText details={details} range={body} />
          </p>
        )}
        <p className="graph-commit-meta">
          <code>{details.sha.slice(0, 8)}</code> {details.author}{' '}
          <span className="muted">&lt;{details.authorEmail}&gt;</span> on {details.date}
        </p>
        {details.separateCommit && (
          <p className="muted graph-commit-meta">{details.separateCommit}</p>
        )}
        {refs.length > 0 && (
          <p className="graph-commit-meta">
            <RefLabels refs={refs} root={root} color={color} tagNames />
          </p>
        )}
        <p className="graph-commit-meta">
          {details.branches.length === 0
            ? 'In no branch'
            : `In ${details.branches.length === 1 ? '1 branch' : `${details.branches.length} branches`}: ${branches.join(', ')}`}
          {!allBranches && details.branches.length > BRANCHES_SHOWN && (
            <>
              …{' '}
              <button type="button" className="link-button" onClick={() => setAllBranches(true)}>
                Show all
              </button>
            </>
          )}
        </p>
        <p className="graph-commit-actions">
          <button
            type="button"
            className="link-button"
            onClick={() => postMessage({ type: 'graphOpenCommit', sha: details.sha })}
          >
            Open Commit Page
          </button>
        </p>
      </section>
    </aside>
  );
}
