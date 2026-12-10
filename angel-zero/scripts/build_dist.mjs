// ANGELS ZERO — production dist builder.
// Local dev stays unbundled (`python server.py` + index.html). This script
// creates angel-zero/dist with only runtime files, optionally bundling the ESM
// graph with esbuild for deployment. Never commits or touches docs/context/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const NO_BUNDLE = process.argv.includes('--no-bundle');
const sha8 = b => crypto.createHash('sha1').update(b).digest('hex').slice(0, 8);

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

function copyFile(rel) {
  const src = path.join(ROOT, rel), dst = path.join(DIST, rel);
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  return true;
}
function copyDir(rel, filter) {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) return;
  const walk = dir => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const s = path.join(dir, ent.name), r = path.relative(ROOT, s);
      if (ent.isDirectory()) { walk(s); continue; }
      if (filter && !filter(r)) continue;
      fs.mkdirSync(path.dirname(path.join(DIST, r)), { recursive: true });
      fs.copyFileSync(s, path.join(DIST, r));
    }
  };
  walk(src);
}

// Runtime root files only — no AGENTS.md, PLAN.md, docs/, scripts/ or prototype.
for (const f of ['index.html', 'styles.css', '_headers', '_redirects']) copyFile(f);
for (const f of fs.readdirSync(ROOT)) if (/^favicon\./i.test(f)) copyFile(f);
copyDir('src');
copyDir('editor');
copyDir('vendor');
// Raw Sketchfab sources and build reports are dev-only; the four GLBs referenced
// by index.html / src/*.js are kept (verified by grep before this list was made).
const KEEP_GLB = new Set([
  'assets/angels_zero_jet.glb', 'assets/angels_zero_f22.glb',
  'assets/f22_cockpit.glb', 'assets/models/uss_enterprise.glb',
  'assets/aircraft/f15c_lod1.glb', 'assets/aircraft/f22a_lod1.glb'   // v1.2.67 AI LOD1 bakes (scripts/prep_aircraft_lod.py)
]);
copyDir('assets', rel => !/_report\.json$/.test(rel) && !/\.md$/i.test(rel) &&
  (!/\.glb$/i.test(rel) || KEEP_GLB.has(rel.replace(/\\/g, '/'))));

// Hard assertions: internal files must never be deployed.
for (const forbidden of ['AGENTS.md', 'PLAN.md', 'scripts', 'docs', 'prototype_flight_index.html']) {
  if (fs.existsSync(path.join(DIST, forbidden))) throw new Error('[DIST] internal file leaked: ' + forbidden);
}
for (const f of fs.readdirSync(path.join(DIST, 'assets'))) {
  if (/_report\.json$/.test(f) || /\.md$/i.test(f)) throw new Error('[DIST] dev asset leaked: ' + f);
}
// SKYLINE_DUEL ships the baked OSM city pack + satellite ground texture.
if (!fs.existsSync(path.join(DIST, 'assets', 'cities', 'manhattan_osm.bin')))
  throw new Error('[DIST] manhattan_osm.bin missing — SKYLINE_DUEL pack is required at runtime');
if (!fs.existsSync(path.join(DIST, 'assets', 'cities', 'manhattan_ground.webp')) &&
    !fs.existsSync(path.join(DIST, 'assets', 'cities', 'manhattan_ground.png')))
  throw new Error('[DIST] manhattan_ground.webp/.png missing — SKYLINE_DUEL ground is required at runtime');
console.log('[DIST] runtime files copied; internal files excluded');

let esbuild = null;
if (!NO_BUNDLE) {
  try { esbuild = await import('esbuild'); }
  catch { console.warn('[DIST] esbuild not installed — keeping unbundled ESM'); }
}

