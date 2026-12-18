// Imitates the Azure DevOps endpoints AzTracker calls, for the tests and `npm run demo`.
import { createServer } from 'node:http';

export const GOOD_PAT = 'sample-token';

const PROJECTS = [
  { id: 'p1', name: 'Platform Services', description: 'Backend, APIs and identity.', visibility: 'private', lastUpdateTime: '2026-12-15T13:20:00Z' },
  { id: 'p2', name: 'Customer App', description: 'Web and mobile front end.', visibility: 'private', lastUpdateTime: '2026-12-11T09:05:00Z' },
  { id: 'p3', name: 'Data Platform', description: null, visibility: 'private', lastUpdateTime: '2026-11-28T17:42:00Z' },
  { id: 'p4', name: 'Design System', description: 'Shared components and guidelines.', visibility: 'public', lastUpdateTime: '2026-10-02T08:00:00Z' },
];
const SPRINTS = [
  ['Sprint 1', '2026-12-07', '2026-12-18'], ['Sprint 2', '2026-12-21', '2027-01-01'],
  ['Sprint 3', '2027-01-04', '2027-01-15'], ['Sprint 4', '2027-01-18', '2027-01-29'],
  ['Sprint 5', '2027-02-01', '2027-02-12'], ['Sprint 6', '2027-02-15', '2027-02-26'],
];
const TYPES = { Epic: 'Microsoft.EpicCategory', Feature: 'Microsoft.FeatureCategory', 'User Story': 'Microsoft.RequirementCategory', Bug: 'Microsoft.BugCategory', Task: 'Microsoft.TaskCategory' };
const STATES = [['New', 'Proposed'], ['Active', 'InProgress'], ['Resolved', 'Resolved'], ['Closed', 'Completed'], ['Removed', 'Removed']];

// [id, project, type, title, state, parent, sprint or [start, target]]
const ITEMS = [
  [1, 'p1', 'Epic', 'Identity and Access', 'Active', null, ['2026-12-07', '2027-02-26']],
  [2, 'p1', 'Feature', 'Single Sign-On', 'Active', 1, ['2026-12-07', '2027-01-15']],
  [3, 'p1', 'Feature', 'Role-based Access Control', 'New', 1, ['2027-01-04', '2027-02-12']],
  [4, 'p1', 'User Story', 'Token introspection endpoint', 'Closed', 2, 'Sprint 2'],
  [5, 'p1', 'User Story', 'Permission check API', 'New', 3, 'Sprint 4'],
  [6, 'p1', 'Task', 'Write load test', 'New', 5, 'Sprint 4'],
  [7, 'p1', 'User Story', 'Retired idea', 'Removed', 3, 'Sprint 4'],
  [10, 'p2', 'Epic', 'Customer Experience', 'Active', null, ['2026-12-07', '2027-02-26']],
  [11, 'p2', 'Feature', 'Login and Session UX', 'New', 10, ['2027-01-18', '2027-02-12']],
  [12, 'p2', 'Feature', 'Account Dashboard', 'New', 10, ['2027-02-01', '2027-02-26']],
  [13, 'p2', 'User Story', 'Role-aware navigation menu', 'New', 12, 'Sprint 3'],
  [14, 'p2', 'User Story', 'Update API client SDK', 'New', 12, null],
  [15, 'p2', 'Bug', 'Menu flickers on resize', 'Active', 12, 'Sprint 3'],
  [20, 'p3', 'Feature', 'Usage data export', 'Active', null, 'Sprint 3'],
];
// Teams and people. Project ids here are GUIDs, as in Azure DevOps.
const TEAMS = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'Platform Services Team', projectId: 'bbbbbbbb-0000-4000-8000-000000000001', projectName: 'Platform Services' },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'Customer App Team', projectId: 'bbbbbbbb-0000-4000-8000-000000000002', projectName: 'Customer App', description: 'Web and mobile.' },
];
const PEOPLE = [
  { id: 'cccccccc-0000-4000-8000-000000000001', displayName: 'Ana Souza', uniqueName: 'ana.souza@example.com', teams: [0, 1] },
  { id: 'cccccccc-0000-4000-8000-000000000002', displayName: 'Bruno Lima', uniqueName: 'bruno.lima@example.com', teams: [0] },
  { id: 'cccccccc-0000-4000-8000-000000000003', displayName: 'Carla Dias', uniqueName: 'carla.dias@example.com', teams: [1], svgPicture: true },
  { id: 'cccccccc-0000-4000-8000-000000000004', displayName: '[Platform Services]\\Readers', uniqueName: 'vstfs:///Classification/TeamProject/x\\Readers', teams: [0], isContainer: true },
];
// A 1x1 transparent PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

// [predecessor, successor]
const DEPENDENCIES = [[2, 11], [3, 12], [5, 13], [4, 13], [14, 13], [20, 12]];

const project = (id) => PROJECTS.find((p) => p.id === id);
const itemUrl = (id) => `http://fake/org/${ITEMS.find((i) => i[0] === id)[1]}/_apis/wit/workItems/${id}`; // projects never change

