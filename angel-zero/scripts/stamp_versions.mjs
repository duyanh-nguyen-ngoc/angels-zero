// Content-hash version stamper & modulepreload generator for ANGELS ZERO.
// Usage:
//   node angel-zero/scripts/stamp_versions.mjs          (rewrite ?v= tags + modulepreload)
//   node angel-zero/scripts/stamp_versions.mjs --check  (exit 1 if anything is out of date)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

function sha8(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
}

function sha8Text(str) {
  return sha8(Buffer.from(str.replace(/\r\n/g, '\n'), 'utf8'));
}

function listFiles(dir, exts, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) listFiles(p, exts, out);
    else if (exts.some(e => ent.name.endsWith(e))) out.push(p);
  }
  return out;
}

function hashFile(rel) {
  return sha8(fs.readFileSync(path.join(ROOT, rel)));
}

// Compute combined SHA-1 across all SFX MP3s (sorted by relative path).
function hashSfxDir() {
  const sfxFiles = listFiles(path.join(ROOT, 'assets', 'sfx'), ['.mp3']).sort();
  const h = crypto.createHash('sha1');
  for (const f of sfxFiles) {
    h.update(path.relative(ROOT, f).replace(/\\/g, '/'));
    h.update(fs.readFileSync(f));
  }
  return h.digest('hex').slice(0, 8);
}

// Combined SHA-1 across all terrain pack files (sorted by relative path), same
// pattern as the SFX hash. Both hard-coded terrain tags in index.html follow it.
function hashTerrainDir() {
  const files = listFiles(path.join(ROOT, 'assets', 'terrain'), ['.bin', '.json']).sort();
  const h = crypto.createHash('sha1');
  for (const f of files) {
    h.update(path.relative(ROOT, f).replace(/\\/g, '/'));
    h.update(fs.readFileSync(f));
  }
  return h.digest('hex').slice(0, 8);
}

const srcFiles = listFiles(path.join(ROOT, 'src'), ['.js']).map(p => path.relative(ROOT, p).replace(/\\/g, '/')).sort();
const assetGlbs = [
  'assets/angels_zero_jet.glb',
  'assets/angels_zero_f22.glb',
  'assets/f22_cockpit.glb',
  'assets/models/uss_enterprise.glb',
];
const _vendorAddons = [
  'vendor/three/build/three.module.min.js',
  'vendor/three/examples/jsm/environments/RoomEnvironment.js',
  'vendor/three/examples/jsm/libs/meshopt_decoder.module.js',
  'vendor/three/examples/jsm/loaders/GLTFLoader.js',
  'vendor/three/examples/jsm/postprocessing/EffectComposer.js',
  'vendor/three/examples/jsm/postprocessing/MaskPass.js',
  'vendor/three/examples/jsm/postprocessing/OutputPass.js',
  'vendor/three/examples/jsm/postprocessing/Pass.js',
  'vendor/three/examples/jsm/postprocessing/RenderPass.js',
  'vendor/three/examples/jsm/postprocessing/ShaderPass.js',
  'vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js',
  'vendor/three/examples/jsm/shaders/CopyShader.js',
  'vendor/three/examples/jsm/shaders/LuminosityHighPassShader.js',
  'vendor/three/examples/jsm/shaders/OutputShader.js',
  'vendor/three/examples/jsm/utils/BufferGeometryUtils.js',
];

// Bottom-up stamp: src/*.js files import other src/*.js files, so stamp src/*.js in passes
// until their hashes stabilize, then stamp index.html.
const sfxHash = hashSfxDir();
const terrainHash = hashTerrainDir();
const glbHashes = Object.fromEntries(assetGlbs.map(g => [g, hashFile(g)]));

