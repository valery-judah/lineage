// Messages between the extension host and the webviews. Types only.
import type { DiffResult } from '../engine/api';

export type {
  Change,
  ChangeKind,
  DiffResult,
  OutlineChange,
  TextRange,
} from '../engine/api';

/**
 * A version of a file or of the repository. Pages name it from these facts (see versionName and
 * versionLabel in text.ts), so the extension sends no finished labels.
 */
export type Version =
  | CommitVersion
  /** A branch, a remote branch, or a tag; `current` for the branch checked out. */
  | { kind: 'branch' | 'remote' | 'tag'; name: string; current?: boolean }
  /**
   * The commit checked out, by Git's name for it, with its branch, or with its hash when HEAD is
   * detached.
   */
  | { kind: 'head'; branch?: string; sha?: string }
  /** The index: what the next commit takes. */
  | { kind: 'staged' }
  /** The files on disk; `unsaved` when the editor has edits that aren't saved. */
  | { kind: 'workingTree'; unsaved?: boolean }
  /** A stash, such as "stash@{0}"; without a name when Lineage can't tell which stash it is. */
  | { kind: 'stash'; name?: string }
  /** Changes being applied that Lineage can't name, such as a patch with conflicts. */
  | { kind: 'applied' }
  /** Each parent of a merge, on a page that compares each file with the parent it differs from. */
  | { kind: 'parents' }
  /** No version: the parent of a first commit, or the past of an untracked file. */
  | { kind: 'none'; reason: 'firstCommit' | 'untracked' };

/** A commit, with the facts a page shows about it. */
export interface CommitVersion {
  kind: 'commit';
  sha: string;
  /** The first line of its message. */
  subject?: string;
  author?: string;
  /** When it was made, relative: "4 days ago". */
  ago?: string;
}

/** One side of a diff: a version of the file. */
export interface DiffSide {
  version: Version;
  /** The file's path in this version, when it isn't the diff's: the old path of a renamed file. */
  path?: string;
  /** The file isn't in this version: it was added or deleted, or isn't staged. */
  missing?: boolean;
  text: string;
}

/** One file's two versions, before the engine compares them. */
export interface DiffInput {
  path: string;
  languageId: string;
  before: DiffSide;
  after: DiffSide;
  /** Set when the diff shows one commit's change to a file; the viewer can step through the file's history. */
  history?: HistoryPosition;
  /**
   * The lines a line history follows, in each version that has them. The viewer starts at them,
   * keeps them from being hidden as unchanged code, and marks them.
   */
  followedLines?: { before?: LineRange; after?: LineRange };
}

/** Lines [start, end) (0-based). When empty, `start` is where lines would go: before that line. */
export interface LineRange {
  start: number;
  end: number;
}

export interface DiffViewData extends DiffInput {
  result: DiffResult;
  /** Set when the diff can stage, unstage, or discard: the index vs. the working copy, or HEAD vs. the index. */
  staging?: StagingInfo;
  /** Set when the diff is one file of a list, such as a commit's changed files. */
  fileList?: FileListPosition;
  /** Where the viewer starts when it shows a new file: at its first change (the default) or its last. */
  start?: 'first' | 'last';
  /** The versions the viewer can open in the editor; missing when it can open none. */
  editorTargets?: EditorTargets;
  /** Set when the new side is the working tree's open file, which the viewer can edit. */
  editable?: EditableInfo;
}

/** The viewer can edit the new side; its edits go to the file's document in VS Code. */
export interface EditableInfo {
  /**
   * The last edit (see the `edit` message) the text includes. The viewer ignores a diff of an
   * older text while it has edits on the way, so they don't disappear.
   */
  seq: number;
  /** The file's indentation, as its editor has it: Tab adds `tabSize` spaces, or a tab. */
  tabSize: number;
  insertSpaces: boolean;
}

/** A position in a text: 0-based line, and character in the line (UTF-16 code units). */
export interface TextPosition {
  line: number;
  character: number;
}

/** A range of a text, from `start` up to `end`. */
export interface TextSpan {
  start: TextPosition;
  end: TextPosition;
}

/** One version of a diff's file: the old side or the new side. */
export type DiffSideName = 'before' | 'after';

/**
 * A place in the code a diff shows, where VS Code's language features (hover, Go to Definition)
 * are asked about. The position is in the side's text, as the pane shows it.
 */
