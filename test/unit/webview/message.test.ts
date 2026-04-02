import { describe, expect, it } from 'vitest';
import { linkedPieces, messageRanges } from '../../../src/webview/changes/message';

describe('messageRanges', () => {
  it('splits the summary from the trimmed body', () => {
    const message = 'Fix normalize (PROJ-7)\n\nCombined characters.\n';
    const { summary, body } = messageRanges(message);
    expect(message.slice(summary.start, summary.end)).toBe('Fix normalize (PROJ-7)');
    expect(message.slice(body.start, body.end)).toBe('Combined characters.');
  });

  it('has an empty body for a one-line message', () => {
    const { body } = messageRanges('Add slugify (#31)');
    expect(body.end - body.start).toBe(0);
  });
});

describe('linkedPieces', () => {
  const message = 'Fix #1\n\nSee #2 and #3';
  const links = [
    { start: 4, end: 6, url: 'u1' },
    { start: 12, end: 14, url: 'u2' },
    { start: 19, end: 21, url: 'u3' },
  ];

  it('keeps the links of each range', () => {
    const { summary, body } = messageRanges(message);
    expect(linkedPieces(message, summary, links)).toEqual([
      { text: 'Fix ' },
      { text: '#1', url: 'u1' },
    ]);
    expect(linkedPieces(message, body, links)).toEqual([
      { text: 'See ' },
      { text: '#2', url: 'u2' },
      { text: ' and ' },
      { text: '#3', url: 'u3' },
    ]);
  });

  it('leaves a link that crosses the range as text', () => {
    expect(linkedPieces('ab\ncd', { start: 0, end: 2 }, [{ start: 1, end: 4, url: 'u' }])).toEqual([
      { text: 'ab' },
    ]);
  });
});
