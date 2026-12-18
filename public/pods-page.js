// The Pods section: a leaderboard of pods, each pod's profile, and the maturity model settings.
import { h, openDialog, svg } from './dom.js';
import * as M from './pods-model.js';

let store = M.loadStore();
let ui; // helpers from app.js: render, head
let message = null;
const notify = (text) => { message = { text, until: Date.now() + 12_000 }; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function save(next) {
  store = next;
  M.saveStore(store);
  ui.render();
}

function updatePod(pod, changes) {
  const next = { ...pod, ...changes, updatedAt: new Date().toISOString() };
  save({ ...store, pods: store.pods.map((p) => (p.id === pod.id ? next : p)) });
  return next;
}

// Cleaning the store also drops ratings and role assignments that no longer exist.
const setModel = (model) => save(M.sanitizeStore({ ...store, model }));

export function podsView(sub, helpers) {
  ui = helpers;
  if (sub === 'model') return modelView();
  if (sub) {
    const pod = store.pods.find((p) => p.id === sub);
    return pod ? podView(pod) : [ui.head('Pods'), h('section', { className: 'panel notice' }, h('h2', {}, 'This pod no longer exists'), h('p', {}, h('a', { href: '#pods' }, 'See all pods')))];
  }
  return listView();
}

/* Shared pieces */

const hash = (text) => [...text].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7);

function avatar(member, size = 32) {
  const initials = member.name.split(/[\s.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const element = h('span', { className: `avatar c${hash(member.name) % M.COLORS}`, title: member.name }, h('span', { ariaHidden: 'true' }, initials));
  element.style.setProperty('--size', `${size}px`);
  const src = member.identityId ? `/api/avatar?id=${member.identityId}` : member.email ? `/api/avatar?email=${encodeURIComponent(member.email)}` : null;
  if (src) {
    const img = h('img', { alt: '', src, loading: 'lazy', decoding: 'async' });
    img.onerror = () => img.remove();
    element.append(img);
  }
  return element;
}

function shield(level, size = 40) {
  const icon = svg('svg', { viewBox: '0 0 40 44', width: size, height: Math.round(size * 1.1), class: `shield l${level.number}`, 'aria-hidden': 'true' });
  const number = svg('text', { x: 20, y: 28.5, 'text-anchor': 'middle', class: 'shield-number' });
  number.textContent = String(level.number);
  icon.append(svg('path', { d: 'M20 2 37 11v22L20 42 3 33V11z', class: 'shield-body' }), svg('path', { d: 'M20 7 32 13.5v17L20 37 8 30.5v-17z', class: 'shield-inner' }), number);
  return icon;
}

function xpBar(result, { detailed = false } = {}) {
  const fill = h('span');
  fill.style.width = `${Math.round(result.ratio * 100)}%`;
  const caption = result.next
    ? `${result.xp} XP · ${result.toNext} XP to Level ${result.next.number}${detailed ? `, ${result.next.name}` : ''}`
    : `${result.xp} XP · top level reached`;
  const bar = h('div', { className: 'xp-bar', role: 'progressbar', ariaLabel: 'Experience' }, fill);
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(result.max));
  bar.setAttribute('aria-valuenow', String(result.xp));
  return h('div', { className: 'xp' }, bar, h('p', {}, caption));
}

function badgeTile(badge, areas) {
  const index = badge.area ? areas.findIndex((a) => a.id === badge.area) : -1;
  const icon = svg('svg', { viewBox: '0 0 32 32', width: 32, height: 32, 'aria-hidden': 'true', class: `medal ${badge.earned ? 'earned' : 'locked'} ${index >= 0 ? `c${index % M.COLORS}` : 'gold'}` });
  icon.append(svg('circle', { cx: 16, cy: 16, r: 14 }), svg('path', { d: 'M16 7.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z', class: 'star' }));
  return h('li', { className: `badge${badge.earned ? ' earned' : ''}`, title: badge.description },
    icon, h('div', {}, h('strong', {}, badge.name), h('span', {}, badge.earned ? 'Earned' : `${badge.progress} of ${badge.goal}`)));
}

function radar(areas, size = 300) {
  if (areas.length < 3) {
    return h('div', { className: 'area-bars' }, areas.map((a) => {
      const fill = h('span');
      fill.style.width = `${Math.round(a.ratio * 100)}%`;
      return h('div', {}, h('p', {}, `${a.area.name} ${Math.round(a.ratio * 100)}%`), h('div', { className: 'xp-bar' }, fill));
    }));
  }
  const c = size / 2;
  const r = c - 64;
  const point = (i, ratio) => {
    const angle = (Math.PI * 2 * i) / areas.length - Math.PI / 2;
    return [c + Math.cos(angle) * r * ratio, c + Math.sin(angle) * r * ratio];
  };
  const polygon = (ratios) => ratios.map((ratio, i) => point(i, ratio).map((v) => v.toFixed(1)).join(',')).join(' ');
  const chart = svg('svg', { viewBox: `0 0 ${size} ${size}`, class: 'radar', role: 'img', 'aria-label': `Maturity by area: ${areas.map((a) => `${a.area.name} ${Math.round(a.ratio * 100)}%`).join(', ')}` });
  for (const ring of [0.25, 0.5, 0.75, 1]) chart.append(svg('polygon', { points: polygon(areas.map(() => ring)), class: 'ring' }));
  areas.forEach((_, i) => {
    const [x, y] = point(i, 1);
    chart.append(svg('line', { x1: c, y1: c, x2: x, y2: y, class: 'axis' }));
  });
  chart.append(svg('polygon', { points: polygon(areas.map((a) => Math.max(a.ratio, 0.03))), class: 'shape' }));
  areas.forEach((a, i) => {
    const [x, y] = point(i, 1.16);
    const anchor = Math.abs(x - c) < 8 ? 'middle' : x > c ? 'start' : 'end';
    const label = svg('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': 'middle', class: 'radar-label' });
    const name = svg('tspan', { x, dy: '-0.55em' });
    name.textContent = a.area.name;
    const value = svg('tspan', { x, dy: '1.25em', class: 'radar-value' });
    value.textContent = `${Math.round(a.ratio * 100)}%`;
    label.append(name, value);
    chart.append(label);
  });
  return chart;
}

