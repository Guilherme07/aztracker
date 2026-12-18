/** Builds an element. Strings become text nodes, so server data is never parsed as HTML. */
export function h(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children.flat().filter((child) => child != null && child !== false));
  return element;
}

/** Builds an SVG element; attributes are set one by one. */
export function svg(tag, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

const DAY_MS = 86_400_000;
/** "2027-01-15" as a whole number of days, so date sums ignore time zones. */
export const toDay = (date) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY_MS;
export const today = () => { const now = new Date(); return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS; };
const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat(undefined, { month: 'long', timeZone: 'UTC' });
export const formatDay = (day) => short.format(day * DAY_MS);
export const formatMonth = (day) => month.format(day * DAY_MS);
export const dayOfMonth = (day) => new Date(day * DAY_MS).getUTCDate();
export const weekday = (day) => new Date(day * DAY_MS).getUTCDay();
export const fromDay = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const addDays = (date, days) => fromDay(toDay(date) + days);
export const formatDate = (date) => (date ? formatDay(toDay(date)) : 'none');

/** Opens a modal dialog built by `build(close)` and removes it once closed. */
export function openDialog(className, build) {
  const dialog = h('dialog', { className: `dialog ${className}` });
  const close = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove());
  dialog.append(...build(close, dialog).flat().filter(Boolean));
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
