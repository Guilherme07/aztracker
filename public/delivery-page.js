// The Delivery page: plans, the what-if timeline, and submitting changes.
import { formatDate, fromDay, h, openDialog, today } from './dom.js';
import { STATUS, canEdit, dependencyTable, headline, plural, timeline, when } from './delivery.js';
import { exportFile, importFile, loadStore, newId, saveStore } from './plans.js';
import { isDate } from './rules.js';
import { applyWhatIf } from './whatif.js';

let store = loadStore();
const cache = new Map(); // project ids -> { data, loading }
let statusFilter = 'all';
let message = null; // { text, until }: a confirmation shown under the plan bar for a while
const notify = (text) => { message = { text, until: Date.now() + 12_000 }; };
let ui; // helpers from app.js: render, head, failure, checkButton

export function resetDelivery() {
  cache.clear();
}

const activePlan = () => store.plans.find((p) => p.id === store.activePlanId) ?? null;

function commit(changes = {}) {
  store = { ...store, ...changes };
  saveStore(store);
  ui.render();
}

function updatePlan(plan, changes) {
  const next = { ...plan, ...changes, updatedAt: new Date().toISOString() };
  commit({ plans: store.plans.map((p) => (p.id === plan.id ? next : p)) });
}

function load(key) {
  const entry = { data: null, loading: true };
  cache.set(key, entry);
  fetch(`/api/delivery?projects=${encodeURIComponent(key)}`)
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
    .then((data) => { entry.data = data; })
    .catch(() => { entry.data = { status: 'failed', code: 'app_offline', message: 'AzTracker is not responding.', hint: 'Check that it is still running in the terminal, then try again.' }; })
    .finally(() => {
      entry.loading = false;
      if (cache.get(key) === entry) ui.render();
    });
  return entry;
}

export function deliveryView(helpers) {
  ui = helpers;
  const { connection, head, failure, checkButton } = helpers;
  if (!connection) return [head('Delivery'), h('p', {}, 'Checking the connection…')];
  if (connection.status === 'failed') return [head('Delivery', checkButton()), ...failure(connection)];

  const plan = activePlan();
  const top = [head('Delivery', plan ? levelChoice(plan) : null), planBar(plan, connection.projects), message && Date.now() < message.until ? h('p', { className: 'message', role: 'status' }, message.text) : null];
  if (!plan) return [...top, welcome(connection.projects)];

  const projects = connection.projects.filter((p) => plan.projectIds.includes(p.id));
  if (!projects.length) {
    return [...top, h('section', { className: 'panel notice' }, h('h2', {}, 'This plan has no projects you can see'),
      h('p', {}, 'They may have been renamed or deleted, or you may no longer have access. Edit the plan to choose projects.'))];
  }
  const key = projects.map((p) => p.id).join(',');
  const entry = cache.get(key) ?? load(key);
  if (entry.loading) return [...top, h('p', { className: 'loading' }, `Loading work items from ${plural(projects.length, 'project')}…`)];
  if (entry.data.status === 'failed') return [...top, ...failure(entry.data)];

  const view = applyWhatIf(entry.data, plan.changes);
  const base = new Map(entry.data.items.map((i) => [i.id, i]));
  const actions = {
    edit: (item) => editDialog(plan, base.get(item.id), item),
    move: (item, start, end) => setChange(plan, base.get(item.id), start, end),
    refresh: () => ui.render(),
  };
  const missing = Object.keys(plan.changes).filter((id) => !base.has(Number(id)));

  return [
    ...top,
    h('p', { className: 'finding' }, headline(view)),
    view.changed.length || missing.length ? whatIfPanel(plan, view, base, missing) : h('p', { className: 'hint' }, 'Drag a feature or epic to try new dates. Nothing changes in Azure DevOps until you submit.'),
    timeline(view, plan.level, actions),
    dependenciesSection(view),
  ];
}

function levelChoice(plan) {
  return h('div', { className: 'choices', role: 'group', ariaLabel: 'Show' }, [['feature', 'Features'], ['story', 'Stories']].map(([value, text]) =>
    h('button', { type: 'button', id: `level-${value}`, className: 'chip', ariaPressed: String(plan.level === value), onclick: () => updatePlan(plan, { level: value }) }, text)));
}

