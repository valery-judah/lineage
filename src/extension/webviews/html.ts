import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';

export type WebviewKind =
  | 'diff'
  | 'changes'
  | 'changesList'
  | 'conflicts'
  | 'merge'
  | 'graph'
  | 'historyChart';

/** HTML page that loads the webview bundle (dist/webview) and tells it which view to show. */
export function getWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  view: WebviewKind,
): string {
  const base = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
  const script = webview.asWebviewUri(vscode.Uri.joinPath(base, 'webview.js'));
  const style = webview.asWebviewUri(vscode.Uri.joinPath(base, 'webview.css'));
  const nonce = randomBytes(16).toString('base64');

  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    // The nonce allows the entry script; cspSource allows the grammar files it loads on demand.
    `script-src 'nonce-${nonce}' ${webview.cspSource}`,
    `font-src ${webview.cspSource}`,
    // Icons of the file icon theme.
    `img-src ${webview.cspSource}`,
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${style}">
</head>
<body data-view="${view}">
  <div id="root"></div>
  <script type="module" nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}

export function webviewResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
  return [vscode.Uri.joinPath(extensionUri, 'dist', 'webview')];
}
