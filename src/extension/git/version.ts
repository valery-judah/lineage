export interface GitVersion {
  major: number;
  minor: number;
  patch: number;
}

export const MIN_GIT_VERSION: GitVersion = { major: 2, minor: 30, patch: 0 };

/**
 * Parses the output of `git --version`, such as
 * "git version 2.54.0 (Apple Git-157)" or "git version 2.47.1.windows.1".
 */
export function parseGitVersion(output: string): GitVersion | undefined {
  const match = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(output);
  if (!match) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3] ?? 0) };
}

export function isSupportedGitVersion(version: GitVersion, min: GitVersion = MIN_GIT_VERSION) {
  if (version.major !== min.major) return version.major > min.major;
  if (version.minor !== min.minor) return version.minor > min.minor;
  return version.patch >= min.patch;
}

export function formatGitVersion({ major, minor, patch }: GitVersion): string {
  return `${major}.${minor}.${patch}`;
}