function planBar(plan, projects) {
  const select = h('select', { id: 'plan', ariaLabel: 'Plan', disabled: !store.plans.length },
    store.plans.length ? null : h('option', {}, 'No plans yet'),
    [...store.plans].sort((a, b) => a.name.localeCompare(b.name)).map((p) => h('option', { value: p.id, selected: p.id === store.activePlanId }, p.name)));
  select.onchange = () => commit({ activePlanId: select.value });

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, id: 'import-file' });
  fileInput.onchange = async () => {
    const [file] = fileInput.files;
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('This file is too large to be a plans file.');
      const result = importFile(store, await file.text());
      notify(`Imported ${plural(result.added + result.replaced, 'plan')}${result.replaced ? `; ${result.replaced} replaced an existing plan with the same id` : ''}.`);
      commit(result.store);
    } catch (error) {
      notify(error.message);
      ui.render();
    }
  };
  const menu = h('details', { className: 'menu' },
    h('summary', { className: 'secondary' }, 'More'),
    h('div', { className: 'menu-items' },
      h('button', { type: 'button', id: 'export', disabled: !store.plans.length, onclick: (e) => { e.target.closest('details').open = false; download(); } }, 'Export plans'),
      h('button', { type: 'button', id: 'import', onclick: (e) => { e.target.closest('details').open = false; fileInput.click(); } }, 'Import plans')));

  return h('div', { className: 'planbar' },
    h('label', { htmlFor: 'plan', className: 'filter-label' }, 'Plan'), select,
    plan ? h('button', { type: 'button', className: 'secondary', id: 'edit-plan', onclick: () => planDialog(plan, projects) }, 'Edit') : null,
    plan ? h('button', { type: 'button', className: 'secondary', id: 'refresh', title: 'Load the latest from Azure DevOps', onclick: () => { cache.clear(); ui.render(); } }, 'Refresh') : null,
    h('button', { type: 'button', className: 'secondary', id: 'new-plan', onclick: () => planDialog(null, projects) }, 'New plan'),
    menu, fileInput);
}

function welcome(projects) {
  return h('section', { className: 'panel notice welcome' },
    h('h2', {}, 'Create a plan to start'),
    h('p', {}, 'A plan is a set of projects you deliver together. Work items load once you pick a plan. Plans and your what-if changes are kept in this browser; export them to keep a copy or move them to another computer.'),
    h('div', { className: 'actions' },
      h('button', { type: 'button', id: 'first-plan', onclick: () => planDialog(null, projects) }, 'New plan'),
      h('button', { type: 'button', className: 'secondary', onclick: () => document.getElementById('import-file').click() }, 'Import plans')));
}

