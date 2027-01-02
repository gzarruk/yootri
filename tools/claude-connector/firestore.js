/* One Firestore document, read and written with a service account over REST.

   Web Crypto only, so it runs on Cloudflare Workers and in Node alike. The path
   is fixed when the store is made: nothing a caller sends can reach another
   document. Every write names the version it was based on, and Firestore refuses
   it if the document has changed since. */

const SCOPE = 'https://www.googleapis.com/auth/datastore';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const utf8 = (s) => new TextEncoder().encode(s);

export async function buildJwt(sa, nowMs) {
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const iat = Math.floor(nowMs / 1000);
  const body = `${b64u(utf8(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))}.${b64u(utf8(JSON.stringify({
    iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600,
  })))}`;
  return `${body}.${b64u(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, utf8(body))))}`;
}

/** The document changed between the read and the write. Read it again and redo the change. */
export class StaleError extends Error {
  constructor() { super('The season changed while this was being saved. Read it again and retry.'); this.name = 'StaleError'; }
}

export function documentStore({ serviceAccount, uid, docId, fetchFn = (...a) => fetch(...a), now = Date.now }) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}` +
    `/databases/(default)/documents/users/${encodeURIComponent(uid)}/basic/${encodeURIComponent(docId)}`;
  let token = null;

  async function auth() {
    // Signing is the expensive step, so a token is reused until shortly before it expires.
    if (!token || token.until <= now()) {
      const res = await fetchFn(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await buildJwt(serviceAccount, now()),
        }).toString(),
      });
      const json = res.ok ? await res.json() : null;
      if (!json?.access_token) throw new Error(`Google refused the service account (HTTP ${res.status}).`);
      token = { value: json.access_token, until: now() + 50 * 60_000 };
    }
    return { authorization: `Bearer ${token.value}` };
  }

  return {
    /** `{ value, version }`, or null when there is no document yet. */
    async read() {
      const res = await fetchFn(url, { headers: await auth() });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Could not read from Firestore (HTTP ${res.status}).`);
      const doc = await res.json();
      return { value: JSON.parse(doc.fields?.data?.stringValue ?? 'null'), version: doc.updateTime };
    },
    /** `version` is what `read` gave, or null to create. Throws StaleError if that is no longer true. */
    async write(value, version) {
      const guard = version ? `currentDocument.updateTime=${encodeURIComponent(version)}` : 'currentDocument.exists=false';
      const res = await fetchFn(`${url}?${guard}`, {
        method: 'PATCH',
        headers: { ...(await auth()), 'content-type': 'application/json' },
        body: JSON.stringify({ fields: {
          data: { stringValue: JSON.stringify(value) }, updatedAt: { integerValue: String(now()) },
        } }),
      });
      if (!res.ok) {
        const status = (await res.json().catch(() => null))?.error?.status;
        if (['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED', 'NOT_FOUND'].includes(status)) throw new StaleError();
        throw new Error(`Could not write to Firestore (HTTP ${res.status}).`);
      }
    },
  };
}
