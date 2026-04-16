import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './buttons';
import { Notice } from './Notice';
import { errorMessage, errorReport, showFailuresWith } from './page-failure';
import { postMessage } from './vscode-api';

type State = { failed: false } | { failed: true; error: unknown };

/**
 * Shows the error in place of the page when its code fails, instead of a blank page, and sends the
 * error to the Lineage output channel. Reload draws the page again: it asks the extension for its
 * data, as a page that just opened.
 */
export class PageErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };
  private stop: (() => void) | undefined;

  static getDerivedStateFromError(error: unknown): State {
    return { failed: true, error };
  }

  override componentDidMount(): void {
    this.stop = showFailuresWith((error) => {
      report(errorReport(error));
      this.setState({ failed: true, error });
    });
  }

  override componentWillUnmount(): void {
    this.stop?.();
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    report(errorReport(error, info.componentStack));
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="notice-frame">
        <Notice
          kind="error"
          actions={
            <>
              <Button onClick={() => postMessage({ type: 'showOutput' })}>Show Output</Button>
              <Button onClick={() => this.setState({ failed: false })}>Reload</Button>
            </>
          }
        >
          Couldn’t show this view: {errorMessage(this.state.error)}
        </Notice>
      </div>
    );
  }
}

function report(details: string): void {
  postMessage({ type: 'pageError', details });
}
