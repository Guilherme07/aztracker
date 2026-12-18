import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';
import { parseConfig } from '../server/config.js';
import { dependencyStatus } from '../server/delivery.js';
import { createFakeAdo, GOOD_PAT } from '../scripts/fake-ado.js';

const ado = createFakeAdo();
const app = createApp(async () => parseConfig({ ADO_ORG_URL: `http://127.0.0.1:${ado.address().port}/org`, ADO_PAT: GOOD_PAT }));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
before(() => Promise.all([listen(ado), listen(app)]));
after(() => { ado.close(); app.close(); });

const load = async (projects) => (await fetch(`http://127.0.0.1:${app.address().port}/api/delivery?projects=${projects}`)).json();

test('loads items of the chosen projects, with dates from the item or its sprint', async () => {
  const data = await load('p1,p2');
  assert.equal(data.status, 'ok');
  assert.deepEqual(data.projects.map((p) => p.name), ['Platform Services', 'Customer App']);
  const item = (id) => data.items.find((i) => i.id === id);
  assert.ok(!item(6), 'tasks are left out');
  assert.ok(!item(7), 'removed items are left out');
  assert.deepEqual([item(2).start, item(2).end, item(2).dateSource], ['2026-12-07', '2027-01-15', 'item']);
  assert.deepEqual([item(5).start, item(5).end, item(5).dateSource, item(5).sprint], ['2027-01-18', '2027-01-29', 'sprint', 'Sprint 4']);
  assert.deepEqual([item(14).start, item(14).dateSource], [null, null]);
  assert.equal(item(5).parentId, 3);
  assert.equal(item(4).stateCategory, 'Completed');
  assert.equal(item(15).level, 'bug');
  assert.ok(item(11).url.endsWith('/org/Customer%20App/_workitems/edit/11'));
});

test('lists each dependency once and classifies it', async () => {
  const data = await load('p1,p2');
  const status = Object.fromEntries(data.dependencies.map((d) => [`${d.predecessor}>${d.successor}`, d.status]));
  assert.deepEqual(status, { '2>11': 'ok', '3>12': 'atRisk', '5>13': 'late', '4>13': 'done', '14>13': 'unscheduled', '20>12': 'ok' });
});

test('includes items from other projects that a chosen project depends on', async () => {
  const data = await load('p2');
  const outside = data.items.filter((i) => i.external).map((i) => i.id).sort((a, b) => a - b);
  assert.deepEqual(outside, [2, 3, 4, 5, 20]);
  assert.equal(data.items.find((i) => i.id === 20).sprint, 'Sprint 3');
});

test('ignores unknown or malformed project ids', async () => {
  const data = await load('nope,<script>,p3');
  assert.deepEqual(data.projects.map((p) => p.id), ['p3']);
  assert.deepEqual((await load('')).items, []);
});

test('dependency rules', () => {
  const at = (start, end, stateCategory = 'Proposed') => ({ start, end, stateCategory });
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-10', 'Resolved'), at(null, null)), 'done');
  assert.equal(dependencyStatus(at(null, null), at('2027-01-01', '2027-01-10')), 'unscheduled');
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-10'), at(null, null)), 'unscheduled');
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-10'), at('2027-01-11', '2027-01-20')), 'ok');
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-11'), at('2027-01-11', '2027-01-20')), 'atRisk');
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-20'), at('2027-01-11', '2027-01-20')), 'atRisk');
  assert.equal(dependencyStatus(at('2027-01-01', '2027-01-21'), at('2027-01-11', '2027-01-20')), 'late');
});
