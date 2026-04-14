import { describe, expect, it } from 'vitest';
import {
  codeLines,
  identityMap,
  mapSpan,
  positionMap,
} from '../../../src/extension/code/position-map';

describe('codeLines', () => {
  it('splits at every kind of line break, as VS Code does', () => {
    expect(codeLines('a\r\nb\rc\nd')).toEqual(['a', 'b', 'c', 'd']);
    expect(codeLines('a\n')).toEqual(['a', '']);
  });
});

describe('positionMap', () => {
  const before = ['def parse(text):', '    return text.split()', '', 'print(parse("a b"))'];

  it('keeps positions in the same text', () => {
    const map = positionMap(before, before);
    expect(map.forward({ line: 3, character: 7 })).toEqual({ line: 3, character: 7 });
    expect(map.backward({ line: 1, character: 11 })).toEqual({ line: 1, character: 11 });
  });

  it('follows unchanged lines past added and removed lines', () => {
    const after = ['import sys', '', ...before];
    const map = positionMap(before, after);
    expect(map.forward({ line: 0, character: 4 })).toEqual({ line: 2, character: 4 });
    expect(map.backward({ line: 5, character: 6 })).toEqual({ line: 3, character: 6 });
    // The added lines aren't in the old version.
    expect(map.backward({ line: 0, character: 0 })).toBeUndefined();
  });

  it('has no position for a line that changed', () => {
    const after = [
      'def parse(text, sep):',
      '    return text.split(sep)',
      '',
      'print(parse("a b"))',
    ];
    const map = positionMap(before, after);
    expect(map.forward({ line: 0, character: 4 })).toBeUndefined();
    expect(map.forward({ line: 1, character: 11 })).toBeUndefined();
    expect(map.forward({ line: 3, character: 6 })).toEqual({ line: 3, character: 6 });
  });

  it('moves the character with the indentation of a re-indented line', () => {
    const after = [
      'class Parser:',
      '    def parse(text):',
      '        return text.split()',
      '',
      'print(parse("a b"))',
    ];
    const map = positionMap(before, after);
    // "parse" in the definition, now 4 columns further right.
    expect(map.forward({ line: 0, character: 4 })).toEqual({ line: 1, character: 8 });
    expect(map.backward({ line: 2, character: 19 })).toEqual({ line: 1, character: 15 });
    // A place in the indentation goes to the start of the code.
    expect(map.forward({ line: 1, character: 2 })).toEqual({ line: 2, character: 8 });
    expect(map.backward({ line: 0, character: 0 })).toBeUndefined();
  });

  it('pairs re-indented lines in order', () => {
    const from = ['x = 1', 'y = 2', 'x = 1'];
    const to = ['if a:', '  x = 1', '  y = 2', '  x = 1'];
    const map = positionMap(from, to);
    expect(map.forward({ line: 0, character: 0 })?.line).toBe(1);
    expect(map.forward({ line: 1, character: 0 })?.line).toBe(2);
    expect(map.forward({ line: 2, character: 0 })?.line).toBe(3);
  });
});

describe('mapSpan', () => {
  it('maps both ends, or nothing when one end has no place', () => {
    const span = { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } };
    expect(mapSpan(span, identityMap.forward)).toEqual(span);
    const map = positionMap(['a', 'b'], ['a', 'c']);
    expect(mapSpan(span, map.forward)).toBeUndefined();
  });
});
