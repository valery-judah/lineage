// File blame: who last changed each line, shown before the code, with a color bar for the
// line's age. Turned on and off per file. The compact style shows only the author's initials.
import * as vscode from 'vscode';
import type { BlameCommit } from '../git/blame';
import type { GitApi } from '../git/vscode-git';
import { autolinksFor } from '../remotes/issue-links';
import type { BlameService } from './blame-service';
import { blameTokens, formatTemplate } from './format';
import { AGE_COLORS, ageBucket, clickedLabelLine, fitText, groupLines } from './gutter';
import { blameHover, DETAILS_COMMAND, OPEN_CHANGES_COMMAND, openChangesArgs } from './hover';
import { affectsDates, blameSettings, dateFormat, dateSource } from './settings';

/** Wait this long after the last edit before blaming the edited text again. */
const EDIT_DELAY_MS = 500;

/**
 * Wait this long after a click on a label before opening the commit. A drag or a double-click
 * changes the selection in the meantime and cancels it.
 */
const CLICK_DELAY_MS = 300;

/**
 * How labels look. The label is as tall as the line (a height makes it an inline block), so the
 * age bars of consecutive lines join up.
 */
const LABEL_STYLE: vscode.ThemableDecorationAttachmentRenderOptions = {
  color: new vscode.ThemeColor('lineage.blame.gutterForeground'),
  height: '100%',
  margin: '0 1.5ch 0 0',
};

/**
 * The age bar: the label's right border, between its text and the code. VS Code's API has no
 * setting for one side's border, and it writes textDecoration into the label's CSS as it is, so
 * the border goes there. Labels without a color get a transparent bar of the same width, so the
 * code lines up.
 */
function barStyle(color: string | undefined): string {
  return `none; border-right: 2px solid ${color ?? 'transparent'}; box-sizing: border-box`;
}

/** Space between a label's text and its age bar. */
const BAR_GAP = '\u00a0';

/** Label text and width of the compact style: two initials, or "You". */
const COMPACT_FORMAT = '${initials}';
const COMPACT_WIDTH = 3;

/** The labels drawn for a document: the commit named on each label line. */
interface Labels {
  version: number;
  root: string;
  commits: Map<number, BlameCommit>;
}

/** Context key for the editor title's button and menu: true when the active file shows file blame. */
const SHOWN_CONTEXT_KEY = 'lineage.fileBlameShown';

export class FileBlameAnnotations implements vscode.Disposable {
  /** Documents (by URI) that show file blame. */
  private readonly shown = new Set<string>();
  /** Drawn labels, by document URI. */
  private readonly labels = new Map<string, Labels>();
  private readonly text = vscode.window.createTextEditorDecorationType({ before: LABEL_STYLE });
  private readonly disposables: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private clickTimer: ReturnType<typeof setTimeout> | undefined;

  /** Fires when file blame is turned on or off for a document. */
  readonly onDidChangeShown = this.changed.event;

