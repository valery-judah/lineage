// Hosting services: recognizing them from a remote's URL and building web links into them.
// No VS Code imports, so it can be tested on its own.

export type ProviderId = 'github' | 'gitlab' | 'bitbucket' | 'azure' | 'gitea';

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  azure: 'Azure DevOps',
  gitea: 'Gitea',
};

/** A repository on a hosting service. */
export interface RemoteRepository {
  provider: ProviderId;
  /** The repository's web address, such as "https://github.com/owner/repo". */
  baseUrl: string;
}

interface ParsedUrl {
  host: string;
  /** Path without leading slash and without ".git". */
  path: string;
  /** Web scheme: http for http remotes, https otherwise. */
  scheme: 'http' | 'https';
}

/**
 * Reads the host and path from the remote URL forms git accepts:
 * https://host/owner/repo.git, ssh://git@host:22/owner/repo.git, git@host:owner/repo.git.
 * Returns undefined for local paths and file:// URLs.
 */
export function parseRemoteUrl(url: string): ParsedUrl | undefined {
  const trimmed = url.trim();
  const withScheme = /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(trimmed);
  if (withScheme) {
    const [, scheme = '', host = '', path = ''] = withScheme;
    if (scheme.toLowerCase() === 'file') return undefined;
    return {
      host: host.toLowerCase(),
      path: cleanPath(path),
      scheme: scheme.toLowerCase() === 'http' ? 'http' : 'https',
    };
  }
  // scp-like: [user@]host:path (but not a Windows drive like C:\ or a local path)
  const scpLike = /^(?:[^@/]+@)?([^/:\\]+):(?!\/\/)(.+)$/.exec(trimmed);
  if (scpLike && !/^[a-z]$/i.test(scpLike[1] ?? '')) {
    const [, host = '', path = ''] = scpLike;
    return { host: host.toLowerCase(), path: cleanPath(path), scheme: 'https' };
  }
  return undefined;
}

function cleanPath(path: string): string {
  return path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');
}

/**
 * Recognizes the hosting service. `customHosts` maps a host to a service, for self-hosted
 * servers whose names don't say which software they run (from `lineage.remotes.customHosts`).
 */
export function toRemoteRepository(
  url: string,
  customHosts: Readonly<Record<string, string>> = {},
): RemoteRepository | undefined {
  const parsed = parseRemoteUrl(url);
  if (!parsed) return undefined;
  const { host, path, scheme } = parsed;

  const custom = customHosts[host] as ProviderId | undefined;
  const provider = custom && custom in PROVIDER_NAMES ? custom : detectProvider(host);
  if (!provider) return undefined;

  if (provider === 'azure') return azureRepository(host, path);
  // An SSH host such as ssh.github.com serves the same site as github.com.
  const webHost = host.replace(/^ssh\./, '');
  return { provider, baseUrl: `${scheme}://${webHost}/${path}` };
}

function detectProvider(host: string): ProviderId | undefined {
  if (host === 'github.com' || host === 'ssh.github.com' || host.includes('github'))
    return 'github';
  if (host === 'gitlab.com' || host.includes('gitlab')) return 'gitlab';
  if (host === 'bitbucket.org' || host.includes('bitbucket')) return 'bitbucket';
  if (
    host === 'dev.azure.com' ||
    host.endsWith('.dev.azure.com') ||
    host.endsWith('visualstudio.com')
  ) {
    return 'azure';
  }
  if (
    host === 'gitea.com' ||
    host === 'codeberg.org' ||
    host.includes('gitea') ||
    host.includes('forgejo')
  ) {
    return 'gitea';
  }
  return undefined;
}

/**
 * Azure DevOps has several URL forms; all map to https://dev.azure.com/org/project/_git/repo
 * (or the older https://org.visualstudio.com/project/_git/repo).
 */
function azureRepository(host: string, path: string): RemoteRepository | undefined {
  const segments = path.split('/').filter(Boolean);
  // SSH: ssh.dev.azure.com:v3/org/project/repo, or vs-ssh.visualstudio.com:v3/org/project/repo
  if (segments[0] === 'v3' && segments.length >= 4) {
    const [, org = '', project = '', repo = ''] = segments;
    const base = host.endsWith('visualstudio.com')
      ? `https://${org}.visualstudio.com/${project}/_git/${repo}`
      : `https://dev.azure.com/${org}/${project}/_git/${repo}`;
    return { provider: 'azure', baseUrl: base };
  }
  // HTTPS: dev.azure.com/org/project/_git/repo, org.visualstudio.com/[DefaultCollection/]project/_git/repo
  const gitIndex = segments.indexOf('_git');
  if (gitIndex >= 1 && segments[gitIndex + 1]) {
    return {
      provider: 'azure',
      baseUrl: `https://${host}/${segments.slice(0, gitIndex + 2).join('/')}`,
    };
  }
  return undefined;
}

