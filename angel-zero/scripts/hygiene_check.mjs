// ANGELS ZERO — static hygiene & invariant checker (zero dependencies).
// Verifies: UTF-8 encoding, zero HUD shadowBlur > 0, zero banned terms,
// every 3D THREE.ShaderMaterial carries all 4 logdepthbuf chunks
// (screen-space allow-listed exceptions only), version.js BUILD_VERSION
// stays in sync with PATCH_NOTES[0].version, and the God-file line ratchet
// (index.html / src/combat.js MAX_LINES, zero slack).
// Pure helpers are exported for tests/unit/hygiene_check.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const decoder = new TextDecoder('utf-8', { fatal: true });
const errors = [];

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, exts, out);
    else if (exts.some(e => ent.name.endsWith(e))) out.push(p);
  }
  return out;
}

/* ---------------------------------------------------------- logdepthbuf gate */
export const LOGDEPTH_CHUNKS = ['logdepthbuf_pars_vertex', 'logdepthbuf_vertex', 'logdepthbuf_pars_fragment', 'logdepthbuf_fragment'];

// Explicit exemptions for true 2D screen-space / offscreen-quad shaders
// (no world depth to write): matched on file + captured variable name,
// plus an optional context substring that must appear near the definition.
export const SCREEN_SPACE_SHADERS = [
  { file: 'src/nvg.js', name: 'skyMaskMat', reason: 'fullscreen NVG quad post-processing (2D screen-space, no world depth)' },
  { file: 'src/nvg.js', name: 'rayMarchMat', reason: 'fullscreen NVG quad post-processing (2D screen-space, no world depth)' },
  { file: 'src/nvg.js', name: 'rayCompMat', reason: 'fullscreen NVG quad post-processing (2D screen-space, no world depth)' },
  { file: 'src/nvg.js', name: 'gMat', reason: 'fullscreen G-force post pass (2D screen-space, no world depth)' },
  { file: 'src/nvg.js', name: 'brightMat', reason: 'fullscreen NVG bright pass (2D screen-space, no world depth)' },
  { file: 'src/nvg.js', name: 'compMat', reason: 'fullscreen NVG phosphor composite (2D screen-space, no world depth)' },
  { file: 'src/ocean.js', name: 'mat', context: 'bakeDetail', reason: 'offscreen detail-tile bake quad rendered into a WebGLRenderTarget (2D)' },
  { file: 'src/blastfx.js', name: 'mat', context: 'fragmentShader: frag', reason: 'Pool billboard class: fragment shader injected via constructor (SMOKE_F/FIRE_F/ADD_F all carry LOG_F logdepth chunks)' },
  { file: 'src/drones.js', name: '?', context: 'drGlow', reason: 'LOG_V/LOG_F injected from combat.js env (both carry pars chunks); shader bodies carry the vertex/fragment chunks' },
  { file: 'src/combat_guns.js', name: 'mat', context: 'fragmentShader: BOLT_F', reason: 'Tracers pool class: fragment/vertex shaders injected via constructor; BOLT_V/BOLT_F carry logdepthbuf chunks via LOG_V/LOG_F env prefixes' }
];

// End (exclusive) of the brace block starting at the first '{' at/after
// `from`. Lexer-aware: strings, template literals (with ${} nesting),
// and comments are skipped so GLSL braces never miscount.
function blockEnd(text, from) {
  let i = text.indexOf('{', from);
  if (i < 0) return text.length;
  let depth = 0;
  const stack = [{ t: 'code' }];
  for (let j = i; j < text.length; j++) {
    const c = text[j], n = text[j + 1] || '';
    const top = stack[stack.length - 1];
    if (top.t === 'lc') { if (c === '\n') stack.pop(); continue; }
    if (top.t === 'bc') { if (c === '*' && n === '/') { stack.pop(); j++; } continue; }
    if (top.t === 'sq') { if (c === '\\') j++; else if (c === "'") stack.pop(); continue; }
    if (top.t === 'dq') { if (c === '\\') j++; else if (c === '"') stack.pop(); continue; }
    if (top.t === 'tpl') {
      if (c === '\\') { j++; continue; }
      if (c === '`') { stack.pop(); continue; }
      if (c === '$' && n === '{') { stack.push({ t: 'expr', depth }); j++; continue; }
      continue;
    }
    if (c === '/' && n === '/') { stack.push({ t: 'lc' }); j++; continue; }
    if (c === '/' && n === '*') { stack.push({ t: 'bc' }); j++; continue; }
    if (c === "'") { stack.push({ t: 'sq' }); continue; }
    if (c === '"') { stack.push({ t: 'dq' }); continue; }
    if (c === '`') { stack.push({ t: 'tpl' }); continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      if (top.t === 'expr' && depth === top.depth) { stack.pop(); continue; }   // closes ${...}: not a block brace
      depth--;
      if (depth === 0) return j + 1;
    }
  }
  return text.length;
}

