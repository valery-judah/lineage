import type { ReactNode } from 'react';

interface ButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  icon?: ReactNode;
}

export function Button({ label, onClick, disabled = false, icon }: ButtonProps) {
  return (
    <button type="button" className="btn" onClick={onClick} disabled={disabled} aria-label={label}>
      {icon}
      <span className="btn-label">{label}</span>
    </button>
  );
}
