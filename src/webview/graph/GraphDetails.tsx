import { Fragment, useState } from 'react';
import type { GraphCommitDetails, GraphRef } from '../../protocol/messages';
import { graphDetailsSplit } from '../../protocol/pane-sizes';
import { plural } from '../../protocol/text';
import { linkedPieces, messageRanges, type TextRange } from '../changes/message';
import { LinkButton } from '../shared/buttons';
import { PathLabel, StatusLetter, statusWord } from '../shared/files';
import { Hash, Person, RefPill, When } from '../shared/names';
import { Sash } from '../shared/Sash';
import { postMessage } from '../shared/vscode-api';
import { RefLabels } from './GraphRow';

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
}

/**
 * The selected commit: its changed files, then its message and details, with a line between them
 * to drag.
 */
export function GraphDetails({ details, refs, root }: Props) {
  const [allBranches, setAllBranches] = useState(false);
  if (!details) {
    return (
      <aside className="graph-details empty">
        <p className="status">Select a commit to see its changes.</p>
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
          {plural(details.files.length, 'file')}
          {merge && <span className="muted"> · compared with the first parent</span>}
        </div>
        {details.files.map((file, index) => {
          const title = `${statusWord(file.status)}: ${file.previousPath ? `${file.previousPath} → ` : ''}${file.path}. Click to open the change.`;
          return (
            <button
              key={file.path}
              type="button"
              className="graph-file"
              title={title}
              onClick={() => postMessage({ type: 'graphOpenFile', sha: details.sha, index })}
            >
              <StatusLetter status={file.status} />
              <PathLabel path={file.path} previousPath={file.previousPath} title={title} />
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
          <Hash
            sha={details.sha}
            onCopy={() => postMessage({ type: 'graphCopySha', sha: details.sha })}
          />
          <span className="muted"> · </span>
          <Person name={details.author} email={details.authorEmail} />
          <span className="muted"> · </span>
          <When ago={details.ago} date={details.date} exact />
        </p>
        {details.separateCommit && (
          <p className="muted graph-commit-meta">{details.separateCommit}</p>
        )}
        {refs.length > 0 && (
          <p className="graph-commit-meta">
            <RefLabels refs={refs} root={root} tagNames />
          </p>
        )}
        <p className="graph-commit-meta">
          {details.branches.length === 0
            ? 'In no branch'
            : `In ${plural(details.branches.length, 'branch', 'branches')}:`}
          {branches.map((branch) => (
            <Fragment key={`${branch.kind}:${branch.name}`}>
              {' '}
              <RefPill kind={branch.kind} name={branch.name} current={branch.current === true} />
            </Fragment>
          ))}
          {!allBranches && details.branches.length > BRANCHES_SHOWN && (
            <>
              {' '}
              <LinkButton onClick={() => setAllBranches(true)}>Show all</LinkButton>
            </>
          )}
        </p>
        <p className="graph-commit-actions">
          <LinkButton onClick={() => postMessage({ type: 'graphOpenCommit', sha: details.sha })}>
            Open Commit Page
          </LinkButton>
        </p>
      </section>
    </aside>
  );
}
