/** Preserve both people's checklist and photo changes, including additions and removals. */
export function mergeDraftRows<T extends { id: string }>(base: T[], draft: T[], live: T[]): T[] {
  if (draft === base) return live;
  if (base === live) return draft;
  const initial = new Map(base.map((r) => [r.id, r]));
  const current = new Map(live.map((r) => [r.id, r]));
  const edits = new Map(draft.map((r) => [r.id, r]));
  const merged = new Map<string, T>();
  for (const row of live) {
    const was = initial.get(row.id);
    const change = edits.get(row.id);
    if (!was || change === was) {
      merged.set(row.id, row);
    } else if (change) {
      const next = { ...row };
      for (const key of new Set([...Object.keys(was), ...Object.keys(change)]) as Set<keyof T>) {
        if (was[key] === change[key]) continue;
        // Multiple people can tick or assign themselves independently.
        const old = was[key], mine = change[key], theirs = row[key];
        if ((key === "checkedByIds" || key === "assigneeIds") && Array.isArray(mine)) {
          const start: string[] = Array.isArray(old) ? old : [];
          const now: string[] = Array.isArray(theirs) ? theirs : [];
          next[key] = [...new Set([
            ...now.filter((id) => !start.includes(id) || mine.includes(id)),
            ...mine.filter((id) => !start.includes(id)),
          ])] as T[keyof T];
        } else if (change[key] === undefined) delete next[key];
        else next[key] = change[key];
      }
      merged.set(row.id, next);
    }
  }
  // A local change of cover photo keeps it first. Otherwise keep the incoming order.
  const reordered = draft.some((row, i) => row.id !== base[i]?.id);
  if (reordered) {
    const ordered = draft.flatMap((row) => {
      if (!initial.has(row.id)) return [current.get(row.id) ?? row];
      const kept = merged.get(row.id);
      return kept ? [kept] : [];
    });
    return [...ordered, ...live.filter((row) => !initial.has(row.id) && !edits.has(row.id))];
  }
  return [...merged.values()];
}
