// Pods, their members and roles, and the Agile maturity model, kept in browser storage.
// Also the scoring: XP per practice, levels and badges.

const KEY = 'aztracker.pods';
const ID = /^[\w-]{1,64}$/;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"]{1,100}@[^\s@<>"]{1,150}\.[^\s@<>"]{2,30}$/;
const LIMITS = { pods: 200, members: 100, roles: 30, areas: 12, practices: 120 };

export const XP = { 0: 0, 1: 5, 2: 10 }; // not yet, partly, fully adopted
export const ADOPTION = [[0, 'Not yet'], [1, 'Partly'], [2, 'Yes']];
export const COLORS = 8; // pod colour slots, styled in CSS
export const LEVELS = [
  { number: 1, name: 'Kickoff', min: 0 },
  { number: 2, name: 'Forming', min: 0.1 },
  { number: 3, name: 'Sprinting', min: 0.25 },
  { number: 4, name: 'Flowing', min: 0.45 },
  { number: 5, name: 'Performing', min: 0.65 },
  { number: 6, name: 'Agile master', min: 0.85 },
];

export const newId = () => crypto.randomUUID();

export function starterModel() {
  const roles = [
    ['po', 'Product Owner', 'PO', true], ['sm', 'Scrum Master', 'SM', true], ['tl', 'Tech Lead', 'TL', true],
    ['dev', 'Developer', 'Dev', false], ['qa', 'Quality Engineer', 'QA', false], ['ux', 'Designer', 'UX', false],
  ].map(([id, name, short, core]) => ({ id, name, short, core }));
  const areas = [['planning', 'Planning'], ['quality', 'Quality'], ['flow', 'Flow'], ['improvement', 'Improvement'], ['delivery', 'Delivery']]
    .map(([id, name]) => ({ id, name }));
  const practices = [
    ['dor', 'planning', 'Definition of Ready', 'Agreed criteria a story meets before it enters a sprint.'],
    ['refinement', 'planning', 'Regular backlog refinement', 'The team refines upcoming work every sprint.'],
    ['sprint-goal', 'planning', 'Sprint goal every sprint', 'Each sprint has one clear goal the team commits to.'],
    ['estimation', 'planning', 'Work estimated before planning', 'Stories are sized before sprint planning, not during it.'],
    ['capacity', 'planning', 'Capacity-based planning', 'Plans account for holidays, meetings and support time.'],
    ['dod', 'quality', 'Definition of Done', 'A shared checklist that work meets before it counts as done.'],
    ['acceptance', 'quality', 'Acceptance criteria on every story', 'Each story states how the team will know it works.'],
    ['code-review', 'quality', 'Code review on every change', 'No change reaches the main branch without review.'],
    ['test-automation', 'quality', 'Automated tests in the pipeline', 'Tests run on every build and block broken changes.'],
    ['wip', 'flow', 'WIP limits', 'The team limits work in progress to finish before starting.'],
    ['standup', 'flow', 'Stand-up focused on flow', 'The daily stand-up walks the board, right to left.'],
    ['board', 'flow', 'Board reflects real work', 'Everything the team works on is visible on the board.'],
    ['cycle-time', 'flow', 'Cycle time tracked', 'The team knows how long work takes from start to done.'],
    ['retro', 'improvement', 'Retrospective every sprint', 'The team reflects on how it works, every sprint.'],
    ['retro-actions', 'improvement', 'Retro actions followed up', 'Improvement actions have owners and are checked next time.'],
    ['health-check', 'improvement', 'Team health check', 'A regular check of morale, pace and collaboration.'],
    ['review', 'delivery', 'Sprint review with stakeholders', 'Working software is shown to stakeholders for feedback.'],
    ['ci', 'delivery', 'Continuous integration', 'Changes merge to the main branch at least daily.'],
    ['release', 'delivery', 'Release every sprint or sooner', 'Finished work reaches users without waiting for a big release.'],
    ['dependencies', 'delivery', 'Dependencies managed', 'Dependencies on other teams are visible and planned for.'],
  ].map(([id, area, name, description]) => ({ id, area, name, description }));
  return { roles, areas, practices };
}

export const emptyStore = () => ({ version: 1, model: starterModel(), pods: [] });

export function loadStore(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage.getItem(KEY));
    return raw ? sanitizeStore(raw) : emptyStore();
  } catch {
    return emptyStore();
  }
}

export function saveStore(store, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify(store));
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const id = (value) => (typeof value === 'string' && ID.test(value) ? value : newId());
const list = (value, limit) => (Array.isArray(value) ? value.slice(0, limit) : []);
const unique = (items) => items.filter((item, index) => item && items.findIndex((other) => other?.id === item.id) === index);

export function sanitizeModel(raw) {
  if (!raw || typeof raw !== 'object') return starterModel();
  const roles = unique(list(raw.roles, LIMITS.roles).map((r) => {
    const name = text(r?.name, 40);
    return name ? { id: id(r.id), name, short: text(r.short, 4) || name.slice(0, 3), core: r.core === true } : null;
  }));
  const areas = unique(list(raw.areas, LIMITS.areas).map((a) => (text(a?.name, 40) ? { id: id(a.id), name: text(a.name, 40) } : null)));
  const practices = unique(list(raw.practices, LIMITS.practices).map((p) => {
    const name = text(p?.name, 80);
    return name && areas.some((a) => a.id === p.area) ? { id: id(p.id), area: p.area, name, description: text(p.description, 200) } : null;
  }));
  return { roles, areas, practices };
}