function download() {
  const blob = new Blob([exportFile(store)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: `aztracker-plans-${fromDay(today())}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  notify(`Exported ${plural(store.plans.length, 'plan')}.`);
  ui.render();
}

function planDialog(plan, projects) {
  openDialog('plan-dialog', (close) => {
    const name = h('input', { id: 'plan-name', required: true, maxLength: 80, value: plan?.name ?? '', autocomplete: 'off' });
    const boxes = projects.map((p) => h('input', { type: 'checkbox', value: p.id, id: `plan-project-${p.id}`, checked: plan ? plan.projectIds.includes(p.id) : false }));
    const error = h('p', { className: 'error', role: 'alert' });
    const remove = plan ? h('button', { type: 'button', className: 'danger', id: 'delete-plan' }, 'Delete plan') : null;
    if (remove) {
      remove.onclick = () => {
        if (remove.dataset.confirm) {
          const plans = store.plans.filter((p) => p.id !== plan.id);
          notify(`Deleted the plan "${plan.name}".`);
          close();
          return commit({ plans, activePlanId: plans[0]?.id ?? null });
        }
        remove.dataset.confirm = 'yes';
        const pending = Object.keys(plan.changes).length;
        remove.textContent = pending ? `Delete, with ${plural(pending, 'unsubmitted change')}?` : 'Click again to delete';
      };
    }
    const form = h('form', { method: 'dialog' },
      h('h2', {}, plan ? 'Edit plan' : 'New plan'),
      h('label', { htmlFor: 'plan-name' }, 'Name'), name,
      h('fieldset', {}, h('legend', {}, 'Projects'),
        projects.length ? projects.map((p, i) => h('label', { className: 'check', htmlFor: boxes[i].id }, boxes[i], p.name)) : h('p', {}, 'No projects found.')),
      error,
      h('div', { className: 'dialog-actions' }, remove, h('span', { className: 'spacer' }),
        h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel'),
        h('button', { type: 'submit', id: 'save-plan' }, plan ? 'Save' : 'Create plan')));
    form.onsubmit = (e) => {
      e.preventDefault();
      const projectIds = boxes.filter((b) => b.checked).map((b) => b.value);
      if (!name.value.trim()) return (error.textContent = 'Give the plan a name.');
      if (!projectIds.length) return (error.textContent = 'Choose at least one project.');
      close();
      if (plan) return updatePlan(plan, { name: name.value.trim(), projectIds });
      const created = { id: newId(), name: name.value.trim(), projectIds, level: 'feature', changes: {}, updatedAt: new Date().toISOString() };
      commit({ plans: [...store.plans, created], activePlanId: created.id });
    };
    return [form];
  });
}

/** Records a hypothetical change, or drops it when the dates match Azure DevOps again. */
function setChange(plan, base, start, end) {
  const changes = { ...plan.changes };
  if (start === base.start && end === base.end && base.dateSource === 'item') delete changes[base.id];
  else changes[base.id] = { start, end, baseStart: base.start, baseEnd: base.end };
  updatePlan(plan, { changes });
}

function editDialog(plan, base, item) {
  openDialog('edit-dialog', (close) => {
    const start = h('input', { type: 'date', id: 'edit-start', value: item.start ?? '', required: true });
    const end = h('input', { type: 'date', id: 'edit-end', value: item.end ?? '', required: true });
    const error = h('p', { className: 'error', role: 'alert' });
    const current = base.dateSource === 'item' ? when(base) : base.start ? `No dates of its own; follows ${when(base)}` : 'No dates';
    const form = h('form', { method: 'dialog' },
      h('h2', {}, item.title),
      h('p', {}, `${item.project} · ${item.type} · ${item.state}`),
      h('div', { className: 'dates' },
        h('div', {}, h('label', { htmlFor: 'edit-start' }, 'Start'), start),
        h('div', {}, h('label', { htmlFor: 'edit-end' }, 'Target'), end)),
      h('p', { className: 'muted' }, `In Azure DevOps: ${current}`),
      error,
      h('div', { className: 'dialog-actions' },
        h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, 'Open in Azure DevOps'),
        h('span', { className: 'spacer' }),
        item.changed ? h('button', { type: 'button', className: 'secondary', id: 'reset-item', onclick: () => {
          const changes = { ...plan.changes };
          delete changes[item.id];
          close();
          updatePlan(plan, { changes });
        } }, 'Undo change') : null,
        h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel'),
        h('button', { type: 'submit', id: 'apply-dates' }, 'Try these dates')));
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!isDate(start.value) || !isDate(end.value)) return (error.textContent = 'Enter both dates.');
      if (start.value > end.value) return (error.textContent = 'The target date must be on or after the start date.');
      close();
      setChange(plan, base, start.value, end.value);
    };
    return [form];
  });
}

function whatIfPanel(plan, view, base, missing) {
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const title = (id) => byId.get(id).title;
  const parts = [];
  if (view.worse.length) parts.push(`${plural(view.worse.length, 'dependency', 'dependencies')} ${view.worse.length === 1 ? 'gets' : 'get'} worse`);
  if (view.better.length) parts.push(`${plural(view.better.length, 'dependency', 'dependencies')} ${view.better.length === 1 ? 'improves' : 'improve'}`);
  if (view.downstream.length) parts.push(`${plural(view.downstream.length, 'item')} downstream ${view.downstream.length === 1 ? 'waits' : 'wait'} on what you moved`);
  const summary = parts.length ? `${parts.join(', ')}.` : 'No dependency changes status.';
  const discard = () => updatePlan(plan, { changes: {} });

  return h('section', { className: 'panel whatif' },
    h('div', { className: 'whatif-head' },
      h('div', {},
        h('h2', {}, `What-if: ${plural(view.changed.length, 'change')}, not yet in Azure DevOps`),
        h('p', {}, summary)),
      h('div', { className: 'actions' },
        h('button', { type: 'button', className: 'secondary', id: 'discard', onclick: discard }, 'Discard all'),
        h('button', { type: 'button', id: 'submit-changes', disabled: !view.changed.length, onclick: () => submitDialog(plan, view, base) }, 'Submit changes'))),
    view.worse.length ? h('ul', { className: 'impact' }, view.worse.map((d) => h('li', {},
      h('span', { className: `pill d-${d.status}` }, STATUS[d.status].label), ' ', title(d.predecessor), ' → ', title(d.successor)))) : null,
    view.downstream.length ? h('p', { className: 'muted' }, `Waiting downstream: ${view.downstream.map((i) => i.title).join(', ')}.`) : null,
    view.stale.length ? h('p', { className: 'warning' }, `${plural(view.stale.length, 'item')} changed in Azure DevOps after you started this what-if: ${view.stale.map(title).join(', ')}. Check the new dates before submitting.`) : null,
    missing.length ? h('p', { className: 'warning' }, `${plural(missing.length, 'change')} ${missing.length === 1 ? 'is' : 'are'} for items no longer in this plan's projects, and won't be submitted.`) : null);
}

function submitDialog(plan, view, base) {
  openDialog('submit-dialog', (close, dialog) => {
    const rows = view.changed.map((item) => {
      const was = base.get(item.id);
      const td = (label, ...content) => { const c = h('td', {}, ...content); c.dataset.l = label; return c; };
      const change = (from, to) => (from === to ? formatDate(to) : h('span', {}, h('s', {}, formatDate(from)), ' → ', h('strong', {}, formatDate(to))));
      return h('tr', {},
        td('Item', h('strong', {}, item.title), h('p', {}, `${item.project} · ${item.type}${view.stale.includes(item.id) ? ' · changed in Azure DevOps since your what-if' : ''}`)),
        td('Start', change(was.dateSource === 'item' ? was.start : null, item.start)),
        td('Target', change(was.dateSource === 'item' ? was.end : null, item.end)));
    });
    const status = h('p', { className: 'muted', role: 'status' });
    const confirm = h('button', { type: 'button', id: 'confirm-submit' }, `Update ${plural(view.changed.length, 'work item')}`);
    const cancel = h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel');
    dialog.addEventListener('cancel', (e) => { if (confirm.disabled) e.preventDefault(); });

    confirm.onclick = async () => {
      confirm.disabled = cancel.disabled = true;
      confirm.textContent = 'Updating…';
      let result;
      try {
        const response = await fetch('/api/changes', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ changes: view.changed.map((i) => ({ id: i.id, rev: i.rev, start: i.start, end: i.end })) }),
        });
        result = response.ok ? await response.json() : { status: 'failed', message: `AzTracker refused the request (HTTP ${response.status}).`, hint: 'Reload the page and try again.' };
      } catch {
        result = { status: 'failed', message: 'AzTracker is not responding.', hint: 'Check that it is still running, then try again.' };
      }
      if (result.status === 'failed') {
        status.textContent = `${result.message} ${result.hint ?? ''}`;
        confirm.disabled = cancel.disabled = false;
        confirm.textContent = 'Try again';
        return;
      }
      // Submitted items leave the what-if; refused ones stay, so nothing is lost.
      const fresh = activePlan() ?? plan;
      const changes = { ...fresh.changes };
      const failed = result.results.filter((r) => !r.ok);
      for (const r of result.results) if (r.ok) delete changes[r.id];
      close();
      cache.clear();
      notify(failed.length
        ? `Updated ${plural(result.results.length - failed.length, 'work item')}. ${plural(failed.length, 'change')} ${failed.length === 1 ? 'was' : 'were'} refused: ${failed.map((r) => `${base.get(r.id)?.title ?? r.id} (${r.message})`).join('; ')}`
        : `Updated ${plural(result.results.length, 'work item')} in Azure DevOps.`);
      updatePlan(fresh, { changes });
    };

    return [
      h('h2', {}, 'Submit changes to Azure DevOps'),
      h('p', {}, `This sets the start and target dates of ${plural(view.changed.length, 'work item')}. Nothing else changes. An item edited in Azure DevOps after you loaded it is skipped, so no one's work is overwritten.`),
      h('div', { className: 'scroll' }, h('table', { className: 'stack' }, h('thead', {}, h('tr', {}, h('th', {}, 'Item'), h('th', {}, 'Start'), h('th', {}, 'Target'))), h('tbody', {}, rows))),
      view.worse.length ? h('p', { className: 'warning' }, `With these dates, ${plural(view.worse.length, 'dependency', 'dependencies')} ${view.worse.length === 1 ? 'gets' : 'get'} worse.`) : null,
      status,
      h('div', { className: 'dialog-actions' }, h('span', { className: 'spacer' }), cancel, confirm),
    ];
  });
}

function dependenciesSection(view) {
  if (!view.dependencies.length) {
    return h('p', { className: 'hint' }, 'Link work items with Predecessor or Successor links in Azure DevOps to see dependencies here.');
  }
  const counts = { all: view.dependencies.length };
  for (const d of view.dependencies) counts[d.status] = (counts[d.status] ?? 0) + 1;
  if (statusFilter !== 'all' && !counts[statusFilter]) statusFilter = 'all';
  const options = [['all', 'All'], ...Object.entries(STATUS).filter(([key]) => counts[key]).map(([key, s]) => [key, s.label])];
  const chips = h('div', { className: 'choices', role: 'group', ariaLabel: 'Filter dependencies' }, options.map(([key, text]) =>
    h('button', { type: 'button', id: `status-${key}`, className: 'chip', ariaPressed: String(key === statusFilter), onclick: () => { statusFilter = key; ui.render(); } }, `${text} ${counts[key]}`)));
  return [
    h('div', { className: 'head sub' }, h('h2', {}, 'Dependencies'), chips),
    h('section', { className: 'panel' }, dependencyTable(view, statusFilter)),
  ];
}
