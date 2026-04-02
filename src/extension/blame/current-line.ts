// Blame for the line with the cursor: faint text at the end of the line (with a hover), and the
// status bar.
import * as vscode from 'vscode';
import type { GitApi } from '../git/vscode-git';
import { autolinksFor } from '../remotes/issue-links';
import type { BlameService, DocumentBlame } from './blame-service';
import type { FileBlameAnnotations } from './file-blame';
import { blameTokens, formatTemplate } from './format';
import { blameHover, OPEN_CHANGES_COMMAND, openChangesArgs } from './hover';
import { affectsDates, blameSettings, dateFormat, dateSource } from './settings';

/** Wait this long after the last edit before blaming the edited text again. */
const EDIT_DELAY_MS = 500;
/** Wait this long after the cursor moves, so holding an arrow key doesn't redraw every line. */
const CURSOR_DELAY_MS = 30;

export class CurrentLineBlame implements vscode.Disposable {
  private readonly decoration = vscode.window.createTextEditorDecorationType({
    after: {
      margin: '0 0 0 3em',
      color: new vscode.ThemeColor('lineage.blame.currentLineForeground'),
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedOpen,
  });
  private readonly statusBar = vscode.window.createStatusBarItem(
    'lineage.blame',
    vscode.StatusBarAlignment.Right,
    100,
  );
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with every update, so a slow blame can't draw over a newer state. */
  private generation = 0;

  constructor(
    private readonly blame: BlameService,
    /** While a file shows file blame, the end-of-line text would repeat it, so it's hidden. */
    private readonly fileBlame: Pick<FileBlameAnnotations, 'isShown' | 'onDidChangeShown'>,
    private readonly gitApi: GitApi,
  ) {
    this.statusBar.name = 'Lineage: blame';
    this.disposables.push(
      fileBlame.onDidChangeShown(() => this.schedule(0)),
      this.decoration,
      this.statusBar,
      vscode.window.onDidChangeActiveTextEditor(() => this.schedule(0)),
      vscode.window.onDidChangeTextEditorSelection((event) => {
        if (event.textEditor === vscode.window.activeTextEditor) this.schedule(CURSOR_DELAY_MS);
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const editor = vscode.window.activeTextEditor;
        if (event.document !== editor?.document || event.contentChanges.length === 0) return;
        // The shown blame describes the text before this edit; hide it until it's recomputed.
        this.clear(editor);
        this.schedule(EDIT_DELAY_MS);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('lineage.blame') ||
          event.affectsConfiguration('lineage.autolinks') ||
          affectsDates(event)
        ) {
          this.schedule(0);
        }
      }),
      blame.onDidChange(() => this.schedule(0)),
    );
    this.schedule(0);
  }

  dispose(): void {
    clearTimeout(this.timer);
    for (const disposable of this.disposables) disposable.dispose();
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.update(), delay);
  }

  private async update(): Promise<void> {
    const generation = ++this.generation;
    const editor = vscode.window.activeTextEditor;
    const settings = blameSettings();
    if (!editor || (!settings.currentLine.enabled && !settings.statusBar.enabled)) {
      if (editor) this.clear(editor);
      this.statusBar.hide();
      return;
    }

    const document = editor.document;
    let documentBlame = this.blame.peek(document);
    if (!documentBlame) {
      documentBlame = await this.blame.get(document);
      if (generation !== this.generation) return;
    }
    if (!documentBlame || documentBlame.version !== document.version) {
      this.clear(editor);
      this.statusBar.hide();
      return;
    }
    await this.render(editor, documentBlame, generation);
  }

  private async render(
    editor: vscode.TextEditor,
    documentBlame: DocumentBlame,
    generation: number,
  ): Promise<void> {
    const settings = blameSettings();
    const line = editor.selection.active.line;
    const blameLine = documentBlame.blame.lines[line];
    if (!blameLine) {
      this.clear(editor);
      this.statusBar.hide();
      return;
    }

    const { commit } = blameLine;
    const tokens = blameTokens(commit, {
      now: Date.now(),
      locale: vscode.env.language,
      userEmail: documentBlame.userEmail,
      dateFormat: dateFormat(),
      dateSource: dateSource(),
    });
    const args = openChangesArgs(editor.document, documentBlame.root, commit);
    const message = commit.uncommitted
      ? undefined
      : await this.blame.message(documentBlame.root, commit.sha).catch(() => undefined);
    if (generation !== this.generation) return;
    const hover = settings.hover.enabled
      ? blameHover(commit, tokens, message, args, autolinksFor(this.gitApi, documentBlame.root))
      : undefined;

    if (settings.currentLine.enabled && !this.fileBlame.isShown(editor.document)) {
      const end = editor.document.lineAt(line).range.end;
      editor.setDecorations(this.decoration, [
        {
          range: new vscode.Range(end, end),
          ...(hover && { hoverMessage: hover }),
          renderOptions: {
            after: { contentText: formatTemplate(settings.currentLine.format, tokens) },
          },
        },
      ]);
    } else {
      this.clear(editor);
    }

    if (settings.statusBar.enabled) {
      this.statusBar.text = `$(git-commit) ${formatTemplate(settings.statusBar.format, tokens)}`;
      this.statusBar.tooltip = hover;
      this.statusBar.command = {
        title: commit.uncommitted ? 'Compare with HEAD' : 'Open changes',
        command: OPEN_CHANGES_COMMAND,
        arguments: [args],
      };
      this.statusBar.show();
    } else {
      this.statusBar.hide();
    }
  }

  private clear(editor: vscode.TextEditor): void {
    editor.setDecorations(this.decoration, []);
  }
}
