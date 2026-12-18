import { h } from './dom.js';
import { STATUS, dependencyTable, headline, timeline } from './delivery.js';

const main = document.querySelector('#main');
const crumb = document.querySelector('#crumb');
const statusLabel = document.querySelector('#status');
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
const AUTH_LABELS = { pat: 'Personal access token', 'azure-cli': 'Microsoft Entra, through Azure CLI' };
const SAVED = 'aztracker.delivery';

const state = {
  connection: null, // the last /api/connection result; null until the first one
  checkedAt: null,
  checking: false,
  filter: '',
  delivery: { key: null, data: null, loading: false, controller: null },
  ...loadSaved(),
};

function loadSaved() {
  const defaults = { selected: null, level: 'feature', status: 'all' }; // selected null means every project
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SAVED)) };
  } catch {
    return defaults;
  }
}

function save() {
  const { selected, level, status } = state;
  localStorage.setItem(SAVED, JSON.stringify({ selected, level, status }));
}

async function check() {
  if (state.checking) return;
  state.checking = true;
  render();
  try {
    const response = await fetch('/api/connection');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.connection = await response.json();
  } catch {
    state.connection = offline();
  }
  state.checkedAt = new Date();
  state.checking = false;
  state.delivery.key = null; // reload delivery data after a new check
  render();
}

const offline = () => ({ status: 'failed', code: 'app_offline', message: 'AzTracker is not responding.', hint: 'Check that it is still running in the terminal, then try again.' });

function selectedProjects() {
  const all = state.connection.projects;
  if (!state.selected) return all;
  return all.filter((p) => state.selected.includes(p.id));
}

