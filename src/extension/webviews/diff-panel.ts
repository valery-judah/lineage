import { existsSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  DiffInput,
  DiffViewData,
  DiffViewSettings,
  EditorTarget,
  ExtensionToWebview,
  LineSelection,
  PaneSizes,
  StagingAction,
  StagingKind,
  SyntaxTheme,
  WebviewToExtension,
} from '../../protocol/messages';
import { registerCodePanel } from '../code/code-commands';
import type { CodeDiff } from '../code/code-documents';
import { CodeFeatures } from '../code/code-features';
import type { EngineClient } from '../engine-client';
import { type GitRunner, gitErrorText } from '../git/runner';
import { log, showError } from '../log';
import { loadActiveTheme, onThemeChange } from '../theme/active-theme';
import { applyViewerEdits, indentation, saveDocument } from './diff-edits';
import {
  engineOptions,
  onDiffSettingsChange,
  readDiffSettings,
  sameEngineOptions,
  updateDiffSettings,
} from './diff-settings';
import { canEditNewSide, editorTargets } from './editor-targets';
import { type DiffStart, type FileList, fileListPosition } from './file-list';
import { getWebviewHtml, webviewResourceRoots } from './html';
import { type DiffFiles, openInEditor } from './open-in-editor';
import { receivePageMessage } from './page-messages';
import { onPaneSizesChange, readPaneSizes, savePaneSizes } from './pane-sizes';

export type { DiffStart, FileList, ListPlacement } from './file-list';
export { openFromList } from './file-list';
export type { DiffFiles } from './open-in-editor';

export interface DiffPanelDeps {
  extensionUri: vscode.Uri;
  engine: EngineClient;
  git: GitRunner;
}

/** Where the shown versions come from, for diffs that change: the panel reads them again. */
export interface DiffSource {
  /** A document whose edits change the diff (the working copy). */
  uri?: vscode.Uri;
  /** Fires when the versions may have changed for another reason, such as the index changing. */
  onDidChange?: vscode.Event<unknown>;
  read(): DiffInput | Promise<DiffInput>;
}

/** Stages, unstages, or discards for a diff of the index and the working copy (or HEAD and the index). */
export interface StagingHandler {
  kind: StagingKind;
  /** `current` holds the versions the viewer shows, just read again. */
  apply(
    action: StagingAction,
    selection: LineSelection | 'file',
    current: DiffInput,
  ): Promise<void>;
}

export interface DiffPanelOptions {
  /** Recompute the diff when the source changes. */
  source?: DiffSource;
  /** Show the change before or after this one in the file's history (the viewer's Older / Newer buttons). */
  navigate?: (direction: 'older' | 'newer') => Promise<void>;
  staging?: StagingHandler;
  /** The list of files the diff belongs to; the viewer moves to the other files. */
  fileList?: FileList;
  /** Where the viewer starts: at the first change (the default) or the last. */
  start?: DiffStart;
  /** Where the file is, so the viewer can open its versions in the editor. */
  files?: DiffFiles;
}

/** Wait this long after the last edit before recomputing the diff. */
const REFRESH_DELAY_MS = 250;

/** Compares the two versions with the engine, using the ignore settings. */
export async function computeDiff(
  engine: EngineClient,
  input: DiffInput,
  settings: DiffViewSettings,
): Promise<DiffViewData> {
  const result = await engine.request('diff', {
    languageId: input.languageId,
    before: input.before.text,
    after: input.after.text,
    options: engineOptions(settings),
  });
  return { ...input, result };
}

