import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { request } from 'node:http';
import { createApp } from '../server/app.js';
import { parseConfig } from '../server/config.js';
import { createFakeAdo, GOOD_PAT } from '../scripts/fake-ado.js';

const ado = createFakeAdo();
let env = {};
const app = createApp(async () => parseConfig(env));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const org = (name) => `http://127.0.0.1:${ado.address().port}/${name}`;

before(() => Promise.all([listen(ado), listen(app)]));
after(() => { ado.close(); app.close(); });

async function check(values) {
  env = values;
  const response = await fetch(`http://127.0.0.1:${app.address().port}/api/connection`);
  const text = await response.text();
  if (values.ADO_PAT) assert.ok(!text.includes(values.ADO_PAT), 'the token must never reach the browser');
  return JSON.parse(text);
}

test('connects, reads every page of projects and sorts them', async () => {
  const result = await check({ ADO_ORG_URL: org('sample-org'), ADO_PAT: GOOD_PAT });
  assert.equal(result.status, 'connected');
  assert.equal(result.user, 'Sample User');
  assert.deepEqual(result.projects.map((p) => p.name), ['Customer App', 'Data Platform', 'Design System', 'Platform Services']);
  assert.ok(result.projects[0].url.endsWith('/sample-org/Customer%20App'));
});

for (const [name, values, code] of [
  ['nothing filled in', () => ({}), 'not_configured'],
  ['wrong token', () => ({ ADO_ORG_URL: org('sample-org'), ADO_PAT: 'wrong-token' }), 'unauthorized'],
  ['sign-in page instead of data', () => ({ ADO_ORG_URL: org('signin-page'), ADO_PAT: GOOD_PAT }), 'unauthorized'],
  ['missing scope', () => ({ ADO_ORG_URL: org('no-scope'), ADO_PAT: GOOD_PAT }), 'forbidden'],
  ['unknown organization', () => ({ ADO_ORG_URL: org('missing-org'), ADO_PAT: GOOD_PAT }), 'not_found'],
  ['unreachable server', () => ({ ADO_ORG_URL: 'http://127.0.0.1:1/x', ADO_PAT: GOOD_PAT }), 'network'],
  ['non-Microsoft host', () => ({ ADO_ORG_URL: 'https://dev.azure.com.evil.example/x', ADO_PAT: GOOD_PAT }), 'bad_config'],
  ['unencrypted URL', () => ({ ADO_ORG_URL: 'http://dev.azure.com/x', ADO_PAT: GOOD_PAT }), 'bad_config'],
  ['unknown sign-in method', () => ({ ADO_AUTH: 'magic' }), 'bad_config'],
]) {
  test(`explains: ${name}`, async () => {
    const result = await check(values());
    assert.equal(result.status, 'failed');
    assert.equal(result.code, code);
    assert.ok(result.message && result.hint);
  });
}

test('accepts both organization URL styles', () => {
  const read = (url) => { const { orgUrl, orgName } = parseConfig({ ADO_ORG_URL: url, ADO_PAT: 'x' }); return [orgUrl, orgName]; };
  assert.deepEqual(read('https://dev.azure.com/contoso/SomeProject/'), ['https://dev.azure.com/contoso', 'contoso']);
  assert.deepEqual(read('https://contoso.visualstudio.com/'), ['https://contoso.visualstudio.com', 'contoso']);
});

test('refuses foreign host names and does not serve .env', async () => {
  const status = (path, host) => new Promise((resolve) => {
    request({ port: app.address().port, host: '127.0.0.1', path, headers: { host } }, (r) => { r.resume(); resolve(r.statusCode); }).end();
  });
  assert.equal(await status('/api/connection', 'evil.example'), 403);
  assert.equal(await status('/.env', 'localhost'), 404);
  assert.equal(await status('/../.env', 'localhost'), 404);
});
