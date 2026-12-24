type Handlers = Record<string, (...args: never[]) => unknown>;

/** The same functions on every render, each running its newest version. Handed to a memo'd
    component, they never make it draw again, and never act on an old copy of the trip.
    `kept` is a ref of their own, and the names have to stay the same. */
export function steady<T extends Handlers>(kept: { current: unknown }, now: T): T {
  const box = kept.current as { now: T; fixed: T } | null;
  if (box) {
    box.now = now;
    return box.fixed;
  }
  const made = { now, fixed: {} as T };
  for (const name of Object.keys(now) as Array<keyof T>) {
    made.fixed[name] = ((...args: never[]) => made.now[name](...args)) as T[keyof T];
  }
  kept.current = made;
  return made.fixed;
}
