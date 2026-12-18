// Shared by the server and the browser, so both judge dependencies the same way.

/** State categories that mean the work is finished, in every process. */
export const DONE = new Set(['Resolved', 'Completed']);

/** How bad each status is, for spotting changes that make things worse. */
export const SEVERITY = { done: 0, ok: 1, unscheduled: 2, atRisk: 3, late: 4 };

/**
 * done: the predecessor is finished. unscheduled: either side has no dates.
 * late: the predecessor ends after its successor ends.
 * atRisk: the predecessor ends after its successor starts. ok: everything else.
 */
export function dependencyStatus(predecessor, successor) {
  if (DONE.has(predecessor.stateCategory)) return 'done';
  if (!predecessor.end || !successor.start) return 'unscheduled';
  if (predecessor.end > successor.end) return 'late';
  if (predecessor.end >= successor.start) return 'atRisk';
  return 'ok';
}

/** A real calendar date written as YYYY-MM-DD. */
export function isDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}