export interface CodePlace extends TextPosition {
  /** On a page of several diffs: the file's index. */
  file?: number;
  side: DiffSideName;
}

/** What a pane asks about the code under the mouse or at the cursor, as it happens. */
export type CodeQuery =
  /** The hover: type, signature, docs. */
  | 'hover'
  /** The other places the symbol is in the side's text, to highlight them. */
  | 'highlights'
  /** The symbol's range, when it has a definition: underlined while Ctrl or Cmd is down. */
  | 'link';

/** The navigation commands of VS Code's editor, run on a place in a diff. */
export type CodeCommand =
  | 'definition'
  | 'declaration'
  | 'typeDefinition'
  | 'implementation'
  | 'references'
  | 'findAllReferences'
  | 'findAllImplementations'
  | 'callHierarchy'
  | 'typeHierarchy';

/** Markdown from a hover provider, with VS Code's flags for what it may contain. */
export interface HoverMarkdown {
  value: string;
  /** `$(icon)` is a codicon. */
  supportThemeIcons?: boolean;
  /** Some HTML tags are kept. */
  supportHtml?: boolean;
}

/** A highlighted place of the symbol: `write` where it's assigned. */
export interface CodeHighlight extends TextSpan {
  kind: 'text' | 'read' | 'write';
}

/** The answer to a code query or command; empty when there's nothing to show. */
export interface CodeAnswer {
  /** hover: the parts, in order, and the range of the word they're about, in the side's text. */
  hover?: { parts: HoverMarkdown[]; range?: TextSpan };
  highlights?: CodeHighlight[];
  /** link: the range to underline. */
  link?: TextSpan;
  /** A command's result in the same diff: show this range of a side. */
  show?: { side: DiffSideName; range: TextSpan };
  /** A command found nothing, or can't run here: say so next to the place. */
  note?: string;
}

/** Replaces the text from `from` to `to` (positions in the text before the edit) with `text`. */
export interface TextEdit {
  from: TextPosition;
  to: TextPosition;
  text: string;
}

/** Which versions the diff viewer can open in an editor tab, at the line it shows. */
export interface EditorTargets {
  /** The file on disk, which may be neither side, such as for a commit's change. */
  workingTree: boolean;
  before: boolean;
  after: boolean;
}

/** A version the diff viewer opens in the editor: the file on disk, or one of the two sides. */
export type EditorTarget = keyof EditorTargets;

/** Where a diff is in a list of files, so the viewer can move to the files before and after it. */
export interface FileListPosition {
  /** What the files are, such as "Commit b84f157", "main → Working Tree", or "Unstaged changes". */
  title: string;
  /** 1 = the first file. */
  index: number;
  count: number;
  previousPath?: string;
  nextPath?: string;
}

export type StagingKind = 'unstaged' | 'staged';

export interface StagingInfo {
  /** "unstaged": index → working copy (stage, discard). "staged": HEAD → index (unstage). */
  kind: StagingKind;
  /** Identifies the shown diff; a staging request for an older diff is refused. */
  version: number;
}

export type StagingAction = 'stage' | 'unstage' | 'discard';

/** Line numbers (0-based) picked on each side of a diff. */
export interface LineSelection {
  before: number[];
  after: number[];
}

/**
 * Sizes set by dragging the lines between columns. Left out: the default size. The extension
 * keeps them in its global state, so every diff and changes page uses them.
 */
export interface PaneSizes {
  /** The width of the changes page's file list, in pixels. */
  fileListWidth?: number;
  /** In a side by side diff, the left side's share of the width, from 0 to 1. */
  diffSplit?: number;
  /** The width of the commit graph's branches panel, in pixels. */
  graphBranchesWidth?: number;
  /** The width of the commit graph's commit details, in pixels. */
  graphDetailsWidth?: number;
  /** In the commit graph's details, the changed files' share of the height, from 0 to 1. */
  graphDetailsSplit?: number;
  /** The most width the commit graph's lines take, in pixels. With few lines, they take less. */
  graphLanesWidth?: number;
  /** The width of the commit graph's Author column, in pixels. */
  graphAuthorWidth?: number;
  /** The width of the commit graph's Date column, in pixels. */
  graphDateWidth?: number;
  /** The width of the commit graph's Hash column, in pixels. */
  graphHashWidth?: number;
}