function rewriteContent(relFile, text, srcHashes) {
  const isRoot = relFile === 'index.html';
  // 1. Rewrite ./x.js?v=... or ./src/x.js?v=...
  let out = text.replace(/(['"])(\.\/(?:src\/)?[A-Za-z0-9_/-]+\.js)\?v=[A-Za-z0-9_-]+\1/g, (m, q, spec) => {
    const clean = spec.replace(/^\.\//, '');
    const srcRel = clean.startsWith('src/') ? clean : (isRoot ? clean : 'src/' + clean);
    const h = srcHashes[srcRel];
    return h ? `${q}${spec}?v=${h}${q}` : m;
  });
  // 2. Rewrite assets/...glb?v=...
  out = out.replace(/(['"])(assets\/[A-Za-z0-9_/-]+\.glb)\?v=[A-Za-z0-9_-]+\1/g, (m, q, spec) => {
    const h = glbHashes[spec];
    return h ? `${q}${spec}?v=${h}${q}` : m;
  });
  // 3. Rewrite the two hard-coded terrain tags in index.html.
  if (isRoot) {
    out = out.replace(/(tQ = '\?v=)[A-Za-z0-9_-]+(')/, `$1${terrainHash}$2`);
    out = out.replace(/(const TERRAIN_PACK_TAG = ')[A-Za-z0-9_-]+(')/, `$1${terrainHash}$2`);
  }
  // 4. Rewrite audio.js SFX ver default
  if (relFile === 'src/audio.js') {
    out = out.replace(/(function preload\(base = 'assets\/sfx\/', onProgress, ver = ')[A-Za-z0-9_-]+('\))/, `$1${sfxHash}$2`);
  }
  return out;
}

const origContents = new Map();
origContents.set('index.html', fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
for (const f of srcFiles) origContents.set(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));

const working = new Map(origContents);
let srcHashes = {};
for (let pass = 0; pass < 4; pass++) {
  for (const f of srcFiles) srcHashes[f] = sha8Text(working.get(f));
  let changed = false;
  for (const f of srcFiles) {
    const next = rewriteContent(f, working.get(f), srcHashes);
    if (next !== working.get(f)) { working.set(f, next); changed = true; }
  }
  if (!changed) break;
}
for (const f of srcFiles) srcHashes[f] = sha8Text(working.get(f));

// Build modulepreload block for index.html (preserve host/git EOL style)
const htmlOrig = working.get('index.html');
const htmlEol = htmlOrig.includes('\r\n') ? '\r\n' : '\n';
const preloadLines = ['<!-- MODULEPRELOAD:START -->'];
// Only preload modules free of bare 'three' specifiers; cached modulepreload links on
// reload can evaluate before <script type="importmap"> and throw on bare specifiers.
preloadLines.push('<link rel="modulepreload" href="./vendor/three/build/three.module.min.js" />');
// Lazy chunks stay out of the preload block: terrain worker + patchnotes
// (99 KB, dynamic-imported on modal open since v1.3.2). freeflight/training/
// cockpit modules already skip via the bare-'three' rule below. The Manhattan
// city modules only load for SKYLINE_DUEL sorties (like patchnotes, they stay
// out of every other boot's preload budget — and the index line ratchet).
const LAZY_PRELOAD_SKIP = new Set(['src/terrain_worker.js', 'src/patchnotes.js',
  'src/city_pack.js', 'src/city_collider.js', 'src/city_renderer.js', 'src/theatres/manhattan.js', 'src/urban_ai.js',
  'src/harbor_city_gen.js', 'src/city_building_kit.js', 'src/city_landmarks.js', 'src/cloud_volume.js', 'src/ocean_spectrum.js', 'src/freeflight_layers.js', 'src/collision.js', 'src/combat_countermeasures.js', 'src/combat_scoring.js', 'src/combat_rwr.js', 'src/combat_guns.js', 'src/combat_missiles.js', 'src/combat_sam_aaa.js', 'src/gfx_quality.js', 'src/photo_mode.js', 'src/combat_bandits.js', 'src/audio_directivity.js']);
for (const f of srcFiles) {
  if (LAZY_PRELOAD_SKIP.has(f)) continue;
  if (/\bfrom\s+['"]three(?:\/|['"])/.test(working.get(f))) continue;
  preloadLines.push(`<link rel="modulepreload" href="./${f}?v=${srcHashes[f]}" />`);
}
preloadLines.push('<!-- MODULEPRELOAD:END -->');

let htmlNext = rewriteContent('index.html', htmlOrig, srcHashes);
htmlNext = htmlNext.replace(/<!-- MODULEPRELOAD:START -->[\s\S]*?<!-- MODULEPRELOAD:END -->/, preloadLines.join(htmlEol));
working.set('index.html', htmlNext);

const dirty = [];
for (const [rel, next] of working) {
  if (next.replace(/\r\n/g, '\n') !== origContents.get(rel).replace(/\r\n/g, '\n')) dirty.push(rel);
}

if (CHECK) {
  if (dirty.length) {
    console.error('[STAMP] Out-of-date version tags in:', dirty.join(', '));
    process.exit(1);
  }
  console.log('[STAMP] OK — all version tags and modulepreloads match content hashes.');
  process.exit(0);
}

for (const rel of dirty) {
  fs.writeFileSync(path.join(ROOT, rel), working.get(rel), 'utf8');
}
console.log(`[STAMP] Updated ${dirty.length} file(s); sfx=${sfxHash}, terrain=${terrainHash}, f15=${glbHashes['assets/angels_zero_jet.glb']}, f22=${glbHashes['assets/angels_zero_f22.glb']}`);