function toast(content, className = '') {
  const element = h('div', { className: `toast ${className}`, role: 'status' }, content);
  document.body.append(element);
  const long = className === 'level-up';
  setTimeout(() => element.classList.add('leaving'), long ? 3200 : 1500);
  setTimeout(() => element.remove(), long ? 3600 : 1900);
}

function menu(items) {
  return h('details', { className: 'menu' },
    h('summary', { className: 'secondary' }, 'More'),
    h('div', { className: 'menu-items' }, items.map(([text, action, id]) =>
      h('button', { type: 'button', id, onclick: (e) => { e.target.closest('details').open = false; action(); } }, text))));
}

const messageLine = () => (message && Date.now() < message.until ? h('p', { className: 'message', role: 'status' }, message.text) : null);

/* Leaderboard */

function listView() {
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, id: 'pods-file' });
  fileInput.onchange = async () => {
    const [file] = fileInput.files;
    if (!file) return;
    try {
      if (file.size > 5_000_000) throw new Error('This file is too large to be a pods file.');
      const result = M.importFile(store, await file.text());
      notify(`Imported ${plural(result.added + result.replaced, 'pod')}${result.replaced ? `; ${result.replaced} replaced a pod with the same id` : ''}.`);
      save(result.store);
    } catch (error) {
      notify(error.message);
      ui.render();
    }
  };
  const actions = [
    h('button', { type: 'button', className: 'secondary', id: 'import-team', onclick: importTeamDialog }, 'Import from Azure DevOps'),
    h('button', { type: 'button', id: 'new-pod', onclick: () => podDialog(null) }, 'New pod'),
    menu([['Edit roles and practices', () => { location.hash = '#pods/model'; }, 'edit-model'], ['Export pods', download, 'export-pods'], ['Import pods', () => fileInput.click(), 'import-pods']]),
    fileInput,
  ];
  const top = [ui.head('Pods', ...actions), messageLine()];
  if (!store.pods.length) {
    return [...top, h('section', { className: 'panel notice welcome' },
      h('h2', {}, 'Set up your first pod'),
      h('p', {}, 'A pod is a team: its people, their roles, and how far it has come with Agile practices. Pods earn XP and level up as they adopt practices. Start from a team in Azure DevOps, or create one yourself. Pods are kept in this browser; export them to keep a copy.'),
      h('div', { className: 'actions' },
        h('button', { type: 'button', id: 'first-import', onclick: importTeamDialog }, 'Import from Azure DevOps'),
        h('button', { type: 'button', className: 'secondary', onclick: () => podDialog(null) }, 'New pod')))];
  }
  const ranked = store.pods.map((pod) => ({ pod, result: M.score(pod, store.model) }))
    .sort((a, b) => b.result.xp - a.result.xp || a.pod.name.localeCompare(b.pod.name));
  return [...top, h('ol', { className: 'pod-grid' }, ranked.map(({ pod, result }, index) => h('li', {}, podCard(pod, result, index + 1))))];
}

