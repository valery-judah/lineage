import { describe, expect, it } from 'vitest';
import {
  importStatements,
  mergeChunks,
  mergeImports,
  mergeWords,
  spanText,
} from '../../../src/extension/merge/three-way';

const BASE = `TAX_RATE = 0.2


def bulk_discount(quantity):
    if quantity >= 100:
        return 0.1
    return 0.0


def final_price(price, quantity):
    discount = bulk_discount(quantity)
    return price * (1 - discount)
`;

const OURS = `TAX_RATE = 0.21


def bulk_discount(quantity):
    if quantity >= 50:
        return 0.08
    return 0.0


def final_price(price, quantity):
    discount = bulk_discount(quantity)
    return price * (1 - discount)
`;

const THEIRS = `TAX_RATE = 0.2
CURRENCY = "EUR"


def bulk_discount(quantity, loyal=False):
    if quantity >= 100:
        return 0.1
    return 0.0


def final_price(price, quantity, loyal=False):
    discount = bulk_discount(quantity, loyal)
    return price * (1 - discount)
`;

describe('mergeChunks', () => {
  it('finds one-sided changes and conflicts, as text offsets', () => {
    const chunks = mergeChunks(BASE, OURS, THEIRS);
    expect(chunks.map((chunk) => chunk.kind)).toEqual(['conflict', 'conflict', 'theirs']);
    const [tax, discount, final] = chunks;
    expect(spanText(BASE, tax?.base ?? { start: 0, end: 0 })).toBe('TAX_RATE = 0.2\n');
    expect(spanText(OURS, tax?.ours ?? { start: 0, end: 0 })).toBe('TAX_RATE = 0.21\n');
    expect(spanText(THEIRS, tax?.theirs ?? { start: 0, end: 0 })).toBe(
      'TAX_RATE = 0.2\nCURRENCY = "EUR"\n',
    );
    expect(spanText(OURS, discount?.ours ?? { start: 0, end: 0 })).toBe(
      'def bulk_discount(quantity):\n    if quantity >= 50:\n        return 0.08\n',
    );
    expect(spanText(BASE, final?.base ?? { start: 0, end: 0 })).toBe(
      'def final_price(price, quantity):\n    discount = bulk_discount(quantity)\n',
    );
    expect(spanText(OURS, final?.ours ?? { start: 0, end: 0 })).toBe(
      'def final_price(price, quantity):\n    discount = bulk_discount(quantity)\n',
    );
  });

  it('marks the same change on both sides', () => {
    const chunks = mergeChunks('a\nb\nc\n', 'a\nB\nc\n', 'a\nB\nc\n');
    expect(chunks).toEqual([
      {
        kind: 'both',
        base: { start: 2, end: 4 },
        ours: { start: 2, end: 4 },
        theirs: { start: 2, end: 4 },
      },
    ]);
  });

  it('treats a new final line break as a change of the last line', () => {
    const chunks = mergeChunks('a\nb', 'a\nb\nc\n', 'a\nb');
    expect(chunks).toHaveLength(1);
    const [chunk] = chunks;
    expect(chunk?.kind).toBe('ours');
    expect(spanText('a\nb', chunk?.base ?? { start: 0, end: 0 })).toBe('b');
    expect(spanText('a\nb\nc\n', chunk?.ours ?? { start: 0, end: 0 })).toBe('b\nc\n');
  });

  it('keeps separate changes apart and maps later offsets', () => {
    const base = '1\n2\n3\n4\n5\n';
    const chunks = mergeChunks(base, '1\nx\ny\n3\n4\n5\n', '1\n2\n3\n4\nz\n');
    expect(chunks.map((chunk) => chunk.kind)).toEqual(['ours', 'theirs']);
    // The second chunk is "5" in the base and in ours (moved down by the inserted line).
    expect(chunks[1]?.ours).toEqual({ start: 10, end: 12 });
    expect(spanText('1\nx\ny\n3\n4\n5\n', chunks[1]?.ours ?? { start: 0, end: 0 })).toBe('5\n');
  });

  it('makes changes that touch one conflict, as Git does', () => {
    const chunks = mergeChunks('a\nb\nc\n', 'a\nB\nc\n', 'a\nb\nC\n');
    expect(chunks.map((chunk) => chunk.kind)).toEqual(['conflict']);
  });

  it('lists insertions at the same place as a conflict', () => {
    const chunks = mergeChunks('a\nb\n', 'a\nb\nours\n', 'a\nb\ntheirs\n');
    expect(chunks.map((chunk) => chunk.kind)).toEqual(['conflict']);
  });
});

describe('mergeWords', () => {
  it('merges edits to different words of the same lines', () => {
    expect(
      mergeWords('TAX_RATE = 0.2\n', 'TAX_RATE = 0.21\n', 'TAX_RATE = 0.2\nCURRENCY = "EUR"\n'),
    ).toBe('TAX_RATE = 0.21\nCURRENCY = "EUR"\n');
    expect(mergeWords('f(a, b)\n', 'f(x, b)\n', 'f(a, y)\n')).toBe('f(x, y)\n');
  });

  it('gives up when both sides changed the same word', () => {
    expect(mergeWords('f(a)\n', 'f(x)\n', 'f(y)\n')).toBeUndefined();
  });

  it('gives up when both sides inserted at the same place', () => {
    expect(
      mergeWords('{"done": False}\n', '{"done": False, "a": 1}\n', '{"done": False, "b": 2}\n'),
    ).toBeUndefined();
  });

  it('keeps a change both sides made once', () => {
    expect(mergeWords('f(a, b)\n', 'f(x, b)\n', 'f(x, b)\n')).toBe('f(x, b)\n');
  });
});

describe('importStatements', () => {
  it('reads Python imports, including parentheses', () => {
    const statements = importStatements(
      'import os\n\nfrom typing import (\n    Any,\n    List,\n)\n',
      'python',
    );
    expect(statements?.map((statement) => statement.key)).toEqual([
      'import os',
      'from typing import ( Any, List, )',
    ]);
  });

  it('reads TypeScript imports over several lines', () => {
    const statements = importStatements(
      "import { a,\n  b } from './x';\nimport type { T } from \"./t\";\nimport './side-effect';\n",
      'typescript',
    );
    expect(statements).toHaveLength(3);
  });

  it('refuses anything but imports', () => {
    expect(importStatements('import os\nx = 1\n', 'python')).toBeUndefined();
    expect(importStatements('import os\n', 'rust')).toBeUndefined();
  });
});

describe('mergeImports', () => {
  it('keeps both sides’ new imports and drops removed ones', () => {
    const base = 'import os\nimport sys\n';
    const ours = 'import os\nimport sys\nimport json\n';
    const theirs = 'import os\nimport re\n';
    expect(mergeImports(base, ours, theirs, 'python')).toBe('import os\nimport json\nimport re\n');
  });

  it('keeps the blank lines after ours’s imports', () => {
    expect(
      mergeImports(
        "import { a } from 'a';\n",
        "import { a } from 'a';\nimport { b } from 'b';\n\n",
        "import { a } from 'a';\nimport { c } from 'c';\n",
        'typescript',
      ),
    ).toBe("import { a } from 'a';\nimport { b } from 'b';\nimport { c } from 'c';\n\n");
  });

  it('gives up on code that isn’t imports', () => {
    expect(mergeImports('import os\n', 'import os\nx = 1\n', 'import re\n', 'python')).toBe(
      undefined,
    );
  });
});
