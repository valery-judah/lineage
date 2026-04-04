// The line diff, used for languages without a grammar.
import { describe, expect, it } from 'vitest';
import { isProse } from '../../../src/engine/languages';
import { lineModeChanges } from '../../../src/engine/line/line-mode';

describe('lineModeChanges', () => {
  const before = 'Intro\nThe row has a link to the Systems screen.\n';
  const after =
    'Intro\nThe row has a Start button and a link that compares the run in a new experiment.\n';

  it('joins word changes close to each other in prose', () => {
    expect(lineModeChanges(before, after, undefined, false, true).changes).toHaveLength(1);
  });

  it('keeps word changes apart in other text', () => {
    expect(lineModeChanges(before, after).changes).toHaveLength(3);
  });
});

describe('isProse', () => {
  it('is true for text written in sentences', () => {
    expect(isProse('markdown')).toBe(true);
    expect(isProse('plaintext')).toBe(true);
    expect(isProse('json')).toBe(false);
    expect(isProse('go')).toBe(false);
  });
});
