import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { currentUser, listProjects } from './ado.js';
import { loadDelivery } from './delivery.js';
import { AppError } from './errors.js';

const FILES = {
  '/': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/dom.js': ['dom.js', 'text/javascript'],
  '/delivery.js': ['delivery.js', 'text/javascript'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
const PROJECT_ID = /^[0-9a-z-]{1,64}$/i;

/** Runs an API handler; expected failures become { status: 'failed', ... } for the UI. */
async function attempt(work) {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof AppError)) {
      console.error(error);
      error = new AppError('internal', 'Something went wrong inside AzTracker.', 'See the terminal for details.');
    }
    return { status: 'failed', code: error.code, message: error.message, hint: error.hint };
  }
}

const API = {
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
  '/api/delivery': (getConfig, query) => attempt(async () => {
    const ids = (query.get('projects') ?? '').split(',').filter((id) => PROJECT_ID.test(id)).slice(0, 50);
    return { status: 'ok', ...(await loadDelivery(await getConfig(), ids)) };
  }),
};

export function createApp(getConfig) {
  return createServer(async (request, response) => {
    const send = (status, type, body) => response.writeHead(status, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` }).end(body);
    try {
      // Refuse other host names, so a website can't reach this API by DNS rebinding.
      const host = request.headers.host?.replace(/:\d+$/, '');
      if (host !== 'localhost' && host !== '127.0.0.1') return send(403, 'text/plain', 'Forbidden');
      if (request.method !== 'GET') return send(405, 'text/plain', 'Method not allowed');

      const url = new URL(request.url, 'http://localhost');
      if (Object.hasOwn(API, url.pathname)) {
        return send(200, 'application/json', JSON.stringify(await API[url.pathname](getConfig, url.searchParams)));
      }
      const file = Object.hasOwn(FILES, url.pathname) && FILES[url.pathname];
      if (!file) return send(404, 'text/plain', 'Not found');
      send(200, file[1], await readFile(new URL(`../public/${file[0]}`, import.meta.url)));
    } catch (error) {
      console.error(error);
      send(500, 'text/plain', 'Internal error');
    }
  });
}
