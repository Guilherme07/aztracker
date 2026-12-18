// Plans live in this browser's storage. A plan is a named set of projects plus
// any what-if date changes not yet submitted to Azure DevOps.
import { isDate } from './rules.js';

const KEY = 'aztracker.plans';
const MAX_PLANS = 100;
const MAX_CHANGES = 500;
const ID = /^[\w-]{1,64}$/;
const PROJECT_ID = /^[0-9a-z-]{1,64}$/i;

export const newId = () => crypto.randomUUID();
export const emptyStore = () => ({ version: 1, activePlanId: null, plans: [] });

export function loadStore(storage = globalThis.localStorage) {
  try {
    return sanitizeStore(JSON.parse(storage.getItem(KEY)));
  } catch {
    return emptyStore();
  }
}

export function saveStore(store, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify(store));
}

/** Keeps only well-formed data, so a damaged or hand-edited file can't break the page. */
export function sanitizePlan(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
  if (!name) return null;
  const projectIds = Array.isArray(raw.projectIds)
    ? [...new Set(raw.projectIds.filter((id) => typeof id === 'string' && PROJECT_ID.test(id)))].slice(0, 50)
    : [];
  const changes = {};
  for (const [id, change] of Object.entries(raw.changes && typeof raw.changes === 'object' ? raw.changes : {}).slice(0, MAX_CHANGES)) {
    if (!/^\d{1,10}$/.test(id) || !change || !isDate(change.start) || !isDate(change.end) || change.start > change.end) continue;
    changes[id] = {
      start: change.start, end: change.end,
      baseStart: isDate(change.baseStart) ? change.baseStart : null,
      baseEnd: isDate(change.baseEnd) ? change.baseEnd : null,
    };
  }
  return {
    id: typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : newId(),
    name, projectIds, changes,
    level: raw.level === 'story' ? 'story' : 'feature',
    updatedAt: typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : new Date().toISOString(),
  };
}

export function sanitizeStore(raw) {
  if (!raw || !Array.isArray(raw.plans)) return emptyStore();
  const plans = [];
  for (const plan of raw.plans.map(sanitizePlan)) {
    if (plan && !plans.some((p) => p.id === plan.id)) plans.push(plan);
  }
  const limited = plans.slice(0, MAX_PLANS);
  const activePlanId = limited.some((p) => p.id === raw.activePlanId) ? raw.activePlanId : (limited[0]?.id ?? null);
  return { version: 1, activePlanId, plans: limited };
}

export function exportFile(store) {
  return JSON.stringify({ app: 'AzTracker', kind: 'plans', version: 1, exportedAt: new Date().toISOString(), plans: store.plans }, null, 2);
}

/** Merges a plans file into the store. Plans with the same id are replaced. */
export function importFile(store, text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (raw?.app !== 'AzTracker' || raw.kind !== 'plans' || !Array.isArray(raw.plans)) throw new Error('This is not an AzTracker plans file.');
  const incoming = raw.plans.map(sanitizePlan).filter(Boolean);
  if (!incoming.length) throw new Error('The file has no plans in it.');
  const plans = [...store.plans];
  let replaced = 0;
  for (const plan of incoming) {
    const index = plans.findIndex((p) => p.id === plan.id);
    if (index >= 0) {
      plans[index] = plan;
      replaced++;
    } else {
      plans.push(plan);
    }
  }
  if (plans.length > MAX_PLANS) throw new Error(`There would be more than ${MAX_PLANS} plans. Delete some first.`);
  return { store: { ...store, plans, activePlanId: store.activePlanId ?? incoming[0].id }, added: incoming.length - replaced, replaced };
}