function podCard(pod, result, rank) {
  const core = store.model.roles.filter((r) => r.core);
  const earned = result.badges.filter((b) => b.earned).length;
  const shown = pod.members.slice(0, 6);
  return h('a', { className: `pod-card c${pod.color}`, href: `#pods/${pod.id}` },
    h('div', { className: 'pod-card-top' },
      shield(result.level, 44),
      h('div', { className: 'pod-title' }, h('h2', {}, pod.name), h('p', {}, `Level ${result.level.number} · ${result.level.name}`)),
      h('span', { className: 'rank', title: 'Rank by XP' }, `#${rank}`)),
    xpBar(result),
    core.length ? h('ul', { className: 'core-roles' }, core.map((role) => {
      const holder = pod.members.find((m) => m.roles.includes(role.id));
      return h('li', { title: holder ? `${role.name}: ${holder.name}` : `${role.name}: not assigned` },
        holder ? avatar(holder, 24) : h('span', { className: 'avatar vacant', ariaHidden: 'true' }, '?'), h('span', {}, role.short));
    })) : null,
    h('div', { className: 'pod-card-foot' },
      h('span', { className: 'faces' }, shown.map((m) => avatar(m, 26)), pod.members.length > shown.length ? h('span', { className: 'more' }, `+${pod.members.length - shown.length}`) : null),
      h('span', {}, `${plural(pod.members.length, 'member')} · ${earned} of ${plural(result.badges.length, 'badge')}`)));
}

function download() {
  const blob = new Blob([M.exportFile(store)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  h('a', { href: url, download: `aztracker-pods-${date}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  notify(`Exported ${plural(store.pods.length, 'pod')} and your roles and practices.`);
  ui.render();
}

/* Dialogs */

function podDialog(pod) {
  openDialog('pod-dialog', (close) => {
    const name = h('input', { id: 'pod-name', required: true, maxLength: 60, value: pod?.name ?? '', autocomplete: 'off' });
    const mission = h('input', { id: 'pod-mission', maxLength: 200, value: pod?.mission ?? '', placeholder: 'For example: make sign-in effortless' });
    let color = pod?.color ?? store.pods.length % M.COLORS;
    const swatches = h('div', { className: 'swatches', role: 'radiogroup', ariaLabel: 'Colour' });
    for (let i = 0; i < M.COLORS; i++) {
      const swatch = h('button', { type: 'button', className: `swatch c${i}`, role: 'radio', ariaLabel: `Colour ${i + 1}` });
      swatch.setAttribute('aria-checked', String(i === color));
      swatch.onclick = () => {
        color = i;
        for (const s of swatches.children) s.setAttribute('aria-checked', String(s === swatch));
      };
      swatches.append(swatch);
    }
    const error = h('p', { className: 'error', role: 'alert' });
    const remove = pod ? h('button', { type: 'button', className: 'danger', id: 'delete-pod' }, 'Delete pod') : null;
    if (remove) {
      remove.onclick = () => {
        if (!remove.dataset.confirm) {
          remove.dataset.confirm = 'yes';
          remove.textContent = 'Click again to delete';
          return;
        }
        close();
        notify(`Deleted the pod "${pod.name}".`);
        location.hash = '#pods';
        save({ ...store, pods: store.pods.filter((p) => p.id !== pod.id) });
      };
    }
    const form = h('form', { method: 'dialog' },
      h('h2', {}, pod ? 'Edit pod' : 'New pod'),
      h('label', { htmlFor: 'pod-name' }, 'Name'), name,
      h('label', { htmlFor: 'pod-mission' }, 'Mission'), mission,
      h('label', {}, 'Colour'), swatches,
      error,
      h('div', { className: 'dialog-actions' }, remove, h('span', { className: 'spacer' }),
        h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel'),
        h('button', { type: 'submit', id: 'save-pod' }, pod ? 'Save' : 'Create pod')));
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!name.value.trim()) return (error.textContent = 'Give the pod a name.');
      close();
      const fields = { name: name.value.trim().slice(0, 60), mission: mission.value.trim().slice(0, 200), color };
      if (pod) return updatePod(pod, fields);
      const created = { id: M.newId(), ...fields, source: null, members: [], practices: {}, updatedAt: new Date().toISOString() };
      location.hash = `#pods/${created.id}`;
      save({ ...store, pods: [...store.pods, created] });
    };
    return [form];
  });
}

const failureText = (data) => `${data.message ?? 'Something went wrong.'} ${data.hint ?? ''}`.trim();
async function getJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : { status: 'failed', message: `AzTracker refused the request (HTTP ${response.status}).` };
  } catch {
    return { status: 'failed', message: 'AzTracker is not responding.', hint: 'Check that it is still running.' };
  }
}

