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

test('perf invariant: @ts-check coverage is 100% across src modules', () => {
  const dir = path.join(ROOT, 'src');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js'));
  const unchecked = files.filter(f => !fs.readFileSync(path.join(dir, f), 'utf8').includes('// @ts-check'));
  assert.deepEqual(unchecked, [], `unchecked modules: ${unchecked.join(', ')}`);
});

test('fitness: zero circular imports among combat*.js modules', () => {
  const dir = path.join(ROOT, 'src');
  const names = fs.readdirSync(dir).filter(f => f.startsWith('combat') && f.endsWith('.js'));
  const edges = {};
  for (const f of names) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    edges[f] = [...src.matchAll(/from\s+'\.\/(combat[\w.]*\.js)[^']*'/g)].map(m => m[1]).filter(t => t !== f);
  }
  const state = {}; // 0 unvisited, 1 in-stack, 2 done
  const visit = (n) => {
    state[n] = 1;
    for (const t of edges[n] || []) {
      if (state[t] === 1) return t;
      if (!state[t]) { const c = visit(t); if (c) return c; }
    }
    state[n] = 2;
    return null;
  };
  for (const n of names) if (!state[n]) {
    const cyc = visit(n);
    assert.equal(cyc, null, `circular import involving ${cyc}`);
  }
});

test('fitness: no THREE constructions inside extracted combat update paths', () => {
  for (const f of ['combat_scoring.js', 'combat_rwr.js', 'combat_guns.js', 'combat_sam_aaa.js', 'combat_missiles.js', 'combat_countermeasures.js']) {
    const src = read('src/' + f);
    for (const fn of findUpdateFns(src)) {
      const body = fnBody(src, fn);
      assert.ok(!/new THREE\.(Vector3|Quaternion|Matrix4|Color)\s*\(/.test(body), `${f}.${fn} constructs THREE objects`);
    }
  }
});

function findUpdateFns(src) {
  const out = [];
  for (const m of src.matchAll(/function\s+(\w*(?:update|tick)\w*)\s*\(/g)) out.push(m[1]);
  return [...new Set(out)];
}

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

test('perf invariant: index.html ratchet is tight (cap == current line count)', () => {
  const n = read('index.html').split(/\r?\n/).length - 1;
  const hyg = read('scripts/hygiene_check.mjs');
  const m = hyg.match(/'index\.html':\s*(\d+)/);
  assert.ok(m, 'MAX_LINES index.html entry present');
  assert.equal(Number(m[1]), n, `cap ${m[1]} must equal current lines ${n} (zero slack)`);
});
