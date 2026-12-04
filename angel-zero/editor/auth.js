// ANGELS ZERO — Fail-closed IP + password + HMAC-SHA256 session gate for /editor.
// Pure Web Standard APIs (Fetch + WebCrypto) for Cloudflare Pages Workers and Node tests.

export const COOKIE_NAME = 'az_editor_session';
export const SESSION_TTL_SEC = 4 * 3600;
export const MAX_PASSWORD_BYTES = 256;
export const MAX_TOKEN_BYTES = 1024;

const enc = new TextEncoder();

function toB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  try {
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function parseAllowedIps(raw) {
  if (typeof raw !== 'string') return new Set();
  return new Set(
    raw
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  );
}

// Eliminates length & timing leaks by comparing SHA-256 digests in constant time.
export async function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const da = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(a)));
  const db = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(b)));
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i] ^ db[i];
  return diff === 0;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

export async function signSessionToken({ ip, exp }, secret) {
  const payloadStr = JSON.stringify({ ip, exp });
  const payloadB64 = toB64Url(enc.encode(payloadStr));
  const key = await importHmacKey(secret);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64)));
  return `${payloadB64}.${toB64Url(sig)}`;
}

export async function verifySessionToken(token, { ip, secret, nowSec = Math.floor(Date.now() / 1000) }) {
  if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_BYTES) return { ok: false, reason: 'invalid_size' };
  const dot = token.indexOf('.');
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return { ok: false, reason: 'malformed' };
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (!fromB64Url(sigB64)) return { ok: false, reason: 'bad_sig_encoding' };

  const key = await importHmacKey(secret);
  const expectedSig = toB64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payloadB64))));
  if (!(await constantTimeEqual(sigB64, expectedSig))) return { ok: false, reason: 'bad_sig' };

  const payloadBytes = fromB64Url(payloadB64);
  if (!payloadBytes) return { ok: false, reason: 'bad_payload_encoding' };
  let payload = null;
  try {
    payload = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return { ok: false, reason: 'bad_payload_json' };
  }
  if (!payload || typeof payload.ip !== 'string' || typeof payload.exp !== 'number') {
    return { ok: false, reason: 'missing_claims' };
  }
  if (payload.ip !== ip) return { ok: false, reason: 'ip_mismatch' };
  if (!Number.isFinite(payload.exp) || payload.exp <= nowSec) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

export function buildSessionCookie(token, maxAgeSec = SESSION_TTL_SEC) {
  return `${COOKIE_NAME}=${token}; Path=/editor; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

function getCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return '';
}

function secHeaders(extra = {}) {
  return {
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-store',
    ...extra,
  };
}

function loginHtml(errMsg = '') {
  const errBlock = errMsg ? `<p style="color:#f87171;font-size:13px;margin:0 0 12px">${errMsg}</p>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>ANGELS ZERO // Director Gate</title></head>
<body style="margin:0;background:#07101b;color:#e2e8f0;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh">
<form method="POST" action="/editor/login" style="width:320px;padding:24px;background:#0d1b2a;border:1px solid #1e3a5f;border-radius:8px">
<h1 style="margin:0 0 8px;font-size:15px;letter-spacing:.08em;color:#38bdf8">DIRECTOR ACCESS</h1>
<p style="margin:0 0 14px;font-size:12px;color:#94a3b8">Authorized IP verified. Enter director passphrase.</p>
${errBlock}
<input name="password" type="password" autocomplete="current-password" required maxlength="${MAX_PASSWORD_BYTES}" style="width:100%;box-sizing:border-box;padding:10px;border-radius:5px;border:1px solid #334155;background:#07101b;color:#f8fafc;margin-bottom:12px" />
<button type="submit" style="width:100%;padding:10px;border:0;border-radius:5px;background:#0284c7;color:#fff;font-weight:600;cursor:pointer">Unlock Director</button>
</form></body></html>`;
}

export async function evaluateEditorRequest(request, env = {}, nowSec = Math.floor(Date.now() / 1000)) {
  const url = new URL(request.url);
  const path = url.pathname;

  // Fail closed when access configuration is absent
  const allowedIps = parseAllowedIps(env.EDITOR_ALLOWED_IPS);
  const expectedPass = env.EDITOR_PASSWORD;
  const secret = env.EDITOR_SESSION_SECRET;
  if (!allowedIps.size || typeof expectedPass !== 'string' || !expectedPass || typeof secret !== 'string' || secret.length < 16) {
    return {
      allow: false,
      response: new Response('Director access not configured.', {
        status: 503,
        headers: secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }),
      }),
    };
  }

  // Exact trusted edge IP check
  const ip = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (!ip || !allowedIps.has(ip)) {
    return {
      allow: false,
      response: new Response('Forbidden', {
        status: 403,
        headers: secHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }),
      }),
    };
  }

  // POST /editor/logout
  if (path === '/editor/logout' && request.method === 'POST') {
    return {
      allow: false,
      response: new Response(null, {
        status: 303,
        headers: secHeaders({
          Location: '/editor',
          'Set-Cookie': buildSessionCookie('', 0),
        }),
      }),
    };
  }

  // POST /editor/login
  if (path === '/editor/login' && request.method === 'POST') {
    let password = '';
    const ct = request.headers.get('Content-Type') || '';
    try {
      if (ct.includes('application/json')) {
        const body = await request.json();
        password = typeof body?.password === 'string' ? body.password : '';
      } else {
        const form = await request.formData();
        const v = form.get('password');
        password = typeof v === 'string' ? v : '';
      }
    } catch {
      return {
        allow: false,
        response: new Response(loginHtml('Malformed credentials.'), {
          status: 400,
          headers: secHeaders({ 'Content-Type': 'text/html; charset=utf-8' }),
        }),
      };
    }

    if (!password || enc.encode(password).length > MAX_PASSWORD_BYTES || !(await constantTimeEqual(password, expectedPass))) {
      return {
        allow: false,
        response: new Response(loginHtml('Invalid passphrase.'), {
          status: 401,
          headers: secHeaders({ 'Content-Type': 'text/html; charset=utf-8' }),
        }),
      };
    }

    const token = await signSessionToken({ ip, exp: nowSec + SESSION_TTL_SEC }, secret);
    return {
      allow: false,
      response: new Response(null, {
        status: 303,
        headers: secHeaders({
          Location: '/editor/',
          'Set-Cookie': buildSessionCookie(token, SESSION_TTL_SEC),
        }),
      }),
    };
  }

  // Verify session cookie for GET /editor and all /editor/* assets
  const token = getCookie(request, COOKIE_NAME);
  const v = await verifySessionToken(token, { ip, secret, nowSec });
  if (!v.ok) {
    const isPage = path === '/editor' || path === '/editor/' || path === '/editor/index.html';
    return {
      allow: false,
      response: new Response(isPage ? loginHtml() : 'Unauthorized', {
        status: 401,
        headers: secHeaders({
          'Content-Type': isPage ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8',
        }),
      }),
    };
  }

  return { allow: true, headers: secHeaders() };
}
