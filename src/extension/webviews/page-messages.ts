// Messages that every page may send: Show Output, the error that stopped the page, and the steps of
// showing it. A page whose code fails shows the error in place of what it showed
// (src/webview/shared/PageErrorBoundary.tsx). The steps are for the Debug log level
// (src/webview/shared/page-log.ts).
import type { WebviewToExtension } from '../../protocol/messages';
import { logDebug, logError, showLog } from '../log';

/**
 * Shows the output channel, or writes down the error that stopped the page, named `page`, such as
 * "Changes view", or a step of showing it. False for every other message.
 */
export function receivePageMessage(page: string, message: WebviewToExtension): boolean {
  switch (message.type) {
    case 'showOutput':
      showLog();
      return true;
    case 'pageError':
      logError(`${page}: the page stopped working.\n${message.details}`);
      return true;
    case 'pageLog':
      logDebug(`${page}: page ${message.text}`);
      return true;
    default:
      return false;
  }
}
