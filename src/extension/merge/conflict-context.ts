// Keeps the `lineage.conflictedFiles` context key current: the paths of files with unresolved
// conflicts in any open repository, so menus can offer the merge tool for them.
import * as vscode from 'vscode';
import type { GitApi, Repository } from '../git/vscode-git';

const CONTEXT_KEY = 'lineage.conflictedFiles';

export function watchConflictedFiles(gitApi: GitApi): vscode.Disposable {
  const disposables: vscode.Disposable[] = [];
  const watched = new Set<Repository>();
  let last = '';
  const update = () => {
    const paths = new Set<string>();
    for (const repository of gitApi.repositories) {
      for (const change of repository.state.mergeChanges ?? []) {
        paths.add(change.uri.fsPath);
        paths.add(change.uri.path);
      }
    }
    const value = [...paths].sort();
    const key = value.join('\n');
    if (key === last) return;
    last = key;
    void vscode.commands.executeCommand('setContext', CONTEXT_KEY, value);
  };
  const watch = (repository: Repository) => {
    if (watched.has(repository)) return;
    watched.add(repository);
    disposables.push(repository.state.onDidChange(update));
  };
  for (const repository of gitApi.repositories) watch(repository);
  disposables.push(
    gitApi.onDidOpenRepository((repository) => {
      watch(repository);
      update();
    }),
  );
  update();
  return vscode.Disposable.from(...disposables);
}
