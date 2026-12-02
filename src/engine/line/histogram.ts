// Line diff using the histogram algorithm (the one behind `git diff --histogram`):
// find the matching run of lines built around the rarest common line, keep it, and repeat on
// the parts before and after it. Rare lines (a function signature) make better anchors than
// common ones (a closing brace), which gives more readable diffs than a plain shortest edit.

/** Lines [beforeStart, beforeEnd) were replaced by lines [afterStart, afterEnd). Either side may be empty. */
export interface LineHunk {
  beforeStart: number;
  beforeEnd: number;
  afterStart: number;
  afterEnd: number;
}

/** Lines that occur more often than this in a region are not used as anchors. */
const MAX_OCCURRENCES = 64;

export function diffLines(before: readonly string[], after: readonly string[]): LineHunk[] {
  const hunks: LineHunk[] = [];
  // An explicit stack instead of recursion, so long files can't overflow the call stack.
  // Regions are pushed right first, so hunks come out in order.
  const stack: [number, number, number, number][] = [[0, before.length, 0, after.length]];
  for (let region = stack.pop(); region; region = stack.pop()) {
    let [aStart, aEnd, bStart, bEnd] = region;

    while (aStart < aEnd && bStart < bEnd && before[aStart] === after[bStart]) {
      aStart++;
      bStart++;
    }
    while (aEnd > aStart && bEnd > bStart && before[aEnd - 1] === after[bEnd - 1]) {
      aEnd--;
      bEnd--;
    }
    if (aStart === aEnd && bStart === bEnd) continue;
    if (aStart === aEnd || bStart === bEnd) {
      hunks.push({ beforeStart: aStart, beforeEnd: aEnd, afterStart: bStart, afterEnd: bEnd });
      continue;
    }

    const anchor = findAnchor(before, aStart, aEnd, after, bStart, bEnd);
    if (!anchor) {
      hunks.push({ beforeStart: aStart, beforeEnd: aEnd, afterStart: bStart, afterEnd: bEnd });
      continue;
    }
    stack.push([anchor.aEnd, aEnd, anchor.bEnd, bEnd]);
    stack.push([aStart, anchor.aStart, bStart, anchor.bStart]);
  }
  return hunks;
}

interface Anchor {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

function findAnchor(
  before: readonly string[],
  aStart: number,
  aEnd: number,
  after: readonly string[],
  bStart: number,
  bEnd: number,
): Anchor | undefined {
  const positions = new Map<string, number[]>();
  for (let i = aStart; i < aEnd; i++) {
    const line = before[i] as string;
    const list = positions.get(line);
    if (list) list.push(i);
    else positions.set(line, [i]);
  }

  let best: Anchor | undefined;
  let bestCount = MAX_OCCURRENCES + 1;
  let bestLength = 0;
  for (let j = bStart; j < bEnd; j++) {
    const list = positions.get(after[j] as string);
    if (!list || list.length > bestCount) continue;
    for (const i of list) {
      // Grow the match in both directions.
      let s = i;
      let t = j;
      while (s > aStart && t > bStart && before[s - 1] === after[t - 1]) {
        s--;
        t--;
      }
      let e = i + 1;
      let f = j + 1;
      while (e < aEnd && f < bEnd && before[e] === after[f]) {
        e++;
        f++;
      }
      const length = e - s;
      if (list.length < bestCount || (list.length === bestCount && length > bestLength)) {
        best = { aStart: s, aEnd: e, bStart: t, bEnd: f };
        bestCount = list.length;
        bestLength = length;
      }
    }
  }
  return best;
}