// Same-file `const NAME = <rhs>;` definitions (RHS up to the top-level ';'),
// so shared shader-string prefixes (LOG_V, BB_V, DECK_GLSL, ...) resolve.
function collectConsts(text) {
  const map = new Map();
  const re = /(?:const|let)\s+(\w+)\s*=\s*/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    let depth = 0;
    const stack = [{ t: 'code' }];
    let end = text.length;
    for (let j = start; j < text.length; j++) {
      const c = text[j], n = text[j + 1] || '';
      const top = stack[stack.length - 1];
      if (top.t === 'lc') { if (c === '\n') stack.pop(); continue; }
      if (top.t === 'bc') { if (c === '*' && n === '/') { stack.pop(); j++; } continue; }
      if (top.t === 'sq') { if (c === '\\') j++; else if (c === "'") stack.pop(); continue; }
      if (top.t === 'dq') { if (c === '\\') j++; else if (c === '"') stack.pop(); continue; }
      if (top.t === 'tpl') {
        if (c === '\\') { j++; continue; }
        if (c === '`') { stack.pop(); continue; }
        if (c === '$' && n === '{') { stack.push({ t: 'expr', depth }); j++; continue; }
        continue;
      }
      if (c === '/' && n === '/') { stack.push({ t: 'lc' }); j++; continue; }
      if (c === '/' && n === '*') { stack.push({ t: 'bc' }); j++; continue; }
      if (c === "'") { stack.push({ t: 'sq' }); continue; }
      if (c === '"') { stack.push({ t: 'dq' }); continue; }
      if (c === '`') { stack.push({ t: 'tpl' }); continue; }
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') {
        if (top.t === 'expr' && depth === top.depth && c === '}') { stack.pop(); continue; }
        depth--;
      } else if (c === ';' && depth === 0) { end = j; break; }
    }
    if (!map.has(m[1])) map.set(m[1], text.slice(start, end));
  }
  return map;
}

/**
 * Scan `text` (file `rel`) for `new THREE.ShaderMaterial(...)` blocks and
 * verify each carries all 4 logdepthbuf chunks, resolving same-file shader
 * consts (depth 2) and honouring SCREEN_SPACE_SHADERS exemptions.
 * @param {string} rel repo-relative path (for messages + allow-list match)
 * @param {string} text file contents
 * @returns {string[]} error strings (empty = pass)
 */
export function checkShaderLogDepth(rel, text) {
  const out = [];
  const consts = collectConsts(text);
  let idx = 0;
  while (true) {
    const at = text.indexOf('new THREE.ShaderMaterial(', idx);
    if (at < 0) break;
    const end = blockEnd(text, at);
    const lookback = text.slice(Math.max(0, at - 200), at);
    const nameM = /(\w+)\s*=\s*$/.exec(lookback) || /this\.(\w+)\s*=\s*$/.exec(lookback);
    const name = nameM ? nameM[1] : '?';
    const exempt = SCREEN_SPACE_SHADERS.some(e =>
      e.file === rel && (e.name === name || (e.context && lookback.includes(e.context))));
    if (!exempt) {
      let searched = text.slice(at, end);
      let frontier = searched;
      for (let round = 0; round < 2; round++) {
        const add = [];
        for (const [cname, rhs] of consts) {
          if (new RegExp('\\b' + cname + '\\b').test(frontier) && !searched.includes(rhs)) add.push(rhs);
        }
        if (!add.length) break;
        searched += '\n' + add.join('\n');
        frontier = add.join('\n');
      }
      const missing = LOGDEPTH_CHUNKS.filter(ch => !searched.includes('#include <' + ch + '>'));
      if (missing.length) {
        const line = text.slice(0, at).split('\n').length;
        out.push(`[SHADER] ${rel}:${line} ${name} missing logdepthbuf chunk(s): ${missing.join(', ')}`);
      }
    }
    idx = end;
  }
  return out;
}

