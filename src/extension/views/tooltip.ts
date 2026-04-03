// The one layout of the Lineage views' tooltips: what the row is, its commit, the commit's
// message, facts as sentences, then links to open the commit and copy its hash. Each part can be
// left out; the order stays the same.
import * as vscode from 'vscode';
import { shortSha } from '../../protocol/text';
import { COPY_SHA_COMMAND, commandLink, DETAILS_COMMAND } from '../blame/hover';
import { dateFormat, dateSource } from '../blame/settings';
import type { Autolink } from '../remotes/autolinks';
import { appendLinkedText } from '../remotes/issue-links';
import { absoluteDate, type Dated, relativeTime, shownTime } from '../text/dates';

/** A line with an icon before its text: "$(folder) Checked out in history-worktree". */
export interface IconLine {
  icon: string;
  text: string;
}

type Line = string | IconLine | false | null | undefined;

export interface TooltipContent {
  /** What the row is: its name in bold after its icon, then plain text such as ", the current branch". */
  title?: { icon?: string; name: string; after?: string | undefined };
  /** Lines under the title, such as a worktree's path or a file's status. */
  lines?: readonly Line[];
  /** The commit the row is, or points at: "142711e · Alice Ng, 4 days ago (Nov 28, 2026, 3:20 PM)". */
  commit?: Dated & { sha: string; author: string };
  /** The commit's message, or its first line, with issue IDs as links. */
  message?: string;
  autolinks?: readonly Autolink[];
  /** Sentences after the message. */
  facts?: readonly Line[];
  /** The repository of `commit`. With it, the tooltip ends with Open Changes · Copy Hash. */
  root?: string | undefined;
}

type Writer = (tooltip: vscode.MarkdownString) => void;

function lineWriter(line: string | IconLine): Writer {
  return (tooltip) => {
    if (typeof line === 'string') {
      tooltip.appendText(line);
    } else {
      tooltip.appendMarkdown(`$(${line.icon}) `);
      tooltip.appendText(line.text);
    }
  };
}

function present(lines: readonly Line[] | undefined): (string | IconLine)[] {
  return (lines ?? []).filter((line): line is string | IconLine => !!line);
}

/** A row's tooltip, in the layout every Lineage view uses. */
export function rowTooltip(content: TooltipContent): vscode.MarkdownString {
  const { title, commit, message } = content;
  const header: Writer[] = [];
  if (title) {
    header.push((tooltip) => {
      if (title.icon) tooltip.appendMarkdown(`$(${title.icon}) `);
      tooltip.appendMarkdown('**');
      tooltip.appendText(title.name);
      tooltip.appendMarkdown('**');
      if (title.after) tooltip.appendText(title.after);
    });
  }
  header.push(...present(content.lines).map(lineWriter));
  if (commit) {
    header.push((tooltip) => {
      const locale = vscode.env.language;
      const time = shownTime(commit, dateSource());
      tooltip.appendMarkdown(`$(git-commit) \`${shortSha(commit.sha)}\` · `);
      tooltip.appendText(
        `${commit.author}, ${relativeTime(time, Date.now(), locale)} (${absoluteDate(time, locale, dateFormat())})`,
      );
    });
  }
  const blocks: Writer[][] = [header];
  if (message !== undefined) {
    blocks.push([
      (tooltip) => appendLinkedText(tooltip, message || '(no message)', content.autolinks ?? []),
    ]);
  }
  blocks.push(present(content.facts).map(lineWriter));
  const { root } = content;
  if (commit && root) {
    blocks.push([
      (tooltip) => {
        tooltip.appendMarkdown('---\n\n');
        tooltip.appendMarkdown(
          commandLink('$(diff) Open Changes', DETAILS_COMMAND, { root, sha: commit.sha }),
        );
        tooltip.appendMarkdown(' · ');
        tooltip.appendMarkdown(commandLink('$(copy) Copy Hash', COPY_SHA_COMMAND, commit.sha));
      },
    ]);
  }

  const tooltip = new vscode.MarkdownString('', true);
  if (commit && root) tooltip.isTrusted = { enabledCommands: [DETAILS_COMMAND, COPY_SHA_COMMAND] };
  let first = true;
  for (const block of blocks) {
    if (block.length === 0) continue;
    if (!first) tooltip.appendMarkdown('\n\n');
    first = false;
    block.forEach((write, index) => {
      // Two spaces before the line break keep the lines of a block apart in Markdown.
      if (index > 0) tooltip.appendMarkdown('  \n');
      write(tooltip);
    });
  }
  return tooltip;
}
