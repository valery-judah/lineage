import { type KeyboardEvent, type Ref, useImperativeHandle, useRef } from 'react';
import type { ChangesListData, CommitDraft, CommitScope } from '../../protocol/messages';
import { plural } from '../../protocol/text';
import { LinkButton, SplitButton } from '../shared/buttons';
import { Notice } from '../shared/Notice';
import { Hash } from '../shared/names';
import { IconButton } from '../shared/toolbar';
import { postMessage } from '../shared/vscode-api';
import { commitButton, commitCounts } from './commit-button';

const COMMIT_KEYS = /mac/i.test(navigator.platform) ? '⌘Enter' : 'Ctrl+Enter';

export interface CommitBoxHandle {
  focus(): void;
}

/** The message box and the commit button, at the top of the Changes view. */
export function CommitBox({
  data,
  draft,
  selected,
  onChange,
  ref,
}: {
  data: ChangesListData;
  draft: CommitDraft;
  /** The selected files, as `listedFileId` names them. */
  selected: ReadonlySet<string>;
  onChange(draft: CommitDraft): void;
  ref: Ref<CommitBoxHandle>;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus() }), []);

  const { root, lastCommit, conflicts, running, branch } = data;
  const amending = draft.amend && lastCommit !== undefined;
  const counts = commitCounts(data.files, selected, data.trackedOnly);
  const { scope, label, title } = commitButton(counts, data, draft.amend);
  const blocked = running || conflicts > 0 || scope === undefined;
  const files = [...selected];

  const commit = (what: CommitScope) =>
    postMessage({ type: 'commit', root, scope: what, files, draft });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (scope && !blocked) commit(scope);
  };

  return (
    <div className="commit-box">
      <textarea
        ref={box}
        className="commit-message"
        rows={1}
        aria-label="Commit message"
        placeholder={
          amending
            ? 'Message (leave it empty to keep the commit’s own)'
            : `Message (${COMMIT_KEYS} to commit${branch ? ` on ${branch}` : ''})`
        }
        value={draft.message}
        readOnly={running}
        onChange={(event) => onChange({ ...draft, message: event.target.value })}
        onKeyDown={onKeyDown}
      />
      {amending && (
        <div className="commit-amending">
          <span className="commit-amending-what" title={lastCommit.subject}>
            Amending <Hash sha={lastCommit.sha} /> {lastCommit.subject}
          </span>
          <IconButton
            icon="close"
            title="Cancel Amend"
            disabled={running}
            onClick={() => onChange({ ...draft, amend: false })}
          />
        </div>
      )}
      <SplitButton
        icon={running ? 'loading' : 'check'}
        spinning={running}
        title={conflicts > 0 ? 'Resolve the conflicts first' : title}
        disabled={blocked}
        menuTitle="More Commit Actions…"
        menuDisabled={running || conflicts > 0}
        // The `when` conditions of the menu in package.json use these names.
        menuContext={() => ({
          webviewSection: 'commitMenu',
          root,
          scope,
          files,
          lineageStaged: counts.staged > 0,
          lineageSelected: counts.selected > 0,
          lineageAll: counts.all > 0,
          lineageAmend: amending,
          lineageLastCommit: lastCommit !== undefined,
          lineageRemote: data.remote,
        })}
        onClick={() => scope && commit(scope)}
      >
        {running ? 'Committing…' : label}
      </SplitButton>
      {conflicts > 0 && (
        <Notice
          kind="warning"
          actions={
            <LinkButton onClick={() => postMessage({ type: 'openConflicts' })}>
              Show Conflicts
            </LinkButton>
          }
        >
          {plural(conflicts, 'file has', 'files have')} unresolved conflicts.
        </Notice>
      )}
    </div>
  );
}
