import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyStore, exportFile, importFile, sanitizeStore, score, starterModel } from '../public/pods-model.js';

const model = starterModel();
const pod = (practices = {}, members = []) => ({ id: 'p', name: 'Pod', members, practices });

test('starter model has core roles and practices in every area', () => {
  assert.deepEqual(model.roles.filter((r) => r.core).map((r) => r.short), ['PO', 'SM', 'TL']);
  for (const area of model.areas) assert.ok(model.practices.some((p) => p.area === area.id), area.name);
  assert.equal(model.practices.length, 20);
});

test('XP, levels and progress to the next level', () => {
  const empty = score(pod(), model);
  assert.deepEqual([empty.xp, empty.max, empty.level.number, empty.next.number, empty.toNext], [0, 200, 1, 2, 20]);
  const some = score(pod({ dor: 2, dod: 2, retro: 1, wip: 1 }), model);
  assert.deepEqual([some.xp, some.level.name, some.toNext], [30, 'Forming', 20]);
  const all = score(pod(Object.fromEntries(model.practices.map((p) => [p.id, 2]))), model);
  assert.deepEqual([all.xp, all.level.name, all.next, all.toNext], [200, 'Agile master', null, 0]);
  assert.deepEqual(all.badges.filter((b) => !b.earned).map((b) => b.id), ['full-squad'], 'every badge but the one that needs members');
});

test('badges for first steps, core roles and complete areas', () => {
  const quality = Object.fromEntries(model.practices.filter((p) => p.area === 'quality').map((p) => [p.id, 2]));
  const members = [{ roles: ['po'] }, { roles: ['sm', 'dev'] }];
  const badges = Object.fromEntries(score(pod(quality, members), model).badges.map((b) => [b.id, [b.earned, b.progress, b.goal]]));
  assert.deepEqual(badges['first-steps'], [true, 1, 1]);
  assert.deepEqual(badges['full-squad'], [false, 2, 3]);
  assert.deepEqual(badges['area-quality'], [true, 40, 40]);
  assert.deepEqual(badges['area-flow'], [false, 0, 40]);
});

test('stored data is cleaned: unknown roles and practices, bad emails and ids are dropped', () => {
  const store = sanitizeStore({
    model,
    pods: [
      { id: 'a', name: ' Phoenix ', color: 99, practices: { dor: 2, unknown: 2, dod: 7 }, source: { projectId: 'nope', teamId: 'x' },
        members: [{ name: 'Ana', email: 'ana@example.com', roles: ['po', 'ghost'], identityId: 'bad' }, { name: '' }, { name: 'Bo', email: '<script>@x.y' }] },
      { id: 'a', name: 'Duplicate' },
      { name: '' },
    ],
  });
  assert.equal(store.pods.length, 1);
  const [p] = store.pods;
  assert.deepEqual([p.name, p.color, p.practices, p.source], ['Phoenix', 0, { dor: 2 }, null]);
  assert.deepEqual(p.members.map((m) => [m.name, m.email, m.roles, m.identityId]), [['Ana', 'ana@example.com', ['po'], null], ['Bo', null, [], null]]);
});

test('pods files round-trip and merge by id, model included', () => {
  const store = { ...emptyStore(), pods: [{ id: 'a', name: 'Phoenix', color: 1, mission: '', source: null, members: [], practices: { dor: 2 }, updatedAt: 'x' }] };
  const file = JSON.parse(exportFile(store));
  file.model.practices.push({ id: 'pairing', area: 'quality', name: 'Pair programming', description: '' });
  file.pods[0].practices.pairing = 1;
  file.pods.push({ id: 'b', name: 'Atlas', members: [], practices: {} });
  const result = importFile(store, JSON.stringify(file));
  assert.deepEqual([result.added, result.replaced], [1, 1]);
  assert.ok(result.store.model.practices.some((p) => p.id === 'pairing'));
  assert.deepEqual(result.store.pods.find((p) => p.id === 'a').practices, { dor: 2, pairing: 1 });
  assert.throws(() => importFile(store, JSON.stringify({ app: 'AzTracker', kind: 'plans', plans: [] })), /not an AzTracker pods file/);
});
