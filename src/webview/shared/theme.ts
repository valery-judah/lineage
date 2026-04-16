import { EditorView } from '@codemirror/view';

/** CodeMirror styles that use the current VS Code theme's colors and editor font. */
export const vscodeTheme = EditorView.theme({
  // The editor only. The box that holds an editor's hovers in the page's body has the same
  // classes, and if each such box were as tall as the page, the page would scroll.
  '&.cm-editor': { height: '100%' },
  '&': {
    color: 'var(--vscode-editor-foreground)',
    backgroundColor: 'var(--vscode-editor-background)',
    fontSize: 'var(--vscode-editor-font-size)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--vscode-editor-font-family)',
    lineHeight: '1.5',
  },
  '.cm-gutters': {
    color: 'var(--vscode-editorLineNumber-foreground)',
    backgroundColor: 'var(--vscode-editorGutter-background, var(--vscode-editor-background))',
    border: 'none',
  },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--vscode-editor-selectionBackground)',
  },
  // Hovers and notes from the language features, as VS Code's editor hover.
  '.cm-tooltip': {
    border: '1px solid var(--vscode-editorHoverWidget-border, var(--vscode-widget-border))',
    borderRadius: '3px',
    color: 'var(--vscode-editorHoverWidget-foreground, var(--vscode-foreground))',
    backgroundColor: 'var(--vscode-editorHoverWidget-background, var(--vscode-editor-background))',
    boxShadow: '0 2px 8px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.35))',
  },
});
