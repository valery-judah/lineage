// How a page's failing code becomes visible. React shows nothing of a page whose drawing failed,
// and a message handler that fails leaves the page as it was, so the view would stay blank or out
// of date. Both go to PageErrorBoundary, which shows the error in place of the page.

/** Shows an error in the page: set by the page's PageErrorBoundary. */
let show: ((error: unknown) => void) | undefined;

/** Shows an error that the page's code threw outside drawing, such as in a message handler. */
export function failPage(error: unknown): void {
  console.error(error);
  show?.(error);
}

/** Makes `handler` show the errors that failPage gets. Returns a function that stops it. */
export function showFailuresWith(handler: (error: unknown) => void): () => void {
  show = handler;
  return () => {
    if (show === handler) show = undefined;
  };
}

/** The error in a line or two, for the page. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return String(error);
}

/**
 * The error with where it happened, for the output channel: its stack, and the components it
 * happened in when React gives them.
 */
export function errorReport(error: unknown, componentStack?: string | null): string {
  const text =
    error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);
  // React's starts with a line break.
  const components = componentStack?.replace(/^\n+|\s+$/g, '');
  return components ? `${text}\nIn the components:\n${components}` : text;
}
