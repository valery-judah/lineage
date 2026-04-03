// How far a branch is from its upstream branch, as Lineage shows it in rows and tooltips. No VS
// Code imports, so it can be tested on its own.
import { joinFacts, plural } from '../../protocol/text';

/** A branch's upstream branch and how far apart the two are. */
export interface Tracking {
  /** Such as "origin/main"; undefined when the branch has none. */
  upstream?: string | undefined;
  /** The upstream branch is set but missing: deleted on the remote, or not fetched. */
  upstreamGone?: boolean | undefined;
  /** Commits on the branch that the upstream doesn't have. */
  ahead: number;
  /** Commits on the upstream that the branch doesn't have. */
  behind: number;
}

/** "↑2 ↓1": the commits to push and to pull. Empty when there are none, or nothing to count from. */
export function aheadBehind(tracking: Tracking): string {
  if (!tracking.upstream || tracking.upstreamGone) return '';
  return [tracking.ahead > 0 && `↑${tracking.ahead}`, tracking.behind > 0 && `↓${tracking.behind}`]
    .filter(Boolean)
    .join(' ');
}

/** "↑2 ↓1 · origin/main", "origin/main", "not published", or "origin/main is gone", for rows. */
export function trackingDescription(tracking: Tracking): string {
  if (!tracking.upstream) return 'not published';
  if (tracking.upstreamGone) return `${tracking.upstream} is gone`;
  return joinFacts(aheadBehind(tracking), tracking.upstream);
}

/** "Tracking origin/main: 2 commits to push, 1 to pull.", or "Up to date with origin/main." */
export function trackingSentence(tracking: Tracking): string {
  const { upstream, ahead, behind } = tracking;
  if (!upstream) return 'No upstream branch.';
  if (tracking.upstreamGone) {
    return `Its upstream branch, ${upstream}, is gone: deleted on the remote, or not fetched.`;
  }
  if (ahead === 0 && behind === 0) return `Up to date with ${upstream}.`;
  // The first count names what it counts: "2 commits to push, 1 to pull".
  const counts =
    ahead > 0
      ? [`${plural(ahead, 'commit')} to push`, behind > 0 && `${behind} to pull`]
      : [`${plural(behind, 'commit')} to pull`];
  return `Tracking ${upstream}: ${counts.filter(Boolean).join(', ')}.`;
}