/** What a link points at. */
export type LinkTarget =
  | {
      kind: 'file';
      /** A commit SHA or a branch name. */
      ref: string;
      refType: 'commit' | 'branch';
      path: string;
      /** 1-based, inclusive. */
      startLine?: number;
      endLine?: number;
    }
  | { kind: 'commit'; sha: string }
  | { kind: 'branch'; name: string }
  | { kind: 'compare'; base: string; head: string }
  | { kind: 'repository' };

/** Encodes each path segment, keeping the slashes: "dir/a b.py" → "dir/a%20b.py". */
function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function buildUrl(repository: RemoteRepository, target: LinkTarget): string {
  const base = repository.baseUrl;
  switch (repository.provider) {
    case 'github':
      return githubLike(base, target, '', (start, end) =>
        end && end !== start ? `#L${start}-L${end}` : `#L${start}`,
      );
    case 'gitlab':
      return githubLike(base, target, '/-', (start, end) =>
        end && end !== start ? `#L${start}-${end}` : `#L${start}`,
      );
    case 'gitea':
      return giteaUrl(base, target);
    case 'bitbucket':
      return bitbucketUrl(base, target);
    case 'azure':
      return azureUrl(base, target);
  }
}

function githubLike(
  base: string,
  target: LinkTarget,
  prefix: string,
  lines: (start: number, end?: number) => string,
): string {
  switch (target.kind) {
    case 'file':
      return `${base}${prefix}/blob/${encodePath(target.ref)}/${encodePath(target.path)}${
        target.startLine ? lines(target.startLine, target.endLine) : ''
      }`;
    case 'commit':
      return `${base}${prefix}/commit/${target.sha}`;
    case 'branch':
      return `${base}${prefix}/tree/${encodePath(target.name)}`;
    case 'compare':
      return `${base}${prefix}/compare/${encodePath(target.base)}...${encodePath(target.head)}`;
    case 'repository':
      return base;
  }
}

function giteaUrl(base: string, target: LinkTarget): string {
  switch (target.kind) {
    case 'file': {
      const lines = target.startLine
        ? target.endLine && target.endLine !== target.startLine
          ? `#L${target.startLine}-L${target.endLine}`
          : `#L${target.startLine}`
        : '';
      return `${base}/src/${target.refType}/${encodePath(target.ref)}/${encodePath(target.path)}${lines}`;
    }
    case 'commit':
      return `${base}/commit/${target.sha}`;
    case 'branch':
      return `${base}/src/branch/${encodePath(target.name)}`;
    case 'compare':
      return `${base}/compare/${encodePath(target.base)}...${encodePath(target.head)}`;
    case 'repository':
      return base;
  }
}

function bitbucketUrl(base: string, target: LinkTarget): string {
  switch (target.kind) {
    case 'file': {
      const lines = target.startLine
        ? target.endLine && target.endLine !== target.startLine
          ? `#lines-${target.startLine}:${target.endLine}`
          : `#lines-${target.startLine}`
        : '';
      return `${base}/src/${encodePath(target.ref)}/${encodePath(target.path)}${lines}`;
    }
    case 'commit':
      return `${base}/commits/${target.sha}`;
    case 'branch':
      return `${base}/branch/${encodePath(target.name)}`;
    case 'compare':
      // Bitbucket compares "source%0Ddestination": what head has that base doesn't.
      return `${base}/branches/compare/${encodePath(target.head)}%0D${encodePath(target.base)}`;
    case 'repository':
      return base;
  }
}

function azureUrl(base: string, target: LinkTarget): string {
  const version = (ref: string, type: 'commit' | 'branch') =>
    `${type === 'commit' ? 'GC' : 'GB'}${encodeURIComponent(ref)}`;
  switch (target.kind) {
    case 'file': {
      let url = `${base}?path=${encodeURIComponent(`/${target.path}`)}&version=${version(target.ref, target.refType)}`;
      if (target.startLine) {
        const end = target.endLine ?? target.startLine;
        url += `&line=${target.startLine}&lineEnd=${end + 1}&lineStartColumn=1&lineEndColumn=1&lineStyle=plain&_a=contents`;
      }
      return url;
    }
    case 'commit':
      return `${base}/commit/${target.sha}`;
    case 'branch':
      return `${base}?version=${version(target.name, 'branch')}`;
    case 'compare':
      return `${base}/branchCompare?baseVersion=${version(target.base, 'branch')}&targetVersion=${version(target.head, 'branch')}`;
    case 'repository':
      return base;
  }
}