/** The diff viewer's settings (lineage.diff.*), which its toolbar changes. */
export interface DiffViewSettings {
  layout: 'sideBySide' | 'inline';
  collapseUnchanged: boolean;
  /** Unchanged lines kept around each change when unchanged code is collapsed. */
  contextLines: number;
  showFormatting: boolean;
  /** Passed to the engine: changing it recomputes the diff. */
  ignoreWhitespace: 'none' | 'trailing' | 'all';
  /** Passed to the engine: changing it recomputes the diff. */
  ignoreBlankLines: boolean;
  /** Passed to the engine: changing it recomputes the diff. */
  ignoreCase: boolean;
  /** Applied by the viewer. */
  ignoreLineEndings: boolean;
  /** F7 at the last change (Shift+F7 at the first) moves to the next (previous) file of the list. */
  continueToNextFile: boolean;
  /**
   * Pads the sides of a side by side diff so changed blocks sit side by side. When off, as in
   * PyCharm, shapes join the blocks' two sides. Pages of several diffs always pad.
   */
  alignChanges: boolean;
  /**
   * Whether long lines wrap to the width of the pane: "inherit" wraps them when VS Code's diff
   * editor would (`editorWordWrap`). While they wrap, side by side diffs aren't padded, whatever
   * `alignChanges` says: padding is counted in lines, and a wrapped line is taller.
   */
  wordWrap: 'off' | 'on' | 'inherit';
  /**
   * From VS Code's settings, not lineage.diff.*: whether VS Code's diff editor wraps lines
   * (diffEditor.wordWrap, or editor.wordWrap when that is "inherit"). `languages` holds the
   * language IDs whose own settings say otherwise, such as Markdown, which VS Code wraps.
   */
  editorWordWrap: { on: boolean; languages: Record<string, boolean> };
  /**
   * Commit and comparison pages: list the functions, classes, and methods with changes under each
   * file in the file list.
   */
  showOutline: boolean;
}

/** Settings the diff viewer changes; `editorWordWrap` is VS Code's, so it can't. */
export type DiffSettingsChange = Partial<Omit<DiffViewSettings, 'editorWordWrap'>>;

/**
 * The commit graph's view options (lineage.graph.*), which its View menu changes. Each key is the
 * setting's name after "lineage.graph.".
 */
export interface GraphViewSettings {
  /** The branches and tags panel on the left. */
  showBranchesPanel: boolean;
  /** The selected commit's files and message on the right. */
  showCommitDetails: boolean;
  /** Tags show their names; otherwise only an icon (the name is in its tooltip). */
  showTagNames: boolean;
  /** Branch and tag labels before the message instead of after it. */
  referencesOnLeft: boolean;
  showAuthorColumn: boolean;
  showDateColumn: boolean;
  showHashColumn: boolean;
  /** Your commits (user.email) in bold. */
  highlightMyCommits: boolean;
  /** Merge commits dimmed. */
  dimMergeCommits: boolean;
  /** Commits of the current branch with a background. */
  highlightCurrentBranch: boolean;
}

export interface HistoryPosition {
  /**
   * What the commits changed: the file (the default), the lines a line history follows, or the
   * function a function history follows.
   */
  of?: 'file' | 'lines' | 'function';
  /** 1 = the newest commit that changed the file (or the lines, or the function). */
  index: number;
  count: number;
  sha: string;
  author: string;
  summary: string;
  hasOlder: boolean;
  hasNewer: boolean;
}

/** The parts of a VS Code color theme the viewer uses to color code. */
export interface SyntaxTheme {
  name: string;
  type: 'light' | 'dark';
  colors: Record<string, string>;
  tokenColors: {
    name?: string;
    scope?: string | string[];
    settings: { foreground?: string; background?: string; fontStyle?: string };
  }[];
}

/** A file changed by a commit, in the commit details panel. */
export interface CommitFile {
  /**
   * A = added, M = modified, D = deleted, R = renamed, C = copied, T = type changed, U = untracked
   * (a stash's untracked files).
   */
  status: string;
  path: string;
  previousPath?: string;
  /** Undefined for binary files. */
  added?: number;
  deleted?: number;
  /**
   * Merge commits: the merge changed this file in places where it differs from every parent (a
   * conflict it resolved, or an edit made during the merge), as `git show --cc` shows.
   */
  resolved?: boolean;
  /**
   * Merge commits, when the page compares each file with the parent it differs from: the parent
   * (0 for the first).
   */
  parentIndex?: number;
  /**
   * This file's older version, when it isn't the page's: a merge's parent, or nothing for a
   * stash's untracked file.
   */
  before?: Version;
}

