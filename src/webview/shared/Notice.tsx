import type { ReactNode } from 'react';
import { Icon } from './toolbar';

export type NoticeKind = 'info' | 'warning' | 'error';

/**
 * A message in a page, in the theme's info, warning, or error colors, with its buttons under it.
 * Screen readers read errors at once and the others when they're done.
 */
export function Notice({
  kind,
  children,
  actions,
}: {
  kind: NoticeKind;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={kind} />
      <div className="notice-body">
        {children}
        {actions && <div className="notice-actions">{actions}</div>}
      </div>
    </div>
  );
}
