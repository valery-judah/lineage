// The buttons and links of pages, footers, and notices. Toolbars use IconButton and TextButton
// (toolbar.tsx), which also make the copy button after a hash.
import type { ReactNode } from 'react';

/** A button as VS Code's: `primary` for the page's main action, gray for the others. */
export function Button({
  primary,
  title,
  disabled,
  onClick,
  children,
}: {
  primary?: boolean;
  title?: string | undefined;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={primary ? 'button primary' : 'button'}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** A link to a web page, such as an issue ID in a commit message. */
export function Link({
  href,
  title,
  children,
}: {
  href: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <a className="link" href={href} title={title}>
      {children}
    </a>
  );
}

/** A button that looks like a link, for an action inside a sentence, such as "Show all". */
export function LinkButton({
  title,
  onClick,
  children,
}: {
  title?: string;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="link" title={title} onClick={onClick}>
      {children}
    </button>
  );
}
