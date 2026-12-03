import type { CommitList } from '../../protocol/messages';
import { plural, shortSha, versionName } from '../../protocol/text';
import { Hash, VersionLabel } from '../shared/names';
import { postMessage } from '../shared/vscode-api';

/** A comparison's commits only in the first version and only in the second, side by side. */
export function CommitLists({ lists }: { lists: readonly CommitList[] }) {
  return (
    <div className="commit-lists">
      {lists.map((list) => (
        <section key={versionName(list.version)} className="commit-list">
          <h2 className="commit-list-heading">
            Only in <VersionLabel version={list.version} brief />
            <span className="muted"> · {plural(list.total, 'commit')}</span>
          </h2>
          {list.commits.length === 0 ? (
            <p className="muted">
              None: <VersionLabel version={list.otherVersion} brief /> has every commit of{' '}
              <VersionLabel version={list.version} brief />.
            </p>
          ) : (
            <ul>
              {list.commits.map((commit) => (
                <li key={commit.sha}>
                  <button
                    type="button"
                    className="commit-row"
                    title={`${commit.summary}\n${shortSha(commit.sha)} · ${commit.author}, ${commit.date}\nClick to open the commit.`}
                    onClick={() => postMessage({ type: 'openCommit', sha: commit.sha })}
                  >
                    <Hash sha={commit.sha} />
                    <span className="commit-row-summary">{commit.summary || '(no message)'}</span>
                    <span className="muted">
                      · {commit.author}, {commit.ago}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.total > list.commits.length && (
            <p className="muted">
              The {list.commits.length} newest are shown; {list.total - list.commits.length} more
              aren’t.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
