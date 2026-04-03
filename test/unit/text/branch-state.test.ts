// The detached HEAD, tracking, and operation texts.
import { describe, expect, it } from 'vitest';
import {
  operationDescription,
  operationSentence,
  operationTitle,
} from '../../../src/extension/text/operations';
import {
  detachedDescription,
  detachedLabel,
  detachedSentence,
} from '../../../src/extension/text/refs';
import {
  aheadBehind,
  trackingDescription,
  trackingSentence,
} from '../../../src/extension/text/tracking';

const sha = '142711ea11308508b9497f4a48b1b9c5c52b5823';

describe('detached HEAD', () => {
  it('has one wording for each place', () => {
    expect(detachedLabel(sha)).toBe('Detached at 142711e');
    expect(detachedDescription(sha)).toBe('detached at 142711e');
    expect(detachedSentence(sha)).toBe('HEAD is detached at 142711e.');
    expect(detachedSentence(undefined)).toBe('HEAD is detached.');
  });
});

describe('tracking', () => {
  const main = { upstream: 'origin/main', ahead: 2, behind: 1 };

  it('counts the commits to push and to pull', () => {
    expect(aheadBehind(main)).toBe('↑2 ↓1');
    expect(aheadBehind({ ...main, behind: 0 })).toBe('↑2');
    expect(aheadBehind({ ...main, ahead: 0 })).toBe('↓1');
    expect(aheadBehind({ ...main, ahead: 0, behind: 0 })).toBe('');
    expect(aheadBehind({ ahead: 2, behind: 1 })).toBe('');
    expect(aheadBehind({ ...main, upstreamGone: true })).toBe('');
  });

  it('describes the upstream in a row', () => {
    expect(trackingDescription(main)).toBe('↑2 ↓1 · origin/main');
    expect(trackingDescription({ ...main, ahead: 0, behind: 0 })).toBe('origin/main');
    expect(trackingDescription({ ahead: 0, behind: 0 })).toBe('not published');
    expect(trackingDescription({ ...main, upstreamGone: true })).toBe('origin/main is gone');
  });

  it('says it in a sentence for tooltips', () => {
    expect(trackingSentence(main)).toBe('Tracking origin/main: 2 commits to push, 1 to pull.');
    expect(trackingSentence({ ...main, ahead: 1, behind: 0 })).toBe(
      'Tracking origin/main: 1 commit to push.',
    );
    expect(trackingSentence({ ...main, ahead: 0, behind: 3 })).toBe(
      'Tracking origin/main: 3 commits to pull.',
    );
    expect(trackingSentence({ ...main, ahead: 0, behind: 0 })).toBe('Up to date with origin/main.');
    expect(trackingSentence({ ahead: 0, behind: 0 })).toBe('No upstream branch.');
    expect(trackingSentence({ ...main, upstreamGone: true })).toBe(
      'Its upstream branch, origin/main, is gone: deleted on the remote, or not fetched.',
    );
  });
});

describe('operations', () => {
  it('names an operation in a row, a sentence, and a button', () => {
    expect(operationDescription('cherry-pick')).toBe('cherry-picking');
    expect(operationDescription('rebase')).toBe('rebasing');
    expect(operationSentence('rebase')).toBe('A rebase is in progress.');
    expect(operationTitle('cherry-pick')).toBe('Cherry-Pick');
    expect(operationTitle('merge')).toBe('Merge');
  });
});
