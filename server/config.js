import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { AppError } from './errors.js';

const ENV_FILE = new URL('../.env', import.meta.url);
const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** Read on every check, so edits to .env apply without a restart. */
export async function loadConfig() {
  let values = {};
  try {
    values = parseEnv(await readFile(ENV_FILE, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return parseConfig(values);
}

export function parseConfig(values) {
  const auth = values.ADO_AUTH?.trim() || 'pat';
  const rawUrl = values.ADO_ORG_URL?.trim() ?? '';
  const pat = values.ADO_PAT?.trim() ?? '';

  if (!['pat', 'azure-cli'].includes(auth)) {
    throw new AppError('bad_config', 'The sign-in method is not recognized.', 'Set ADO_AUTH to "pat" or "azure-cli" in .env.');
  }
  const missing = [];
  if (!rawUrl) missing.push('ADO_ORG_URL');
  if (auth === 'pat' && !pat) missing.push('ADO_PAT');
  if (missing.length) {
    throw new AppError('not_configured', 'Azure DevOps is not set up yet.', `Fill in ${missing.join(' and ')} in .env, then check again.`);
  }
  return { auth, pat, ...parseOrgUrl(rawUrl) };
}

/** Only Microsoft hosts are accepted, so a typo can't send the token elsewhere. */
function parseOrgUrl(raw) {
  const invalid = new AppError('bad_config', 'The organization URL is not valid.', 'ADO_ORG_URL should look like https://dev.azure.com/your-organization.');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalid;
  }
  const first = url.pathname.split('/').filter(Boolean)[0];
  const local = LOCAL_HOSTS.includes(url.hostname); // the demo and the tests
  if (url.protocol !== 'https:' && !local) throw invalid;

  if (url.hostname.endsWith('.visualstudio.com')) {
    return { orgUrl: url.origin, orgName: url.hostname.split('.')[0] };
  }
  if ((url.hostname !== 'dev.azure.com' && !local) || !first) throw invalid;
  return { orgUrl: `${url.origin}/${first}`, orgName: decodeURIComponent(first) };
}
