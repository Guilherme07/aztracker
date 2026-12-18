import { BATCH_SIZE, call, listProjects } from './ado.js';

const API = 'api-version=7.1';
// Work item type categories are the same in every process, unlike type and state names.
const LEVELS = {
  'Microsoft.EpicCategory': 'epic',
  'Microsoft.FeatureCategory': 'feature',
  'Microsoft.RequirementCategory': 'requirement',
  'Microsoft.BugCategory': 'bug',
};
const DONE = new Set(['Resolved', 'Completed']);
const LINK = {
  parent: 'System.LinkTypes.Hierarchy-Reverse',
  successor: 'System.LinkTypes.Dependency-Forward',
  predecessor: 'System.LinkTypes.Dependency-Reverse',
};

const dateOnly = (value) => (value ? value.slice(0, 10) : null);
const idFromUrl = (url) => Number(url.split('/').pop());
const quote = (text) => `'${text.replaceAll("'", "''")}'`;

/**
 * Everything the Delivery page needs for the chosen projects. Items in other
 * projects that they depend on, or that depend on them, are included as external.
 */
export async function loadDelivery(config, projectIds) {
  const projects = await listProjects(config);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const byName = new Map(projects.map((p) => [p.name, p]));
  const selected = projectIds.filter((id) => byId.has(id)).map((id) => byId.get(id));
  const contexts = new Map();
  const context = (project) => {
    if (!contexts.has(project.id)) contexts.set(project.id, loadContext(config, project));
    return contexts.get(project.id);
  };

  const raw = new Map();
  await Promise.all(selected.map(async (project) => {
    const ctx = await context(project);
    for (const item of await fetchItems(config, await queryIds(config, project, ctx))) raw.set(item.id, item);
  }));

  // Fetch the far side of links that leave the chosen projects.
  const missing = new Set();
  for (const item of raw.values()) {
    for (const r of item.relations ?? []) {
      if ((r.rel === LINK.successor || r.rel === LINK.predecessor) && !raw.has(idFromUrl(r.url))) missing.add(idFromUrl(r.url));
    }
  }
  const external = new Set();
  for (const item of await fetchItems(config, [...missing])) {
    raw.set(item.id, item);
    external.add(item.id);
  }

  const items = [];
  for (const rawItem of raw.values()) {
    const project = byName.get(rawItem.fields['System.TeamProject']);
    if (!project) continue;
    const item = await toItem(config, rawItem, project, await context(project), external.has(rawItem.id));
    if (item) items.push(item);
  }

  const known = new Map(items.map((i) => [i.id, i]));
  const dependencies = new Map();
  for (const rawItem of raw.values()) {
    for (const r of rawItem.relations ?? []) {
      const other = idFromUrl(r.url);
      const pair = r.rel === LINK.successor ? [rawItem.id, other] : r.rel === LINK.predecessor ? [other, rawItem.id] : null;
      if (!pair || !known.has(pair[0]) || !known.has(pair[1])) continue;
      // Each link is stored on both items, so it is seen twice.
      dependencies.set(pair.join('>'), {
        predecessor: pair[0], successor: pair[1],
        status: dependencyStatus(known.get(pair[0]), known.get(pair[1])),
      });
    }
  }

  return {
    projects: selected.map(({ id, name }) => ({ id, name })),
    items: items.sort((a, b) => a.id - b.id),
    dependencies: [...dependencies.values()],
  };
}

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

async function loadContext(config, project) {
  const [categories, iterations] = await Promise.all([
    call(config, `${project.id}/_apis/wit/workitemtypecategories?${API}`),
    call(config, `${project.id}/_apis/wit/classificationnodes/Iterations?$depth=10&${API}`),
  ]);
  const levels = new Map();
  for (const category of categories.body.value) {
    const level = LEVELS[category.referenceName];
    if (level) for (const type of category.workItemTypes) levels.set(type.name, level);
  }
  const sprints = new Map();
  const walk = (node) => {
    // "\Project\Iteration\Sprint 1" is "Project\Sprint 1" on a work item.
    const parts = node.path.split('\\').filter(Boolean);
    parts.splice(1, 1);
    const { startDate, finishDate } = node.attributes ?? {};
    if (startDate && finishDate) sprints.set(parts.join('\\'), { name: node.name, start: dateOnly(startDate), end: dateOnly(finishDate) });
    node.children?.forEach(walk);
  };
  walk(iterations.body);
  return { levels, sprints, states: new Map() };
}

async function queryIds(config, project, ctx) {
  if (!ctx.levels.size) return [];
  const types = [...ctx.levels.keys()].map(quote).join(', ');
  const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.WorkItemType] IN (${types}) ORDER BY [System.Id]`;
  const { body } = await call(config, `${project.id}/_apis/wit/wiql?${API}`, { body: { query } });
  return body.workItems.map((w) => w.id);
}

async function fetchItems(config, ids) {
  const batches = [];
  for (let i = 0; i < ids.length; i += BATCH_SIZE) batches.push(ids.slice(i, i + BATCH_SIZE));
  const results = await Promise.all(batches.map((batch) =>
    // Omit skips items that were deleted or that we may not read.
    call(config, `_apis/wit/workitems?ids=${batch.join(',')}&$expand=relations&errorPolicy=Omit&${API}`)));
  return results.flatMap((r) => r.body.value).filter(Boolean);
}

async function stateCategory(config, project, ctx, type, state) {
  if (!ctx.states.has(type)) {
    ctx.states.set(type, call(config, `${project.id}/_apis/wit/workitemtypes/${encodeURIComponent(type)}/states?${API}`)
      .then(({ body }) => new Map(body.value.map((s) => [s.name, s.category]))));
  }
  return (await ctx.states.get(type)).get(state) ?? null;
}

async function toItem(config, raw, project, ctx, external) {
  const f = raw.fields;
  const type = f['System.WorkItemType'];
  const level = ctx.levels.get(type);
  if (!level) return null;
  const category = await stateCategory(config, project, ctx, type, f['System.State']);
  if (category === 'Removed') return null;

  const sprint = ctx.sprints.get(f['System.IterationPath']) ?? null;
  let start = dateOnly(f['Microsoft.VSTS.Scheduling.StartDate']);
  let end = dateOnly(f['Microsoft.VSTS.Scheduling.TargetDate']);
  let dateSource = start && end ? 'item' : null;
  if (!dateSource && sprint) [start, end, dateSource] = [sprint.start, sprint.end, 'sprint'];
  else if (!dateSource && end) [start, dateSource] = [end, 'item']; // only a target date: a milestone
  else if (!dateSource) [start, end] = [null, null];

  const parent = raw.relations?.find((r) => r.rel === LINK.parent);
  return {
    id: raw.id, title: f['System.Title'], type, level, project: project.name, external,
    state: f['System.State'], stateCategory: category,
    parentId: parent ? idFromUrl(parent.url) : null,
    sprint: sprint?.name ?? null, start, end, dateSource,
    assignedTo: f['System.AssignedTo']?.displayName ?? null,
    url: `${config.orgUrl}/${encodeURIComponent(project.name)}/_workitems/edit/${raw.id}`,
  };
}
