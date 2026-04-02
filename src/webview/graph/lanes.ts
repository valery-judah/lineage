// Where the commit graph draws each commit and the lines between commits. Commits come newest
// first, children before parents. Each line waits in a lane (a column) for the commit it leads
// to; a commit takes the lane that waits for it, and its first parent continues there.
// No DOM, so it can be tested on its own.

/** A line in half a row: from lane `from` to lane `to`. */
export interface Segment {
  from: number;
  to: number;
  /** Index into the graph's colors. */
  color: number;
}

export interface GraphRow {
  /** The lane of the commit's dot. */
  lane: number;
  color: number;
  /** Lines from the top edge of the row (lane `from`) to its middle (lane `to`). */
  top: Segment[];
  /** Lines from the middle of the row (lane `from`) to its bottom edge (lane `to`). */
  bottom: Segment[];
  /** Lanes used in the row. */
  width: number;
}

interface Lane {
  /** The commit this lane's line leads to. */
  sha: string;
  color: number;
}

function firstFree(lanes: (Lane | null)[]): number {
  const free = lanes.indexOf(null);
  return free < 0 ? lanes.length : free;
}

/**
 * Lays out the graph. Parents that aren't in `commits` (cut off by the limit) keep their lane
 * to the bottom edge.
 */
export function layoutLanes(
  commits: readonly { sha: string; parents: readonly string[] }[],
): GraphRow[] {
  const lanes: (Lane | null)[] = [];
  let nextColor = 0;
  const rows: GraphRow[] = [];
  for (const commit of commits) {
    let lane = lanes.findIndex((candidate) => candidate?.sha === commit.sha);
    let color: number;
    if (lane < 0) {
      lane = firstFree(lanes);
      color = nextColor++;
    } else {
      color = (lanes[lane] as Lane).color;
    }

    const top: Segment[] = [];
    for (const [index, waiting] of lanes.entries()) {
      if (!waiting) continue;
      if (waiting.sha === commit.sha) {
        top.push({ from: index, to: lane, color: waiting.color });
        lanes[index] = null;
      } else {
        top.push({ from: index, to: index, color: waiting.color });
      }
    }
    lanes[lane] = null;

    const bottom: Segment[] = [];
    for (const [index, waiting] of lanes.entries()) {
      if (waiting) bottom.push({ from: index, to: index, color: waiting.color });
    }
    for (const [index, parent] of commit.parents.entries()) {
      const existing = lanes.findIndex((candidate) => candidate?.sha === parent);
      if (existing >= 0 && index === 0 && existing > lane && !lanes[lane]) {
        // A line to the right already leads to the first parent: bring it into this lane, so
        // lines move left as branches end.
        const moved = bottom.find(
          (segment) => segment.from === existing && segment.to === existing,
        );
        if (moved) moved.to = lane;
        lanes[existing] = null;
        lanes[lane] = { sha: parent, color };
        bottom.push({ from: lane, to: lane, color });
        continue;
      }
      if (existing >= 0) {
        // Another line already leads to this parent: join it.
        bottom.push({ from: lane, to: existing, color: (lanes[existing] as Lane).color });
        continue;
      }
      const target = index === 0 && !lanes[lane] ? lane : firstFree(lanes);
      const laneColor = index === 0 ? color : nextColor++;
      lanes[target] = { sha: parent, color: laneColor };
      bottom.push({ from: lane, to: target, color: laneColor });
    }
    while (lanes.length > 0 && lanes.at(-1) === null) lanes.pop();

    const used = [
      lane,
      ...top.flatMap((s) => [s.from, s.to]),
      ...bottom.flatMap((s) => [s.from, s.to]),
    ];
    rows.push({ lane, color, top, bottom, width: Math.max(...used) + 1 });
  }
  return rows;
}
