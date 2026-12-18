/**
 * Seeds the configured Azure DevOps organization with sample data for AzTracker:
 * two Agile projects, six sprints each, a work item hierarchy and cross-item dependencies.
 * Idempotent: projects are found by name, work items by title + tag "seed-data".
 * Usage: node scripts/seed-ado.js   (reads the organization and token through server/config.js)
 */
import { writeFile } from 'node:fs/promises';
import { loadConfig } from '../server/config.js';
import { authHeader } from '../server/auth.js';

const API = '7.1';
const TAG = 'seed-data';
const MANIFEST = new URL('./seed-manifest.json', import.meta.url);

// ---------- Sprints: six two-week sprints, Sprint 1 = 2026-12-07 .. 2026-12-18 ----------
const SPRINTS = [
  ['Sprint 1', '2026-12-07', '2026-12-18'],
  ['Sprint 2', '2026-12-21', '2027-01-01'],
  ['Sprint 3', '2027-01-04', '2027-01-15'],
  ['Sprint 4', '2027-01-18', '2027-01-29'],
  ['Sprint 5', '2027-02-01', '2027-02-12'],
  ['Sprint 6', '2027-02-15', '2027-02-26'],
].map(([name, start, end]) => ({ name, start, end }));

// ---------- Work item definitions ----------
// Compact helpers. Sprint is 1..6 or null (project root, no dates).
const E = (key, title, start, target, desc) => ({ key, type: 'Epic', title, start, target, state: 'Active', desc });
const F = (key, parent, title, start, target, state, desc) => ({ key, type: 'Feature', parent, title, start, target, state, desc });
const S = (key, parent, title, sprint, points, state, desc) => ({ key, type: 'User Story', parent, title, sprint, points, state, desc });
const T = (key, parent, title, state, desc) => ({ key, type: 'Task', parent, title, state, desc });
const B = (key, parent, title, sprint, state, desc) => ({ key, type: 'Bug', parent, title, sprint, state, desc });

