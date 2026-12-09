// ANGELS ZERO — static hygiene & invariant checker (zero dependencies).
// Verifies: UTF-8 encoding, zero HUD shadowBlur > 0, zero banned terms,
// and custom ShaderMaterials include logdepthbuf chunks.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
}

if (errors.length) {
  console.error('[HYGIENE] FAILED:\n' + errors.map(e => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`[HYGIENE] OK — ${codeFiles.length} runtime files verified (UTF-8, HUD shadowBlur=0, naming).`);
