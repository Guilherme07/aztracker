import { dayOfMonth, formatDay, formatMonth, h, svg, toDay, today, weekday } from './dom.js';

export const STATUS = {
  late: { label: 'Late', order: 0 },
  atRisk: { label: 'At risk', order: 1 },
  unscheduled: { label: 'Not scheduled', order: 2 },
  ok: { label: 'On track', order: 3 },
  done: { label: 'Done', order: 4 },
};
const LEVELS = {
  feature: { label: 'Features', shows: ['feature'], parent: 'epic', orphan: 'No epic' },
  story: { label: 'Stories', shows: ['requirement', 'bug'], parent: 'feature', orphan: 'No feature' },
};
const ROW = 36;
const HEADER = 52;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function headline(data) {
  const total = data.dependencies.length;
  if (!total) return 'No dependencies between these items yet';
  const attention = data.dependencies.filter((d) => ['late', 'atRisk', 'unscheduled'].includes(d.status)).length;
  if (!attention) return `All ${plural(total, 'dependency', 'dependencies')} are on track`;
  return `${attention} of ${total} dependencies need attention`;
}

/** The timeline: one row per item of the chosen level, grouped by project and parent. */
export function timeline(data, level) {
  const config = LEVELS[level];
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const shown = data.items.filter((i) => !i.external && config.shows.includes(i.level));
  const rows = [];
  for (const project of data.projects) {
    const mine = shown.filter((i) => i.project === project.name);
    if (!mine.length) continue;
    rows.push({ kind: 'project', title: project.name });
    const groups = new Map();
    for (const item of mine) {
      const parent = byId.get(item.parentId);
      const key = parent?.level === config.parent ? parent.id : 0;
      if (!groups.has(key)) groups.set(key, { parent: key ? parent : null, items: [] });
      groups.get(key).items.push(item);
    }
    const byStart = (a, b) => (a.start ?? '9').localeCompare(b.start ?? '9') || a.title.localeCompare(b.title);
    for (const group of [...groups.values()].sort((a, b) => (a.parent ? 0 : 1) - (b.parent ? 0 : 1) || byStart(a.parent ?? a.items[0], b.parent ?? b.items[0]))) {
      rows.push({ kind: 'group', title: group.parent?.title ?? config.orphan, item: group.parent });
      for (const item of group.items.sort(byStart)) rows.push({ kind: 'item', item });
    }
  }
  if (!rows.length) return h('p', { className: 'empty' }, `The chosen projects have no ${config.label.toLowerCase()}.`);

  const scheduled = shown.filter((i) => i.start);
  const now = today();
  const first = Math.min(now, ...scheduled.map((i) => toDay(i.start)));
  const last = Math.max(now, ...scheduled.map((i) => toDay(i.end)));
  const start = first - ((weekday(first) + 6) % 7); // back to Monday
  const days = last - start + 1 + ((7 - weekday(last)) % 7) + 7;

  const visible = new Set(rows.filter((r) => r.kind === 'item').map((r) => r.item.id));
  const links = data.dependencies.filter((d) => visible.has(d.predecessor) && visible.has(d.successor));
  const hidden = data.dependencies.length - links.length;

  const scroller = h('div', { className: 'timeline' });
  const draw = () => {
    const label = scroller.clientWidth < 640 ? 150 : 280; // narrower item names on phones
    const dayWidth = Math.max(6, Math.max(scroller.clientWidth - label, 0) / days);
    scroller.replaceChildren(grid(rows, links, { start, days, dayWidth, now, label }));
  };
  const resize = new ResizeObserver(() => (scroller.isConnected ? draw() : resize.disconnect()));
  resize.observe(scroller);

  const note = hidden
    ? h('p', { className: 'note' }, `${plural(hidden, 'dependency', 'dependencies')} ${hidden === 1 ? 'involves an item' : 'involve items'} not shown here. `,
      level === 'feature' ? 'Switch to Stories, or see the list below.' : 'See the list below.')
    : null;
  return [h('section', { className: 'panel' }, scroller), note];
}