const PROJECTS = [
  {
    name: 'Platform Services',
    description: 'AzTracker sample data',
    items: [
      E('P-E1', 'Identity and Access Modernization', '2026-12-07', '2027-02-26', 'Move all internal and customer sign-in to a single identity platform with fine-grained access control and auditing.'),
      E('P-E2', 'API Platform Reliability', '2026-12-07', '2027-02-26', 'Expose backend capabilities through a managed, observable and protected API gateway.'),
      F('P-F1', 'P-E1', 'Single Sign-On with OIDC', '2026-12-07', '2027-01-15', 'Active', 'Enable OpenID Connect sign-in for web and mobile clients.'),
      F('P-F2', 'P-E1', 'Role-based Access Control', '2027-01-04', '2027-02-12', 'New', 'Introduce roles and permissions enforced consistently across services.'),
      F('P-F3', 'P-E1', 'Audit Logging Service', '2027-02-15', '2027-02-26', 'New', 'Record who did what, queryable by security and support teams.'),
      F('P-F4', 'P-E2', 'Public API Gateway', '2026-12-07', '2027-01-29', 'Active', 'Single entry point for external API traffic with authentication and routing.'),
      F('P-F5', 'P-E2', 'Rate Limiting and Quotas', '2027-02-01', '2027-02-12', 'New', 'Protect services from abusive or runaway clients.'),
      S('p1', 'P-F1', 'Configure OIDC provider integration', 1, 5, 'Closed', 'Register the application and configure issuer, scopes and redirect URIs.'),
      S('p2', 'P-F1', 'Implement authorization code flow with PKCE', 1, 8, 'Resolved', 'Support the code flow with PKCE for public clients.'),
      S('p3', 'P-F1', 'Token introspection endpoint', 2, 5, 'Active', 'Let downstream services validate opaque tokens.'),
      S('p4', 'P-F1', 'Session revocation and logout propagation', 3, 5, 'New', 'Back-channel logout so a sign-out ends sessions everywhere.'),
      S('p5', 'P-F2', 'Define role and permission model', 3, 5, 'New', 'Agree the role hierarchy and permission naming.'),
      S('p6', 'P-F2', 'Permission check API', 4, 8, 'New', 'Low-latency endpoint answering "can subject X do Y on Z".'),
      S('p7', 'P-F2', 'Admin UI for role assignment', 5, 5, 'New', 'Admins assign and revoke roles per user.'),
      S('p8', 'P-F3', 'Audit event schema and storage', 6, 5, 'New', 'Define the event contract and append-only storage.'),
      S('p9', 'P-F3', 'Audit event query API', 6, 8, 'New', 'Filter events by actor, resource and time range.'),
      S('p10', 'P-F3', 'Audit export to CSV', 6, 3, 'New', 'Download filtered events for compliance reviews.'),
      S('p11', 'P-F4', 'Provision API gateway environment', 1, 5, 'Closed', 'Infrastructure as code for the gateway in all environments.'),
      S('p12', 'P-F4', 'Route definitions for core services', 2, 8, 'Resolved', 'Publish routes for identity, catalog and orders.'),
      S('p13', 'P-F4', 'Request authentication middleware', 2, 5, 'Active', 'Reject unauthenticated calls at the edge.'),
      S('p14', 'P-F4', 'Document API versioning policy', null, 3, 'New', 'Write down how versions are introduced and retired. Not yet planned.'),
      S('p15', 'P-F5', 'Per-client rate limit policies', 5, 5, 'New', 'Configurable limits by client and route.'),
      S('p16', 'P-F5', 'Quota usage metrics endpoint', 5, 3, 'New', 'Expose consumption so clients can self-monitor.'),
      T('p2-t1', 'p2', 'Implement PKCE verifier storage', 'Closed', 'Short-lived server-side storage of code verifiers.'),
      T('p2-t2', 'p2', 'Write integration tests for token exchange', 'Active', 'Cover happy path, replayed codes and bad verifiers.'),
      T('p6-t1', 'p6', 'Benchmark permission lookups', 'New', 'Target p95 under 20 ms.'),
      T('p12-t1', 'p12', 'Add health probes for each route', 'Closed', 'Liveness checks per upstream.'),
      T('p13-t1', 'p13', 'Validate JWT signatures against rotating keys', 'Active', 'JWKS caching with rotation support.'),
      B('p-b1', 'P-F1', 'Token refresh returns 500 on expired session', 1, 'Active', 'Refreshing after the session expired surfaces an unhandled error instead of 401.'),
      B('p-b2', 'P-F4', 'Gateway drops custom headers larger than 8 KB', 2, 'New', 'Large custom headers are silently truncated.'),
    ],
  },
  {
    name: 'Customer App',
    description: 'AzTracker sample data',
    items: [
      E('C-E1', 'Web Experience Revamp', '2026-12-07', '2027-02-26', 'Modernize the customer web experience on a shared design system.'),
      E('C-E2', 'Mobile App Launch', '2027-01-18', '2027-02-26', 'Ship the first native-feeling mobile app with engagement features.'),
      F('C-F1', 'C-E1', 'Login and Session UX', '2027-01-18', '2027-02-12', 'New', 'A clear sign-in flow with graceful session handling.'),
      F('C-F2', 'C-E1', 'Account Dashboard', '2027-02-01', '2027-02-26', 'New', 'Personalized landing page after sign-in.'),
      F('C-F3', 'C-E1', 'Design System Components', '2026-12-07', '2027-01-29', 'Active', 'Reusable, accessible UI building blocks.'),
      F('C-F4', 'C-E2', 'Push Notifications', '2027-02-01', '2027-02-26', 'New', 'Timely, opt-in notifications on mobile.'),
      F('C-F5', 'C-E2', 'Offline Mode', '2027-01-18', '2027-02-26', 'New', 'Keep the app useful without connectivity.'),
      S('c1', 'C-F1', 'Login screen redesign', 4, 5, 'New', 'New layout, SSO button and clearer error states.'),
      S('c2', 'C-F1', 'Silent token refresh', 4, 5, 'New', 'Refresh tokens in the background without interrupting the user.'),
      S('c3', 'C-F1', 'Session expiry warning dialog', 5, 3, 'New', 'Warn two minutes before the session ends.'),
      S('c4', 'C-F2', 'Dashboard layout and widgets', 5, 8, 'New', 'Grid layout with configurable widgets.'),
      S('c5', 'C-F2', 'Role-aware navigation menu', 3, 5, 'New', 'Show only the sections the user may access.'),
      S('c6', 'C-F2', 'Dashboard activity feed', 6, 5, 'New', 'Recent account activity at a glance.'),
      S('c7', 'C-F3', 'Design tokens and theming', 1, 5, 'Closed', 'Color, spacing and typography tokens with light and dark themes.'),
      S('c8', 'C-F3', 'Button, input and form components', 2, 8, 'Resolved', 'Core form controls with validation states.'),
      S('c9', 'C-F3', 'Data table component', 3, 8, 'Active', 'Sortable, paginated table with keyboard support.'),
      S('c10', 'C-F3', 'Accessibility pass on core components', 4, 3, 'New', 'Fix contrast, focus and ARIA issues found in review.'),
      S('c11', 'C-F4', 'Push notification service integration', 5, 8, 'New', 'Register devices and deliver via the platform push services.'),
      S('c12', 'C-F4', 'Notification preferences screen', 6, 5, 'New', 'Per-topic opt-in and quiet hours.'),
      S('c13', 'C-F3', 'Update API client SDK', 4, 5, 'New', 'Regenerate the client against the new gateway versioning policy.'),
      S('c14', 'C-F5', 'Local data cache layer', 4, 8, 'New', 'Persist recent data on the device.'),
      S('c15', 'C-F5', 'Sync conflict resolution', 5, 8, 'New', 'Resolve edits made offline against server changes.'),
      S('c16', 'C-F5', 'Offline banner and retry UI', 6, 3, 'New', 'Tell users when they are offline and retry automatically.'),
      T('c1-t1', 'c1', 'Create high-fidelity mockups', 'New', 'Desktop and mobile variants.'),
      T('c7-t1', 'c7', 'Define color palette', 'Closed', 'Brand palette with accessible pairs.'),
      T('c7-t2', 'c7', 'Publish token package', 'Closed', 'Versioned npm package of tokens.'),
      T('c8-t1', 'c8', 'Add keyboard navigation tests', 'Active', 'Tab order and arrow-key behavior.'),
      T('c9-t1', 'c9', 'Implement sorting and pagination', 'Active', 'Client and server modes.'),
      B('c-b1', 'C-F1', 'Login button unresponsive on Safari iOS', 1, 'Resolved', 'First tap is ignored when the keyboard is open.'),
      B('c-b2', 'C-F3', 'Table header misaligned at narrow widths', 3, 'New', 'Header cells drift from body columns below 600 px.'),
    ],
  },
];

