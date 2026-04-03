import { useEffect, useState } from 'react';
import type {
  ConflictFileInfo,
  ConflictSideAction,
  ConflictsViewData,
  OperationKind,
} from '../../protocol/messages';
import {
  capitalize,
  conflictsHeadingParts,
  joinFacts,
  operationStep,
  plural,
} from '../../protocol/text';
import { Button } from '../shared/buttons';
import { PathLabel, StatusLetter } from '../shared/files';
import { onMessage, postMessage } from '../shared/vscode-api';
import { HeadingParts, SideAction, SideName } from './sides';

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

/** "2 conflicts, 1 change", or why the file can't be merged here. */
function conflictText(file: ConflictFileInfo): string {
  if (file.ours === 'deleted' || file.theirs === 'deleted') return 'Deleted on one side';
  if (file.conflicts === undefined) return 'Binary or too large';
  const parts = [plural(file.conflicts, 'conflict')];
  if (file.changes) parts.push(plural(file.changes, 'change'));
  return parts.join(', ');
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
  const heading = conflictsHeadingParts(data, files.length);
  const step = operation && operationStep(operation);
  const simpleFiles = files.filter(
    (file) => file.conflicts !== undefined && file.conflicts > 0 && file.simple === file.conflicts,
  ).length;

  return (
    <div className="conflicts-page">
      <header className="conflicts-header">
        <h1>{heading ? <HeadingParts parts={heading} /> : 'Nothing to merge'}</h1>
        {(step || files.length > 0) && (
          <p className="muted">
            {joinFacts(
              step && capitalize(step),
              files.length > 0 && `${plural(files.length, 'file')} with conflicts`,
            )}
          </p>
        )}
        {files.length === 0 && (
          <p className="muted">
            {operation
              ? `Every conflict is resolved. ${CONTINUE_LABELS[operation.kind]} to finish.`
              : `No merge, rebase, cherry-pick, or revert is in progress in ${data.repository}.`}
          </p>
        )}
      </header>
      {files.length > 0 && ours && theirs && (
        <div className="conflicts-table-frame">
          <table className="conflicts-table">
            <thead>
              <tr>
                <th>File</th>
                <th title={ours.detail}>
                  Yours <SideName side={ours} brief />
                </th>
                <th title={theirs.detail}>
                  Theirs <SideName side={theirs} brief />
                </th>
                <th>Blocks</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {files.map((file) => {
                const mergeable = file.conflicts !== undefined;
                return (
                  <tr key={file.path} onDoubleClick={() => mergeable && open(file.path)}>
                    <td>
                      <span className="conflict-file">
                        <StatusLetter status="!" />
                        <PathLabel path={file.path} />
                      </span>
                    </td>
                    <td>
                      <SideAction action={file.ours} />
                    </td>
                    <td>
                      <SideAction action={file.theirs} />
                    </td>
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
                    <td>
                      <div className="row-actions">
                        <Button
                          primary
                          disabled={!mergeable}
                          title={
                            mergeable
                              ? 'Open the merge tool for this file'
                              : 'This file can’t be merged block by block; take one side’s version'
                          }
                          onClick={() => open(file.path)}
                        >
                          Merge…
                        </Button>
                        <Button
                          title={sideTitle(file.ours, ours.detail)}
                          onClick={() => accept(file.path, 'ours')}
                        >
                          Accept Yours
                        </Button>
                        <Button
                          title={sideTitle(file.theirs, theirs.detail)}
                          onClick={() => accept(file.path, 'theirs')}
                        >
                          Accept Theirs
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(operation || files.length > 0) && (
        <footer className="conflicts-footer">
          {files.length > 0 && (
            <Button
              disabled={simpleFiles === 0}
              title="Merge every file whose conflicts are all simple (the two sides changed different words, or different imports), and mark it resolved"
              onClick={() => postMessage({ type: 'resolveSimple' })}
            >
              ✦ Resolve Simple Conflicts{simpleFiles > 0 ? ` (${plural(simpleFiles, 'file')})` : ''}
            </Button>
          )}
          <span className="grow" />
          {(operation?.kind === 'rebase' || operation?.kind === 'cherry-pick') && (
            <Button
              title={`Leave out ${theirs?.detail ?? 'this commit'} and go on with the next commit`}
              onClick={() => postMessage({ type: 'skipCommit' })}
            >
              Skip This Commit
            </Button>
          )}
          {operation && (
            <>
              <Button onClick={() => postMessage({ type: 'abortOperation' })}>
                {ABORT_LABELS[operation.kind]}
              </Button>
              <Button
                primary
                disabled={files.length > 0}
                title={files.length > 0 ? 'Resolve every file first' : undefined}
                onClick={() => postMessage({ type: 'continueOperation' })}
              >
                {CONTINUE_LABELS[operation.kind]}
              </Button>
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