if (esbuild) {
  const addonsAbs = path.join(ROOT, 'vendor', 'three', 'examples', 'jsm');
  const threeAbs = path.join(ROOT, 'vendor', 'three', 'build', 'three.module.min.js');
  const alias = {
    name: 'three-alias',
    setup(build) {
      build.onResolve({ filter: /^three$/ }, () => ({ path: threeAbs }));
      build.onResolve({ filter: /^three\/addons\// }, args => ({ path: path.join(addonsAbs, args.path.slice('three/addons/'.length)) }));
    }
  };

  // Worker first: its hashed name is patched into the main bundle before bundling.
  const workerSrc = fs.readFileSync(path.join(ROOT, 'src', 'terrain_worker.js'));
  const workerOut = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'terrain_worker.js')], bundle: true, write: false,
    format: 'esm', minify: true, platform: 'browser', plugins: [alias], logLevel: 'silent'
  });
  const workerCode = workerOut.outputFiles[0].text;
  const workerHash = sha8(workerCode);
  const workerRel = `src/terrain_worker.${workerHash}.js`;
  fs.mkdirSync(path.join(DIST, 'src'), { recursive: true });
  fs.writeFileSync(path.join(DIST, workerRel), workerCode);
  // terrainpack.js constructs the worker with `new URL('./terrain_worker.js',
  // import.meta.url)`; patch the copied module (esbuild resolves imports from
  // dist/src, not from the extracted inline entry).
  const tp = path.join(DIST, 'src', 'terrainpack.js');
  // The bundled entry lives in dist/assets/, so the worker URL is relative to it.
  const tpCode = fs.readFileSync(tp, 'utf8').replace(/['"]\.\/terrain_worker\.js['"]/, `'../src/terrain_worker.${workerHash}.js'`);
  fs.writeFileSync(tp, tpCode);

  // Extract the inline module script from the shipped index.html.
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const m = /(<script type="module">)([\s\S]*?)(<\/script>)/.exec(html);
  if (!m) throw new Error('[DIST] inline module script not found in index.html');
  const entry = path.join(DIST, '.bundle-entry.mjs');
  fs.writeFileSync(entry, m[2]);

  // v1.2.66 code-splitting: lazy chunks (freeflight / training / cockpit3d /
  // cockpit_f22 via dynamic import()) land in assets/chunks/; the entry keeps
  // the cache-busted app.<hash>.js name. metafile locates the entry output.
  const mainOut = await esbuild.build({
    entryPoints: [entry], bundle: true, format: 'esm', minify: true,
    platform: 'browser', target: 'es2022', plugins: [alias], logLevel: 'silent',
    splitting: true, outdir: path.join(DIST, 'assets'), entryNames: 'app.[hash]',
    chunkNames: 'chunks/[name].[hash]', metafile: true
  });
  const entryKey = Object.keys(mainOut.metafile.outputs).find(k => mainOut.metafile.outputs[k].entryPoint);
  if (!entryKey) throw new Error('[DIST] bundle entry not found in metafile');
  const mainFile = path.basename(entryKey);
  fs.rmSync(entry);
  for (const f of fs.readdirSync(path.join(DIST, 'src'))) {
    if (f !== `terrain_worker.${workerHash}.js`) fs.rmSync(path.join(DIST, 'src', f), { recursive: true, force: true });
  }

  // Rewrite index.html: drop the inline module + all modulepreload links, keep
  // the importmap (harmless, zero requests) and every other inline UI script.
  let out = html.replace(/(<script type="module">)[\s\S]*?(<\/script>)/,
    `<script type="module" src="./assets/${mainFile}"></script>`);
  out = out.replace(/<!-- MODULEPRELOAD:START -->[\s\S]*?<!-- MODULEPRELOAD:END -->/, '');
  fs.writeFileSync(path.join(DIST, 'index.html'), out);
  console.log(`[DIST] bundled ${mainFile} + src/terrain_worker.${workerHash}.js`);

  // Bundle editor/app.js into dist/editor/app.<hash>.js and drop raw unbundled editor JS.
  const editorOut = await esbuild.build({
    entryPoints: [path.join(ROOT, 'editor', 'app.js')], bundle: true, write: false,
    format: 'esm', minify: true, platform: 'browser', target: 'es2022', plugins: [alias], logLevel: 'silent'
  });
  const editorCode = editorOut.outputFiles[0].text;
  const editorHash = sha8(editorCode);
  fs.writeFileSync(path.join(DIST, 'editor', `app.${editorHash}.js`), editorCode);
  for (const f of fs.readdirSync(path.join(DIST, 'editor'))) {
    if (f.endsWith('.js') && f !== `app.${editorHash}.js`) fs.rmSync(path.join(DIST, 'editor', f));
  }
  const edHtmlPath = path.join(DIST, 'editor', 'index.html');
  const edHtml = fs.readFileSync(edHtmlPath, 'utf8').replace('./app.js', `./app.${editorHash}.js`);
  fs.writeFileSync(edHtmlPath, edHtml);
  console.log(`[DIST] bundled editor/app.${editorHash}.js`);
}
console.log('[DIST] done -> ' + DIST);