async function fetchMembers(source) {
  const data = await getJson(`/api/team-members?project=${encodeURIComponent(source.projectId)}&team=${encodeURIComponent(source.teamId)}`);
  if (data.status === 'failed') throw new Error(failureText(data));
  return data.members.map((m) => ({ id: M.newId(), name: m.name, email: m.email, identityId: m.identityId, roles: [] }));
}

function importTeamDialog() {
  openDialog('import-dialog', (close) => {
    const status = h('p', { className: 'muted', role: 'status' }, 'Loading teams from Azure DevOps…');
    const search = h('input', { type: 'search', id: 'team-search', placeholder: 'Filter teams', ariaLabel: 'Filter teams', hidden: true });
    const listBox = h('div', { className: 'team-list', role: 'radiogroup', ariaLabel: 'Teams' });
    const confirm = h('button', { type: 'button', id: 'import-confirm', disabled: true }, 'Import team');
    let teams = [];
    let chosen = null;
    const fill = () => {
      const term = search.value.trim().toLowerCase();
      const shown = teams.filter((t) => `${t.projectName} ${t.name}`.toLowerCase().includes(term));
      listBox.replaceChildren(...shown.map((team) => {
        const existing = store.pods.find((p) => p.source?.teamId === team.id);
        const option = h('button', {
          type: 'button', role: 'radio', className: 'team-option', disabled: Boolean(existing),
          onclick: () => { chosen = team; confirm.disabled = false; fill(); },
        }, h('strong', {}, team.name), h('span', {}, existing ? `${team.projectName} · already the pod "${existing.name}"` : team.projectName));
        option.setAttribute('aria-checked', String(chosen === team));
        return option;
      }));
      if (!shown.length) listBox.append(h('p', { className: 'muted' }, 'No teams match.'));
    };
    search.oninput = fill;
    getJson('/api/teams').then((data) => {
      if (data.status === 'failed') return (status.textContent = failureText(data));
      teams = data.teams;
      status.textContent = `${plural(teams.length, 'team')} in your organization. Members come along; you add their roles afterwards.`;
      search.hidden = false;
      fill();
    });
    confirm.onclick = async () => {
      confirm.disabled = true;
      confirm.textContent = 'Importing…';
      try {
        const source = { projectId: chosen.projectId, teamId: chosen.id, projectName: chosen.projectName, teamName: chosen.name };
        const members = await fetchMembers(source);
        const pod = M.sanitizePod({ id: M.newId(), name: chosen.name, mission: chosen.description, color: store.pods.length % M.COLORS, source, members, practices: {} }, store.model);
        close();
        notify(`Imported "${chosen.name}" with ${plural(members.length, 'member')}. Assign their roles below.`);
        location.hash = `#pods/${pod.id}`;
        save({ ...store, pods: [...store.pods, pod] });
      } catch (error) {
        status.textContent = error.message;
        confirm.disabled = false;
        confirm.textContent = 'Import team';
      }
    };
    return [
      h('h2', {}, 'Import a team from Azure DevOps'), status, search, listBox,
      h('div', { className: 'dialog-actions' }, h('span', { className: 'spacer' }), h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel'), confirm),
    ];
  });
}

/* A pod's profile */

function podView(pod) {
  const result = M.score(pod, store.model);
  const sync = pod.source ? h('button', { type: 'button', className: 'secondary', id: 'sync', onclick: () => syncMembers(pod) }, 'Sync members') : null;
  return [
    h('a', { className: 'back', href: '#pods' }, '← All pods'),
    messageLine(),
    h('section', { className: `panel pod-hero c${pod.color}` },
      h('div', { className: 'hero-main' },
        h('div', { className: 'hero-title' }, shield(result.level, 72),
          h('div', {}, h('h1', {}, pod.name), h('p', { className: 'level-name' }, `Level ${result.level.number} · ${result.level.name}`),
            pod.source ? h('p', { className: 'muted' }, `From the Azure DevOps team ${pod.source.teamName}, ${pod.source.projectName}`) : null)),
        pod.mission ? h('p', { className: 'mission' }, pod.mission) : null,
        xpBar(result, { detailed: true }),
        h('div', { className: 'actions' }, h('button', { type: 'button', className: 'secondary', id: 'edit-pod', onclick: () => podDialog(pod) }, 'Edit'), sync)),
      h('div', { className: 'hero-chart' }, radar(result.areas))),
    h('h2', { className: 'section-title' }, 'Badges'),
    h('ul', { className: 'badges' }, result.badges.map((b) => badgeTile(b, store.model.areas))),
    teamSection(pod),
    practicesSection(pod, result),
  ];
}

async function syncMembers(pod) {
  try {
    const fresh = await fetchMembers(pod.source);
    const current = store.pods.find((p) => p.id === pod.id) ?? pod;
    const added = fresh.filter((f) => !current.members.some((m) => m.identityId === f.identityId));
    const gone = current.members.filter((m) => m.identityId && !fresh.some((f) => f.identityId === m.identityId));
    notify([added.length ? `Added ${plural(added.length, 'new member')}.` : 'No new members.',
      gone.length ? `${plural(gone.length, 'person', 'people')} left the Azure DevOps team (${gone.map((m) => m.name).join(', ')}) but ${gone.length === 1 ? 'is' : 'are'} still listed here; remove them if they have left the pod.` : ''].join(' ').trim());
    updatePod(current, { members: [...current.members, ...added] });
  } catch (error) {
    notify(error.message);
    ui.render();
  }
}

function teamSection(pod) {
  const roles = store.model.roles;
  const toggleRole = (member, roleId) => updatePod(pod, {
    members: pod.members.map((m) => (m.id !== member.id ? m : { ...m, roles: m.roles.includes(roleId) ? m.roles.filter((r) => r !== roleId) : [...m.roles, roleId] })),
  });
  const rows = pod.members.map((member) => h('li', { className: 'member' },
    avatar(member, 40),
    h('div', { className: 'member-name' }, h('strong', {}, member.name), h('span', {}, member.email ?? 'No email')),
    h('div', { className: 'choices', role: 'group', ariaLabel: `Roles of ${member.name}` }, roles.map((role) =>
      h('button', { type: 'button', id: `role-${member.id}-${role.id}`, className: `chip${role.core ? ' core' : ''}`, ariaPressed: String(member.roles.includes(role.id)), title: role.name, onclick: () => toggleRole(member, role.id) }, role.short))),
    h('button', { type: 'button', className: 'icon-button', ariaLabel: `Remove ${member.name}`, title: 'Remove from pod', onclick: () => updatePod(pod, { members: pod.members.filter((m) => m.id !== member.id) }) }, '×')));

  const name = h('input', { id: 'member-name', placeholder: 'Name', maxLength: 80, autocomplete: 'off', ariaLabel: 'Name' });
  const email = h('input', { id: 'member-email', type: 'email', placeholder: 'Email, for their picture', maxLength: 250, autocomplete: 'off', ariaLabel: 'Email' });
  const error = h('p', { className: 'error', role: 'alert' });
  const form = h('form', { className: 'add-member' }, name, email, h('button', { type: 'submit', id: 'add-member' }, 'Add member'), error);
  form.onsubmit = (e) => {
    e.preventDefault();
    const member = M.sanitizePod({ name: 'x', members: [{ name: name.value, email: email.value, roles: [] }] }, store.model)?.members[0];
    if (!member) return (error.textContent = 'Enter a name.');
    if (email.value.trim() && !member.email) return (error.textContent = 'That email does not look right.');
    updatePod(pod, { members: [...pod.members, member] });
    document.getElementById('member-name')?.focus();
  };

  const core = roles.filter((r) => r.core);
  const missing = core.filter((r) => !pod.members.some((m) => m.roles.includes(r.id)));
  return [
    h('div', { className: 'head sub' }, h('h2', {}, `Team · ${plural(pod.members.length, 'member')}`),
      missing.length ? h('p', { className: 'muted' }, `Still to assign: ${missing.map((r) => r.name).join(', ')}`) : core.length ? h('p', { className: 'good-text' }, 'Every core role is filled') : null),
    h('section', { className: 'panel' }, pod.members.length ? h('ul', { className: 'members' }, rows) : h('p', { className: 'empty' }, 'No members yet.'), form),
  ];
}

function practicesSection(pod, result) {
  const rate = (practice, value) => {
    const before = M.score(pod, store.model);
    const practices = { ...pod.practices };
    if (value) practices[practice.id] = value;
    else delete practices[practice.id];
    const after = M.score(updatePod(pod, { practices }), store.model);
    const gained = after.xp - before.xp;
    if (after.level.number > before.level.number) {
      toast([shield(after.level, 40), h('div', {}, h('strong', {}, 'Level up!'), h('span', {}, `${pod.name} reached Level ${after.level.number}, ${after.level.name}`))], 'level-up');
    } else if (gained) {
      toast(`${gained > 0 ? '+' : '−'}${Math.abs(gained)} XP`);
    }
  };
  return [
    h('div', { className: 'head sub' }, h('h2', {}, 'Agile practices'), h('p', { className: 'muted' }, `Yes earns ${M.XP[2]} XP, partly ${M.XP[1]} XP. `, h('a', { href: '#pods/model' }, 'Edit practices'))),
    h('div', { className: 'areas' }, result.areas.map((areaResult, index) => {
      const practices = store.model.practices.filter((p) => p.area === areaResult.area.id);
      const fill = h('span');
      fill.style.width = `${Math.round(areaResult.ratio * 100)}%`;
      return h('section', { className: `panel area c${index % M.COLORS}` },
        h('div', { className: 'area-head' }, h('h3', {}, areaResult.area.name), h('span', {}, `${areaResult.xp} / ${areaResult.max} XP`)),
        h('div', { className: 'xp-bar thin' }, fill),
        practices.length ? h('ul', { className: 'practices' }, practices.map((practice) => {
          const value = pod.practices[practice.id] ?? 0;
          return h('li', {},
            h('div', {}, h('strong', {}, practice.name), practice.description ? h('p', {}, practice.description) : null),
            h('div', { className: 'segmented', role: 'radiogroup', ariaLabel: practice.name }, M.ADOPTION.map(([v, label]) => {
              const option = h('button', { type: 'button', role: 'radio', id: `practice-${practice.id}-${v}`, className: `v${v}`, onclick: () => value !== v && rate(practice, v) }, label);
              option.setAttribute('aria-checked', String(value === v));
              return option;
            })));
        })) : h('p', { className: 'muted' }, 'No practices in this area yet.'));
    })),
  ];
}

/* Roles and practices */

function modelView() {
  const { model } = store;
  const change = (part, id, field, value) => setModel({ ...model, [part]: model[part].map((x) => (x.id === id ? { ...x, [field]: value } : x)) });
  const remove = (part, id) => setModel({
    ...model, [part]: model[part].filter((x) => x.id !== id),
    ...(part === 'areas' ? { practices: model.practices.filter((p) => p.area !== id) } : {}),
  });
  const field = (part, item, name, props = {}) => {
    const input = h('input', { id: `${part}-${item.id}-${name}`, value: item[name], ariaLabel: props.label ?? name, maxLength: props.max ?? 80, placeholder: props.placeholder ?? '' });
    input.onchange = () => {
      const value = input.value.trim();
      if (!value && name !== 'description') {
        input.value = item[name];
        return;
      }
      change(part, item.id, name, value);
    };
    return input;
  };
  const add = (part, item) => {
    setModel({ ...model, [part]: [...model[part], item] });
    const input = document.getElementById(`${part}-${item.id}-name`);
    input?.focus();
    input?.select();
  };

  const roles = h('section', { className: 'panel' },
    h('ul', { className: 'model-list' }, model.roles.map((role) => {
      const core = h('input', { type: 'checkbox', id: `roles-${role.id}-core`, checked: role.core });
      core.onchange = () => change('roles', role.id, 'core', core.checked);
      return h('li', { className: 'role-row' },
        field('roles', role, 'name', { label: 'Role name', max: 40 }),
        field('roles', role, 'short', { label: 'Short name', max: 4 }),
        h('label', { className: 'check', htmlFor: core.id }, core, 'Core role'),
        h('button', { type: 'button', className: 'icon-button', ariaLabel: `Delete ${role.name}`, title: 'Delete role', onclick: () => remove('roles', role.id) }, '×'));
    })),
    h('div', { className: 'model-actions' }, h('button', { type: 'button', className: 'secondary', id: 'add-role', onclick: () => add('roles', { id: M.newId(), name: 'New role', short: 'New', core: false }) }, 'Add role')));

  const areas = model.areas.map((area, index) => h('section', { className: `panel area c${index % M.COLORS}` },
    h('div', { className: 'area-edit-head' }, field('areas', area, 'name', { label: 'Area name', max: 40 }),
      h('button', { type: 'button', className: 'icon-button', ariaLabel: `Delete the area ${area.name} and its practices`, title: 'Delete area and its practices', onclick: () => remove('areas', area.id) }, '×')),
    h('ul', { className: 'model-list' }, model.practices.filter((p) => p.area === area.id).map((practice) => h('li', { className: 'practice-row' },
      field('practices', practice, 'name', { label: 'Practice', max: 80 }),
      field('practices', practice, 'description', { label: 'Description', max: 200, placeholder: 'What good looks like' }),
      h('button', { type: 'button', className: 'icon-button', ariaLabel: `Delete ${practice.name}`, title: 'Delete practice', onclick: () => remove('practices', practice.id) }, '×')))),
    h('div', { className: 'model-actions' }, h('button', { type: 'button', className: 'secondary', onclick: () => add('practices', { id: M.newId(), area: area.id, name: 'New practice', description: '' }) }, 'Add practice'))));

  const restore = () => openDialog('confirm-dialog', (close) => [
    h('h2', {}, 'Restore the starter roles and practices?'),
    h('p', {}, 'Your own roles, areas and practices are replaced by the starter set. Ratings and role assignments for anything that disappears are removed from every pod.'),
    h('div', { className: 'dialog-actions' }, h('span', { className: 'spacer' }),
      h('button', { type: 'button', className: 'secondary', onclick: close }, 'Cancel'),
      h('button', { type: 'button', className: 'danger', id: 'confirm-restore', onclick: () => { close(); notify('Restored the starter roles and practices.'); setModel(M.starterModel()); } }, 'Restore')),
  ]);

  return [
    h('a', { className: 'back', href: '#pods' }, '← All pods'),
    ui.head('Roles and practices', h('button', { type: 'button', className: 'secondary', id: 'restore-model', onclick: restore }, 'Restore starter set')),
    messageLine(),
    h('p', { className: 'hint' }, 'Changes apply to every pod straight away. Core roles are the ones every pod should fill, for the Full squad badge.'),
    h('div', { className: 'head sub' }, h('h2', {}, 'Roles')),
    roles,
    h('div', { className: 'head sub' }, h('h2', {}, 'Areas and practices'), h('button', { type: 'button', className: 'secondary', id: 'add-area', onclick: () => add('areas', { id: M.newId(), name: 'New area' }) }, 'Add area')),
    h('div', { className: 'areas wide' }, areas),
  ];
}