/** What a merge commit's page compares the merge with: a parent (0 for the first), or the resolved files with every parent. */
export type MergeView = number | 'resolutions';

/** A merge commit's parents and what its page shows. */
export interface MergeInfo {
  parents: { sha: string; summary: string }[];
  view: MergeView;
  /** How many files the merge resolved (see `CommitFile.resolved`). */
  resolvedCount: number;
}

/** A commit's message and people, at the top of its changes page. */
/** A branch, remote branch, or tag that contains a commit. */
export interface ContainingRef {
  kind: 'branch' | 'remote' | 'tag';
  name: string;
  /** The branch checked out. */
  current?: boolean;
}

export interface CommitInfo {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** The commit's date as lineage.dates.source chooses: when it was written, or committed. */
  date: string;
  /** The same date, relative: "3 days ago". */
  ago: string;
  /**
   * Set when the commit was made separately from the change (someone else committed it, or
   * later): "Committed by Carol Diaz <carol@example.com>, Feb 21, 2026".
   */
  separateCommit?: string;
  message: string;
  /** Issue IDs in the message and their web pages. */
  messageLinks?: TextLink[];
  /** The local branches, remote branches, and tags that contain the commit, current branch first. */
  refs?: ContainingRef[];
}

/** A linked part of a text: characters `start` to `end` (exclusive) open `url`. */
export interface TextLink {
  start: number;
  end: number;
  url: string;
}

/** A page of all changed files: one commit, or a comparison of two versions. */
export interface ChangesViewData {
  /** Set when the page shows one commit (or stash). */
  commit?: CommitInfo;
  /** The versions compared: a commit's parent and the commit, or the two versions compared. */
  versions: { before: Version; after: Version };
  files: CommitFile[];
  /** Show the commit's Open on Remote button (remote links are turned on). */
  openOnRemote?: boolean;
  /** Merge commits: the parents, and which comparison the page shows. */
  merge?: MergeInfo;
  /**
   * Comparisons with the working tree: how much of each file's uncommitted change is staged, by
   * file index; null for files without uncommitted changes (or binary ones).
   */
  staged?: (StagedCount | null)[];
  /**
   * Comparisons of two versions: the commits only in the first, then the commits only in the
   * second.
   */
  commitLists?: [CommitList, CommitList];
}

/** How much of a file's uncommitted change (HEAD → working tree) is staged. */
export interface StagedCount {
  /** Changed blocks, as `git diff -U0` counts them. */
  blocks: number;
  /** Blocks the index has all of. */
  staged: number;
  /** Blocks with staged and unstaged changes. */
  partly: number;
}

/** Commits one version has and another doesn't, on a comparison page. */
export interface CommitList {
  /** The version the commits are in, such as the branch old/experiment. */
  version: Version;
  /** The version they aren't in. */
  otherVersion: Version;
  /** Newest first, up to a limit. */
  commits: CommitListItem[];
  /** All of them; more than `commits.length` when the list is cut short. */
  total: number;
}

export interface CommitListItem {
  sha: string;
  summary: string;
  author: string;
  /** "3 days ago". */
  ago: string;
  /** The full date, as lineage.dates.format writes it. */
  date: string;
}

/** What Git is in the middle of. */
export type OperationKind = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

/** The operation in progress; operationHeading in text.ts words it. */
export interface OperationInfo {
  kind: OperationKind;
  /** The branch the operation changes (the one being rebased), or HEAD's commit when detached. */
  current: Version;
  /**
   * What it brings in: the branch merged, the branch or commit a rebase goes onto, or the commit
   * cherry-picked or reverted.
   */
  other: Version;
  /** Rebases: the commit being applied, of how many. */
  progress?: { done: number; total: number };
}

/** One side of a conflict, such as main, with "main, your branch" for tooltips. */
export interface MergeSideInfo {
  version: Version;
  /** Theirs in a revert: the change that undoes the commit. */
  undo?: boolean;
  detail: string;
}

