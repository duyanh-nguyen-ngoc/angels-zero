// Cloudflare Pages middleware — gates /editor and /editor/* with fail-closed IP + HMAC session.
// All gameplay routes (/, /assets/*, /api/*) pass through untouched.

import { evaluateEditorRequest } from '../editor/auth.js';

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.pathname !== '/editor' && !url.pathname.startsWith('/editor/')) {
    return context.next();
  }

  const verdict = await evaluateEditorRequest(context.request, context.env || {});
  if (!verdict.allow) return verdict.response;

  const res = await context.next();
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(verdict.headers)) {
    out.headers.set(k, v);
  }
  return out;
}
