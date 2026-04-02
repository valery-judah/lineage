// Sequence helpers used by the tree matcher and the change extraction.

/**
 * Longest common subsequence of `a` and `b` under `equal`. Returns the matched pairs in order.
 * With `weight`, prefers the one with the largest total weight of its pairs among those of the
 * same length. Falls back to a greedy in-order scan when the inputs are too large for the
 * quadratic table.
 */
export function lcs<A, B>(
  a: readonly A[],
  b: readonly B[],
  equal: (x: A, y: B) => boolean,
  weight?: (x: A, y: B) => number,
): [A, B][] {
  if (weight) return weightedLcs(a, b, equal, weight);
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];

  if (n * m > 4_000_000) {
    const pairs: [A, B][] = [];
    let from = 0;
    for (const x of a) {
      for (let j = from; j < m; j++) {
        const y = b[j] as B;
        if (equal(x, y)) {
          pairs.push([x, y]);
          from = j + 1;
          break;
        }
      }
    }
    return pairs;
  }

  // lengths[i][j] = LCS length of a[i..] and b[j..], stored row by row.
  const width = m + 1;
  const lengths = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lengths[i * width + j] = equal(a[i] as A, b[j] as B)
        ? (lengths[(i + 1) * width + j + 1] ?? 0) + 1
        : Math.max(lengths[(i + 1) * width + j] ?? 0, lengths[i * width + j + 1] ?? 0);
    }
  }

  const pairs: [A, B][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const x = a[i] as A;
    const y = b[j] as B;
    if (equal(x, y) && lengths[i * width + j] === (lengths[(i + 1) * width + j + 1] ?? 0) + 1) {
      pairs.push([x, y]);
      i++;
      j++;
    } else if ((lengths[(i + 1) * width + j] ?? 0) >= (lengths[i * width + j + 1] ?? 0)) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

/** `lcs` with a weight per pair. Meant for short lists: it calls `weight` for each equal pair. */
function weightedLcs<A, B>(
  a: readonly A[],
  b: readonly B[],
  equal: (x: A, y: B) => boolean,
  weight: (x: A, y: B) => number,
): [A, B][] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];

  // For a[i..] and b[j..]: the length of the best common subsequence, and its total weight.
  const width = m + 1;
  const lengths = new Uint32Array((n + 1) * width);
  const weights = new Float64Array((n + 1) * width);
  /** The weight of pairing a[i] with b[j], or -1 when they aren't equal. */
  const pairWeights = new Float64Array(n * m).fill(-1);
  const better = (length1: number, weight1: number, length2: number, weight2: number) =>
    length1 > length2 || (length1 === length2 && weight1 > weight2);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const cell = i * width + j;
      const down = cell + width;
      const right = cell + 1;
      let length = lengths[down] as number;
      let total = weights[down] as number;
      if (better(lengths[right] as number, weights[right] as number, length, total)) {
        length = lengths[right] as number;
        total = weights[right] as number;
      }
      if (equal(a[i] as A, b[j] as B)) {
        const pair = weight(a[i] as A, b[j] as B);
        pairWeights[i * m + j] = pair;
        const diagonal = down + 1;
        const withPair = (lengths[diagonal] as number) + 1;
        const withPairTotal = (weights[diagonal] as number) + pair;
        if (better(withPair, withPairTotal, length, total)) {
          length = withPair;
          total = withPairTotal;
        }
      }
      lengths[cell] = length;
      weights[cell] = total;
    }
  }

  const pairs: [A, B][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const cell = i * width + j;
    const pair = pairWeights[i * m + j] as number;
    const diagonal = cell + width + 1;
    if (
      pair >= 0 &&
      lengths[cell] === (lengths[diagonal] as number) + 1 &&
      weights[cell] === (weights[diagonal] as number) + pair
    ) {
      pairs.push([a[i] as A, b[j] as B]);
      i++;
      j++;
    } else if (lengths[cell] === lengths[cell + width] && weights[cell] === weights[cell + width]) {
      i++;
    } else {
      j++;
    }
  }
  return pairs;
}

/**
 * Indexes of the longest increasing subsequence of `values`. Among subsequences of the same
 * length, prefers the one with the largest total weight.
 */
export function longestIncreasing(values: readonly number[], weights: readonly number[]): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (n > 3000) return longestIncreasingFast(values);

  const length = new Array<number>(n).fill(1);
  const weight = weights.slice(0, n);
  const previous = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if ((values[j] as number) >= (values[i] as number)) continue;
      const candidateLength = (length[j] as number) + 1;
      const candidateWeight = (weight[j] as number) + (weights[i] as number);
      if (
        candidateLength > (length[i] as number) ||
        (candidateLength === length[i] && candidateWeight > (weight[i] as number))
      ) {
        length[i] = candidateLength;
        weight[i] = candidateWeight;
        previous[i] = j;
      }
    }
  }

  let best = 0;
  for (let i = 1; i < n; i++) {
    if (
      (length[i] as number) > (length[best] as number) ||
      (length[i] === length[best] && (weight[i] as number) > (weight[best] as number))
    ) {
      best = i;
    }
  }
  const result: number[] = [];
  for (let i = best; i >= 0; i = previous[i] as number) result.push(i);
  return result.reverse();
}

/** O(n log n) longest increasing subsequence, without weights. */
function longestIncreasingFast(values: readonly number[]): number[] {
  const tails: number[] = [];
  const previous = new Array<number>(values.length).fill(-1);
  for (let i = 0; i < values.length; i++) {
    const value = values[i] as number;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((values[tails[mid] as number] as number) < value) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) previous[i] = tails[lo - 1] as number;
    tails[lo] = i;
  }
  const result: number[] = [];
  for (let i = tails[tails.length - 1] ?? -1; i >= 0; i = previous[i] as number) result.push(i);
  return result.reverse();
}
