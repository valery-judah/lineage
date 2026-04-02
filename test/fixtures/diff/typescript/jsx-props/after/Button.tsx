import type { ReactNode } from 'react';

interface ButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  icon?: ReactNode;
}

export function Button({ label, onClick, disabled = false, icon }: ButtonProps) {
  return (
    <button
      aria-label={label}
      className="btn btn-primary"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {icon}
      <span className="btn-label">{label}</span>
    </button>
  );
}
