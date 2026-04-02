import { describe, expect, it } from 'vitest';
import {
  compileAutolinks,
  findLinks,
  linkPieces,
  remoteAutolinks,
} from '../../../src/extension/remotes/autolinks';

const github = remoteAutolinks({ provider: 'github', baseUrl: 'https://github.com/o/r' });

function linked(text: string, rules = github): string[] {
  return findLinks(text, rules).map((link) => `${text.slice(link.start, link.end)} ${link.url}`);
}

describe('remoteAutolinks', () => {
  it('links #N to the issue page, which GitHub redirects to a pull request', () => {
    expect(linked('Add slugify (#31)')).toEqual(['#31 https://github.com/o/r/issues/31']);
  });

  it('links GitLab merge requests and Azure DevOps work items', () => {
    const gitlab = remoteAutolinks({ provider: 'gitlab', baseUrl: 'https://gitlab.com/g/r' });
    expect(linked('Fix #4, see !9', gitlab)).toEqual([
      '#4 https://gitlab.com/g/r/-/issues/4',
      '!9 https://gitlab.com/g/r/-/merge_requests/9',
    ]);
    const azure = remoteAutolinks({
      provider: 'azure',
      baseUrl: 'https://dev.azure.com/org/proj/_git/repo',
    });
    expect(linked('#12 and !3', azure)).toEqual([
      '#12 https://dev.azure.com/org/proj/_workitems/edit/12',
      '!3 https://dev.azure.com/org/proj/_git/repo/pullrequest/3',
    ]);
  });

  it('skips # inside words, HTML entities, URLs, and longer words', () => {
    expect(linked('a#12 &#39; https://x.org/#7 #12abc C#7')).toEqual([]);
  });

  it('links several IDs and IDs at the edges', () => {
    expect(linked('#1, #2.\n(#3)')).toHaveLength(3);
  });
});

describe('compileAutolinks', () => {
  it('links a prefix to its tracker', () => {
    const { rules, errors } = compileAutolinks([
      { prefix: 'PROJ-', url: 'https://jira.example.com/browse/PROJ-<num>' },
    ]);
    expect(errors).toEqual([]);
    expect(linked('Fix normalize (PROJ-7); not XPROJ-8 or proj-9', rules)).toEqual([
      'PROJ-7 https://jira.example.com/browse/PROJ-7',
    ]);
  });

  it('matches other letter cases when ignoreCase is set', () => {
    const { rules } = compileAutolinks([
      { prefix: 'PROJ-', url: 'https://t.example.com/<num>', ignoreCase: true },
    ]);
    expect(linked('proj-9', rules)).toEqual(['proj-9 https://t.example.com/9']);
  });

  it('uses the first group of a pattern, or the whole match', () => {
    const { rules } = compileAutolinks([
      { pattern: 'ticket (\\w+)', url: 'https://t.example.com/<num>' },
      { pattern: 'CVE-\\d+-\\d+', url: 'https://cve.example.com/<num>' },
    ]);
    expect(linked('ticket ab/1 and CVE-2024-1', rules)).toEqual([
      'ticket ab https://t.example.com/ab',
      'CVE-2024-1 https://cve.example.com/CVE-2024-1',
    ]);
  });

  it('encodes the ID in the link', () => {
    const { rules } = compileAutolinks([
      { pattern: 'T\\[(.+?)\\]', url: 'https://t.example.com/<num>' },
    ]);
    expect(linked('T[a b?]', rules)).toEqual(['T[a b?] https://t.example.com/a%20b%3F']);
  });

  it('describes entries it can not use', () => {
    const { rules, errors } = compileAutolinks([
      { prefix: 'A-', url: 'javascript:alert(1)' },
      { url: 'https://t.example.com/<num>' },
      { pattern: '(', url: 'https://t.example.com/<num>' },
      'PROJ-',
      { pattern: 'x*', url: 'https://t.example.com/<num>' },
    ]);
    expect(rules).toHaveLength(1);
    expect(errors).toHaveLength(4);
    // A pattern that can match nothing links nothing.
    expect(findLinks('abc', rules)).toEqual([]);
  });
});

describe('findLinks', () => {
  it('lets the earlier match win, then the earlier rule', () => {
    const { rules } = compileAutolinks([{ prefix: '#', url: 'https://mine.example.com/<num>' }]);
    expect(linked('#5', [...rules, ...github])).toEqual(['#5 https://mine.example.com/5']);
    const { rules: overlapping } = compileAutolinks([
      { pattern: 'PR #\\d+', url: 'https://pr.example.com/<num>' },
    ]);
    expect(linked('PR #5', [...github, ...overlapping])).toEqual([
      'PR #5 https://pr.example.com/PR%20%235',
    ]);
  });
});

describe('linkPieces', () => {
  it('splits text around the links', () => {
    const text = 'Add slugify (#31)';
    expect(linkPieces(text, findLinks(text, github))).toEqual([
      { text: 'Add slugify (' },
      { text: '#31', url: 'https://github.com/o/r/issues/31' },
      { text: ')' },
    ]);
  });
});