function grid(rows, links, { start, days, dayWidth, now, label: LABEL }) {
  const x = (date) => (toDay(date) - start) * dayWidth;
  const trackWidth = days * dayWidth;
  const root = h('div', { className: 'grid' });
  root.style.width = `${LABEL + trackWidth}px`;
  root.style.setProperty('--label', `${LABEL}px`);
  root.style.setProperty('--row', `${ROW}px`);

  // Header: months, then the Monday of each week.
  const months = h('div', { className: 'track months' });
  const weeks = h('div', { className: 'track weeks' });
  const lines = h('div', { className: 'gridlines' });
  for (let d = start; d < start + days; d++) {
    const left = `${(d - start) * dayWidth}px`;
    if (dayOfMonth(d) === 1 || d === start) {
      const label = h('span', {}, formatMonth(d));
      label.style.left = left;
      months.append(label);
    }
    if (weekday(d) === 1) {
      const label = h('span', {}, String(dayOfMonth(d)));
      label.style.left = left;
      weeks.append(label);
      const line = h('i');
      line.style.left = left;
      lines.append(line);
    }
  }
  root.append(h('div', { className: 'row head' }, h('div', { className: 'label' }), h('div', { className: 'track' }, months, weeks)));

  const position = new Map();
  rows.forEach((row, index) => {
    const label = row.kind === 'item'
      ? h('div', { className: 'label item' }, h('a', { href: row.item.url, target: '_blank', rel: 'noreferrer', title: row.item.title }, row.item.title))
      : h('div', { className: `label ${row.kind}` }, row.title);
    const track = h('div', { className: 'track' });
    if (row.kind === 'item') {
      const { item } = row;
      position.set(item.id, index);
      if (item.start) {
        const bar = h('a', {
          className: `bar s-${item.stateCategory ?? 'Proposed'}${item.dateSource === 'sprint' ? ' from-sprint' : ''}`,
          href: item.url, target: '_blank', rel: 'noreferrer', title: describe(item),
        }, h('span', {}, item.title));
        bar.dataset.id = item.id;
        bar.style.left = `${x(item.start)}px`;
        bar.style.width = `${Math.max((toDay(item.end) - toDay(item.start) + 1) * dayWidth, 8)}px`;
        track.append(bar);
      } else {
        track.append(h('span', { className: 'unplanned' }, 'Not scheduled'));
      }
    }
    root.append(h('div', { className: `row ${row.kind}` }, label, track));
  });

  // Dependency arrows, drawn over the tracks.
  const overlay = svg('svg', { class: 'links', width: trackWidth, height: rows.length * ROW, 'aria-hidden': 'true' });
  overlay.style.top = `${HEADER}px`;
  overlay.style.left = `${LABEL}px`;
  const defs = svg('defs');
  for (const status of Object.keys(STATUS)) {
    const marker = svg('marker', { id: `arrow-${status}`, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto' });
    marker.append(svg('path', { d: 'M0 0L8 4L0 8z', class: `head d-${status}` }));
    defs.append(marker);
  }
  overlay.append(defs);
  const byId = new Map(rows.filter((r) => r.kind === 'item').map((r) => [r.item.id, r.item]));
  for (const link of links) {
    const from = byId.get(link.predecessor);
    const to = byId.get(link.successor);
    if (!from.start || !to.start) continue;
    const x1 = x(from.end) + dayWidth;
    const y1 = position.get(from.id) * ROW + ROW / 2;
    const x2 = x(to.start);
    const y2 = position.get(to.id) * ROW + ROW / 2;
    // Square connectors: out of the end of one bar and into the start of the other.
    // When there is no room ahead, the line runs back along the gap between rows.
    const out = x1 + 8;
    const between = y2 > y1 ? y2 - ROW / 2 : y2 + ROW / 2;
    const d = x2 - out >= 8
      ? `M${x1} ${y1}H${out}V${y2}H${x2 - 1}`
      : `M${x1} ${y1}H${out}V${between}H${x2 - 10}V${y2}H${x2 - 1}`;
    overlay.append(svg('path', {
      d,
      class: `link d-${link.status}`, 'marker-end': `url(#arrow-${link.status})`,
      'data-from': from.id, 'data-to': to.id,
    }));
  }

  const marker = h('div', { className: 'today', title: `Today, ${formatDay(now)}` });
  marker.style.left = `${LABEL + (now - start) * dayWidth}px`;
  lines.style.left = `${LABEL}px`;
  root.prepend(lines);
  root.append(overlay, marker);

  // Pointing at a bar brings out its own dependencies.
  const focus = (id) => {
    overlay.classList.toggle('focus', id != null);
    for (const path of overlay.querySelectorAll('.link')) {
      path.classList.toggle('on', path.dataset.from === id || path.dataset.to === id);
    }
  };
  root.addEventListener('pointerover', (e) => focus(e.target.closest('.bar')?.dataset.id ?? null));
  root.addEventListener('pointerleave', () => focus(null));
  root.addEventListener('focusin', (e) => focus(e.target.closest('.bar')?.dataset.id ?? null));
  root.addEventListener('focusout', () => focus(null));
  return root;
}

function when(item) {
  if (!item.start) return 'Not scheduled';
  const range = item.start === item.end ? formatDay(toDay(item.start)) : `${formatDay(toDay(item.start))} – ${formatDay(toDay(item.end))}`;
  return item.sprint && item.dateSource === 'sprint' ? `${item.sprint}, ${range}` : range;
}

function describe(item) {
  return [item.title, `${item.type} · ${item.state}`, when(item), item.assignedTo].filter(Boolean).join('\n');
}

/** Why a dependency has its status, in a sentence. */
export function reason(dependency, byId) {
  const before = byId.get(dependency.predecessor);
  const after = byId.get(dependency.successor);
  const gap = (a, b) => toDay(b) - toDay(a);
  switch (dependency.status) {
    case 'done': return `${before.state} already.`;
    case 'unscheduled': return !before.end ? 'The item needed first has no dates or sprint.' : 'The dependent item has no dates or sprint.';
    case 'late': return `Finishes ${formatDay(toDay(before.end))}, after the dependent item ends on ${formatDay(toDay(after.end))}.`;
    case 'atRisk':
      if (before.sprint && before.sprint === after.sprint && before.dateSource === 'sprint' && after.dateSource === 'sprint') return `Both are planned for ${before.sprint}.`;
      return `Finishes ${formatDay(toDay(before.end))}, ${plural(gap(after.start, before.end) + 1, 'day')} into the dependent item.`;
    default: {
      const slack = gap(before.end, after.start) - 1;
      return slack ? `Finishes ${plural(slack, 'day')} before it is needed.` : 'Finishes just before it is needed.';
    }
  }
}

export function dependencyTable(data, filter) {
  const byId = new Map(data.items.map((i) => [i.id, i]));
  const rows = data.dependencies
    .filter((d) => filter === 'all' || d.status === filter)
    .sort((a, b) => STATUS[a.status].order - STATUS[b.status].order || byId.get(a.successor).title.localeCompare(byId.get(b.successor).title));
  const td = (label, ...content) => { const c = h('td', {}, ...content); c.dataset.l = label; return c; };
  const cell = (item, label) => td(label,
    h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, item.title),
    h('p', {}, [item.project, item.type, when(item)].join(' · ')));
  if (!rows.length) return h('p', { className: 'empty' }, 'No dependencies match this filter.');
  return h('div', { className: 'scroll' }, h('table', { className: 'stack deps' },
    h('thead', {}, h('tr', {}, h('th', { className: 'status-col' }, 'Status'), h('th', {}, 'Needed first'), h('th', {}, 'Depends on it'), h('th', {}, 'Why'))),
    h('tbody', {}, rows.map((d) => h('tr', {},
      td('Status', h('span', { className: `pill d-${d.status}` }, STATUS[d.status].label)),
      cell(byId.get(d.predecessor), 'Needed first'),
      cell(byId.get(d.successor), 'Depends on it'),
      td('Why', reason(d, byId)))))));
}
