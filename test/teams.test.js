import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { parseConfig } from '../server/config.js';
import { identityBase } from '../server/teams.js';
import { createFakeAdo, GOOD_PAT } from '../scripts/fake-ado.js';

const ado = createFakeAdo();
const app = createApp(async () => parseConfig({ ADO_ORG_URL: `http://127.0.0.1:${ado.address().port}/org`, ADO_PAT: GOOD_PAT }));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
before(() => Promise.all([listen(ado), listen(app)]));
after(() => { ado.close(); app.close(); });
const get = (path) => fetch(`http://127.0.0.1:${app.address().port}${path}`);

test('lists teams across projects', async () => {
  const { teams } = await (await get('/api/teams')).json();
  assert.deepEqual(teams.map((t) => `${t.projectName}/${t.name}`), ['Customer App/Customer App Team', 'Platform Services/Platform Services Team']);
});

test('lists people in a team, leaving out groups', async () => {
  const { teams } = await (await get('/api/teams')).json();
  const platform = teams.find((t) => t.projectName === 'Platform Services');
  const { members } = await (await get(`/api/team-members?project=${platform.projectId}&team=${platform.id}`)).json();
  assert.deepEqual(members.map((m) => [m.name, m.email]), [['Ana Souza', 'ana.souza@example.com'], ['Bruno Lima', 'bruno.lima@example.com']]);
  assert.equal((await (await get('/api/team-members?project=x&team=y')).json()).code, 'bad_request');
});

test('serves avatars by identity or email, only as raster images', async () => {
  const byId = await get('/api/avatar?id=cccccccc-0000-4000-8000-000000000001');
  assert.equal(byId.status, 200);
  assert.equal(byId.headers.get('content-type'), 'image/png');
  assert.equal((await get('/api/avatar?email=Bruno.Lima@example.com')).status, 200);
  assert.equal((await get('/api/avatar?email=nobody@example.com')).status, 404);
  assert.equal((await get('/api/avatar?email=carla.dias@example.com')).status, 404, 'SVG pictures are refused');
  assert.equal((await get('/api/avatar?email=not-an-email')).status, 404);
  assert.equal((await get('/api/avatar?id=../../etc')).status, 404);
});

test('finds the identity host for each kind of organization URL', () => {
  assert.equal(identityBase({ orgUrl: 'https://dev.azure.com/contoso', orgName: 'contoso' }), 'https://vssps.dev.azure.com/contoso');
  assert.equal(identityBase({ orgUrl: 'https://contoso.visualstudio.com', orgName: 'contoso' }), 'https://contoso.vssps.visualstudio.com');
});
