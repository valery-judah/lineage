import { type ReactNode, useEffect, useRef, useState } from 'react';

/** The menu's width at most, to decide which way it opens. */
const MENU_WIDTH = 260;

/** A button that opens a menu of options below it; a click outside or Escape closes it. */
export function PopupMenu({
  label,
  title,
  className,
  children,
}: {
  label: ReactNode;
  title: string;
  className?: string;
  children: ReactNode;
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
          {children}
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
  onChange,
}: {
  label: string;
  checked: boolean;
  title?: string;
  onChange(checked: boolean): void;
}) {
  return (
    <label className="popup-menu-item" title={title}>
      <input
        type="checkbox"
        checked={checked}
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