/* ------------------------------------------------------- God-file ratchet */
// Zero-slack caps: exact line counts on develop (v1.3.2). Any net growth
// fails CI — extract a module under angel-zero/src/ instead, and LOWER the
// cap here whenever lines are removed from these files.
export const MAX_LINES = {
  'index.html': 6965,
  'src/combat.js': 5527
};

/**
 * @param {string} rel repo-relative path
 * @param {number} lineCount current line count
 * @returns {string | null} error message, or null when within the cap
 */
export function checkLineRatchet(rel, lineCount) {
  const max = MAX_LINES[rel];
  if (max === undefined || lineCount <= max) return null;
  return `[RATCHET] ${rel} has ${lineCount} lines, over the ${max}-line cap by ${lineCount - max}. ` +
    'Extract new code into a focused module under angel-zero/src/ instead of growing the God-files ' +
    '(and lower MAX_LINES in scripts/hygiene_check.mjs whenever lines are removed).';
}

function countLines(text) {
  if (!text) return 0;
  const parts = text.split(/\r?\n/);
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

/* ------------------------------------------------------------------- CLI */
const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const codeFiles = [
    path.join(ROOT, 'index.html'),
    ...walk(path.join(ROOT, 'src'), ['.js']),
    ...walk(path.join(ROOT, 'editor'), ['.js'])
  ];

  for (const file of codeFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    const buf = fs.readFileSync(file);
    let text;
    try {
      text = decoder.decode(buf);
    } catch {
      errors.push(`[UTF-8] invalid UTF-8 sequence in ${rel}`);
      continue;
    }
    if (/ace\s*combat/i.test(text)) {
      errors.push(`[NAMING] banned brand term found in ${rel}`);
    }
    if (rel === 'src/hud.js') {
      const lines = text.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const m = /shadowBlur\s*=\s*([0-9.]+)/.exec(line);
        if (m && Number(m[1]) > 0) {
          errors.push(`[HUD] non-zero shadowBlur (${m[1]}) at ${rel}:${idx + 1}`);
        }
      });
    }
    for (const e of checkShaderLogDepth(rel, text)) errors.push(e);
    const ratchetMsg = checkLineRatchet(rel, countLines(text));
    if (ratchetMsg) errors.push(ratchetMsg);
  }

  // Version sync guard (v1.3.2): the boot-time BUILD_VERSION constant must match
  // the first patch-notes entry so the version chips never lie after lazy-load.
  {
    const versionSrc = fs.readFileSync(path.join(ROOT, 'src', 'version.js'), 'utf8');
    const patchSrc = fs.readFileSync(path.join(ROOT, 'src', 'patchnotes.js'), 'utf8');
    const bv = /BUILD_VERSION\s*=\s*'([^']+)'/.exec(versionSrc)?.[1];
    const pv = /version:\s*'([^']+)'/.exec(patchSrc)?.[1];
    if (!bv || !pv || bv !== pv) errors.push(`[VERSION] BUILD_VERSION (${bv}) != PATCH_NOTES[0].version (${pv})`);
  }

  if (errors.length) {
    console.error('[HYGIENE] FAILED:\n' + errors.map(e => '  - ' + e).join('\n'));
    process.exit(1);
  }
  console.log(`[HYGIENE] OK — ${codeFiles.length} runtime files verified (UTF-8, HUD shadowBlur=0, naming, version-sync, logdepthbuf, ratchet).`);
}
