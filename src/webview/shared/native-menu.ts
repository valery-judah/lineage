// VS Code's own context menus, which a page opens by what its elements say in data-vscode-context.
// The "webview/context" menus in package.json have the commands; they get the context.

/** Sets what a right-click on the element is on, right before VS Code reads it. */
export function setMenuContext(element: HTMLElement, context: object): void {
  // Without this, VS Code adds Cut, Copy, and Paste.
  const all = { preventDefaultContextMenuItems: true, ...context };
  element.dataset.vscodeContext = JSON.stringify(all);
}

/** Opens the element's menu at a place in the page, such as under a button. */
export function openMenu(element: HTMLElement, context: object, x: number, y: number): void {
  setMenuContext(element, context);
  element.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }),
  );
}

/** Opens the right-click menu of what is at a point in the page, as a right-click there would. */
export function openMenuAt(element: Element, x: number, y: number): void {
  const target = element.ownerDocument.elementFromPoint(x, y) ?? element;
  target.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 2,
    }),
  );
}