// Dependencies: predecessor -> successor (System.LinkTypes.Dependency-Forward from the predecessor).
const DEPENDENCIES = [
  ['P-F1', 'C-F1', 'Cross-project, healthy: predecessor Feature target 2027-01-15 is before successor start 2027-01-18'],
  ['P-F2', 'C-F2', 'Cross-project, AT RISK: predecessor target 2027-02-12 is after successor start 2027-02-01'],
  ['P-F4', 'C-F2', 'Two predecessors (with P-F2 -> C-F2); this one is healthy: target 2027-01-29 before start 2027-02-01'],
  ['P-F4', 'P-F5', 'Same-project chain A->B (P-F4 -> P-F5 -> P-F3), healthy'],
  ['P-F5', 'P-F3', 'Same-project chain B->C (P-F4 -> P-F5 -> P-F3), healthy'],
  ['p3', 'c2', 'Story-level cross-project, healthy: predecessor in Sprint 2, successor in Sprint 4'],
  ['p6', 'c5', 'Story-level cross-project, predecessor in a LATER sprint (Sprint 4) than successor (Sprint 3)'],
  ['p14', 'c13', 'Predecessor has no dates and no iteration (project root)'],
  ['p5', 'p6', 'Same-project story-level dependency'],
  ['C-F3', 'C-F4', 'Same-project Feature dependency, healthy: target 2027-01-29 before start 2027-02-01'],
];

const STATE_FLOW = {
  Epic: ['New', 'Active', 'Resolved', 'Closed'],
  Feature: ['New', 'Active', 'Resolved', 'Closed'],
  'User Story': ['New', 'Active', 'Resolved', 'Closed'],
  Bug: ['New', 'Active', 'Resolved', 'Closed'],
  Task: ['New', 'Active', 'Closed'],
};

// ---------- HTTP ----------
class SeedError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

let config;
let auth;

