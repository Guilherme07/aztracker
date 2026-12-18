import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { parseConfig } from '../server/config.js';
import { createFakeAdo, GOOD_PAT } from '../scripts/fake-ado.js';

const ado = createFakeAdo();
const app = createApp(async () => parseConfig({ ADO_ORG_URL: `http://127.0.0.1:${ado.address().port}/org`, ADO_PAT: GOOD_PAT }));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
before(() => Promise.all([listen(ado), listen(app)]));
after(() => { ado.close(); app.close(); });

const base = () => `http://127.0.0.1:${app.address().port}`;
const submit = (changes, headers = {}) => fetch(`${base()}/api/changes`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: base(), ...headers },
  body: JSON.stringify({ changes }),
});
const item = async (id) => (await (await fetch(`${base()}/api/delivery?projects=p1,p2`)).json()).items.find((i) => i.id === id);

test('updates dates and reports each result', async () => {
  const before = await item(3);
  const result = await (await submit([{ id: 3, rev: before.rev, start: '2027-01-11', end: '2027-01-29' }])).json();
  assert.deepEqual(result.results, [{ id: 3, ok: true, rev: before.rev + 1 }]);
  const after = await item(3);
  assert.deepEqual([after.start, after.end, after.rev], ['2027-01-11', '2027-01-29', before.rev + 1]);
});

test('refuses a change to an item edited since it was loaded, but applies the others', async () => {
  const fresh = await item(11);
  const { results } = await (await submit([
    { id: 2, rev: 99, start: '2026-12-07', end: '2027-01-20' },
    { id: 11, rev: fresh.rev, start: '2027-01-25', end: '2027-02-12' },
  ])).json();
  assert.equal(results[0].ok, false);
  assert.equal(results[0].code, 'conflict');
  assert.equal(results[1].ok, true);
  assert.equal((await item(2)).end, '2027-01-15', 'the refused item keeps its dates');
});

test('rejects malformed changes before calling Azure DevOps', async () => {
  for (const changes of [[], [{ id: 2, rev: 1, start: '2027-02-30', end: '2027-03-01' }], [{ id: 2, rev: 1, start: '2027-02-10', end: '2027-02-01' }],
    [{ id: '2', rev: 1, start: '2027-01-01', end: '2027-01-02' }], [{ id: 2, rev: 1, start: '2027-01-01', end: '2027-01-02' }, { id: 2, rev: 1, start: '2027-01-01', end: '2027-01-02' }]]) {
    const result = await (await submit(changes)).json();
    assert.equal(result.code, 'bad_request', JSON.stringify(changes));
  }
});

test('accepts writes only from its own page, as JSON', async () => {
  const change = [{ id: 2, rev: 1, start: '2027-01-01', end: '2027-01-02' }];
  assert.equal((await submit(change, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await submit(change, { Origin: '' })).status, 403);
  assert.equal((await submit(change, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await fetch(`${base()}/api/changes`)).status, 404, "reads are not served here");
});
