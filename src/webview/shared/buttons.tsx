// The buttons and links of pages, footers, and notices. Toolbars use IconButton and TextButton
// (toolbar.tsx), which also make the copy button after a hash.
import type { ReactNode } from 'react';
import { openMenu } from './native-menu';
import { Icon } from './toolbar';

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

/**
 * A wide main button with a ⌄ button at its end that opens one of VS Code's menus, as the Commit
 * button of the Source Control view. The menu works while the main button is off.
 */
export function SplitButton({
  icon,
  spinning,
  title,
  disabled,
  menuTitle,
  menuDisabled,
  menuContext,
  onClick,
  children,
}: {
  icon: string;
  /** Something is running: the icon turns. */
  spinning?: boolean;
  title?: string | undefined;
  disabled?: boolean;
  menuTitle: string;
  menuDisabled?: boolean;
  /** The page's data-vscode-context for the menu (see native-menu.ts). */
  menuContext(): object;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <div className="split-button">
      <button
        type="button"
        className="button primary split-button-main"
        title={title}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon name={spinning ? `${icon} codicon-modifier-spin` : icon} />
        <span className="split-button-label">{children}</span>
      </button>
      <button
        type="button"
        className="button primary split-button-menu"
        title={menuTitle}
        aria-label={menuTitle}
        aria-haspopup="menu"
        disabled={menuDisabled}
        onClick={(event) => {
          event.stopPropagation();
          const button = event.currentTarget;
          const { left, bottom } = (button.parentElement ?? button).getBoundingClientRect();
          openMenu(button, menuContext(), left, bottom);
        }}
      >
        <Icon name="chevron-down" />
      </button>
    </div>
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