async function api(method, path, body, contentType = 'application/json') {
  const sep = path.includes('?') ? '&' : '?';
  const version = path.startsWith('_apis/connectionData') ? '7.1-preview.1' : API;
  const url = `${config.orgUrl}/${path}${sep}api-version=${version}`;
  const headers = { Accept: 'application/json', Authorization: auth };
  if (body !== undefined) headers['Content-Type'] = contentType;
  let response;
  try {
    response = await fetch(url, {
      method, headers, redirect: 'manual',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new SeedError(`${method} ${path}: network error or timeout`);
  }
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (response.status >= 300 && response.status < 400) throw new SeedError(`${method} ${path}: redirected (token rejected?)`, 401);
  if (!response.ok) {
    const detail = json?.message ?? `HTTP ${response.status}`;
    throw new SeedError(`${method} ${path}: HTTP ${response.status} - ${String(detail).slice(0, 400)}`, response.status);
  }
  if (json === null && text) throw new SeedError(`${method} ${path}: unexpected non-JSON answer (token rejected?)`, 401);
  return json;
}

const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(m);

// ---------- Projects ----------
async function ensureProject(def, processId) {
  let list = (await api('GET', '_apis/projects?$top=200')).value;
  let found = list.find((p) => p.name.toLowerCase() === def.name.toLowerCase());
  if (!found) {
    log(`Creating project "${def.name}"...`);
    let op;
    try {
      op = await api('POST', '_apis/projects', {
        name: def.name,
        description: def.description,
        visibility: 0,
        capabilities: {
          versioncontrol: { sourceControlType: 'Git' },
          processTemplate: { templateTypeId: processId },
        },
      });
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        console.error('\nThe token is not allowed to create projects (HTTP ' + error.status + ').');
        console.error('Edit it at User settings > Personal access tokens > Edit and add these scopes:');
        console.error('  - Project and Team: Read, write & manage');
        console.error('  - Work Items: Read & write');
        process.exit(2);
      }
      throw error;
    }
    for (let i = 0; i < 90; i++) {
      await sleep(2000);
      const status = await api('GET', `_apis/operations/${op.id}`);
      if (status.status === 'succeeded') break;
      if (status.status === 'failed' || status.status === 'cancelled') throw new SeedError(`Project creation ${status.status}: ${status.resultMessage ?? ''}`);
      if (i === 89) throw new SeedError('Project creation timed out');
    }
    for (let i = 0; i < 30; i++) {
      list = (await api('GET', '_apis/projects?$top=200')).value;
      found = list.find((p) => p.name === def.name);
      if (found?.state === 'wellFormed') break;
      await sleep(2000);
    }
  } else {
    log(`Project "${def.name}" already exists.`);
  }
  const full = await api('GET', `_apis/projects/${found.id}`);
  return { id: full.id, name: full.name, team: full.defaultTeam?.name ?? `${full.name} Team` };
}

// ---------- Iterations ----------
async function ensureIterations(project) {
  const root = await api('GET', `${enc(project.name)}/_apis/wit/classificationnodes/Iterations?$depth=2`);
  const children = root.children ?? [];
  const nodes = [];
  for (const s of SPRINTS) {
    let node = children.find((c) => c.name === s.name);
    if (!node) {
      node = await api('POST', `${enc(project.name)}/_apis/wit/classificationnodes/Iterations`, {
        name: s.name,
        attributes: { startDate: `${s.start}T00:00:00Z`, finishDate: `${s.end}T00:00:00Z` },
      });
      log(`  created ${s.name} in ${project.name}`);
    }
    nodes.push({ ...s, identifier: node.identifier, id: node.id, path: `${project.name}\\${s.name}` });
  }
  // Team: add iterations and point the backlog iteration at the project root.
  const base = `${enc(project.name)}/${enc(project.team)}/_apis/work/teamsettings`;
  const have = new Set(((await api('GET', `${base}/iterations`)).value ?? []).map((i) => i.id));
  for (const n of nodes) {
    if (!have.has(n.identifier)) await api('POST', `${base}/iterations`, { id: n.identifier });
  }
  const settings = await api('GET', base);
  if (settings.backlogIteration?.id !== root.identifier) {
    await api('PATCH', base, { backlogIteration: root.identifier });
  }
  return nodes;
}

// ---------- Work items ----------
function fieldsFor(def, project, sprints, me) {
  const ops = [];
  const add = (field, value) => { if (value !== undefined && value !== null) ops.push({ op: 'add', path: `/fields/${field}`, value }); };
  add('System.Title', def.title);
  add('System.Description', `<div>${def.desc}</div>`);
  add('System.Tags', TAG);
  if (def.sprint) add('System.IterationPath', sprints[def.sprint - 1].path);
  if (def.points != null) add('Microsoft.VSTS.Scheduling.StoryPoints', def.points);
  if (def.start) add('Microsoft.VSTS.Scheduling.StartDate', `${def.start}T00:00:00Z`);
  if (def.target) add('Microsoft.VSTS.Scheduling.TargetDate', `${def.target}T00:00:00Z`);
  if (me && def.state !== 'New') add('System.AssignedTo', me);
  return ops;
}

async function existingItems(project) {
  const wiql = await api('POST', `${enc(project.name)}/_apis/wit/wiql`, {
    query: `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Tags] CONTAINS '${TAG}'`,
  });
  const ids = (wiql.workItems ?? []).map((w) => w.id);
  const byTitle = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const batch = await api('GET', `_apis/wit/workitems?ids=${ids.slice(i, i + 100).join(',')}&$expand=relations`);
    for (const w of batch.value) byTitle.set(w.fields['System.Title'], w);
  }
  return byTitle;
}