/** What applied changes with conflicts when no operation is in progress: a stash, or a patch. */
export type AppliedChanges = 'stash' | 'changes';

/** What one side of a merge did to a conflicted file, compared with the common ancestor. */
export type ConflictSideAction = 'modified' | 'added' | 'deleted';

export interface ConflictFileInfo {
  path: string;
  ours: ConflictSideAction;
  theirs: ConflictSideAction;
  /**
   * Blocks both sides changed differently. Undefined when the file can't be merged as text: it's
   * binary, or a side deleted it.
   */
  conflicts?: number;
  /** Blocks one side changed (or both in the same way); they merge without asking. */
  changes?: number;
  /** Conflicts Lineage can merge by itself (word by word, or import lists). */
  simple?: number;
}

/** The conflicts page: the operation in progress and its conflicted files. */
export interface ConflictsViewData {
  /** The repository folder's name. */
  repository: string;
  /** Undefined when nothing is in progress. */
  operation?: OperationInfo;
  /** Set when files have conflicts but nothing is in progress, such as after a stash. */
  applied?: AppliedChanges;
  ours?: MergeSideInfo;
  theirs?: MergeSideInfo;
  files: ConflictFileInfo[];
}

/** Who changed a block of a conflicted file: one side, both the same way, or both differently. */
export type MergeChunkKind = 'ours' | 'theirs' | 'both' | 'conflict';

/** A block of a conflicted file, as text offsets in each version. */
export interface MergeViewChunk {
  kind: MergeChunkKind;
  base: TextRangeData;
  ours: TextRangeData;
  theirs: TextRangeData;
  /** Conflicts Lineage can merge: the merged text, and how it was merged. */
  resolution?: { text: string; method: 'words' | 'imports' };
}

export interface TextRangeData {
  start: number;
  end: number;
}

/** The merge tool for one file. Texts use "\n" line breaks. */
export interface MergeViewData {
  path: string;
  languageId: string;
  /** The operation in progress; undefined when the conflicts are left from applied changes. */
  operation?: OperationInfo;
  applied?: AppliedChanges;
  ours: MergeSideInfo;
  theirs: MergeSideInfo;
  base: string;
  oursText: string;
  theirsText: string;
  chunks: MergeViewChunk[];
  /** lineage.merge.applyNonConflicting: apply the blocks only one side changed when the view opens. */
  applyNonConflicting: boolean;
  /** lineage.merge.resolveImports: merge conflicts in import lists when the view opens. */
  resolveImports: boolean;
}

/** A commit in the commit graph. */
export interface GraphCommit {
  sha: string;
  parents: string[];
  author: string;
  authorEmail: string;
  /** Set when someone else made the commit (a cherry-pick, a rebase, an applied patch). */
  committer?: string;
  /** The date lineage.dates.source chooses, written with lineage.dates.format. */
  date: string;
  summary: string;
}

/** A branch, remote branch, or tag in the commit graph. */
export interface GraphRef {
  /** Such as "main", "origin/main", or "v1.0.0". */
  name: string;
  kind: 'branch' | 'remote' | 'tag';
  sha: string;
  /** The branch HEAD is on. */
  current?: boolean;
}

/** What the graph shows: every branch, or the commits a filter picks. */
export interface GraphFilters {
  /** Words in the message, or the start of a SHA. */
  text?: string;
  /** `text` is a regular expression. */
  regex?: boolean;
  matchCase?: boolean;
  /** A branch, remote branch, tag, or "HEAD". */
  ref?: string;
  /** Part of the author's name or email. */
  author?: string;
  /** Such as "1 week ago" or "2026-01-31" (git log --since). */
  since?: string;
  /** A file or folder, relative to the repository. */
  path?: string;
}

export interface GraphViewData {
  repository: string;
  /** The repository's folder, for commands from the graph's right-click menus. */
  root: string;
  commits: GraphCommit[];
  refs: GraphRef[];
  /** The commit HEAD points to. */
  head?: string;
  /** Commits of `commits` that HEAD contains, for highlighting the current branch. */
  inHead: string[];
  /** The user's user.email, for highlighting their commits. */
  userEmail?: string;
  /** More commits than shown: scrolling to the end loads more. */
  hasMore: boolean;
  filters: GraphFilters;
  /**
   * False when a filter leaves out commits between the ones shown (text, author, or path), so
   * the lines between commits wouldn't be true.
   */
  lines: boolean;
  /** Authors of the shown commits, for the author filter. */
  authors: string[];
  /** Set when git log failed, such as for an invalid regular expression. */
  error?: string;
}

