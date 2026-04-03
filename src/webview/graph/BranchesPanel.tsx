import { useMemo, useState } from 'react';
import type { GraphRef } from '../../protocol/messages';
import { Icon } from '../shared/toolbar';
import { RefIcon } from './GraphRow';
import { refTree, type TreeNode } from './ref-tree';

interface Props {
  refs: readonly GraphRef[];
  root: string;
  /** The ref the graph is filtered to; undefined for all branches. */
  selected: string | undefined;
  onSelect(ref: string | undefined): void;
}

/** Each level of the tree is indented by the width of a folder's arrow and the gap after it. */
const INDENT = 18;

/** The arrow before a folder, as in VS Code's trees. */
function TreeChevron({ open }: { open: boolean }) {
  return (
    <span className="tree-chevron">
      <Icon name={open ? 'chevron-down' : 'chevron-right'} />
    </span>
  );
}

/** The branches and tags, by kind and folder. Clicking one shows only its commits. */
export function BranchesPanel({ refs, root, selected, onSelect }: Props) {
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set(['tags']));
  const shown = useMemo(() => {
    const query = search.trim().toLowerCase();
    return query ? refs.filter((ref) => ref.name.toLowerCase().includes(query)) : refs;
  }, [refs, search]);
  const sections = [
    {
      key: 'local',
      label: 'Local',
      nodes: refTree(
        shown.filter((ref) => ref.kind === 'branch'),
        'local',
      ),
    },
    {
      key: 'remote',
      label: 'Remote',
      nodes: refTree(
        shown.filter((ref) => ref.kind === 'remote'),
        'remote',
      ),
    },
    {
      key: 'tags',
      label: 'Tags',
      nodes: refTree(
        shown.filter((ref) => ref.kind === 'tag'),
        'tags',
      ),
    },
  ].filter((section) => section.nodes.length > 0);
  const current = refs.find((ref) => ref.current);
  // While searching, every folder is open.
  const isOpen = (key: string) => search.trim() !== '' || !closed.has(key);
  const toggle = (key: string) =>
    setClosed((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const renderNodes = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) =>
      node.ref ? (
        <button
          key={node.key}
          type="button"
          className={`tree-item${selected === node.ref.name ? ' selected' : ''}${node.ref.current ? ' current' : ''}`}
          style={{ paddingLeft: 8 + depth * INDENT }}
          title={`Show only the commits of ${node.ref.name}`}
          onClick={() => onSelect(selected === node.ref?.name ? undefined : node.ref?.name)}
          data-vscode-context={JSON.stringify({
            webviewSection: 'ref',
            root,
            ref: node.ref.name,
            refKind: node.ref.kind,
            current: Boolean(node.ref.current),
            preventDefaultContextMenuItems: true,
          })}
        >
          <RefIcon kind={node.ref.kind} />
          <span className="tree-label">{node.label}</span>
        </button>
      ) : (
        <div key={node.key}>
          <button
            type="button"
            className="tree-item folder"
            style={{ paddingLeft: 8 + depth * INDENT }}
            aria-expanded={isOpen(node.key)}
            onClick={() => toggle(node.key)}
          >
            <TreeChevron open={isOpen(node.key)} />
            <span className="tree-label">{node.label}</span>
          </button>
          {isOpen(node.key) && renderNodes(node.children, depth + 1)}
        </div>
      ),
    );

  return (
    <nav className="graph-branches" aria-label="Branches and tags">
      <input
        className="graph-input"
        type="search"
        placeholder="Branch or tag"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div className="tree">
        <button
          type="button"
          className={`tree-item${selected === undefined ? ' selected' : ''}`}
          onClick={() => onSelect(undefined)}
        >
          <span className="tree-label">All Branches</span>
        </button>
        <button
          type="button"
          className={`tree-item${selected === 'HEAD' ? ' selected' : ''}`}
          title={current ? `HEAD is on ${current.name}` : 'HEAD is detached'}
          onClick={() => onSelect(selected === 'HEAD' ? undefined : 'HEAD')}
        >
          <span className="tree-label">HEAD (current branch)</span>
        </button>
        {sections.map((section) => (
          <div key={section.key}>
            <button
              type="button"
              className="tree-item folder"
              aria-expanded={isOpen(section.key)}
              onClick={() => toggle(section.key)}
            >
              <TreeChevron open={isOpen(section.key)} />
              <span className="tree-label">{section.label}</span>
            </button>
            {isOpen(section.key) && renderNodes(section.nodes, 1)}
          </div>
        ))}
      </div>
    </nav>
  );
}
