// Toolbar pieces that look like VS Code's own toolbars: buttons that show one of VS Code's icons
// (the codicon font), toggles, and the lines between groups of buttons.
import type { ReactNode } from 'react';

/** One of VS Code's icons by its name, such as "arrow-up" (see https://microsoft.github.io/vscode-codicons/). */
export function Icon({ name }: { name: string }) {
  return <span className={`codicon codicon-${name}`} aria-hidden="true" />;
}

/** A toolbar button that shows an icon. With `pressed`, it's a toggle that shows when it's on. */
export function IconButton({
  icon,
  title,
  pressed,
  disabled,
  onClick,
}: {
  icon: string;
  title: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className="tool-button"
      title={title}
      aria-label={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

/** A toolbar button with a short text, styled as the icon buttons. */
export function TextButton({
  title,
  disabled,
  onClick,
  children,
}: {
  title: string;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="tool-button text"
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Buttons that belong together, such as ↑ and ↓. */
export function ToolGroup({ children }: { children: ReactNode }) {
  return <span className="tool-group">{children}</span>;
}

/** A thin line between groups of toolbar buttons. */
export function ToolSeparator() {
  return <span className="tool-separator" aria-hidden="true" />;
}
