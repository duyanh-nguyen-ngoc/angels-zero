import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkShaderLogDepth, checkLineRatchet, MAX_LINES } from '../../scripts/hygiene_check.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HYGIENE = path.resolve(HERE, '../../scripts/hygiene_check.mjs');

test('hygiene CLI exits 0 on the current repo and reports logdepthbuf + ratchet', () => {
  const out = execFileSync(process.execPath, [HYGIENE], { encoding: 'utf8' });
  assert.match(out, /logdepthbuf/);
  assert.match(out, /ratchet/);
});

const BAD = "const m = new THREE.ShaderMaterial({\n" +
  "  vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',\n" +
  "  fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }'\n});\n";
const GOOD = "const m = new THREE.ShaderMaterial({\n" +
  "  vertexShader: '#include <logdepthbuf_pars_vertex> void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); #include <logdepthbuf_vertex> }',\n" +
  "  fragmentShader: '#include <logdepthbuf_pars_fragment> void main() { #include <logdepthbuf_fragment> gl_FragColor = vec4(1.0); }'\n});\n";

test('shader scanner rejects a 3D ShaderMaterial missing logdepthbuf chunks', () => {
  const errs = checkShaderLogDepth('src/example.js', BAD);
  assert.equal(errs.length, 1);
  for (const ch of ['logdepthbuf_pars_vertex', 'logdepthbuf_vertex', 'logdepthbuf_pars_fragment', 'logdepthbuf_fragment']) {
    assert.ok(errs[0].includes(ch), `error should name ${ch}: ${errs[0]}`);
  }
});

test('shader scanner accepts a ShaderMaterial carrying all 4 chunks', () => {
  assert.deepEqual(checkShaderLogDepth('src/example.js', GOOD), []);
});

test('shader scanner exempts allow-listed screen-space shaders', () => {
  const nvg = BAD.replace('const m =', 'const skyMaskMat =');
  assert.deepEqual(checkShaderLogDepth('src/nvg.js', nvg), []);
});

test('line ratchet passes at MAX_LINES and fails at MAX_LINES + 1', () => {
  for (const rel of Object.keys(MAX_LINES)) {
    assert.equal(checkLineRatchet(rel, MAX_LINES[rel]), null);
    const msg = checkLineRatchet(rel, MAX_LINES[rel] + 1);
    assert.ok(typeof msg === 'string' && msg.includes('[RATCHET]'), `${rel} over-limit should fail: ${msg}`);
  }
  assert.equal(checkLineRatchet('src/other.js', 999999), null);
});
