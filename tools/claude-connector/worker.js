/* yootri's Claude connector: a Cloudflare Worker that lets the owner's own Claude
   apps read and change their season. One account, one document, one secret key.

   It logs nothing. Secrets (set with `wrangler secret put`, never in this repo):
   CONNECTOR_KEY, OWNER_UID, SERVICE_ACCOUNT (the key file's JSON). */

import { handleMessage } from './mcp.js';
import { documentStore } from './firestore.js';
import { trialTools } from './trial-tools.js';

const MAX_BODY = 256 * 1024;
const MIN_KEY = 32;
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

/** Compared as hashes, so how long it takes says nothing about the key. */
async function sameKey(given, expected) {
  const hash = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

let cached = null; // the store holds Google's token, so it is kept between requests
function storeFor(env) {
  if (cached?.env !== env.SERVICE_ACCOUNT) {
    cached = {
      env: env.SERVICE_ACCOUNT,
      store: documentStore({ serviceAccount: JSON.parse(env.SERVICE_ACCOUNT), uid: env.OWNER_UID, docId: 'trial' }),
    };
  }
  return cached.store;
}

export async function handle(request, env, { store } = {}) {
  if (new URL(request.url).pathname !== '/mcp') return json({ error: 'Not found' }, 404);
  // A missing or short key is a set-up mistake. Refuse everything rather than run open.
  if (!env.CONNECTOR_KEY || env.CONNECTOR_KEY.length < MIN_KEY || !env.OWNER_UID) return json({ error: 'Not configured' }, 503);
  const given = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!(await sameKey(given, env.CONNECTOR_KEY))) return json({ error: 'Unauthorized' }, 401, { 'www-authenticate': 'Bearer' });
  if (!store && !env.SERVICE_ACCOUNT) return json({ error: 'Not configured: SERVICE_ACCOUNT is missing' }, 503);
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, { allow: 'POST' });

  const body = await request.text();
  if (body.length > MAX_BODY) return json({ error: 'Too large' }, 413);
  let msg;
  try { msg = JSON.parse(body); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not valid JSON.' } }, 400); }

  const reply = await handleMessage(msg, {
    tools: trialTools(store ?? storeFor(env)),
    info: { name: 'yootri', version: '0.1.0' },
  });
  return reply ? json(reply) : new Response(null, { status: 202 });
}

export default { fetch: (request, env) => handle(request, env) };