/** The selected commit in the graph's details pane. */
export interface GraphCommitDetails {
  sha: string;
  parents: string[];
  message: string;
  messageLinks?: TextLink[];
  author: string;
  authorEmail: string;
  date: string;
  /** "4 days ago". */
  ago: string;
  /** "Committed by Carol Diaz <carol@example.com>, Feb 21, 2026", when separate. */
  separateCommit?: string;
  /** Local and remote branches that contain the commit, the current branch first. */
  branches: ContainingRef[];
  /** Changes against the first parent. */
  files: CommitFile[];
}

/** One commit in the File History Chart. */
export interface HistoryChartCommit {
  sha: string;
  author: string;
  authorEmail: string;
  /** Milliseconds since 1970: when the change was written or committed (lineage.dates.source). */
  time: number;
  /** The same date, written the way Lineage shows dates. */
  date: string;
  summary: string;
  /** Lines the commit added to and deleted from the file; both 0 for a binary file. */
  added: number;
  deleted: number;
  binary?: boolean;
  /** A = the commit added the file, R = renamed it, M = changed it. */
  status: string;
  /** The file's path before the commit renamed it. */
  renamedFrom?: string;
}

/** The File History Chart's data: the commits that changed one file. */
export interface HistoryChartData {
  /** The file, relative to the repository root; missing when no file is shown. */
  path?: string;
  /** The repository's folder, for the commands of the right-click menu. */
  root?: string;
  /** Newest first, as Git lists them. */
  commits: HistoryChartCommit[];
  /** The commit the editor shows the file at, when it shows an older version. */
  shownSha?: string;
  /** VS Code's display language, for the dates on the time axis. */
  locale: string;
  /** Shown in place of the chart: no file, a file outside Git, or no commits yet. */
  message?: string;
  /** Set when Git failed: its error, without Git's command line. */
  error?: string;
}

/** A file in the sidebar's Changes view. A partly staged file is listed in both groups. */
export interface ListedFile {
  kind: StagingKind;
  /** Relative to the root, with forward slashes. */
  path: string;
  /** The old path of a renamed file. */
  previousPath?: string;
  /** A, M, D, R, C, T, or U (untracked). */
  status: string;
  /** The file's icon, a key of `FileIcons.icons`; missing when the icon theme has none for it. */
  icon?: string;
}

/** How to draw an icon of VS Code's file icon theme: an image, or a character of a font. */
export type FileIcon =
  | {
      image: string;
      /** The image gives only the shape; it's drawn in the color of the theme's icons. */
      mask: boolean;
    }
  | { character: string; font?: string; color?: string; size?: string };

/** The file icon theme's icons that the listed files use, and the fonts they come from. */
export interface FileIcons {
  icons: Record<string, FileIcon>;
  fonts: { name: string; source: string; weight: string; style: string }[];
  /** Trees show folders without arrows, since their icons show if they're open (hidesExplorerArrows). */
  hidesArrows?: boolean;
}

/** A folder's icons in the file icon theme, as keys of `FileIcons.icons`. Missing: none. */
export interface FolderIcons {
  closed?: string;
  open?: string;
}

/** How a view lists files: each with its folder, or in a tree of folders. */
export type ViewMode = 'list' | 'tree';

/**
 * What a commit takes: the staged changes, all changes, the files selected in the Changes view, or
 * nothing, to change only the last commit's message.
 */
export type CommitScope = 'staged' | 'all' | 'selected' | 'message';

/** What's in the message box of the Changes view, and whether the commit amends the last one. */
export interface CommitDraft {
  message: string;
  amend: boolean;
}

