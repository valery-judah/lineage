import { describe, expect, it } from 'vitest';
import {
  buildUrl,
  type LinkTarget,
  parseRemoteUrl,
  type RemoteRepository,
  toRemoteRepository,
} from '../../../src/extension/remotes/providers';

describe('parseRemoteUrl', () => {
  it.each([
    ['https://github.com/owner/repo.git', 'github.com', 'owner/repo', 'https'],
    ['https://user:token@github.com/owner/repo', 'github.com', 'owner/repo', 'https'],
    ['http://git.local/team/repo.git', 'git.local', 'team/repo', 'http'],
    ['git@github.com:owner/repo.git', 'github.com', 'owner/repo', 'https'],
    [
      'ssh://git@gitlab.example.com:2222/group/sub/repo.git',
      'gitlab.example.com',
      'group/sub/repo',
      'https',
    ],
    [
      'git@ssh.dev.azure.com:v3/org/project/repo',
      'ssh.dev.azure.com',
      'v3/org/project/repo',
      'https',
    ],
  ])('%s', (url, host, path, scheme) => {
    expect(parseRemoteUrl(url)).toEqual({ host, path, scheme });
  });

  it.each(['/srv/git/repo.git', '../origin.git', 'file:///srv/git/repo.git', 'C:\\repos\\x.git'])(
    'ignores the local path %s',
    (url) => {
      expect(parseRemoteUrl(url)).toBeUndefined();
    },
  );
});

describe('toRemoteRepository', () => {
  it.each([
    ['git@github.com:owner/repo.git', 'github', 'https://github.com/owner/repo'],
    ['https://github.mycorp.com/owner/repo.git', 'github', 'https://github.mycorp.com/owner/repo'],
    [
      'https://gitlab.com/group/subgroup/repo.git',
      'gitlab',
      'https://gitlab.com/group/subgroup/repo',
    ],
    ['git@bitbucket.org:team/repo.git', 'bitbucket', 'https://bitbucket.org/team/repo'],
    ['https://codeberg.org/owner/repo.git', 'gitea', 'https://codeberg.org/owner/repo'],
    [
      'https://dev.azure.com/org/project/_git/repo',
      'azure',
      'https://dev.azure.com/org/project/_git/repo',
    ],
    [
      'https://org@dev.azure.com/org/project/_git/repo',
      'azure',
      'https://dev.azure.com/org/project/_git/repo',
    ],
    [
      'git@ssh.dev.azure.com:v3/org/project/repo',
      'azure',
      'https://dev.azure.com/org/project/_git/repo',
    ],
    [
      'https://org.visualstudio.com/DefaultCollection/project/_git/repo',
      'azure',
      'https://org.visualstudio.com/DefaultCollection/project/_git/repo',
    ],
    [
      'org@vs-ssh.visualstudio.com:v3/org/project/repo',
      'azure',
      'https://org.visualstudio.com/project/_git/repo',
    ],
  ])('%s → %s', (url, provider, baseUrl) => {
    expect(toRemoteRepository(url)).toEqual({ provider, baseUrl });
  });

  it('does not recognize unknown hosts, unless mapped in settings', () => {
    expect(toRemoteRepository('git@git.mycorp.com:team/repo.git')).toBeUndefined();
    expect(
      toRemoteRepository('git@git.mycorp.com:team/repo.git', { 'git.mycorp.com': 'gitlab' }),
    ).toEqual({
      provider: 'gitlab',
      baseUrl: 'https://git.mycorp.com/team/repo',
    });
  });
});

const repo = (provider: RemoteRepository['provider'], baseUrl = 'https://example.com/o/r') => ({
  provider,
  baseUrl,
});
const sha = 'b84f1575c3e848c9ca7b201ae58389575abe3f18';
const fileTarget: LinkTarget = {
  kind: 'file',
  ref: sha,
  refType: 'commit',
  path: 'src/a b/ü.py',
  startLine: 10,
  endLine: 20,
};

describe('buildUrl', () => {
  it('GitHub', () => {
    const r = repo('github', 'https://github.com/o/r');
    expect(buildUrl(r, fileTarget)).toBe(
      `https://github.com/o/r/blob/${sha}/src/a%20b/%C3%BC.py#L10-L20`,
    );
    expect(buildUrl(r, { ...fileTarget, endLine: 10 })).toMatch(/#L10$/);
    expect(buildUrl(r, { kind: 'file', ref: 'feature/x', refType: 'branch', path: 'a.py' })).toBe(
      'https://github.com/o/r/blob/feature/x/a.py',
    );
    expect(buildUrl(r, { kind: 'commit', sha })).toBe(`https://github.com/o/r/commit/${sha}`);
    expect(buildUrl(r, { kind: 'branch', name: 'feature/x' })).toBe(
      'https://github.com/o/r/tree/feature/x',
    );
    expect(buildUrl(r, { kind: 'compare', base: 'main', head: 'feature/x' })).toBe(
      'https://github.com/o/r/compare/main...feature/x',
    );
    expect(buildUrl(r, { kind: 'repository' })).toBe('https://github.com/o/r');
  });

  it('GitLab', () => {
    const r = repo('gitlab');
    expect(buildUrl(r, fileTarget)).toBe(
      `https://example.com/o/r/-/blob/${sha}/src/a%20b/%C3%BC.py#L10-20`,
    );
    expect(buildUrl(r, { kind: 'commit', sha })).toBe(`https://example.com/o/r/-/commit/${sha}`);
    expect(buildUrl(r, { kind: 'branch', name: 'main' })).toBe(
      'https://example.com/o/r/-/tree/main',
    );
  });

  it('Gitea', () => {
    const r = repo('gitea');
    expect(buildUrl(r, fileTarget)).toBe(
      `https://example.com/o/r/src/commit/${sha}/src/a%20b/%C3%BC.py#L10-L20`,
    );
    expect(
      buildUrl(r, { kind: 'file', ref: 'main', refType: 'branch', path: 'a.py', startLine: 3 }),
    ).toBe('https://example.com/o/r/src/branch/main/a.py#L3');
  });

  it('Bitbucket', () => {
    const r = repo('bitbucket');
    expect(buildUrl(r, fileTarget)).toBe(
      `https://example.com/o/r/src/${sha}/src/a%20b/%C3%BC.py#lines-10:20`,
    );
    expect(buildUrl(r, { kind: 'commit', sha })).toBe(`https://example.com/o/r/commits/${sha}`);
    expect(buildUrl(r, { kind: 'compare', base: 'main', head: 'feature' })).toBe(
      'https://example.com/o/r/branches/compare/feature%0Dmain',
    );
  });

  it('Azure DevOps', () => {
    const r = repo('azure', 'https://dev.azure.com/org/p/_git/r');
    expect(buildUrl(r, fileTarget)).toBe(
      `https://dev.azure.com/org/p/_git/r?path=%2Fsrc%2Fa%20b%2F%C3%BC.py&version=GC${sha}` +
        '&line=10&lineEnd=21&lineStartColumn=1&lineEndColumn=1&lineStyle=plain&_a=contents',
    );
    expect(buildUrl(r, { kind: 'branch', name: 'feature/x' })).toBe(
      'https://dev.azure.com/org/p/_git/r?version=GBfeature%2Fx',
    );
    expect(buildUrl(r, { kind: 'compare', base: 'main', head: 'dev' })).toBe(
      'https://dev.azure.com/org/p/_git/r/branchCompare?baseVersion=GBmain&targetVersion=GBdev',
    );
  });
});
