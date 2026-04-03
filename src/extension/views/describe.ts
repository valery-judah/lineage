// Text for commit items in the views. No VS Code imports, so it can be tested on its own.
import { joinFacts } from '../../protocol/text';
import { otherCommitter, type People } from '../text/people';

/**
 * "v1.1.0 · Bob Okafor, last year": the commit's tags, then the author and the date. The author
 * gets a "*" when someone else made the commit.
 */
export function commitDescription(commit: People, tags: readonly string[], when: string): string {
  const author = otherCommitter(commit) ? `${commit.author}*` : commit.author;
  return joinFacts(tags.join(', '), `${author}, ${when}`);
}