/** The sidebar's Changes view: the changed files, and what the commit button needs to know. */
export interface ChangesListData {
  /** The repository's folder; messages from the page name it, since the view can switch. */
  root: string;
  /** The staged files, then the unstaged ones. */
  files: ListedFile[];
  icons: FileIcons;
  /**
   * The icons of the files' folders, by the folder's path, for the tree. Empty in the list, or
   * when the icon theme has no folder icons.
   */
  folderIcons: Record<string, FolderIcons>;
  viewMode: ViewMode;
  /** Show the message box and the commit button (lineage.commitBox.enabled). */
  commitBox: boolean;
  /** The branch a commit goes on; undefined on a detached HEAD. */
  branch?: string;
  /** Commit All leaves out untracked files (VS Code's git.smartCommitChanges). */
  trackedOnly: boolean;
  /** Files with unresolved conflicts: nothing can be committed until they're resolved. */
  conflicts: number;
  /** The repository has a remote to push to. */
  remote: boolean;
  /** Missing while the repository has no commits. */
  lastCommit?: { sha: string; subject: string };
  /** A commit is being made, which takes time when hooks run. */
  running: boolean;
}

/** What the buttons of a row in the Changes view do with its files. */
export type ChangesAction = 'open' | 'openFile' | 'stage' | 'unstage' | 'discard';

/** The files a row's buttons and menu act on, as `listedFileId` names them. */
export interface ListedFilesRef {
  root: string;
  files: string[];
}

/** One file's diff on a changes page. The extension sends them one by one. */
export type FileDiffState =
  | { status: 'loading' }
  | { status: 'ready'; data: DiffViewData }
  | { status: 'binary' }
  | { status: 'error'; message: string };

export type ExtensionToWebview =
  | { type: 'showDiff'; data: DiffViewData }
  | { type: 'showChanges'; data: ChangesViewData }
  /** One file's diff on the changes page; `index` is its position in `files`. */
  | { type: 'fileDiff'; index: number; diff: FileDiffState }
  /** Changes page: the staged counts changed (see `ChangesViewData.staged`). */
  | { type: 'stagedCounts'; counts: (StagedCount | null)[] }
  | { type: 'settings'; settings: DiffViewSettings }
  | { type: 'paneSizes'; sizes: PaneSizes }
  | { type: 'showConflicts'; data: ConflictsViewData }
  | { type: 'showMerge'; data: MergeViewData }
  | { type: 'showGraph'; data: GraphViewData }
  /** Graph: the lineage.graph.* view options, on load and after they change. */
  | { type: 'graphSettings'; settings: GraphViewSettings }
  /** Graph: the selected commit's details; undefined while there's no selection. */
  | { type: 'graphDetails'; details: GraphCommitDetails | undefined }
  /** Graph: select a commit and scroll to it, such as after a command made it the new HEAD. */
  | { type: 'graphSelect'; sha: string }
  | { type: 'showHistoryChart'; data: HistoryChartData }
  /**
   * Changes view: the changed files. `draft` replaces what's in the message box; without it, the
   * box stays as it is.
   */
  | { type: 'showChangesList'; data: ChangesListData; draft?: CommitDraft }
  /** Changes view: no folder or no Git repository is open. */
  | { type: 'showNoRepository' }
  /** Changes view: the files couldn't be listed. `message` is the error's first line. */
  | { type: 'showChangesError'; message: string }
  /**
   * Diff viewer: open a version in the editor at the line the viewer shows (F4). The viewer
   * answers with openInEditor, which carries the line.
   */
  | { type: 'requestOpenInEditor'; target: EditorTarget }
  /**
   * Diff viewer and changes page: run a code command at `place` (from the right-click menu), or
   * at the cursor (a VS Code keybinding, such as F12). The page answers with codeCommand.
   */
  | { type: 'requestCodeCommand'; command: CodeCommand; place?: CodePlace }
  /** The answer to a codeQuery or codeCommand with the same `id`. */
  | { type: 'codeAnswer'; id: number; answer: CodeAnswer }
  /** null: the active theme couldn't be read; use a built-in light or dark theme. */
  | { type: 'theme'; theme: SyntaxTheme | null };

