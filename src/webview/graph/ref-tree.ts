// The branches panel's tree: refs grouped into folders by the parts of their names.
import type { GraphRef } from '../../protocol/messages';

/** A folder of branches ("feature/…") or a branch, tag, or remote branch. */
export interface TreeNode {
  label: string;
  /** Full path of the folder, for remembering which folders are closed. */
  key: string;
  ref?: GraphRef;
  children: TreeNode[];
}

/** Groups refs into folders by the parts of their names: "feature/export" is in "feature". */
export function refTree(refs: readonly GraphRef[], prefix: string): TreeNode[] {
  const root: TreeNode = { label: '', key: prefix, children: [] };
  for (const ref of refs) {
    const parts = ref.name.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      const key = `${node.key}/${part}`;
      let folder = node.children.find((child) => !child.ref && child.key === key);
      if (!folder) {
        folder = { label: part, key, children: [] };
        node.children.push(folder);
      }
      node = folder;
    }
    node.children.push({
      label: parts.at(-1) ?? ref.name,
      key: `${node.key}/${ref.name}`,
      ref,
      children: [],
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort(
        (a, b) => Number(Boolean(a.ref)) - Number(Boolean(b.ref)) || a.label.localeCompare(b.label),
      )
      .map((node) => ({ ...node, children: sort(node.children) }));
  return sort(root.children);
}
