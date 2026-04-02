import { describe, expect, it } from 'vitest';
import { isSupportedGitVersion, parseGitVersion } from '../../../src/extension/git/version';

describe('parseGitVersion', () => {
  it.each([
    ['git version 2.54.0 (Apple Git-157)', { major: 2, minor: 54, patch: 0 }],
    ['git version 2.47.1.windows.1', { major: 2, minor: 47, patch: 1 }],
    ['git version 2.30.2\n', { major: 2, minor: 30, patch: 2 }],
    ['git version 3.0', { major: 3, minor: 0, patch: 0 }],
  ])('parses %j', (output, expected) => {
    expect(parseGitVersion(output)).toEqual(expected);
  });

  it('returns undefined for other output', () => {
    expect(parseGitVersion('command not found')).toBeUndefined();
  });
});

describe('isSupportedGitVersion', () => {
  it.each([
    [{ major: 2, minor: 29, patch: 9 }, false],
    [{ major: 2, minor: 30, patch: 0 }, true],
    [{ major: 2, minor: 54, patch: 0 }, true],
    [{ major: 3, minor: 0, patch: 0 }, true],
    [{ major: 1, minor: 99, patch: 0 }, false],
  ])('%j → %s', (version, expected) => {
    expect(isSupportedGitVersion(version)).toBe(expected);
  });
});
