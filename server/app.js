import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { currentUser, listProjects, updateDates } from './ado.js';
import { loadDelivery } from './delivery.js';
import { avatar, listTeams, teamMembers } from './teams.js';
import { AppError } from './errors.js';
import { isDate } from '../public/rules.js';

const FILES = Object.fromEntries([
  ['/', 'index.html'], '/styles.css', '/app.js', '/dom.js', '/rules.js', '/plans.js', '/whatif.js',
  '/delivery.js', '/delivery-page.js', '/pods-model.js', '/pods-page.js', '/icon.svg',
].map((entry) => (Array.isArray(entry) ? entry : [entry, entry.slice(1)])));
const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const PROJECT_ID = /^[0-9a-z-]{1,64}$/i;
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"]{1,100}@[^\s@<>"]{1,150}\.[^\s@<>"]{2,30}$/;
const MAX_CHANGES = 100;
const MAX_BODY = 64 * 1024;

/** Runs an API handler; expected failures become { status: 'failed', ... } for the UI. */
async function attempt(work) {
  try {
    return await work();
  } catch (error) {
    return { status: 'failed', ...describe(error) };
  }
}

function describe(error) {
  if (!(error instanceof AppError)) {
    console.error(error);
    error = new AppError('internal', 'Something went wrong inside AzTracker.', 'See the terminal for details.');
  }
  return { code: error.code, message: error.message, hint: error.hint };
}

/** Checks a list of date changes from the browser; throws on anything unexpected. */
function readChanges(body) {
  const invalid = new AppError('bad_request', 'The changes sent were not valid.', 'Reload the page and try again.');
  const changes = body?.changes;
  if (!Array.isArray(changes) || !changes.length || changes.length > MAX_CHANGES) throw invalid;
  const seen = new Set();
  return changes.map(({ id, rev, start, end } = {}) => {
    if (!Number.isSafeInteger(id) || id < 1 || !Number.isSafeInteger(rev) || rev < 1 || seen.has(id)) throw invalid;
    if (!isDate(start) || !isDate(end) || start > end) throw invalid;
    seen.add(id);
    return { id, rev, start, end };
  });
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw new AppError('bad_request', 'The request was too large.', 'Submit fewer changes at a time.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError('bad_request', 'The request was not valid JSON.', 'Reload the page and try again.');
  }
}

const GET = {
  '/api/connection': (getConfig) => attempt(async () => {
    const config = await getConfig();
    const started = performance.now();
    const projects = await listProjects(config);
    const elapsedMs = Math.round(performance.now() - started);
    return {
      status: 'connected', organization: config.orgName, url: config.orgUrl, auth: config.auth,
      user: await currentUser(config), elapsedMs, projects,
    };
  }),
  '/api/delivery': (getConfig, { query }) => attempt(async () => {
    const ids = (query.get('projects') ?? '').split(',').filter((id) => PROJECT_ID.test(id)).slice(0, 50);
    return { status: 'ok', ...(await loadDelivery(await getConfig(), ids)) };
  }),
  '/api/teams': (getConfig) => attempt(async () => ({ status: 'ok', teams: await listTeams(await getConfig()) })),
  '/api/team-members': (getConfig, { query }) => attempt(async () => {
    const project = query.get('project');
    const team = query.get('team');
    if (!GUID.test(project ?? '') || !GUID.test(team ?? '')) throw new AppError('bad_request', 'That team could not be found.', 'Choose a team from the list.');
    return { status: 'ok', members: await teamMembers(await getConfig(), project, team) };
  }),
};

const POST = {
  /** Writes date changes, one item at a time, and reports each result. */
  '/api/changes': (getConfig, { request }) => attempt(async () => {
    const changes = readChanges(await readBody(request));
    const config = await getConfig();
    const results = [];
    for (const change of changes) {
      try {
        results.push({ id: change.id, ok: true, rev: await updateDates(config, change) });
      } catch (error) {
        results.push({ id: change.id, ok: false, ...describe(error) });
      }
    }
    return { status: 'ok', results };
  }),
};

export function createApp(getConfig) {
  return createServer(async (request, response) => {
    const send = (status, type, body) => response.writeHead(status, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` }).end(body);
    const sendJson = async (work) => send(200, 'application/json', JSON.stringify(await work));
    try {
      // Refuse other host names, so a website can't reach this API by DNS rebinding.
      const host = request.headers.host?.replace(/:\d+$/, '');
      if (host !== 'localhost' && host !== '127.0.0.1') return send(403, 'text/plain', 'Forbidden');
      const url = new URL(request.url, 'http://localhost');

      if (request.method === 'POST' && Object.hasOwn(POST, url.pathname)) {
        // Writes must come from this app's own page, as JSON: other websites can't send that.
        if (request.headers.origin !== `http://${request.headers.host}`) return send(403, 'text/plain', 'Forbidden');
        if (!request.headers['content-type']?.startsWith('application/json')) return send(415, 'text/plain', 'Unsupported media type');
        return sendJson(POST[url.pathname](getConfig, { request }));
      }
      if (request.method !== 'GET') return send(405, 'text/plain', 'Method not allowed');
      if (Object.hasOwn(GET, url.pathname)) return sendJson(GET[url.pathname](getConfig, { query: url.searchParams }));
      if (url.pathname === '/api/avatar') {
        const id = url.searchParams.get('id');
        const email = url.searchParams.get('email');
        const valid = id ? GUID.test(id) : EMAIL.test(email ?? '');
        const image = valid ? await avatar(await getConfig(), id ? { id } : { email }).catch(() => null) : null;
        if (!image) return send(404, 'text/plain', 'No picture');
        return response.writeHead(200, { ...HEADERS, 'Content-Type': image.type, 'Cache-Control': 'private, max-age=3600' }).end(image.bytes);
      }

      const file = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
      if (!file) return send(404, 'text/plain', 'Not found');
      send(200, TYPES[file.split('.').pop()], await readFile(new URL(`../public/${file}`, import.meta.url)));
    } catch (error) {
      console.error(error);
      send(500, 'text/plain', 'Internal error');
    }
  });
}