export function sanitizePod(raw, model) {
  const name = text(raw?.name, 60);
  if (!name) return null;
  const source = raw.source && GUID.test(raw.source.projectId ?? '') && GUID.test(raw.source.teamId ?? '')
    ? { projectId: raw.source.projectId, teamId: raw.source.teamId, projectName: text(raw.source.projectName, 80), teamName: text(raw.source.teamName, 80) }
    : null;
  const members = unique(list(raw.members, LIMITS.members).map((m) => {
    const memberName = text(m?.name, 80);
    if (!memberName) return null;
    const roles = [...new Set(list(m.roles, LIMITS.roles).filter((r) => model.roles.some((role) => role.id === r)))];
    return {
      id: id(m.id), name: memberName, roles,
      email: EMAIL.test(m.email ?? '') ? m.email.trim() : null,
      identityId: GUID.test(m.identityId ?? '') ? m.identityId : null,
    };
  }));
  const practices = {};
  for (const practice of model.practices) {
    const value = raw.practices?.[practice.id];
    if (value === 1 || value === 2) practices[practice.id] = value;
  }
  const color = Number.isInteger(raw.color) && raw.color >= 0 && raw.color < COLORS ? raw.color : 0;
  return { id: id(raw.id), name, mission: text(raw.mission, 200), color, source, members, practices, updatedAt: text(raw.updatedAt, 40) || new Date().toISOString() };
}

export function sanitizeStore(raw) {
  if (!raw || typeof raw !== 'object') return emptyStore();
  const model = raw.model ? sanitizeModel(raw.model) : starterModel();
  const pods = unique(list(raw.pods, LIMITS.pods).map((p) => sanitizePod(p, model)));
  return { version: 1, model, pods };
}

/** Merges by id: items in the file replace ones with the same id, others are added. */
const merge = (current, incoming) => [...current.map((item) => incoming.find((i) => i.id === item.id) ?? item), ...incoming.filter((i) => !current.some((c) => c.id === i.id))];

export function exportFile(store) {
  return JSON.stringify({ app: 'AzTracker', kind: 'pods', version: 1, exportedAt: new Date().toISOString(), model: store.model, pods: store.pods }, null, 2);
}

export function importFile(store, fileText) {
  let raw;
  try {
    raw = JSON.parse(fileText);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (raw?.app !== 'AzTracker' || raw.kind !== 'pods' || !Array.isArray(raw.pods)) throw new Error('This is not an AzTracker pods file.');
  const incomingModel = sanitizeModel(raw.model);
  const model = {
    roles: merge(store.model.roles, incomingModel.roles).slice(0, LIMITS.roles),
    areas: merge(store.model.areas, incomingModel.areas).slice(0, LIMITS.areas),
    practices: [],
  };
  model.practices = merge(store.model.practices, incomingModel.practices).filter((p) => model.areas.some((a) => a.id === p.area)).slice(0, LIMITS.practices);
  const incoming = raw.pods.map((p) => sanitizePod(p, model)).filter(Boolean);
  const replaced = incoming.filter((p) => store.pods.some((s) => s.id === p.id)).length;
  const pods = merge(store.pods, incoming);
  if (pods.length > LIMITS.pods) throw new Error(`There would be more than ${LIMITS.pods} pods. Delete some first.`);
  return { store: { version: 1, model, pods }, added: incoming.length - replaced, replaced };
}

/** XP, level, progress by area and badges for one pod. */
export function score(pod, model) {
  const areas = model.areas.map((area) => {
    const practices = model.practices.filter((p) => p.area === area.id);
    const xp = practices.reduce((sum, p) => sum + XP[pod.practices[p.id] ?? 0], 0);
    const max = practices.length * XP[2];
    return { area, xp, max, ratio: max ? xp / max : 0, complete: max > 0 && xp === max };
  });
  const xp = areas.reduce((sum, a) => sum + a.xp, 0);
  const max = areas.reduce((sum, a) => sum + a.max, 0);
  const ratio = max ? xp / max : 0;
  const level = [...LEVELS].reverse().find((l) => ratio >= l.min);
  const next = LEVELS[level.number] ?? null;
  const toNext = next ? Math.max(Math.ceil(next.min * max) - xp, 1) : 0;

  const core = model.roles.filter((r) => r.core);
  const filled = core.filter((r) => pod.members.some((m) => m.roles.includes(r.id)));
  const started = Object.values(pod.practices).filter((v) => v === 2).length;
  const badges = [
    { id: 'first-steps', name: 'First steps', description: 'Fully adopt any practice.', progress: Math.min(started, 1), goal: 1 },
    { id: 'full-squad', name: 'Full squad', description: `Fill every core role: ${core.map((r) => r.name).join(', ') || 'none set'}.`, progress: filled.length, goal: core.length },
    ...areas.filter((a) => a.max).map((a) => ({
      id: `area-${a.area.id}`, name: `${a.area.name} champion`, description: `Fully adopt every ${a.area.name} practice.`,
      progress: a.xp, goal: a.max, area: a.area.id,
    })),
    { id: 'halfway', name: 'Halfway there', description: 'Earn half of all possible XP.', progress: Math.min(xp, Math.ceil(max / 2)), goal: Math.ceil(max / 2) },
  ].filter((b) => b.goal > 0).map((b) => ({ ...b, earned: b.progress >= b.goal }));

  return { xp, max, ratio, level, next, toNext, areas, badges };
}
