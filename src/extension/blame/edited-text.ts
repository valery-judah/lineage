// Blame for an editor's text, from the blame of the file's last commit. No VS Code imports, so it
// can be tested on its own.
//
// `git blame --contents` could blame the text directly, but where added lines could go in more
// than one place (a blank line added next to another blank line), Git's diff often picks other
// lines than VS Code's gutter does: the gutter marks one line as added, and blame says another
// is. Lineage diffs the text itself and places such lines as VS Code does.
import { diffLines } from '../../engine/line/histogram';
import { shiftHunks } from '../../engine/line/shift';
import { splitLines } from '../../engine/text';
import {
  type BlameCommit,
  type BlameLine,
  type FileBlame,
  type ParsedBlame,
  uncommittedCommit,
} from '../git/blame';

/**
 * Lines of `text` that match a line of the committed file keep that line's blame; the others
 * are uncommitted. `path` is the file's path relative to the repository root.
 */
export function blameEditedText(
  committed: ParsedBlame,
  text: string,
  path: string,
  now = Date.now(),
): FileBlame {
  const before = committed.text;
  const after = splitLines(text).lines;
  const hunks = shiftHunks(diffLines(before, after), before, after);
  const edited = uncommittedCommit(path, 'Uncommitted changes', now);

  const lines: BlameLine[] = [];
  let beforeLine = 0;
  for (const hunk of [
    ...hunks,
    // End marker: copies the unchanged lines after the last hunk.
    {
      beforeStart: before.length,
      beforeEnd: before.length,
      afterStart: after.length,
      afterEnd: after.length,
    },
  ]) {
    while (lines.length < hunk.afterStart) {
      lines.push(committed.lines[beforeLine++] as BlameLine);
    }
    while (lines.length < hunk.afterEnd) {
      lines.push({ commit: edited, originalLine: lines.length + 1 });
    }
    beforeLine = hunk.beforeEnd;
  }

  const commits = new Map<string, BlameCommit>();
  for (const line of lines) commits.set(line.commit.sha, line.commit);
  return { lines, commits };
}
