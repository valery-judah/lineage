// Text for commit items in the views. No VS Code imports, so it can be tested on its own.

interface People {
  author: string;
  authorEmail: string;
  committer: string;
  committerEmail: string;
}

/** True when someone other than the author made the commit: a cherry-pick or an applied patch. */
export function otherCommitter(commit: People): boolean {
  if (!commit.committer) return false;
  return (
    commit.committer !== commit.author ||
    commit.committerEmail.toLowerCase() !== commit.authorEmail.toLowerCase()
  );
}

/**
 * "v1.1.0 · Bob Okafor, last year": the commit's tags, then the author and the date. The author
 * gets a "*" when someone else made the commit.
 */
export function commitDescription(commit: People, tags: readonly string[], when: string): string {
  const author = otherCommitter(commit) ? `${commit.author}*` : commit.author;
  return [...(tags.length > 0 ? [tags.join(', ')] : []), `${author}, ${when}`].join(' · ');
}
