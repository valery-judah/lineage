import { describe, expect, it } from 'vitest';
import {
  joinFacts,
  plural,
  refLabel,
  SHORT_SHA_LENGTH,
  shortSha,
  splitPath,
} from '../../../src/protocol/text';

const sha = '142711ea11308508b9497f4a48b1b9c5c52b5823';

describe('shortSha and refLabel', () => {
  it('cuts a hash to 7 characters', () => {
    expect(SHORT_SHA_LENGTH).toBe(7);
    expect(shortSha(sha)).toBe('142711e');
    expect(shortSha('142711e')).toBe('142711e');
  });

  it('cuts full hashes and keeps names', () => {
    expect(refLabel(sha)).toBe('142711e');
    expect(refLabel('a'.repeat(64))).toBe('aaaaaaa');
    expect(refLabel('feature/search')).toBe('feature/search');
    expect(refLabel('release-2026-12')).toBe('release-2026-12');
    expect(refLabel('HEAD~2')).toBe('HEAD~2');
    expect(refLabel('142711e')).toBe('142711e');
  });
});

describe('plural', () => {
  it('adds "s" to any count but 1', () => {
    expect(plural(0, 'file')).toBe('0 files');
    expect(plural(1, 'file')).toBe('1 file');
    expect(plural(2, 'unsaved file')).toBe('2 unsaved files');
  });

  it('takes the plural of words that need more than "s"', () => {
    expect(plural(1, 'branch', 'branches')).toBe('1 branch');
    expect(plural(3, 'branch', 'branches')).toBe('3 branches');
  });
});

describe('joinFacts', () => {
  it('joins the facts that are there with " · "', () => {
    expect(joinFacts('↑2 ↓1', 'origin/main')).toBe('↑2 ↓1 · origin/main');
    expect(joinFacts('', 'origin/main', undefined, false, null, 'locked')).toBe(
      'origin/main · locked',
    );
    expect(joinFacts()).toBe('');
  });
});

describe('splitPath', () => {
  it('splits the name from its folder', () => {
    expect(splitPath('src/textkit/strings.py')).toEqual({
      name: 'strings.py',
      folder: 'src/textkit',
    });
    expect(splitPath('README.md')).toEqual({ name: 'README.md', folder: '' });
  });
});