function rawItem([id, projectId, type, title, state, parent, when, rev = 1]) {
  const name = project(projectId).name;
  const fields = {
    'System.Id': id, 'System.TeamProject': name, 'System.WorkItemType': type, 'System.Title': title,
    'System.State': state, 'System.IterationPath': typeof when === 'string' ? `${name}\\${when}` : name,
  };
  if (Array.isArray(when)) {
    fields['Microsoft.VSTS.Scheduling.StartDate'] = `${when[0]}T00:00:00Z`;
    fields['Microsoft.VSTS.Scheduling.TargetDate'] = `${when[1]}T00:00:00Z`;
  }
  // Like Azure DevOps, each link is stored on both of its items.
  const relations = [
    ...(parent ? [{ rel: 'System.LinkTypes.Hierarchy-Reverse', url: itemUrl(parent) }] : []),
    ...DEPENDENCIES.filter(([p]) => p === id).map(([, s]) => ({ rel: 'System.LinkTypes.Dependency-Forward', url: itemUrl(s) })),
    ...DEPENDENCIES.filter(([, s]) => s === id).map(([p]) => ({ rel: 'System.LinkTypes.Dependency-Reverse', url: itemUrl(p) })),
  ];
  return { id, rev, fields, relations };
}

export function createFakeAdo() {
  // Each fake has its own copy, so date updates don't leak between tests.
  const items = ITEMS.map((item) => [...item]);
  const find = (id) => items.find((i) => i[0] === id);
  return createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const json = (body, headers = {}) => response.writeHead(200, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body));
    const parts = url.pathname.split('/').filter(Boolean); // [org, (projectId,) _apis, ...]
    const [org] = parts;
    const scoped = parts[1] !== '_apis' && project(parts[1]);
    const route = parts.slice(scoped ? 2 : 1).join('/');

    if (org === 'missing-org') return response.writeHead(404).end();
    if (org === 'no-scope') return response.writeHead(403).end();
    if (org === 'signin-page') return response.writeHead(203, { 'Content-Type': 'text/html' }).end('<html>Sign in</html>');
    if (request.headers.authorization !== `Basic ${btoa(`:${GOOD_PAT}`)}`) return response.writeHead(401).end();

    if (route === '_apis/projects') {
      // Two pages, to exercise continuation tokens.
      return url.searchParams.get('continuationToken') ? json({ value: PROJECTS.slice(2) }) : json({ value: PROJECTS.slice(0, 2) }, { 'x-ms-continuationtoken': '2' });
    }
    if (org === 'vssps' && parts.slice(2).join('/') === '_apis/identities') {
      const email = url.searchParams.get('filterValue')?.toLowerCase();
      return json({ value: PEOPLE.filter((p) => p.uniqueName === email).map(({ id }) => ({ id })) });
    }
    if (route === '_apis/teams') return json({ value: TEAMS.slice(Number(url.searchParams.get('$skip') ?? 0)) });
    const members = route.match(/^_apis\/projects\/([^/]+)\/teams\/([^/]+)\/members$/);
    if (members) {
      const index = TEAMS.findIndex((t) => t.projectId === members[1] && t.id === members[2]);
      if (index < 0) return response.writeHead(404).end();
      const list = PEOPLE.filter((p) => p.teams.includes(index)).map(({ id, displayName, uniqueName, isContainer }) => ({ identity: { id, displayName, uniqueName, ...(isContainer ? { isContainer } : {}) } }));
      return json({ value: list.slice(Number(url.searchParams.get('$skip') ?? 0)) });
    }
    if (route === '_api/_common/identityImage') {
      const person = PEOPLE.find((p) => p.id === url.searchParams.get('id'));
      if (!person) return response.writeHead(404).end();
      if (person.svgPicture) return response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      return response.writeHead(200, { 'Content-Type': 'image/png' }).end(PNG);
    }
    if (route === '_apis/connectionData') return json({ authenticatedUser: { providerDisplayName: 'Sample User' } });
    if (route === '_apis/wit/workitems') {
      const ids = url.searchParams.get('ids').split(',').map(Number);
      return json({ value: ids.map(find).map((i) => (i ? rawItem(i) : null)) });
    }
    const patch = route.match(/^_apis\/wit\/workitems\/(\d+)$/);
    if (patch && request.method === 'PATCH') {
      const item = find(Number(patch[1]));
      if (!item) return response.writeHead(404).end();
      if (request.headers['content-type'] !== 'application/json-patch+json') return response.writeHead(415).end();
      let text = '';
      for await (const chunk of request) text += chunk;
      const ops = JSON.parse(text);
      const rev = item[7] ?? 1;
      if (ops.find((o) => o.op === 'test' && o.path === '/rev')?.value !== rev) {
        return response.writeHead(412, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'TF26071: This work item has been changed by someone else since you opened it.' }));
      }
      const value = (field) => ops.find((o) => o.path === `/fields/Microsoft.VSTS.Scheduling.${field}`)?.value.slice(0, 10);
      item[6] = [value('StartDate'), value('TargetDate')];
      item[7] = rev + 1;
      return json(rawItem(item));
    }
    if (scoped && route === '_apis/wit/workitemtypecategories') {
      return json({ value: Object.entries(TYPES).map(([type, referenceName]) => ({ referenceName, workItemTypes: [{ name: type }] })) });
    }
    if (scoped && route === '_apis/wit/classificationnodes/Iterations') {
      const root = `\\${scoped.name}\\Iteration`;
      return json({ name: scoped.name, path: root, children: SPRINTS.map(([name, start, end]) => ({ name, path: `${root}\\${name}`, attributes: { startDate: `${start}T00:00:00Z`, finishDate: `${end}T00:00:00Z` } })) });
    }
    if (scoped && /^_apis\/wit\/workitemtypes\/[^/]+\/states$/.test(route)) {
      return json({ value: STATES.map(([name, category]) => ({ name, category })) });
    }
    if (scoped && route === '_apis/wit/wiql' && request.method === 'POST') {
      // Returns every item in the project; the app must ignore types it doesn't show.
      return json({ workItems: ITEMS.filter((i) => i[1] === scoped.id).map(([id]) => ({ id })) });
    }
    response.writeHead(404).end();
  });
}
