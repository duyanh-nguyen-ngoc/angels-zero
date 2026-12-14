import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function fnBody(src, name) {
  const i = src.indexOf('function ' + name);
  assert.ok(i >= 0, `function ${name} found`);
  const open = src.indexOf('{', i);
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(open, j + 1);
  }
  throw new Error('unterminated function ' + name);
}

test('perf invariant: no THREE constructions inside collision hot paths', () => {
  const src = read('src/collision.js');
  const hot = fnBody(src, 'sweptSurfaceHit') + fnBody(src, 'rotVec');
  assert.ok(hot.length > 200, 'found sweptSurfaceHit body');
  assert.ok(!/new THREE\./.test(hot), 'collision.js must not construct THREE objects per call');
});

test('perf invariant: no THREE constructions inside bow-spray update', () => {
  const src = read('src/ocean_bow_spray.js');
  const hot = fnBody(src, 'update');
  assert.ok(!/new THREE\.(Vector3|Quaternion|Matrix4|Color)/.test(hot), 'update() must reuse scratch pools');
});

test('perf invariant: @ts-check watermark covers >= 78 of src modules', () => {
  const dir = path.join(ROOT, 'src');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
  const checked = files.filter(f => fs.readFileSync(path.join(dir, f), 'utf8').includes('// @ts-check'));
  assert.ok(files.length >= 80, `src module count ${files.length}`);
  assert.ok(checked.length >= 78, `@ts-check coverage regressed: ${checked.length}/${files.length}`);
});

test('perf invariant: combat.js ratchet is tight (cap == current line count)', () => {
  const combat = read('src/combat.js').split(/\r?\n/).length - 1;
  const hyg = read('scripts/hygiene_check.mjs');
  const m = hyg.match(/'src\/combat\.js':\s*(\d+)/);
  assert.ok(m, 'MAX_LINES combat.js entry present');
  assert.equal(Number(m[1]), combat, `cap ${m[1]} must equal current lines ${combat} (zero slack)`);
});

test('perf invariant: extracted countermeasures module typechecks clean (has @ts-check)', () => {
  const src = read('src/combat_countermeasures.js');
  assert.ok(src.startsWith('// @ts-check'), 'extracted module must carry @ts-check');
  assert.ok(src.split('\n').length < 400, 'extracted module must stay focused (<400 lines)');
});

test('perf invariant: index.html stays within the 6965-line ratchet', () => {
  const n = read('index.html').split('\n').length - 1;
  assert.ok(n <= 6965, `index.html=${n} exceeds ratchet`);
  assert.ok(n >= 6900, `index.html=${n} unexpectedly shrank (ratchet hygiene)`);
});
