import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const run = promisify(exec);
const ADO_RESOURCE = '499b84ac-1321-427f-aa17-267ca6975798'; // Azure DevOps in Microsoft Entra
const EXPIRY_MARGIN_MS = 5 * 60_000;
let cached;

/** The only place that knows how we sign in. Add new methods here. */
export async function authHeader(config) {
  if (config.auth === 'pat') {
    return `Basic ${Buffer.from(`:${config.pat}`).toString('base64')}`;
  }
  return `Bearer ${await azureCliToken()}`;
}

async function azureCliToken() {
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return cached.token;
  try {
    // Runs through a shell because az is a .cmd file on Windows. The command is constant.
    const { stdout } = await run(`az account get-access-token --resource ${ADO_RESOURCE} -o json`, { timeout: 30_000, windowsHide: true });
    const result = JSON.parse(stdout);
    cached = { token: result.accessToken, expiresAt: Number(result.expires_on) * 1000 || 0 };
    return cached.token;
  } catch {
    throw new AppError('cli_failed', 'Azure CLI could not provide a token.', 'Check that Azure CLI is installed, run "az login", then check again.');
  }
}
