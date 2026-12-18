// Applies a plan's hypothetical date changes to loaded data and works out what they affect.
import { SEVERITY, dependencyStatus } from './rules.js';

export function applyWhatIf(data, changes) {
  const stale = [];
  const items = data.items.map((item) => {
    const change = changes[item.id];
    if (!change || item.external) return item;
    if (change.baseStart !== item.start || change.baseEnd !== item.end) stale.push(item.id);
    return {
      ...item, start: change.start, end: change.end, dateSource: 'item', changed: true,
      original: { start: item.start, end: item.end, dateSource: item.dateSource, sprint: item.sprint },
    };
  });
  const byId = new Map(items.map((i) => [i.id, i]));
  const dependencies = data.dependencies.map((d) => ({
    ...d, before: d.status, status: dependencyStatus(byId.get(d.predecessor), byId.get(d.successor)),
  }));

  const changed = items.filter((i) => i.changed);
  const worse = dependencies.filter((d) => SEVERITY[d.status] > SEVERITY[d.before]);
  const better = dependencies.filter((d) => SEVERITY[d.status] < SEVERITY[d.before]);

  // Everything that waits, directly or through others, on a changed item.
  const successors = new Map();
  for (const d of dependencies) successors.set(d.predecessor, [...(successors.get(d.predecessor) ?? []), d.successor]);
  const reached = new Set();
  const queue = changed.map((i) => i.id);
  while (queue.length) {
    for (const next of successors.get(queue.shift()) ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        queue.push(next);
      }
    }
  }
  const downstream = [...reached].filter((id) => !byId.get(id).changed).map((id) => byId.get(id));

  return { ...data, items, dependencies, changed, worse, better, downstream, stale };
}