export type WebviewToExtension =
  | { type: 'ready' }
  /** Show the Lineage output channel, which has Git's whole output for an error. */
  | { type: 'showOutput' }
  /**
   * The page's code failed, and the page shows the error in place of what it showed. `details` is
   * the error with where it happened, for the output channel.
   */
  | { type: 'pageError'; details: string }
  /**
   * A step of showing the page, such as its size when it starts, for the output channel at the
   * Debug log level.
   */
  | { type: 'pageLog'; text: string }
  /** Saves toolbar changes to the lineage.diff.* settings. */
  | { type: 'changeSettings'; settings: DiffSettingsChange }
  /** Saves the sizes after a drag (all of them: a size left out goes back to its default). */
  | { type: 'savePaneSizes'; sizes: PaneSizes }
  /** Show the change before (older) or after (newer) the current one in the file's history. */
  | { type: 'navigate'; direction: 'older' | 'newer' }
  /** Diff viewer: show the next (1) or previous (-1) file of the list, at its first or last change. */
  | { type: 'openListFile'; direction: 1 | -1; start: 'first' | 'last' }
  /**
   * Diff viewer: open a version of the file in the editor. `lines` is where the viewer is: the
   * line (0-based) of each side at the cursor, or in the middle of the view.
   */
  | { type: 'openInEditor'; target: EditorTarget; lines: { before: number; after: number } }
  /**
   * Diff viewer: the user edited the new side. `seq` counts up with each edit; the changes are in
   * the text as it was before the edit, in order.
   */
  | { type: 'edit'; seq: number; changes: TextEdit[] }
  /** Diff viewer and changes page: ask VS Code's language features about a place in the code. */
  | { type: 'codeQuery'; id: number; query: CodeQuery; place: CodePlace }
  /** Diff viewer and changes page: Go to Definition and the other code commands. */
  | { type: 'codeCommand'; id: number; command: CodeCommand; place: CodePlace }
  /** A link in a hover was clicked. */
  | { type: 'openHoverLink'; href: string }
  /** Changes page: open one file's change in the diff viewer. */
  | { type: 'openFile'; index: number }
  | { type: 'copySha' }
  /** Comparison page: open a commit of its commit lists on its own page. */
  | { type: 'openCommit'; sha: string }
  /** Merge commit page: compare the merge with another parent, or show only the resolved files. */
  | { type: 'mergeView'; view: MergeView }
  /** Diff viewer: stage, unstage, or discard picked lines, or the whole file. */
  | {
      type: 'staging';
      action: StagingAction;
      selection: LineSelection | 'file';
      version: number;
    }
  | { type: 'openOnRemote' }
  /** Conflicts page: open a file in the merge tool. */
  | { type: 'openConflict'; path: string }
  /** Conflicts page and merge tool: resolve a file with one side's version. */
  | { type: 'acceptSide'; path: string; side: 'ours' | 'theirs' }
  /** Conflicts page: merge the files whose conflicts Lineage can all merge by itself. */
  | { type: 'resolveSimple' }
  | { type: 'continueOperation' }
  | { type: 'abortOperation' }
  /** Conflicts page, during a rebase or cherry-pick: leave out the commit being applied. */
  | { type: 'skipCommit' }
  /** Merge tool: write the result to the file and mark it resolved. */
  | { type: 'applyMerge'; text: string; conflicts: number; changes: number }
  /** Merge tool: close without changing the file. */
  | { type: 'closeMerge' }
  | { type: 'graphFilter'; filters: GraphFilters }
  /** Graph: saves View menu changes to the lineage.graph.* settings. */
  | { type: 'changeGraphSettings'; settings: Partial<GraphViewSettings> }
  | { type: 'graphLoadMore' }
  | { type: 'graphRefresh' }
  /** Graph: show this commit's details (undefined: none). */
  | { type: 'graphSelectCommit'; sha: string | undefined }
  /** Graph: open one changed file of the selected commit in the diff viewer. */
  | { type: 'graphOpenFile'; sha: string; index: number }
  /** Graph: open a commit's page. */
  | { type: 'graphOpenCommit'; sha: string }
  /** Graph: copy a commit's full hash. */
  | { type: 'graphCopySha'; sha: string }
  /** File History Chart: open what the commit changed in the file. */
  | { type: 'historyChartOpen'; sha: string }
  /** Changes view: a button of a row or a group. */
  | ({ type: 'changesAction'; action: ChangesAction } & ListedFilesRef)
  /** Changes view: the message or Amend changed. */
  | { type: 'commitDraft'; root: string; draft: CommitDraft }
  /** Changes view: the commit button. `files` are the selected ones. */
  | ({ type: 'commit'; scope: CommitScope; draft: CommitDraft } & ListedFilesRef)
  /** Changes view: open the conflicts page. */
  | { type: 'openConflicts' }
  /** Changes view: pick a folder to open. */
  | { type: 'openFolder' };
