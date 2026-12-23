interface Block {
  id: string;
  startMinutes: number;
  durationMinutes: number;
}

/** Stops that overlap share the width. Each group is as wide as its busiest moment. */
export function computeOverlapLayout(
  items: Block[]
): Map<string, { lane: number; totalLanes: number }> {
  const result = new Map<string, { lane: number; totalLanes: number }>();
  if (items.length === 0) return result;

  // Group into connected overlap clusters so non-overlapping blocks stay full width
  let cluster: Block[] = [];
  let clusterEnd = -1;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const laneEnds: number[] = [];
    const assigned: Array<{ id: string; lane: number }> = [];

    for (const item of cluster) {
      const start = item.startMinutes;
      const end = item.startMinutes + Math.max(30, item.durationMinutes);
      let laneIdx = laneEnds.findIndex((le) => le <= start);
      if (laneIdx === -1) {
        laneIdx = laneEnds.length;
        laneEnds.push(end);
      } else {
        laneEnds[laneIdx] = end;
      }
      assigned.push({ id: item.id, lane: laneIdx });
    }

    const totalLanes = Math.max(1, laneEnds.length);
    for (const entry of assigned) {
      result.set(entry.id, { lane: entry.lane, totalLanes });
    }
    cluster = [];
    clusterEnd = -1;
  };

  for (const item of items) {
    const start = item.startMinutes;
    const end = item.startMinutes + Math.max(30, item.durationMinutes);
    if (cluster.length > 0 && start >= clusterEnd) {
      flushCluster();
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, end);
  }
  flushCluster();

  return result;
}
