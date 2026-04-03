import { useEffect, useState } from 'react';
import type {
  ConflictFileInfo,
  ConflictSideAction,
  ConflictsViewData,
  OperationKind,
} from '../../protocol/messages';
import { conflictsHeading, sideName } from '../../protocol/text';
import { onMessage, postMessage } from '../shared/vscode-api';

const CONTINUE_LABELS: Record<OperationKind, string> = {
  merge: 'Commit Merge',
  rebase: 'Continue Rebase',
  'cherry-pick': 'Continue Cherry-Pick',
  revert: 'Continue Revert',
};

const ABORT_LABELS: Record<OperationKind, string> = {
  merge: 'Abort Merge',
  rebase: 'Abort Rebase',
  'cherry-pick': 'Abort Cherry-Pick',
  revert: 'Abort Revert',
};

const ACTION_LABELS: Record<ConflictSideAction, string> = {
  modified: 'Modified',
  added: 'Added',
  deleted: 'Deleted',
};

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/** "2 conflicts, 1 change", or why the file can't be merged here. */
function conflictText(file: ConflictFileInfo): string {
  if (file.ours === 'deleted' || file.theirs === 'deleted') return 'Deleted on one side';
  if (file.conflicts === undefined) return 'Binary or too large';
  const parts = [plural(file.conflicts, 'conflict')];
  if (file.changes) parts.push(plural(file.changes, 'change'));
  return parts.join(', ');
}

function splitPath(path: string): { name: string; folder: string } {
  const slash = path.lastIndexOf('/');
  return slash < 0
    ? { name: path, folder: '' }
    : { name: path.slice(slash + 1), folder: path.slice(0, slash) };
}

/** The conflicts page: the files Git couldn't merge, and Continue / Abort. */
export function ConflictsApp() {
  const [data, setData] = useState<ConflictsViewData>();

  useEffect(() => {
    const stop = onMessage((message) => {
      if (message.type === 'showConflicts') setData(message.data);
    });
    postMessage({ type: 'ready' });
    return stop;
  }, []);

  if (!data) return <p className="status">Loading…</p>;
  const { operation, files, ours, theirs } = data;
  const simpleFiles = files.filter(
    (file) => file.conflicts !== undefined && file.conflicts > 0 && file.simple === file.conflicts,
  ).length;

  return (
    <div className="conflicts-page">
      <header className="conflicts-header">
        <h1>{conflictsHeading(data, files.length) ?? 'Nothing to merge'}</h1>
        <p className="muted">
          {files.length > 0
            ? `${plural(files.length, 'file')} with conflicts. Open a file to merge it block by block, or take one side’s version of the whole file.`
            : operation
              ? `Every conflict is resolved. ${CONTINUE_LABELS[operation.kind]} to finish.`
              : `No merge, rebase, cherry-pick, or revert is in progress in ${data.repository}.`}
        </p>
      </header>
      {files.length > 0 && ours && theirs && (
        <table className="conflicts-table">
          <thead>
            <tr>
              <th>File</th>
              <th title={ours.detail}>Yours ({sideName(ours)})</th>
              <th title={theirs.detail}>Theirs ({sideName(theirs)})</th>
              <th>Blocks</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {files.map((file) => {
              const { name, folder } = splitPath(file.path);
              const mergeable = file.conflicts !== undefined;
              return (
                <tr key={file.path} onDoubleClick={() => mergeable && open(file.path)}>
                  <td className="conflict-path" title={file.path}>
                    {name}
                    {folder && <span className="muted"> {folder}</span>}
                  </td>
                  <td>{ACTION_LABELS[file.ours]}</td>
                  <td>{ACTION_LABELS[file.theirs]}</td>
                  <td
                    className="muted"
                    title={
                      file.simple
                        ? `Lineage can merge ${file.simple === file.conflicts ? 'every conflict' : plural(file.simple, 'conflict')} of this file by itself`
                        : undefined
                    }
                  >
                    {conflictText(file)}
                    {file.simple ? ` (${file.simple} simple)` : ''}
                  </td>
                  <td className="row-actions">
                    <button
                      type="button"
                      className="page-button primary"
                      disabled={!mergeable}
                      title={
                        mergeable
                          ? 'Open the merge tool for this file'
                          : 'This file can’t be merged block by block; take one side’s version'
                      }
                      onClick={() => open(file.path)}
                    >
                      Merge…
                    </button>
                    <button
                      type="button"
                      className="page-button"
                      title={sideTitle(file.ours, ours.detail)}
                      onClick={() => accept(file.path, 'ours')}
                    >
                      Accept Yours
                    </button>
                    <button
                      type="button"
                      className="page-button"
                      title={sideTitle(file.theirs, theirs.detail)}
                      onClick={() => accept(file.path, 'theirs')}
                    >
                      Accept Theirs
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {(operation || files.length > 0) && (
        <footer className="conflicts-footer">
          {files.length > 0 && (
            <button
              type="button"
              className="page-button"
              disabled={simpleFiles === 0}
              title="Merge every file whose conflicts are all simple (the two sides changed different words, or different imports), and mark it resolved"
              onClick={() => postMessage({ type: 'resolveSimple' })}
            >
              ✦ Resolve Simple Conflicts{simpleFiles > 0 ? ` (${plural(simpleFiles, 'file')})` : ''}
            </button>
          )}
          <span className="grow" />
          {(operation?.kind === 'rebase' || operation?.kind === 'cherry-pick') && (
            <button
              type="button"
              className="page-button"
              title={`Leave out ${theirs?.detail ?? 'this commit'} and go on with the next commit`}
              onClick={() => postMessage({ type: 'skipCommit' })}
            >
              Skip This Commit
            </button>
          )}
          {operation && (
            <>
              <button
                type="button"
                className="page-button"
                onClick={() => postMessage({ type: 'abortOperation' })}
              >
                {ABORT_LABELS[operation.kind]}
              </button>
              <button
                type="button"
                className="page-button primary"
                disabled={files.length > 0}
                title={files.length > 0 ? 'Resolve every file first' : undefined}
                onClick={() => postMessage({ type: 'continueOperation' })}
              >
                {CONTINUE_LABELS[operation.kind]}
              </button>
            </>
          )}
        </footer>
      )}
    </div>
  );
}

function open(path: string): void {
  postMessage({ type: 'openConflict', path });
}

function accept(path: string, side: 'ours' | 'theirs'): void {
  postMessage({ type: 'acceptSide', path, side });
}

function sideTitle(action: ConflictSideAction, detail: string): string {
  return action === 'deleted'
    ? `Delete the file, as ${detail} did`
    : `Use the whole file from ${detail}`;
}