/** The diff viewer panel. One panel is reused for every diff. */
export class DiffPanel {
  private static current: DiffPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];
  private input: DiffInput | undefined;
  private data: DiffViewData | undefined;
  private settings = readDiffSettings();
  private options: DiffPanelOptions = {};
  /** Listens to the source's onDidChange. */
  private sourceSubscription: vscode.Disposable | undefined;
  private theme: Promise<SyntaxTheme | null> = loadActiveTheme(log);
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /** Increases with every new diff, so a slow, outdated result can't replace a newer one. */
  private version = 0;
  /** The texts of recently shown diffs, by version: staging requests name the diff they saw. */
  private readonly shown = new Map<number, { before: string; after: string }>();
  /** The last edit from the viewer that was applied (or failed); see `EditableInfo.seq`. */
  private editSeq = 0;
  /** The viewer's edits, applied one at a time, in order. */
  private edits: Promise<void> = Promise.resolve();
  /** Hover, Go to Definition, and the other language features of the code shown. */
  private readonly code: CodeFeatures;

  /** Computes the diff and shows it. Throws when the engine fails. */
  static async show(
    deps: DiffPanelDeps,
    input: DiffInput,
    options: DiffPanelOptions = {},
  ): Promise<void> {
    const settings = DiffPanel.current?.settings ?? readDiffSettings();
    const data = await computeDiff(deps.engine, input, settings);
    DiffPanel.current ??= new DiffPanel(deps);
    const panel = DiffPanel.current;
    clearTimeout(panel.refreshTimer);
    panel.options = options;
    panel.sourceSubscription?.dispose();
    panel.sourceSubscription = options.source?.onDidChange?.(() => panel.scheduleRecompute());
    const version = ++panel.version;
    panel.input = input;
    panel.update(data, version, true);
  }

  /**
   * Opens a version of the shown file in the editor, at the line the viewer shows (F4). The
   * viewer knows the line, so it's asked to send the request. Only while the viewer is the active
   * tab: once the file opens, a repeated F4 is for the editor.
   */
  static requestOpenInEditor(target: EditorTarget): void {
    const panel = DiffPanel.current;
    if (!panel?.panel.active) return;
    const message: ExtensionToWebview = { type: 'requestOpenInEditor', target };
    void panel.panel.webview.postMessage(message);
  }

  /** Saves the file the viewer edits (Ctrl+S or Cmd+S while the viewer is the active tab). */
  static async save(): Promise<void> {
    const panel = DiffPanel.current;
    const uri = panel?.options.source?.uri;
    if (!panel?.panel.active || !uri) return;
    await saveDocument(uri).catch((error: unknown) => {
      showError(`Couldn’t save ${panel.input?.path}: ${gitErrorText(error)}`, error);
    });
  }

  private constructor(private readonly deps: DiffPanelDeps) {
    this.code = new CodeFeatures(deps.git);
    this.panel = vscode.window.createWebviewPanel(
      'lineage.diff',
      'Diff',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        localResourceRoots: webviewResourceRoots(deps.extensionUri),
      },
    );
    this.panel.webview.html = getWebviewHtml(this.panel.webview, deps.extensionUri, 'diff');
    const panel = this.panel;

    this.disposables.push(
      // The webview sends "ready" each time it loads, including after it was hidden and shown again.
      this.panel.webview.onDidReceiveMessage((message: WebviewToExtension) =>
        this.onMessage(message),
      ),
      onThemeChange(() => {
        this.theme = loadActiveTheme(log);
        void this.postTheme();
      }),
      onDiffSettingsChange(() => {
        const previous = this.settings;
        this.settings = readDiffSettings();
        this.postSettings();
        if (!sameEngineOptions(previous, this.settings)) this.recompute(true);
      }),
      onPaneSizesChange((sizes) => this.postPaneSizes(sizes)),
      registerCodePanel({
        get active() {
          return panel.active;
        },
        requestCommand: (command, place) => {
          const message: ExtensionToWebview = {
            type: 'requestCodeCommand',
            command,
            ...(place && { place }),
          };
          void panel.webview.postMessage(message);
        },
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const uri = this.options.source?.uri;
        if (uri && event.document.uri.toString() === uri.toString()) this.scheduleRecompute();
      }),
    );
    this.panel.onDidDispose(() => {
      clearTimeout(this.refreshTimer);
      this.sourceSubscription?.dispose();
      for (const disposable of this.disposables) disposable.dispose();
      DiffPanel.current = undefined;
    });
  }

  private async onMessage(message: WebviewToExtension): Promise<void> {
    if (receivePageMessage('Diff viewer', message)) return;
    if (message.type === 'ready') {
      await this.postTheme();
      this.postSettings();
      this.postPaneSizes(readPaneSizes());
      this.post();
    } else if (message.type === 'changeSettings') {
      await updateDiffSettings(message.settings);
    } else if (message.type === 'savePaneSizes') {
      await savePaneSizes(message.sizes);
    } else if (message.type === 'navigate') {
      await this.options.navigate?.(message.direction).catch((error: unknown) => {
        showError(`Couldn’t open that change: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'staging') {
      await this.applyStaging(message.action, message.selection, message.version);
    } else if (message.type === 'openListFile') {
      const list = this.options.fileList;
      const index = list ? list.index + message.direction : -1;
      if (!list || index < 0 || index >= list.paths.length) return;
      await list.open(index, message.start).catch((error: unknown) => {
        showError(`Couldn’t open that file: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'edit') {
      // The file the edit is for, before another diff can replace it.
      const uri = this.options.source?.uri;
      const path = this.input?.path;
      this.edits = this.edits.then(async () => {
        try {
          if (uri) await applyViewerEdits(uri, message.changes);
          this.editSeq = Math.max(this.editSeq, message.seq);
        } catch (error) {
          showError(`Couldn’t change ${path}: ${gitErrorText(error)}`, error);
          // Shows the text as it is, so the viewer drops the edit.
          this.editSeq = Math.max(this.editSeq, message.seq);
          this.recompute(true);
        }
      });
    } else if (message.type === 'codeQuery' || message.type === 'codeCommand') {
      const answer = await this.code.answer(this.codeDiff(), message);
      const reply: ExtensionToWebview = { type: 'codeAnswer', id: message.id, answer };
      void this.panel.webview.postMessage(reply);
    } else if (message.type === 'openHoverLink') {
      await this.code.openHoverLink(message.href).catch((error: unknown) => {
        showError(`Couldn’t open the link: ${gitErrorText(error)}`, error);
      });
    } else if (message.type === 'openInEditor') {
      const { files } = this.options;
      if (!files || !this.input) return;
      await openInEditor(this.deps.git, files, this.input, message.target, message.lines).catch(
        (error: unknown) => {
          showError(`Couldn’t open ${this.input?.path}: ${gitErrorText(error)}`, error);
        },
      );
    }
  }

  /** The diff shown, as the language features need it; undefined without its folder. */
  private codeDiff(): CodeDiff | undefined {
    const { files, source } = this.options;
    const input = this.input;
    if (!files || !input) return undefined;
    return {
      root: files.root,
      workingPath: files.workingPath ?? input.path,
      input,
      // The viewer edits the new side, so its pane has the document's text.
      ...(source?.uri && canEditNewSide(input) && { live: 'after' as const }),
    };
  }

  /**
   * Stages, unstages, or discards, after checking that the viewer shows the current versions:
   * line numbers from an outdated diff would pick the wrong lines.
   */
  private async applyStaging(
    action: StagingAction,
    selection: LineSelection | 'file',
    version: number,
  ): Promise<void> {
    const { staging, source } = this.options;
    if (!staging || !source) return;
    try {
      const current = await source.read();
      const shown = this.shown.get(version);
      const outdated =
        !shown || current.before.text !== shown.before || current.after.text !== shown.after;
      if (outdated) {
        this.recompute();
        void vscode.window.showInformationMessage(
          'The file changed after the diff was shown. Check the updated diff and try again.',
        );
        return;
      }
      await staging.apply(action, selection, current);
    } catch (error) {
      showError(`Couldn’t ${action}: ${gitErrorText(error)}`, error);
    }
    this.recompute();
  }

  private scheduleRecompute(): void {
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.recompute(), REFRESH_DELAY_MS);
  }

  /**
   * Compares again after a change to the source, unless both texts are the same as before
   * (`force`: also then, such as when an ignore setting changed).
   */
  private recompute(force = false): void {
    clearTimeout(this.refreshTimer);
    const version = ++this.version;
    const source = this.options.source;
    // Read first: the text then includes at least these edits.
    const seq = this.editSeq;
    void (async () => {
      const input = source ? await source.read() : this.input;
      if (!input || version !== this.version) return;
      const previous = this.input;
      const unchanged =
        previous?.before.text === input.before.text && previous.after.text === input.after.text;
      if (unchanged && !force && seq === this.shownSeq) return;
      this.input = input;
      const data = await computeDiff(this.deps.engine, input, this.settings);
      if (version === this.version) this.update(data, version, false, seq);
    })().catch((error: unknown) => {
      showError(`Couldn’t update the diff: ${gitErrorText(error)}`, error);
    });
  }

  /** The `editSeq` of the shown diff. */
  private shownSeq = 0;

  private update(data: DiffViewData, version: number, reveal: boolean, seq = this.editSeq): void {
    this.shown.set(version, { before: data.before.text, after: data.after.text });
    for (const old of this.shown.keys()) if (old < version - 10) this.shown.delete(old);
    const { staging, fileList, start, files, source } = this.options;
    this.shownSeq = seq;
    this.data = {
      ...data,
      ...(staging && { staging: { kind: staging.kind, version } }),
      ...(fileList && { fileList: fileListPosition(fileList) }),
      ...(start && { start }),
      ...(source?.uri && canEditNewSide(data) && { editable: { seq, ...indentation(source.uri) } }),
      ...(files && {
        editorTargets: editorTargets(
          data,
          existsSync(path.join(files.root, files.workingPath ?? data.path)),
        ),
      }),
    };
    this.panel.title = `${staging?.kind === 'staged' ? 'Staged' : staging ? 'Unstaged' : 'Diff'}: ${path.posix.basename(data.path)}`;
    if (reveal) this.panel.reveal();
    this.post();
  }

  private async postTheme(): Promise<void> {
    const message: ExtensionToWebview = { type: 'theme', theme: await this.theme };
    await this.panel.webview.postMessage(message);
  }

  private postSettings(): void {
    const message: ExtensionToWebview = { type: 'settings', settings: this.settings };
    void this.panel.webview.postMessage(message);
  }

  private postPaneSizes(sizes: PaneSizes): void {
    const message: ExtensionToWebview = { type: 'paneSizes', sizes };
    void this.panel.webview.postMessage(message);
  }

  private post(): void {
    if (!this.data) return;
    const message: ExtensionToWebview = { type: 'showDiff', data: this.data };
    void this.panel.webview.postMessage(message);
  }
}
