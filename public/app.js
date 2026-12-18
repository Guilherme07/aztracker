import { h } from './dom.js';
import { deliveryView, resetDelivery } from './delivery-page.js';
import { podsView } from './pods-page.js';

const main = document.querySelector('#main');
const crumb = document.querySelector('#crumb');
const statusLabel = document.querySelector('#status');
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });
const AUTH_LABELS = { pat: 'Personal access token', 'azure-cli': 'Microsoft Entra, through Azure CLI' };

const state = {
  connection: null, // the last /api/connection result; null until the first one
  checkedAt: null,
  checking: false,
  filter: '',
};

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
  resetDelivery(); // reload work items after a new check
  render();
}

const offline = () => ({ status: 'failed', code: 'app_offline', message: 'AzTracker is not responding.', hint: 'Check that it is still running in the terminal, then try again.' });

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
      h('li', {}, 'Select your organization and a short expiry. Under custom scopes, choose Project and Team: Read, and Work Items: Read & write (write is only needed to submit date changes).'),
      h('li', {}, 'Open ', code('.env'), ' in the AzTracker folder. Put your organization URL after ', code('ADO_ORG_URL='), ' and the token after ', code('ADO_PAT='), '.'),
      h('li', {}, 'Save the file and check the connection. No restart is needed.')));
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

const VIEWS = {
  '#delivery': () => deliveryView({ connection: state.connection, render, head, failure, checkButton }),
  '#pods': (sub) => podsView(sub, { render, head }),
  '#projects': projectsView,
  '#connection': connectionView,
};

function render() {
  // Routes look like #pods or #pods/<id>; the part after the slash goes to the view.
  const [base, ...rest] = location.hash.split('/');
  const route = Object.hasOwn(VIEWS, base) ? base : '#delivery';
  const focused = document.activeElement?.id;
  const scroll = main.scrollTop;
  main.replaceChildren(...VIEWS[route](decodeURIComponent(rest.join('/'))).flat().filter(Boolean));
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
