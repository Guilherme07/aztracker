import { addDays, dayOfMonth, formatDay, formatMonth, h, svg, toDay, today, weekday } from './dom.js';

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
const NEEDS_ATTENTION = ['late', 'atRisk', 'unscheduled'];

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Only epics and features have their own dates; stories follow their sprint. */
export const canEdit = (item) => !item.external && (item.level === 'epic' || item.level === 'feature');

export function headline(view) {
  const total = view.dependencies.length;
  if (!total) return 'No dependencies between these items yet';
  const now = view.dependencies.filter((d) => NEEDS_ATTENTION.includes(d.status)).length;
  const was = view.dependencies.filter((d) => NEEDS_ATTENTION.includes(d.before)).length;
  if (view.changed.length) {
    const compared = now === was ? 'the same number as now' : `${now < was ? 'down' : 'up'} from ${was}`;
    return `With your changes, ${now} of ${total} dependencies need attention, ${compared}`;
  }
  if (!now) return total === 1 ? 'The only dependency is on track' : `All ${total} dependencies are on track`;
  return `${now} of ${total} dependencies need attention`;
}

/**
 * The timeline: one row per item of the chosen level, grouped by project and parent.
 * `actions.edit(item)` opens the date editor; `actions.move(item, start, end)` records a drag.
 */
export function timeline(view, level, actions) {
  const config = LEVELS[level];
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const shown = view.items.filter((i) => !i.external && config.shows.includes(i.level));
  const rows = [];
  for (const project of view.projects) {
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
    const ordered = [...groups.values()].sort((a, b) => (a.parent ? 0 : 1) - (b.parent ? 0 : 1) || byStart(a.parent ?? a.items[0], b.parent ?? b.items[0]));
    for (const group of ordered) {
      rows.push({ kind: 'group', title: group.parent?.title ?? config.orphan, item: group.parent });
      for (const item of group.items.sort(byStart)) rows.push({ kind: 'item', item });
    }
  }
  if (!rows.length) return h('p', { className: 'empty panel' }, `The projects in this plan have no ${config.label.toLowerCase()}.`);

  const onRows = rows.map((r) => r.item).filter(Boolean);
  const dates = onRows.flatMap((i) => [i.start, i.end, i.original?.start, i.original?.end]).filter(Boolean).map(toDay);
  const now = today();
  const first = Math.min(now, ...dates);
  const last = Math.max(now, ...dates);
  const start = first - ((weekday(first) + 6) % 7); // back to Monday
  const days = last - start + 1 + ((7 - weekday(last)) % 7) + 14;

  const visible = new Set(onRows.map((i) => i.id));
  const links = view.dependencies.filter((d) => visible.has(d.predecessor) && visible.has(d.successor));
  const hidden = view.dependencies.length - links.length;

  const scroller = h('div', { className: 'timeline' });
  const draw = () => {
    const label = scroller.clientWidth < 640 ? 150 : 280; // narrower item names on phones
    const dayWidth = Math.max(6, Math.max(scroller.clientWidth - label, 0) / days);
    const scrollLeft = scroller.scrollLeft;
    scroller.replaceChildren(grid(rows, links, { start, days, dayWidth, now, label, actions }));
    scroller.scrollLeft = scrollLeft;
  };
  const resize = new ResizeObserver(() => (scroller.isConnected ? draw() : resize.disconnect()));
  resize.observe(scroller);

  const note = hidden
    ? h('p', { className: 'note' }, `${plural(hidden, 'dependency', 'dependencies')} ${hidden === 1 ? 'involves an item' : 'involve items'} not shown here. `,
      level === 'feature' ? 'Switch to Stories, or see the list below.' : 'See the list below.')
    : null;
  return [h('section', { className: 'panel' }, scroller), note];
}

