// Lines between columns that can be dragged to change their widths, as in VS Code. The sizes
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
 * A vertical line to drag, placed by the stylesheet (`className`). `measure` turns the pointer's
 * position into the new size. A double-click puts back the default size.
 */
export function Sash({
  className,
  size,
  label,
  measure,
}: {
  className: string;
  size: keyof PaneSizes;
  label: string;
  measure(clientX: number, sash: HTMLElement): number;
}) {
  const [dragging, setDragging] = useState(false);
  const moved = useRef(false);
  const change = (value: number | undefined) => applySizes({ ...sizes, [size]: value });
  const save = () => postMessage({ type: 'savePaneSizes', sizes });

  return (
    <hr
      className={`sash ${className}${dragging ? ' dragging' : ''}`}
      aria-orientation="vertical"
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
        change(measure(event.clientX, event.currentTarget));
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