async function loadDelivery() {
  const ids = selectedProjects().map((p) => p.id);
  const key = ids.join(',');
  const current = state.delivery;
  if (current.key === key) return;
  current.controller?.abort();
  const controller = new AbortController();
  Object.assign(current, { key, data: null, loading: true, controller });
  if (!ids.length) return Object.assign(current, { loading: false });
  render();
  try {
    const response = await fetch(`/api/delivery?projects=${encodeURIComponent(key)}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    current.data = await response.json();
  } catch (error) {
    if (error.name === 'AbortError') return;
    current.data = offline();
  }
  current.loading = false;
  render();
}

function head(title, ...actions) {
  return h('div', { className: 'head' }, h('h1', {}, title), actions.length ? h('div', { className: 'actions' }, actions) : null);
}

function checkButton() {
  return h('button', { id: 'check', type: 'button', disabled: state.checking, onclick: check }, state.checking ? 'Checking…' : 'Check connection');
}

function failure(result) {
  const setup = result.code === 'not_configured';
  return [
    h('section', { className: `panel notice ${setup ? '' : 'bad'}` }, h('h2', {}, result.message), h('p', {}, result.hint)),
    setup ? setupSteps() : null,
  ];
}

function setupSteps() {
  const code = (text) => h('code', {}, text);
  return h('section', { className: 'panel notice' },
    h('h2', {}, 'Connect with a personal access token'),
    h('ol', { className: 'steps' },
      h('li', {}, 'In Azure DevOps, open User settings, then Personal access tokens, and choose New Token.'),
      h('li', {}, 'Select your organization and a short expiry. Under custom scopes, choose Project and Team: Read and Work Items: Read.'),
      h('li', {}, 'Open ', code('.env'), ' in the AzTracker folder. Put your organization URL after ', code('ADO_ORG_URL='), ' and the token after ', code('ADO_PAT='), '.'),
      h('li', {}, 'Save the file and check the connection. No restart is needed.')));
}

/** A row of toggle buttons. */
function choices(label, options, isOn, onPick, id) {
  return h('div', { className: 'choices', role: 'group', ariaLabel: label },
    options.map(([value, text]) => h('button', {
      type: 'button', id: `${id}-${value}`, className: 'chip', ariaPressed: String(isOn(value)), onclick: () => onPick(value),
    }, text)));
}

function deliveryView() {
  if (!state.connection) return [head('Delivery'), h('p', {}, 'Checking the connection…')];
  if (state.connection.status === 'failed') return [head('Delivery', checkButton()), ...failure(state.connection)];
  loadDelivery();

  const all = state.connection.projects;
  const picked = new Set(selectedProjects().map((p) => p.id));
  const toggleProject = (id) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    state.selected = next.size === all.length ? null : all.filter((p) => next.has(p.id)).map((p) => p.id);
    save();
    render();
  };
  const level = choices('Show', [['feature', 'Features'], ['story', 'Stories']], (v) => v === state.level, (v) => { state.level = v; save(); render(); }, 'level');
  const projects = h('div', { className: 'filters' }, h('span', { className: 'filter-label' }, 'Projects'),
    choices('Projects', all.map((p) => [p.id, p.name]), (id) => picked.has(id), toggleProject, 'project'));

  const { data, loading } = state.delivery;
  const top = [head('Delivery', level), projects];
  if (!picked.size) return [...top, h('section', { className: 'panel notice' }, h('h2', {}, 'No projects chosen'), h('p', {}, 'Choose at least one project above.'))];
  if (loading || !data) return [...top, h('p', { className: 'loading' }, 'Loading work items…')];
  if (data.status === 'failed') return [...top, ...failure(data)];

  const counts = { all: data.dependencies.length };
  for (const d of data.dependencies) counts[d.status] = (counts[d.status] ?? 0) + 1;
  const statuses = [['all', 'All'], ...Object.entries(STATUS).filter(([key]) => counts[key]).map(([key, s]) => [key, s.label])];
  if (!counts[state.status] && state.status !== 'all') state.status = 'all';
  const statusChips = choices('Filter dependencies', statuses.map(([key, text]) => [key, `${text} ${counts[key] ?? 0}`]),
    (key) => key === state.status, (key) => { state.status = key; save(); render(); }, 'status');
  statusChips.classList.add('status-chips');

  return [
    ...top,
    h('p', { className: 'finding' }, headline(data)),
    timeline(data, state.level),
    h('div', { className: 'head sub' }, h('h2', {}, 'Dependencies'), data.dependencies.length ? statusChips : null),
    data.dependencies.length ? h('section', { className: 'panel' }, dependencyTable(data, state.status)) : h('p', {}, 'Link work items with Predecessor or Successor links in Azure DevOps to see them here.'),
  ];
}

function connectionView() {
  const { connection } = state;
  if (!connection) return [head('Connection', checkButton()), h('p', {}, 'Checking the connection…')];
  if (connection.status === 'failed') return [head('Connection', checkButton()), ...failure(connection)];
  const row = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
  return [
    head('Connection', checkButton()),
    h('dl', { className: 'panel' },
      row('Organization', h('a', { href: connection.url, target: '_blank', rel: 'noreferrer' }, connection.organization)),
      row('Signed in as', connection.user ?? 'Not available with this token'),
      row('Sign-in method', AUTH_LABELS[connection.auth]),
      row('Projects found', String(connection.projects.length)),
      row('Response time', `${connection.elapsedMs} ms`),
      row('Last checked', timeFormat.format(state.checkedAt))),
  ];
}

function projectsView() {
  const { connection } = state;
  if (!connection) return [head('Projects'), h('p', {}, 'Loading projects…')];
  if (connection.status === 'failed') return [head('Projects', checkButton()), ...failure(connection)];
  const search = h('input', { id: 'filter', type: 'search', placeholder: 'Filter projects', value: state.filter, ariaLabel: 'Filter projects' });
  const body = h('tbody');
  const empty = h('p', { className: 'empty' });
  const fill = () => {
    const term = state.filter.trim().toLowerCase();
    const found = connection.projects.filter((p) => `${p.name} ${p.description}`.toLowerCase().includes(term));
    body.replaceChildren(...found.map(projectRow));
    empty.hidden = found.length > 0;
    empty.textContent = term ? 'No projects match this filter.' : 'This organization has no projects you can see.';
  };
  search.oninput = () => { state.filter = search.value; fill(); };
  fill();
  return [
    head('Projects', search),
    h('section', { className: 'panel' },
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Name'), h('th', { className: 'narrow' }, 'Visibility'), h('th', { className: 'narrow' }, 'Last updated'))),
        body),
      empty),
  ];
}

function projectRow(project) {
  const visibility = project.visibility === 'public' ? 'Public' : 'Private';
  const updated = project.lastUpdateTime ? dateFormat.format(new Date(project.lastUpdateTime)) : '';
  return h('tr', {},
    h('td', {}, h('a', { href: project.url, target: '_blank', rel: 'noreferrer' }, project.name), project.description ? h('p', {}, project.description) : null),
    h('td', { className: 'narrow' }, visibility),
    h('td', { className: 'narrow' }, updated));
}

const VIEWS = { '#delivery': deliveryView, '#projects': projectsView, '#connection': connectionView };

function render() {
  const route = Object.hasOwn(VIEWS, location.hash) ? location.hash : '#delivery';
  const focused = document.activeElement?.id;
  const scroll = main.scrollTop;
  main.replaceChildren(...VIEWS[route]().flat().filter(Boolean));
  main.scrollTop = scroll;
  if (focused) document.getElementById(focused)?.focus();

  for (const link of document.querySelectorAll('.sidebar a')) {
    if (link.hash === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  const { connection, checking } = state;
  const connected = connection?.status === 'connected';
  crumb.textContent = connected ? connection.organization : '';
  statusLabel.className = `status ${checking || !connection ? '' : connected ? 'good' : 'bad'}`;
  statusLabel.textContent = checking || !connection ? 'Checking' : connected ? 'Connected' : 'Not connected';
}

addEventListener('hashchange', () => { main.scrollTop = 0; render(); });
check();
