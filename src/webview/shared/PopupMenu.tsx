import { type ReactNode, useEffect, useRef, useState } from 'react';

/** The menu's width at most, to decide which way it opens. */
const MENU_WIDTH = 260;

/**
 * A button that opens a menu of options below it; a click outside or Escape closes it. Children
 * given as a function get a function that closes the menu, such as after a pick.
 */
export function PopupMenu({
  label,
  title,
  className,
  disabled,
  children,
}: {
  label: ReactNode;
  title: string;
  className?: string;
  disabled?: boolean;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  /** Opens to the right of the button when there's no room to its left. */
  const [toRight, setToRight] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <span className="popup-anchor" ref={anchor}>
      <button
        type="button"
        className={className ?? 'icon-button'}
        aria-expanded={open}
        aria-haspopup="menu"
        title={title}
        disabled={disabled}
        onClick={() => {
          const left = anchor.current?.getBoundingClientRect().right ?? 0;
          setToRight(left < MENU_WIDTH);
          setOpen((value) => !value);
        }}
      >
        {label}
      </button>
      {open && (
        <div className={`popup-menu${toRight ? ' to-right' : ''}`} role="menu">
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </span>
  );
}

export function MenuTitle({ children }: { children: ReactNode }) {
  return <div className="popup-menu-title">{children}</div>;
}

export function MenuCheck({
  label,
  checked,
  title,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  title?: string;
  /** Shown dimmed, and clicks don't change it; `title` should say why. */
  disabled?: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <label className={`popup-menu-item${disabled ? ' disabled' : ''}`} title={title}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export function MenuRadio({
  label,
  name,
  checked,
  title,
  onSelect,
}: {
  label: string;
  name: string;
  checked: boolean;
  title?: string;
  onSelect(): void;
}) {
  return (
    <label className="popup-menu-item" title={title}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} />
      {label}
    </label>
  );
}
