// Lines between columns or rows that can be dragged to change their sizes, as in VS Code. The sizes
// apply as CSS variables on the page's root, so every diff on a page follows one drag.
import { useEffect, useRef, useState } from 'react';
import type { PaneSizes } from '../../protocol/messages';
import { paneSizeStyles } from '../../protocol/pane-sizes';
import { onMessage, postMessage } from './vscode-api';

let sizes: PaneSizes = {};

function applySizes(next: PaneSizes): void {
  sizes = next;
  const root = document.documentElement.style;
  for (const [name, value] of Object.entries(paneSizeStyles(next))) {
    if (value === undefined) root.removeProperty(name);
    else root.setProperty(name, value);
  }
}

/** Applies the sizes the extension sends: the saved ones, and changes made in other panels. */
export function usePaneSizes(): void {
  useEffect(
    () =>
      onMessage((message) => {
        if (message.type === 'paneSizes') applySizes(message.sizes);
      }),
    [],
  );
}

/**
 * A line to drag, placed by the stylesheet (`className`): a vertical line between columns, or a
 * horizontal one between rows. `measure` turns the pointer's position (its x for a vertical line,
 * its y for a horizontal one) into the new size, or into several sizes when the drag changes more
 * than one. A double-click puts back the default size.
 */
export function Sash({
  className,
  size,
  label,
  orientation = 'vertical',
  measure,
}: {
  className: string;
  size: keyof PaneSizes;
  label: string;
  orientation?: 'vertical' | 'horizontal';
  measure(position: number, sash: HTMLElement): number | PaneSizes;
}) {
  const [dragging, setDragging] = useState(false);
  const moved = useRef(false);
  const change = (value: number | undefined | PaneSizes) =>
    applySizes({ ...sizes, ...(typeof value === 'object' ? value : { [size]: value }) });
  const save = () => postMessage({ type: 'savePaneSizes', sizes });

  return (
    <hr
      className={`sash ${orientation} ${className}${dragging ? ' dragging' : ''}`}
      aria-orientation={orientation}
      aria-label={label}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        // Keeps the press from selecting text.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        moved.current = false;
        setDragging(true);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        moved.current = true;
        const position = orientation === 'vertical' ? event.clientX : event.clientY;
        change(measure(position, event.currentTarget));
      }}
      // After the button is let go, and when the drag is cancelled.
      onLostPointerCapture={() => {
        setDragging(false);
        if (moved.current) save();
      }}
      onDoubleClick={() => {
        change(undefined);
        save();
      }}
    />
  );
}
