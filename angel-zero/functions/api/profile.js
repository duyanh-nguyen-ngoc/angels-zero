// Cloudflare Pages Function — optional anonymous pilot-record sync.
// Without the AZ_PROFILES KV binding it answers 503 { offline:true } and the
// client falls back to offline pilot codes with no console errors.
// New records are stored as { snapshot, secretHash }: a SHA-256 write token
// prevents a guessed sync ID from overwriting someone else's snapshot.
// Legacy plain-snapshot records stay plain forever: we refuse to upgrade an
// existing unauthenticated record to a secret-locked one (option (b)), so no
// caller can take over a known legacy ID by attaching a new secret. New creates
// always require a secret (body.secret or X-AZ-Secret).

const ID_RE = /^AZ-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
const MAX_BYTES = 16 * 1024, TTL_SECONDS = 365 * 24 * 60 * 60;
const RATE_SECONDS = 60, GET_MAX = 20, PUT_MAX = 10;
const PUBLIC_ORIGIN = 'https://angels-zero.pages.dev';

function cors(request) {
  const origin = request && request.headers.get('Origin');
  const allowed = !origin || origin === PUBLIC_ORIGIN || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  return {
    'Access-Control-Allow-Origin': allowed ? (origin || PUBLIC_ORIGIN) : PUBLIC_ORIGIN,
    'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-AZ-Secret',
    'Vary': 'Origin'
  };
}
const json = (body, status, request) => new Response(JSON.stringify(body), {
  status: status || 200,
  headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors(request))
});

function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local';
}
// Cloudflare KV enforces a minimum expirationTtl of 60 seconds in production.
async function rateLimited(kv, key, max) {
  const current = Number((await kv.get(key)) || '0');
  if (Number.isFinite(current) && current >= max) return true;
  await kv.put(key, String(Number.isFinite(current) ? current + 1 : 1), { expirationTtl: RATE_SECONDS });
  return false;
}

async function hashSecret(secret) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  let hex = '';
  for (const b of new Uint8Array(bytes)) hex += b.toString(16).padStart(2, '0');
  return hex;
}

export async function onRequest(context) {
  const { request, env } = context;
  const kv = env && env.AZ_PROFILES;
  if (!kv) return json({ offline: true }, 503, request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors(request) });
  }

  if (request.method === 'GET') {
    const id = String(new URL(request.url).searchParams.get('id') || '').toUpperCase();
    if (!ID_RE.test(id)) return json({ error: 'bad id' }, 400, request);
    try {
      if (await rateLimited(kv, `rate:profile:get:${clientIp(request)}`, GET_MAX)) {
        return json({ error: 'rate limited' }, 429, request);
      }
      const raw = await kv.get(`pilot:${id}`);
      if (!raw) return json({ error: 'not found' }, 404, request);
      const parsed = JSON.parse(raw);
      const wrapped = parsed && parsed.snapshot && parsed.secretHash ? parsed : null;
      const snapshot = wrapped ? wrapped.snapshot : parsed;   // legacy plain snapshot
      if (!snapshot || snapshot.v !== 1 || !snapshot.keys) return json({ error: 'corrupt record' }, 500, request);
      return json({ id, snapshot }, 200, request);             // never expose secretHash
    } catch (e) { return json({ error: 'corrupt record' }, 500, request); }
  }

  if (request.method === 'PUT') {
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400, request); }
    const id = String(body.id || '').toUpperCase();
    if (!ID_RE.test(id)) return json({ error: 'bad id' }, 400, request);
    const snap = body.snapshot;
    if (!snap || typeof snap !== 'object' || snap.v !== 1 || !snap.keys || typeof snap.keys !== 'object' || Array.isArray(snap.keys)) {
      return json({ error: 'bad snapshot' }, 400, request);
    }
    const text = JSON.stringify(snap);
    if (new TextEncoder().encode(text).length > MAX_BYTES) return json({ error: 'payload too large' }, 413, request);

    const secret = String(body.secret || request.headers.get('X-AZ-Secret') || '');
    if (secret.length > 128) return json({ error: 'bad secret' }, 400, request);
    const key = `pilot:${id}`;
    try {
      if (await rateLimited(kv, `rate:profile:put:${clientIp(request)}`, PUT_MAX)) {
        return json({ error: 'rate limited' }, 429, request);
      }
      let existing = null;
      try { existing = JSON.parse((await kv.get(key)) || 'null'); } catch (e) { existing = null; }
      const existingHash = existing && existing.secretHash ? existing.secretHash : null;
      if (existingHash) {
        // Existing locked record: the secret must match.
        if (!secret || await hashSecret(secret) !== existingHash) return json({ error: 'forbidden' }, 403, request);
        await kv.put(key, JSON.stringify({ snapshot: snap, secretHash: existingHash }), { expirationTtl: TTL_SECONDS });
      } else if (existing) {
        // Legacy plain record: keep it plain — never attach a secretHash after the fact.
        await kv.put(key, text, { expirationTtl: TTL_SECONDS });
      } else {
        // New record: require a write secret so the ID cannot be guessed and claimed later.
        if (!secret) return json({ error: 'bad secret' }, 400, request);
        await kv.put(key, JSON.stringify({ snapshot: snap, secretHash: await hashSecret(secret) }), { expirationTtl: TTL_SECONDS });
      }
      return json({ ok: true, id }, 200, request);
    } catch (e) { return json({ error: 'storage error' }, 500, request); }
  }

  return json({ error: 'method not allowed' }, 405, request);
}
