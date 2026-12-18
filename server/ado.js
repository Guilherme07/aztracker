import { authHeader } from './auth.js';
import { AppError } from './errors.js';

const PAGE_SIZE = 100;
export const BATCH_SIZE = 200; // the most work items Azure DevOps returns in one call

/**
 * Calls Azure DevOps. `path` is relative to the organization URL, for example
 * "_apis/projects" or "{projectId}/_apis/wit/wiql". A body makes it a POST.
 */
export async function call(config, path, { body, notFound } = {}) {
  const headers = { Accept: 'application/json', Authorization: await authHeader(config) };
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  try {
    // Redirects are not followed: for a rejected token they lead to a sign-in page.
    response = await fetch(`${config.orgUrl}/${path}`, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
      redirect: 'manual', signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new AppError('timeout', 'Azure DevOps took too long to answer.', 'Try again in a moment.');
    }
    throw new AppError('network', 'Azure DevOps could not be reached.', 'Check your internet connection, VPN or proxy.');
  }

  const { status } = response;
  const isJson = response.headers.get('content-type')?.includes('json');
  if (status === 401 || status === 203 || (status >= 300 && status < 400)) {
    throw new AppError('unauthorized', 'Azure DevOps rejected the sign-in.', config.auth === 'pat'
      ? 'Check that the token was copied in full, has not expired, and was created for this organization.'
      : 'Run "az login" with an account that belongs to this organization.');
  }
  if (status === 403) {
    throw new AppError('forbidden', 'You are signed in, but access was denied.', config.auth === 'pat'
      ? 'The token needs the "Project and Team: Read" and "Work Items: Read" scopes. An organization policy may also be blocking tokens.'
      : 'Ask an administrator whether your account can read this organization.');
  }
  if (status === 404) {
    throw notFound ?? new AppError('not_found', 'Something AzTracker asked for no longer exists.', 'A project may have been renamed or deleted. Reload the page.');
  }
  if (!response.ok || !isJson) {
    throw new AppError('unexpected', `Azure DevOps sent an unexpected answer (HTTP ${status}).`, 'Try again in a moment.');
  }
  return { body: await response.json(), next: response.headers.get('x-ms-continuationtoken') };
}

export async function listProjects(config) {
  const notFound = new AppError('not_found', `The organization "${config.orgName}" was not found.`, 'Check the spelling of ADO_ORG_URL in .env.');
  const projects = [];
  let next = null;
  do {
    const query = new URLSearchParams({ 'api-version': '7.1', $top: PAGE_SIZE });
    if (next) query.set('continuationToken', next);
    const page = await call(config, `_apis/projects?${query}`, { notFound });
    projects.push(...page.body.value);
    next = page.next;
  } while (next);

  return projects
    .map(({ id, name, description, visibility, lastUpdateTime }) => ({
      id, name, description: description ?? '', visibility, lastUpdateTime,
      url: `${config.orgUrl}/${encodeURIComponent(name)}`,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Nice to have: a narrowly scoped token may not be allowed to read this. */
export async function currentUser(config) {
  try {
    const { body } = await call(config, '_apis/connectionData?api-version=7.1-preview.1');
    return body.authenticatedUser?.providerDisplayName ?? null;
  } catch {
    return null;
  }
}
