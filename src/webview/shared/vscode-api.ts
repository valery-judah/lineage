import type { ExtensionToWebview, WebviewToExtension } from '../../protocol/messages';
import { failPage } from './page-failure';

interface VsCodeApi {
  postMessage(message: WebviewToExtension): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

// VS Code allows only one call to acquireVsCodeApi per webview.
const api = acquireVsCodeApi();

export function postMessage(message: WebviewToExtension): void {
  api.postMessage(message);
}

/**
 * Calls the handler for each message from the extension host. Returns a function that stops it.
 * When the handler fails, the page shows the error, since it missed what the message said.
 */
export function onMessage(handler: (message: ExtensionToWebview) => void): () => void {
  const listener = (event: MessageEvent<ExtensionToWebview>) => {
    try {
      handler(event.data);
    } catch (error) {
      failPage(error);
    }
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
}

/** State kept while the webview is hidden and restored after VS Code reloads it. */
export function getState<T>(): T | undefined {
  return api.getState() as T | undefined;
}

export function setState(state: unknown): void {
  api.setState(state);
}
