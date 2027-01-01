export interface DemoGroup<T> {
  key: string;
  demos: T[];
}

/** The demos of one student together, each student where their first demo stands in the list. The order inside stays. */
export function groupDemos<T>(demos: readonly T[], studentKey: (demo: T) => string): DemoGroup<T>[] {
  const groups = new Map<string, DemoGroup<T>>();
  for (const demo of demos) {
    const key = studentKey(demo);
    const group = groups.get(key);
    if (group) group.demos.push(demo);
    else groups.set(key, { key, demos: [demo] });
  }
  return Array.from(groups.values());
}

export const demoCount = (n: number) => (n === 1 ? '1 demo' : `${n} demos`);
