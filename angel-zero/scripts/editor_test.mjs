// ANGELS ZERO — Deterministic Unit, Auth, and Playwright Browser Tests for /editor.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SCHEMA_ID,
  DOCUMENT_VERSION,
  MAX_DOC_BYTES,
  cloneDocument,
  validateDocument,
  createHistory,
  diffAgainstProduction,
  loadLocalDraft,
  saveLocalDraft,
  exportProposalJson,
} from '../editor/document.js';
import { THEATRES, buildProductionDocument } from '../editor/adapter.js';
import {
  COOKIE_NAME,
  parseAllowedIps,
  _signSessionToken,
  verifySessionToken,
  evaluateEditorRequest,
} from '../editor/auth.js';

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(SRC_ROOT, 'dist');
const PORT = Number(process.env.EDITOR_TEST_PORT) || 8793;

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  PASS  ${name}`);
    });
}

console.log('[EDITOR_TEST] Running unit + auth tests...');

await test('Production-to-document coverage across all 4 theatres & shipped assets', () => {
  for (const th of THEATRES) {
    const { doc, manifest, zones, bounds } = buildProductionDocument(th);
    assert.equal(doc.schema, SCHEMA_ID);
    assert.equal(doc.version, DOCUMENT_VERSION);
    assert.equal(doc.theatre, th);
    assert.ok(doc.entities.length >= 1, `${th} has entities`);
    assert.ok(Object.keys(zones).length >= 1, `${th} has zones`);
    assert.ok(bounds.maxX > bounds.minX && bounds.maxZ > bounds.minZ);
    const v = validateDocument(doc, manifest);
    assert.equal(v.ok, true, `${th} valid: ${v.errors?.join('; ')}`);
    for (const e of doc.entities) {
      assert.equal(e.position.y, 0, `${e.id} flat-plane y===0`);
      const diskPath = path.join(SRC_ROOT, e.assetPath);
      assert.ok(fs.existsSync(diskPath), `Shipped asset exists on disk: ${e.assetPath}`);
    }
  }
});

await test('Schema validation: flat-plane enforcement, bounds, duplicates, manifest & enemy ranges', () => {
  const { doc, manifest } = buildProductionDocument('STRAIT');

  // Nonzero Y rejected (never silently flattened)
  const badY = cloneDocument(doc);
  badY.entities[0].position.y = 12;
  assert.equal(validateDocument(badY, manifest).ok, false);

  // Wrong schema / version
  const badSchema = cloneDocument(doc);
  badSchema.schema = 'wrong.schema';
  assert.equal(validateDocument(badSchema, manifest).ok, false);
  const badVer = cloneDocument(doc);
  badVer.version = 99;
  assert.equal(validateDocument(badVer, manifest).ok, false);

  // Out of bounds + NaN
  const badCoord = cloneDocument(doc);
  badCoord.entities[0].position.x = 999999;
  assert.equal(validateDocument(badCoord, manifest).ok, false);
  const badNan = cloneDocument(doc);
  badNan.entities[0].facing = Number.NaN;
  assert.equal(validateDocument(badNan, manifest).ok, false);

  // Duplicate ID
  const dup = cloneDocument(doc);
  dup.entities.push(cloneDocument(dup.entities[0]));
  assert.equal(validateDocument(dup, manifest).ok, false);

  // Unknown kind / manifest mismatch
  const badKind = cloneDocument(doc);
  badKind.entities[0].kind = 'mystery_box';
  assert.equal(validateDocument(badKind, manifest).ok, false);
  const missingEnt = cloneDocument(doc);
  missingEnt.entities.pop();
  assert.equal(validateDocument(missingEnt, manifest).ok, false);

  // Enemy setting range check
  const enemy = doc.entities.find(e => e.kind === 'enemy_ship');
  assert.ok(enemy);
  const badEnemy = cloneDocument(doc);
  badEnemy.entities.find(e => e.id === enemy.id).settings.aggroRadius = 10; // below 500
  assert.equal(validateDocument(badEnemy, manifest).ok, false);

  // Oversized doc
  const big = cloneDocument(doc);
  big.entities[0].label = 'x'.repeat(MAX_DOC_BYTES + 10);
  assert.equal(validateDocument(big, manifest).ok, false);
});

await test('History undo/redo, redo clear on new edit, local draft restore/reject, export/diff', () => {
  const { doc, manifest } = buildProductionDocument('ARCHIPELAGO');
  const hist = createHistory(doc, doc);
  const d1 = cloneDocument(doc);
  d1.entities[0].position.x += 200;
  hist.commit(d1);
  assert.equal(hist.canUndo, true);
  assert.equal(hist.diffCount, 1);

  const d2 = cloneDocument(hist.current);
  d2.entities[0].position.z -= 300;
  hist.commit(d2);
  assert.equal(hist.undoCount, 2);

  const u1 = hist.undo();
  assert.equal(u1.entities[0].position.z, doc.entities[0].position.z);
  assert.equal(hist.canRedo, true);

  // New edit clears redo history
  const d3 = cloneDocument(hist.current);
  d3.entities[0].facing = 0.5;
  hist.commit(d3);
  assert.equal(hist.canRedo, false);

  // Mock storage
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
  saveLocalDraft(storage, hist.current);
  const restored = loadLocalDraft(storage, 'ARCHIPELAGO', manifest);
  assert.equal(restored.restored, true);
  assert.equal(restored.doc.entities[0].facing, 0.5);

  // Invalid local draft ignored
  storage.setItem('az_map_editor_draft_v1:ARCHIPELAGO', '{"bad":true}');
  const badRestored = loadLocalDraft(storage, 'ARCHIPELAGO', manifest);
  assert.equal(badRestored.restored, false);
  assert.ok(badRestored.reason.includes('production source'));

  const diffs = diffAgainstProduction(doc, hist.current);
  assert.equal(diffs.length, 1);
  const exp = exportProposalJson(hist.current, doc, manifest);
  assert.equal(exp.ok, true);
  assert.equal(exp.diffCount, 1);
});

await test('Access gate: fail-closed config, exact IP, constant-time password, HMAC IP-bound cookie, expiry & logout', async () => {
  const env = {
    EDITOR_ALLOWED_IPS: '203.0.113.10, 198.51.100.7',
    EDITOR_PASSWORD: 'correct-horse-battery-staple',
    EDITOR_SESSION_SECRET: 'super-secret-hmac-signing-key-32bytes!',
  };
  assert.equal(parseAllowedIps(env.EDITOR_ALLOWED_IPS).has('203.0.113.10'), true);
  assert.equal(parseAllowedIps(env.EDITOR_ALLOWED_IPS).has('203.0.113.1'), false); // exact match, no prefix

  // Missing config fails closed (503)
  const rMissing = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor', { headers: { 'CF-Connecting-IP': '203.0.113.10' } }), {});
  assert.equal(rMissing.allow, false);
  assert.equal(rMissing.response.status, 503);

  // Denied IP (403)
  const rIp = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor', { headers: { 'CF-Connecting-IP': '203.0.113.11' } }), env);
  assert.equal(rIp.allow, false);
  assert.equal(rIp.response.status, 403);

  // Unauthorized GET never serves editor canvas/app
  const rNoAuth = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/', { headers: { 'CF-Connecting-IP': '203.0.113.10' } }), env);
  assert.equal(rNoAuth.allow, false);
  assert.equal(rNoAuth.response.status, 401);
  const noAuthBody = await rNoAuth.response.text();
  assert.equal(noAuthBody.includes('app.js'), false);
  assert.equal(noAuthBody.includes('<canvas'), false);
  assert.equal(rNoAuth.response.headers.get('X-Robots-Tag'), 'noindex, nofollow');

  // Wrong password -> 401
  const rWrongPw = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/login', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'wrong' }),
  }), env);
  assert.equal(rWrongPw.allow, false);
  assert.equal(rWrongPw.response.status, 401);

  // Oversized password -> 401
  const rBigPw = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/login', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'a'.repeat(300) }),
  }), env);
  assert.equal(rBigPw.allow, false);
  assert.equal(rBigPw.response.status, 401);

  // Valid login sets HttpOnly, Secure, SameSite=Strict cookie
  const now = 1_700_000_000;
  const rOk = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/login', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.10', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: env.EDITOR_PASSWORD }),
  }), env, now);
  assert.equal(rOk.response.status, 303);
  const setCookie = rOk.response.headers.get('Set-Cookie') || '';
  assert.ok(setCookie.includes(`${COOKIE_NAME}=`));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('SameSite=Strict'));
  const token = setCookie.split(';')[0].split('=')[1];

  // Valid token passes for same IP before expiry
  const rPass = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/', {
    headers: { 'CF-Connecting-IP': '203.0.113.10', Cookie: `${COOKIE_NAME}=${token}` },
  }), env, now + 60);
  assert.equal(rPass.allow, true);

  // Wrong IP with valid token rejected
  assert.equal((await verifySessionToken(token, { ip: '198.51.100.7', secret: env.EDITOR_SESSION_SECRET, nowSec: now + 60 })).ok, false);
  // Wrong secret rejected
  assert.equal((await verifySessionToken(token, { ip: '203.0.113.10', secret: 'other-secret-key-at-least-32-bytes!', nowSec: now + 60 })).ok, false);
  // Expired token rejected
  assert.equal((await verifySessionToken(token, { ip: '203.0.113.10', secret: env.EDITOR_SESSION_SECRET, nowSec: now + 999999 })).ok, false);
  // Malformed token rejected
  assert.equal((await verifySessionToken('not.a.valid.token', { ip: '203.0.113.10', secret: env.EDITOR_SESSION_SECRET, nowSec: now })).ok, false);

  // Logout clears cookie
  const rOut = await evaluateEditorRequest(new Request('https://angels-zero.pages.dev/editor/logout', {
    method: 'POST',
    headers: { 'CF-Connecting-IP': '203.0.113.10' },
  }), env, now);
  assert.equal(rOut.response.status, 303);
  assert.ok((rOut.response.headers.get('Set-Cookie') || '').includes('Max-Age=0'));
});

// ---- 2. Playwright Browser Verification against dist/ ----
console.log('[EDITOR_TEST] Running Playwright browser verification against dist/...');

const { chromium } = await import('playwright');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const serveRoot = fs.existsSync(path.join(DIST_ROOT, 'editor', 'index.html')) ? DIST_ROOT : SRC_ROOT;
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  let filePath = path.join(serveRoot, urlPath === '/editor' || urlPath === '/editor/' ? 'editor/index.html' : urlPath);
  if (!filePath.startsWith(serveRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404); res.end('Not found'); return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--no-sandbox'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

  await page.goto(`http://127.0.0.1:${PORT}/editor/index.html`, { waitUntil: 'networkidle' });

  await test('Browser: boot, Draft-only badge, lifecycle banner, 0 console errors', async () => {
    const badge = await page.textContent('#draftBadge');
    assert.ok(badge.includes('DRAFT ONLY'));
    const life = await page.textContent('#lifecycleText');
    assert.ok(life.includes('production source -> editor document'));
    assert.equal(errors.length, 0, `Console errors: ${errors.join('; ')}`);
  });

  await test('Browser: outliner search, layer toggle, selection & focus (never zooms out)', async () => {
    await page.fill('#searchInput', 'ARCHIPELAGO AFB');
    const filteredCount = await page.locator('#outlinerList .ent-btn').count();
    assert.equal(filteredCount, 1);
    await page.fill('#searchInput', '');

    // Toggle runway layer off/on
    const layerCb = page.locator('#layersList input[data-kind="runway"]');
    await layerCb.uncheck();
    await layerCb.check();

    // Select entity and zoom in closer, then re-focus and ensure zoom never decreases
    await page.evaluate(() => window.__azEditor.selectEntity('AIR_SUPERIORITY_wave_0'));
    const z1 = await page.evaluate(() => window.__azEditor.getView().zoom);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, -600);
    await page.waitForTimeout(80);
    const zCloser = await page.evaluate(() => window.__azEditor.getView().zoom);
    assert.ok(zCloser > z1, 'Wheel zoomed closer');
    await page.evaluate(() => window.__azEditor.selectEntity('AIR_SUPERIORITY_wave_0'));
    const zAfterFocus = await page.evaluate(() => window.__azEditor.getView().zoom);
    assert.ok(zAfterFocus >= zCloser - 1e-6, 'Focus never zoomed out');
  });

  await test('Browser: pointer drag with snap (100m), atomic undo & redo', async () => {
    await page.selectOption('#snapSel', '100');
    const entBefore = await page.evaluate(() => {
      const d = window.__azEditor.getDocument();
      return d.entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0');
    });
    // Center of viewport is now focused on AIR_SUPERIORITY_wave_0
    const box = await page.locator('#viewport').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 80, cy - 60, { steps: 6 });
    await page.mouse.up();

    const histAfterDrag = await page.evaluate(() => window.__azEditor.getHistory());
    assert.equal(histAfterDrag.undo, 1, 'Drag produced 1 atomic undo entry');
    const entAfter = await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0'));
    assert.equal(Math.abs(entAfter.position.x % 100), 0);
    assert.equal(Math.abs(entAfter.position.z % 100), 0);
    assert.notEqual(entAfter.position.x, entBefore.position.x);

    await page.click('#undoBtn');
    const entUndone = await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0'));
    assert.equal(entUndone.position.x, entBefore.position.x);

    await page.click('#redoBtn');
    const entRedone = await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0'));
    assert.equal(entRedone.position.x, entAfter.position.x);
  });

  await test('Browser: inspector edits, overlay toggle, local restore, invalid draft recovery, import/export & reset', async () => {
    await page.fill('#insAggro', '12500');
    await page.locator('#insAggro').dispatchEvent('change');
    const aggro = await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0').settings.aggroRadius);
    assert.equal(aggro, 12500);

    await page.locator('#legend input[data-ov="aggro"]').uncheck();
    await page.locator('#legend input[data-ov="aggro"]').check();

    // Local draft persistence across reload
    await page.reload({ waitUntil: 'networkidle' });
    const reloadedAggro = await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0').settings.aggroRadius);
    assert.equal(reloadedAggro, 12500);

    // Invalid import rejected
    const badOk = await page.evaluate(() => window.__azEditor.importJsonString('{"schema":"bad"}'));
    assert.equal(badOk, false);
    const stText = await page.textContent('#statusMsg');
    assert.ok(stText.includes('Import rejected'));

    // Valid export proposal
    const exp = await page.evaluate(() => window.__azEditor.exportJsonResult());
    assert.equal(exp.ok, true);
    assert.ok(exp.diffCount >= 1);

    // Reset modal: cancel keeps draft, confirm resets
    await page.click('#resetBtn');
    await page.click('#resetCancelBtn');
    assert.equal(await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0').settings.aggroRadius), 12500);
    await page.click('#resetBtn');
    await page.click('#resetConfirmBtn');
    assert.equal(await page.evaluate(() => window.__azEditor.getDocument().entities.find(e => e.id === 'AIR_SUPERIORITY_wave_0').settings.aggroRadius), 11000);

    // Invalid localStorage draft recovery on reload
    await page.evaluate(() => localStorage.setItem('az_map_editor_draft_v1:ARCHIPELAGO', '{corrupt'));
    await page.reload({ waitUntil: 'networkidle' });
    const recMsg = await page.textContent('#statusMsg');
    assert.ok(recMsg.includes('loaded production source'));
  });

  await test('Browser: narrow/mobile viewport layout (430x844) & clean dispose', async () => {
    await page.setViewportSize({ width: 430, height: 844 });
    await page.waitForTimeout(80);
    const viewBox = await page.locator('#viewport').boundingBox();
    assert.ok(viewBox.width > 300 && viewBox.height > 200);
    await page.evaluate(() => window.__azEditor.dispose());
    assert.equal(errors.length, 0, `Unexpected console errors: ${errors.join('; ')}`);
  });
} finally {
  await browser.close();
  server.close();
}

console.log(`[EDITOR_TEST] All ${passed} checks passed.`);
