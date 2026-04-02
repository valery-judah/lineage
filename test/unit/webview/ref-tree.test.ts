import { describe, expect, it } from 'vitest';
import { refTree } from '../../../src/webview/graph/ref-tree';

describe('refTree', () => {
  it('puts branches in folders by name, folders first', () => {
    const tree = refTree(
      [
        { name: 'main', kind: 'branch', sha: 'a' },
        { name: 'feature/login', kind: 'branch', sha: 'b' },
        { name: 'feature/export', kind: 'branch', sha: 'c' },
      ],
      'local',
    );
    expect(tree.map((node) => node.label)).toEqual(['feature', 'main']);
    expect(tree[0]?.children.map((node) => node.label)).toEqual(['export', 'login']);
    expect(tree[0]?.children[0]?.ref?.name).toBe('feature/export');
  });
});