function grid(rows, links, { start, days, dayWidth, now, label: LABEL, actions }) {
  const x = (date) => (toDay(date) - start) * dayWidth;
  const width = (from, to) => Math.max((toDay(to) - toDay(from) + 1) * dayWidth, 8);
  const trackWidth = days * dayWidth;
  const root = h('div', { className: 'grid' });
  root.style.width = `${LABEL + trackWidth}px`;
  root.style.setProperty('--label', `${LABEL}px`);
  root.style.setProperty('--row', `${ROW}px`);

  // Header: months, then the Monday of each week.
  const months = h('div', { className: 'track months' });
  const weeks = h('div', { className: 'track weeks' });
  const lines = h('div', { className: 'gridlines' });
  const place = (element, left) => { element.style.left = `${left}px`; return element; };
  for (let d = start; d < start + days; d++) {
    if (dayOfMonth(d) === 1 || d === start) months.append(place(h('span', {}, formatMonth(d)), (d - start) * dayWidth));
    if (weekday(d) === 1) {
      weeks.append(place(h('span', {}, String(dayOfMonth(d))), (d - start) * dayWidth));
      lines.append(place(h('i'), (d - start) * dayWidth));
    }
  }
  root.append(h('div', { className: 'row head' }, h('div', { className: 'label' }), h('div', { className: 'track' }, months, weeks)));

  const position = new Map();
  rows.forEach((row, index) => {
    const { item } = row;
    const label = row.kind === 'item'
      ? h('div', { className: `label item${item.changed ? ' changed' : ''}` }, h('a', { href: item.url, target: '_blank', rel: 'noreferrer', title: item.title }, item.title))
      : h('div', { className: `label ${row.kind}${item?.changed ? ' changed' : ''}` }, row.title);
    const track = h('div', { className: 'track' });
    if (item) {
      position.set(item.id, index);
      if (item.changed && item.original.start) {
        track.append(place(h('div', { className: 'ghost', title: `Before your change: ${formatDay(toDay(item.original.start))} – ${formatDay(toDay(item.original.end))}` }), x(item.original.start)));
        track.lastChild.style.width = `${width(item.original.start, item.original.end)}px`;
      }
      if (item.start) {
        const bar = makeBar(item, row.kind === 'group', actions, dayWidth);
        place(bar, x(item.start)).style.width = `${width(item.start, item.end)}px`;
        track.append(bar);
      } else if (row.kind === 'item') {
        track.append(canEdit(item)
          ? h('button', { type: 'button', className: 'unplanned link-button', onclick: () => actions.edit(item) }, 'Not scheduled. Set dates')
          : h('span', { className: 'unplanned' }, 'Not scheduled'));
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
  const byId = new Map(rows.filter((r) => r.item).map((r) => [r.item.id, r.item]));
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
      d, class: `link d-${link.status}${link.status !== link.before ? ' moved' : ''}`, 'marker-end': `url(#arrow-${link.status})`,
      'data-from': from.id, 'data-to': to.id,
    }));
  }

  const marker = place(h('div', { className: 'today', title: `Today, ${formatDay(now)}` }), LABEL + (now - start) * dayWidth);
  lines.style.left = `${LABEL}px`;
  root.prepend(lines);
  root.append(overlay, marker);

  // Pointing at a bar brings out its own dependencies.
  const focus = (id) => {
    overlay.classList.toggle('focus', id != null);
    for (const path of overlay.querySelectorAll('.link')) path.classList.toggle('on', path.dataset.from === id || path.dataset.to === id);
  };
  root.addEventListener('pointerover', (e) => focus(e.target.closest('.bar')?.dataset.id ?? null));
  root.addEventListener('pointerleave', () => focus(null));
  root.addEventListener('focusin', (e) => focus(e.target.closest('.bar')?.dataset.id ?? null));
  root.addEventListener('focusout', () => focus(null));
  return root;
}

