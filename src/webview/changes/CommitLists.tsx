import type { CommitList } from '../../protocol/messages';
import { postMessage } from '../shared/vscode-api';

function commitCount(count: number): string {
  return count === 1 ? '1 commit' : `${count} commits`;
}

/** A comparison's commits only in the first version and only in the second, side by side. */
export function CommitLists({ lists }: { lists: readonly CommitList[] }) {
  return (
    <div className="commit-lists">
      {lists.map((list) => (
        <section key={list.ref} className="commit-list">
          <h2 className="commit-list-heading">
            Only in <span className="ref">{list.ref}</span>{' '}
            <span className="muted">({commitCount(list.total)})</span>
          </h2>
          {list.commits.length === 0 ? (
            <p className="muted">
              None: {list.otherRef} has every commit of {list.ref}.
            </p>
          ) : (
            <ul>
              {list.commits.map((commit) => (
                <li key={commit.sha}>
                  <button
                    type="button"
                    className="commit-row"
                    title={`${commit.summary}\n${commit.sha.slice(0, 7)} · ${commit.author}, ${commit.date}\nClick to open the commit.`}
                    onClick={() => postMessage({ type: 'openCommit', sha: commit.sha })}
                  >
                    <code className="sha">{commit.sha.slice(0, 7)}</code>
                    <span className="commit-row-summary">{commit.summary || '(no message)'}</span>
                    <span className="muted">
                      {commit.author}, {commit.ago}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {list.total > list.commits.length && (
            <p className="muted">
              The {list.commits.length} newest are shown; {list.total - list.commits.length} more
              aren't.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
