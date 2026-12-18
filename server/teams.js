import { authHeader } from './auth.js';
import { call } from './ado.js';
import { AppError } from './errors.js';

const API = 'api-version=7.1';
const PAGE = 100;
const HOUR = 3_600_000;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const MAX_IMAGE = 512 * 1024;
const images = new Map(); // identity id -> { type, bytes, expires }
const people = new Map(); // lower-case email -> { id, expires }

/** Identity lookups live on a separate host from the organization. */
export function identityBase(config) {
  const url = new URL(config.orgUrl);
  if (url.hostname === 'dev.azure.com') return `https://vssps.dev.azure.com/${encodeURIComponent(config.orgName)}`;
  if (url.hostname.endsWith('.visualstudio.com')) return `https://${config.orgName}.vssps.visualstudio.com`;
  return `${url.origin}/vssps/${encodeURIComponent(config.orgName)}`; // the simulated Azure DevOps
}

export async function listTeams(config) {
  const teams = [];
  for (let skip = 0; ; skip += PAGE) {
    const { body } = await call(config, `_apis/teams?$top=${PAGE}&$skip=${skip}&api-version=7.1-preview.3`);
    teams.push(...body.value);
    if (body.value.length < PAGE) break;
  }
  return teams
    .map(({ id, name, description, projectId, projectName }) => ({ id, name, description: description ?? '', projectId, projectName }))
    .sort((a, b) => a.projectName.localeCompare(b.projectName) || a.name.localeCompare(b.name));
}

export async function teamMembers(config, projectId, teamId) {
  const notFound = new AppError('not_found', 'This team no longer exists.', 'Choose another team.');
  const members = [];
  for (let skip = 0; ; skip += PAGE) {
    const { body } = await call(config, `_apis/projects/${projectId}/teams/${teamId}/members?$top=${PAGE}&$skip=${skip}&${API}`, { notFound });
    members.push(...body.value);
    if (body.value.length < PAGE) break;
  }
  return members
    .filter((m) => !m.identity.isContainer) // groups added to a team are not people
    .map(({ identity }) => ({
      identityId: identity.id,
      name: identity.displayName,
      email: identity.uniqueName?.includes('@') ? identity.uniqueName : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The Azure DevOps identity with this email, or null. Answers are kept for an hour. */
async function findIdentity(config, email) {
  const key = email.toLowerCase();
  const known = people.get(key);
  if (known && known.expires > Date.now()) return known.id;
  const query = new URLSearchParams({ searchFilter: 'General', filterValue: email, queryMembership: 'None' });
  const { body } = await call(config, `_apis/identities?${query}&${API}`, { base: identityBase(config) });
  const id = body.value?.[0]?.id ?? null;
  people.set(key, { id, expires: Date.now() + HOUR });
  return id;
}

/**
 * A profile picture, fetched with the server's credentials so the browser never needs them.
 * Returns null when there is no such person or picture.
 */
export async function avatar(config, { id, email }) {
  try {
    const identityId = id ?? (await findIdentity(config, email));
    if (!identityId) return null;
    const cached = images.get(identityId);
    if (cached && cached.expires > Date.now()) return cached;

    const response = await fetch(`${config.orgUrl}/_api/_common/identityImage?id=${identityId}&size=2`, {
      headers: { Authorization: await authHeader(config) }, redirect: 'manual', signal: AbortSignal.timeout(15_000),
    });
    const type = response.headers.get('content-type')?.split(';')[0];
    // Only plain raster images: an SVG could carry script.
    if (!response.ok || !IMAGE_TYPES.has(type)) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MAX_IMAGE) return null;
    const image = { type, bytes, expires: Date.now() + HOUR };
    if (images.size > 500) images.clear();
    images.set(identityId, image);
    return image;
  } catch {
    return null;
  }
}