  constructor(
    private readonly blame: BlameService,
    private readonly gitApi: GitApi,
  ) {
    this.disposables.push(
      this.text,
      this.changed,
      vscode.window.onDidChangeVisibleTextEditors(() => this.schedule(0)),
      vscode.window.onDidChangeActiveTextEditor(() => this.updateContext()),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.contentChanges.length > 0 && this.isShown(event.document))
          this.schedule(EDIT_DELAY_MS);
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        this.shown.delete(document.uri.toString());
        this.labels.delete(document.uri.toString());
      }),
      vscode.window.onDidChangeTextEditorSelection((event) => this.onSelectionChange(event)),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          !event.affectsConfiguration('lineage.blame') &&
          !event.affectsConfiguration('lineage.autolinks') &&
          !affectsDates(event)
        ) {
          return;
        }
        if (blameSettings().gutter.enabled) this.schedule(0);
        else this.hideAll();
      }),
      blame.onDidChange(() => this.schedule(0)),
    );
    this.updateContext();
  }

  isShown(document: vscode.TextDocument): boolean {
    return this.shown.has(document.uri.toString());
  }

  /** Turns file blame on for the editor's file, if it isn't already. */
  async show(editor: vscode.TextEditor | undefined): Promise<void> {
    if (editor && !this.isShown(editor.document)) await this.toggle(editor);
  }

  /** Turns file blame on or off for the editor's file. */
  async toggle(editor: vscode.TextEditor | undefined): Promise<void> {
    if (!editor) return;
    if (!blameSettings().gutter.enabled) {
      void vscode.window.showInformationMessage(
        'File blame is turned off (lineage.blame.gutter.enabled).',
      );
      return;
    }
    const key = editor.document.uri.toString();
    if (this.shown.has(key)) {
      this.shown.delete(key);
      this.labels.delete(key);
      for (const visible of this.editorsOf(editor.document)) this.clear(visible);
    } else {
      this.shown.add(key);
      const shownNow = await this.render(editor);
      if (!shownNow) this.shown.delete(key);
    }
    this.updateContext();
    this.changed.fire();
  }

  /** Hides file blame everywhere (when it's turned off). */
  private hideAll(): void {
    if (this.shown.size === 0) return;
    this.shown.clear();
    this.labels.clear();
    for (const editor of vscode.window.visibleTextEditors) this.clear(editor);
    this.updateContext();
    this.changed.fire();
  }

  dispose(): void {
    clearTimeout(this.timer);
    clearTimeout(this.clickTimer);
    void vscode.commands.executeCommand('setContext', SHOWN_CONTEXT_KEY, false);
    for (const disposable of this.disposables) disposable.dispose();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      for (const editor of vscode.window.visibleTextEditors) {
        if (this.isShown(editor.document)) void this.render(editor);
      }
    }, delay);
  }

  /** Draws file blame in the editor. Returns false when the file can't be blamed. */
  private async render(editor: vscode.TextEditor): Promise<boolean> {
    const document = editor.document;
    const documentBlame = await this.blame.get(document);
    if (!documentBlame) {
      void vscode.window.showInformationMessage(
        'Can’t show blame for this file: it isn’t in a Git repository, or it’s larger than lineage.blame.maxLines.',
      );
      return false;
    }
    // The text changed while blaming: the next refresh draws the newer blame.
    if (documentBlame.version !== document.version || !this.isShown(document)) return true;

    const settings = blameSettings();
    const context = {
      now: Date.now(),
      locale: vscode.env.language,
      userEmail: documentBlame.userEmail,
      dateFormat: dateFormat(),
      dateSource: dateSource(),
    };
    const autolinks = settings.hover.enabled ? autolinksFor(this.gitApi, documentBlame.root) : [];
    const compact = settings.gutter.style === 'compact';
    const format = compact ? COMPACT_FORMAT : settings.gutter.format;
    const width = compact ? COMPACT_WIDTH : settings.gutter.width;
    const blank = fitText('', width) + BAR_GAP;
    const textDecorations: vscode.DecorationOptions[] = [];
    const labelCommits = new Map<number, BlameCommit>();

    for (const group of groupLines(documentBlame.blame.lines)) {
      const tokens = blameTokens(group.commit, context);
      const label = fitText(formatTemplate(format, tokens), width) + BAR_GAP;
      const barColor = settings.gutter.ageColors
        ? AGE_COLORS[ageBucket(group.commit, context.now, context.dateSource)]
        : undefined;
      labelCommits.set(group.startLine, group.commit);
      const hover = settings.hover.enabled
        ? blameHover(
            group.commit,
            tokens,
            undefined,
            openChangesArgs(document, documentBlame.root, group.commit),
            autolinks,
          )
        : undefined;
      for (let line = group.startLine; line <= group.endLine && line < document.lineCount; line++) {
        textDecorations.push({
          range: new vscode.Range(line, 0, line, 0),
          ...(hover && { hoverMessage: hover }),
          // Only the group's first line names the commit; the rest keep the space so code lines up.
          renderOptions: {
            before: {
              contentText: line === group.startLine ? label : blank,
              textDecoration: barStyle(barColor),
            },
          },
        });
      }
    }

    // Lines without blame (the empty line after a final line break) still need the space.
    const blamed = new Set(textDecorations.map((d) => d.range.start.line));
    for (let line = 0; line < document.lineCount; line++) {
      if (!blamed.has(line)) {
        textDecorations.push({
          range: new vscode.Range(line, 0, line, 0),
          renderOptions: { before: { contentText: blank, textDecoration: barStyle(undefined) } },
        });
      }
    }

    this.labels.set(document.uri.toString(), {
      version: document.version,
      root: documentBlame.root,
      commits: labelCommits,
    });
    for (const visible of this.editorsOf(document)) {
      visible.setDecorations(this.text, textDecorations);
    }
    return true;
  }

  /** Opens the commit of a label the user clicked. */
  private onSelectionChange(event: vscode.TextEditorSelectionChangeEvent): void {
    clearTimeout(this.clickTimer);
    if (event.kind !== vscode.TextEditorSelectionChangeKind.Mouse) return;
    if (!blameSettings().gutter.openCommitOnClick) return;
    const editor = event.textEditor;
    const document = editor.document;
    const labels = this.labels.get(document.uri.toString());
    // Edited since the labels were drawn: they may name the wrong lines until the next refresh.
    if (!labels || labels.version !== document.version || !this.isShown(document)) return;
    const line = clickedLabelLine(
      event.selections,
      labels.commits,
      (index) => document.lineAt(index).text.length,
    );
    const commit = line === undefined ? undefined : labels.commits.get(line);
    if (!commit) return;
    const clicked = editor.selection;
    this.clickTimer = setTimeout(() => {
      if (editor.selections.length !== 1 || !editor.selection.isEqual(clicked)) return;
      if (commit.uncommitted) {
        void vscode.commands.executeCommand(
          OPEN_CHANGES_COMMAND,
          openChangesArgs(document, labels.root, commit),
        );
      } else {
        void vscode.commands.executeCommand(DETAILS_COMMAND, {
          root: labels.root,
          sha: commit.sha,
        });
      }
    }, CLICK_DELAY_MS);
  }

  private clear(editor: vscode.TextEditor): void {
    editor.setDecorations(this.text, []);
  }

  private editorsOf(document: vscode.TextDocument): vscode.TextEditor[] {
    return vscode.window.visibleTextEditors.filter((editor) => editor.document === document);
  }

  private updateContext(): void {
    const document = vscode.window.activeTextEditor?.document;
    void vscode.commands.executeCommand(
      'setContext',
      SHOWN_CONTEXT_KEY,
      document !== undefined && this.isShown(document),
    );
  }
}
