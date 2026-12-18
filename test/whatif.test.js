import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyWhatIf } from '../public/whatif.js';
import { emptyStore, exportFile, importFile, sanitizeStore } from '../public/plans.js';

const item = (id, start, end, extra = {}) => ({ id, title: `Item ${id}`, start, end, dateSource: 'item', stateCategory: 'Proposed', ...extra });
const data = {
  projects: [],
  items: [
    item(1, '2027-01-04', '2027-01-15'),
    item(2, '2027-01-18', '2027-01-29'),
    item(3, '2027-02-01', '2027-02-12'),
    item(4, '2027-02-15', '2027-02-26'),
  ],
  dependencies: [
    { predecessor: 1, successor: 2, status: 'ok' },
    { predecessor: 2, successor: 3, status: 'ok' },
    { predecessor: 3, successor: 4, status: 'ok' },
  ],
};

test('without changes nothing moves', () => {
  const result = applyWhatIf(data, {});
  assert.deepEqual([result.changed, result.worse, result.downstream], [[], [], []]);
});

test('a slipping item shows the dependencies it breaks and everything downstream', () => {
  const result = applyWhatIf(data, { 1: { start: '2027-01-04', end: '2027-01-22', baseStart: '2027-01-04', baseEnd: '2027-01-15' } });
  assert.deepEqual(result.changed.map((i) => i.id), [1]);
  assert.deepEqual(result.changed[0].original.end, '2027-01-15');
  assert.deepEqual(result.worse.map((d) => [d.predecessor, d.before, d.status]), [[1, 'ok', 'atRisk']]);
  assert.deepEqual(result.downstream.map((i) => i.id), [2, 3, 4]);
  assert.deepEqual(result.stale, []);
});

test('pulling an item in can fix a dependency', () => {
  const late = { ...data, dependencies: [{ predecessor: 2, successor: 1, status: 'late' }] };
  const result = applyWhatIf(late, { 2: { start: '2026-12-21', end: '2027-01-01', baseStart: '2027-01-18', baseEnd: '2027-01-29' } });
  assert.deepEqual(result.better.map((d) => d.status), ['ok']);
});

test('flags changes made on top of dates that have since changed in Azure DevOps', () => {
  const result = applyWhatIf(data, { 3: { start: '2027-02-08', end: '2027-02-19', baseStart: '2027-01-25', baseEnd: '2027-02-05' } });
  assert.deepEqual(result.stale, [3]);
});

test('plan files round-trip and bad content is dropped', () => {
  const store = sanitizeStore({
    activePlanId: 'missing',
    plans: [
      { id: 'a', name: '  Q1 release ', projectIds: ['p1', 'p1', '<script>'], level: 'story', changes: { 5: { start: '2027-01-01', end: '2027-01-05', baseStart: '2026-12-01', baseEnd: 'x' }, bad: {}, 6: { start: '2027-02-30', end: '2027-03-01' } } },
      { id: 'a', name: 'Duplicate id' },
      { name: '' },
      'nonsense',
    ],
  });
  assert.equal(store.plans.length, 1);
  assert.equal(store.activePlanId, 'a');
  const [plan] = store.plans;
  assert.deepEqual([plan.name, plan.projectIds, plan.level], ['Q1 release', ['p1'], 'story']);
  assert.deepEqual(plan.changes, { 5: { start: '2027-01-01', end: '2027-01-05', baseStart: '2026-12-01', baseEnd: null } });

  const merged = importFile(emptyStore(), exportFile(store));
  assert.deepEqual([merged.added, merged.replaced], [1, 0]);
  const again = importFile(merged.store, exportFile(store));
  assert.deepEqual([again.added, again.replaced, again.store.plans.length], [0, 1, 1]);
  assert.throws(() => importFile(emptyStore(), '{"plans": []}'), /not an AzTracker plans file/);
  assert.throws(() => importFile(emptyStore(), 'not json'), /not valid JSON/);
});