/** A bar. Epics and features can be dragged to move them, or by the right edge to change the end. */
function makeBar(item, isParent, actions, dayWidth) {
  const classes = ['bar', `s-${item.stateCategory ?? 'Proposed'}`];
  if (item.dateSource === 'sprint') classes.push('from-sprint');
  if (isParent) classes.push('parent');
  if (item.changed) classes.push('changed');
  const text = h('span', {}, item.title);
  if (!canEdit(item)) {
    const link = h('a', { className: classes.join(' '), href: item.url, target: '_blank', rel: 'noreferrer', title: describe(item) }, text);
    link.dataset.id = item.id;
    return link;
  }

  classes.push('editable');
  const handle = h('span', { className: 'resize', title: 'Drag to change the target date' });
  const bar = h('div', {
    className: classes.join(' '), role: 'button', tabIndex: 0,
    title: `${describe(item)}\nDrag to move, or click to set dates.`, ariaLabel: `${item.title}, ${when(item)}. Change dates`,
  }, text, handle);
  bar.dataset.id = item.id;
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actions.edit(item);
    }
  });
  bar.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    const resizing = down.target === handle;
    const left = parseFloat(bar.style.left);
    const width = parseFloat(bar.style.width);
    let shift = 0;
    let dragged = false;
    bar.setPointerCapture(down.pointerId);
    const move = (e) => {
      const dx = e.clientX - down.clientX;
      if (Math.abs(dx) > 4) dragged = true;
      if (!dragged) return;
      shift = Math.round(dx / dayWidth);
      bar.classList.add('dragging');
      if (resizing) bar.style.width = `${Math.max(dayWidth, width + shift * dayWidth)}px`;
      else bar.style.left = `${left + shift * dayWidth}px`;
      bar.title = `${formatDay(toDay(resizing ? item.start : addDays(item.start, shift)))} – ${formatDay(toDay(addDays(item.end, shift)))}`;
    };
    const up = (e) => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      if (e.type === 'pointercancel') return actions.refresh();
      if (!dragged) return actions.edit(item);
      if (!shift) return actions.refresh();
      const newStart = resizing ? item.start : addDays(item.start, shift);
      const newEnd = addDays(item.end, shift);
      actions.move(item, newStart, newEnd < newStart ? newStart : newEnd);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  return bar;
}

export function when(item) {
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

const pill = (status, extra = '') => h('span', { className: `pill d-${status}${extra}` }, STATUS[status].label);

export function dependencyTable(view, filter) {
  const byId = new Map(view.items.map((i) => [i.id, i]));
  const moved = (d) => (d.status !== d.before ? 0 : 1);
  const rows = view.dependencies
    .filter((d) => filter === 'all' || d.status === filter)
    .sort((a, b) => moved(a) - moved(b) || STATUS[a.status].order - STATUS[b.status].order || byId.get(a.successor).title.localeCompare(byId.get(b.successor).title));
  const td = (label, ...content) => { const c = h('td', {}, ...content); c.dataset.l = label; return c; };
  const cell = (item, label) => td(label,
    h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, item.title),
    h('p', {}, [item.project, item.type, when(item)].join(' · ')));
  if (!rows.length) return h('p', { className: 'empty' }, 'No dependencies match this filter.');
  return h('div', { className: 'scroll' }, h('table', { className: 'stack deps' },
    h('thead', {}, h('tr', {}, h('th', { className: 'status-col' }, 'Status'), h('th', {}, 'Needed first'), h('th', {}, 'Depends on it'), h('th', {}, 'Why'))),
    h('tbody', {}, rows.map((d) => h('tr', { className: d.status !== d.before ? 'moved' : '' },
      td('Status', d.status !== d.before ? h('span', { className: 'change' }, pill(d.before, ' was'), ' → ', pill(d.status)) : pill(d.status)),
      cell(byId.get(d.predecessor), 'Needed first'),
      cell(byId.get(d.successor), 'Depends on it'),
      td('Why', reason(d, byId)))))));
}
