import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { handle } from '../tools/claude-connector/worker.js';
import { buildJwt, documentStore, StaleError } from '../tools/claude-connector/firestore.js';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { client_email: 'bot@example.test', project_id: 'demo', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const KEY = 'k'.repeat(40);
const ENV = { CONNECTOR_KEY: KEY, OWNER_UID: 'owner', SERVICE_ACCOUNT: JSON.stringify(SA) };

/* A Firestore that enforces the same version precondition the real one does. */
function fakeFirestore() {
  const state = { doc: null, n: 0, urls: [], tokens: 0 };
  const res = (status, body) => new Response(JSON.stringify(body), { status });
  state.fetchFn = async (url, init = {}) => {
    if (url.includes('oauth2')) { state.tokens++; return res(200, { access_token: 't' }); }
    const u = new URL(url);
    state.urls.push(u.pathname);
    if (!init.method) return state.doc ? res(200, state.doc) : res(404, {});
    const want = u.searchParams.get('currentDocument.updateTime');
    if (want ? state.doc?.updateTime !== want : state.doc) return res(want ? 400 : 409, { error: { status: want ? 'FAILED_PRECONDITION' : 'ALREADY_EXISTS' } });
    state.doc = { ...JSON.parse(init.body), updateTime: `v${++state.n}` };
    return res(200, state.doc);
  };
  return state;
}
const storeOn = (fs, extra = {}) => documentStore({ serviceAccount: SA, uid: 'owner', docId: 'trial', fetchFn: fs.fetchFn, ...extra });
const post = (body, { key = KEY, path = '/mcp', method = 'POST' } = {}) => new Request(`https://x.test${path}`, {
  method, headers: key ? { authorization: `Bearer ${key}` } : {}, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
});
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

test('connector: no key, a wrong key or a badly configured server is refused before anything is read', async () => {
  const fs = fakeFirestore();
  const store = storeOn(fs);
  assert.equal((await handle(post(rpc('tools/list'), { key: null }), ENV, { store })).status, 401);
  assert.equal((await handle(post(rpc('tools/list'), { key: 'nope' }), ENV, { store })).status, 401);
  for (const env of [{ ...ENV, CONNECTOR_KEY: undefined }, { ...ENV, CONNECTOR_KEY: 'short' }, { ...ENV, OWNER_UID: '' }]) {
    assert.equal((await handle(post(rpc('tools/list'), { key: env.CONNECTOR_KEY ?? 'undefined' }), env, { store })).status, 503);
  }
  assert.equal((await handle(post(rpc('tools/list')), { ...ENV, SERVICE_ACCOUNT: undefined })).status, 503);
  assert.equal(fs.urls.length + fs.tokens, 0);
});

test('connector: other paths, methods, bad JSON and notifications', async () => {
  assert.equal((await handle(post('{}', { path: '/' }), ENV)).status, 404);
  assert.equal((await handle(post(null, { method: 'GET' }), ENV)).status, 405);
  assert.equal((await handle(post('{nope'), ENV)).status, 400);
  assert.equal((await handle(post({ jsonrpc: '2.0', method: 'notifications/initialized' }), ENV)).status, 202);
});

test('connector: initialize, list, write, read', async () => {
  const fs = fakeFirestore();
  const call = async (body) => (await handle(post(body), ENV, { store: storeOn(fs) })).json();
  const init = await call(rpc('initialize', { protocolVersion: '2025-06-18' }));
  assert.equal(init.result.protocolVersion, '2025-06-18');
  const { result } = await call(rpc('tools/list'));
  assert.deepEqual(result.tools.map((t) => t.name), ['read_trial_note', 'write_trial_note', 'test_full_season']);
  assert.ok(result.tools.every((t) => !('run' in t)));
  await call(rpc('tools/call', { name: 'write_trial_note', arguments: { note: 'hello' } }));
  const read = await call(rpc('tools/call', { name: 'read_trial_note' }));
  assert.match(read.result.content[0].text, /hello/);
  for (let i = 0; i < 2; i++) { // the first run makes the season, the second reads it back
    const big = JSON.parse((await call(rpc('tools/call', { name: 'test_full_season' }))).result.content[0].text);
    assert.ok(big.sessions > 300 && big.rowsAccepted === big.rowsChecked && big.rowsChecked > 20, JSON.stringify(big));
  }
  assert.match((await call(rpc('tools/call', { name: 'read_trial_note' }))).result.content[0].text, /hello/);
  const bad = await call(rpc('tools/call', { name: 'write_trial_note', arguments: { note: 7 } }));
  assert.equal(bad.result.isError, true);
  assert.equal((await call(rpc('tools/call', { name: 'nope' }))).error.code, -32602);
});

test('firestore: one fixed document, a reused token, and a stale write refused', async () => {
  const fs = fakeFirestore();
  const store = storeOn(fs);
  assert.equal(await store.read(), null);
  await store.write({ a: 1 }, null);
  const { version } = await store.read();
  await store.write({ a: 2 }, version);
  await assert.rejects(store.write({ a: 3 }, version), StaleError);
  await assert.rejects(store.write({ a: 4 }, null), StaleError);
  assert.deepEqual((await store.read()).value, { a: 2 });
  assert.deepEqual([...new Set(fs.urls)], ['/v1/projects/demo/databases/(default)/documents/users/owner/basic/trial']);
  assert.equal(fs.tokens, 1);
});

test('firestore: the service account signature is valid', async () => {
  const jwt = await buildJwt(SA, 1_800_000_000_000);
  const [h, b, sig] = jwt.split('.');
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, sig, 'base64url'));
});