async function advanceState(id, type, current, target) {
  const flow = STATE_FLOW[type];
  let from = flow.indexOf(current);
  const to = flow.indexOf(target);
  if (to < 0 || from < 0) return current;
  while (from < to) {
    from++;
    await api('PATCH', `_apis/wit/workitems/${id}`, [{ op: 'add', path: '/fields/System.State', value: flow[from] }], 'application/json-patch+json');
  }
  return flow[Math.max(from, 0)];
}

async function ensureItems(project, def, sprints, me, registry) {
  const existing = await existingItems(project);
  let created = 0;
  for (const item of def.items) {
    let w = existing.get(item.title);
    if (!w) {
      w = await api('POST', `${enc(project.name)}/_apis/wit/workitems/$${enc(item.type)}`, fieldsFor(item, project, sprints, me), 'application/json-patch+json');
      created++;
    }
    const state = await advanceState(w.id, item.type, w.fields['System.State'], item.state);
    registry.set(item.key, { ...item, id: w.id, project: project.name, state, url: `${config.orgUrl}/_apis/wit/workItems/${w.id}` });
  }
  log(`  ${project.name}: ${created} work items created, ${def.items.length - created} already existed.`);
}

// ---------- Links ----------
const relCache = new Map();
async function relations(id) {
  if (!relCache.has(id)) {
    const w = await api('GET', `_apis/wit/workitems/${id}?$expand=relations`);
    relCache.set(id, w.relations ?? []);
  }
  return relCache.get(id);
}

async function ensureLink(fromId, rel, toId) {
  const rels = await relations(fromId);
  if (rels.some((r) => r.rel === rel && r.url.endsWith(`/workItems/${toId}`))) return false;
  await api('PATCH', `_apis/wit/workitems/${fromId}`, [
    { op: 'add', path: '/relations/-', value: { rel, url: `${config.orgUrl}/_apis/wit/workItems/${toId}` } },
  ], 'application/json-patch+json');
  relCache.delete(fromId);
  return true;
}

// ---------- Main ----------
async function main() {
  config = await loadConfig();
  auth = await authHeader(config);

  const processes = (await api('GET', '_apis/process/processes')).value;
  const agile = processes.find((p) => p.name === 'Agile');
  if (!agile) throw new SeedError('The Agile process was not found in this organization.');
  const connection = await api('GET', '_apis/connectionData');
  const me = connection.authenticatedUser?.properties?.Account?.$value ?? null;

  const registry = new Map();
  const manifest = { generatedAt: new Date().toISOString(), organization: config.orgName, process: 'Agile', projects: [], workItems: [], dependencies: [] };

  for (const def of PROJECTS) {
    const project = await ensureProject(def, agile.id);
    const sprints = await ensureIterations(project);
    await ensureItems(project, def, sprints, me, registry);
    manifest.projects.push({
      id: project.id, name: project.name, defaultTeam: project.team,
      sprints: sprints.map((s) => ({ name: s.name, path: s.path, start: s.start, end: s.end, nodeIdentifier: s.identifier })),
    });
  }

  let linked = 0;
  for (const item of registry.values()) {
    if (item.parent) {
      if (await ensureLink(item.id, 'System.LinkTypes.Hierarchy-Reverse', registry.get(item.parent).id)) linked++;
    }
  }
  for (const [from, to, why] of DEPENDENCIES) {
    const a = registry.get(from); const b = registry.get(to);
    if (await ensureLink(a.id, 'System.LinkTypes.Dependency-Forward', b.id)) linked++;
    manifest.dependencies.push({ predecessorId: a.id, successorId: b.id, predecessor: a.title, successor: b.title, predecessorProject: a.project, successorProject: b.project, case: why });
  }
  log(`  ${linked} links created.`);

  for (const item of registry.values()) {
    manifest.workItems.push({
      id: item.id, key: item.key, type: item.type, title: item.title, project: item.project,
      parentId: item.parent ? registry.get(item.parent).id : null,
      iteration: item.sprint ? `${item.project}\\Sprint ${item.sprint}` : item.project,
      startDate: item.start ?? null, targetDate: item.target ?? null,
      storyPoints: item.points ?? null, state: item.state,
    });
  }
  await writeFile(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  log(`Done. ${manifest.workItems.length} work items, ${manifest.dependencies.length} dependencies. Manifest: scripts/seed-manifest.json`);
}

main().catch((error) => {
  console.error(`\nSeed failed: ${error.message}`);
  process.exit(1);
});
