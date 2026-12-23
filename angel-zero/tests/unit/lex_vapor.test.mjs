import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AIRCRAFT_VAPOR_PROFILES,
  LEX_VAPOR_FRAGMENT_SHADER,
  LEX_VAPOR_VERTEX_SHADER,
  computeVaporTargets,
  createLexVapor,
  getVaporProfile,
} from '../../src/lex_vapor.js';
import { LOGDEPTH_CHUNKS, checkShaderLogDepth } from '../../scripts/hygiene_check.mjs';

function makeMockTHREE() {
  class Color {
    constructor(r = 1, g = 1, b = 1) { this.r = r; this.g = g; this.b = b; }
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
  }
  class BufferGeometry {
    constructor() { this.attrs = {}; this.disposed = false; }
    setAttribute(name, attr) { this.attrs[name] = attr; }
    setIndex(idx) { this.index = idx; }
    computeVertexNormals() { this.normalsComputed = true; }
    dispose() { this.disposed = true; }
  }
  class Float32BufferAttribute {
    constructor(arr, itemSize) { this.array = arr; this.itemSize = itemSize; }
  }
  class ShaderMaterial {
    constructor(opts) {
      this.uniforms = opts.uniforms;
      this.vertexShader = opts.vertexShader;
      this.fragmentShader = opts.fragmentShader;
      this.disposed = false;
    }
    dispose() { this.disposed = true; }
  }
  class Mesh {
    constructor(geo, mat) {
      this.geometry = geo;
      this.material = mat;
      this.visible = true;
      this.frustumCulled = true;
      this.renderOrder = 0;
    }
  }
  return {
    Color,
    BufferGeometry,
    Float32BufferAttribute,
    ShaderMaterial,
    Mesh,
    DoubleSide: 2,
    UniformsLib: { fog: {} },
    UniformsUtils: {
      merge(arr) {
        const out = {};
        for (const obj of arr) Object.assign(out, obj);
        return out;
      },
    },
  };
}

test('computeVaporTargets: AoA, G-load, speed, and altitude humidity curve', () => {
  // Benign level cruise -> zero condensation
  const cruise = computeVaporTargets({ gLoad: 1.0, alpha: 0.03, speed: 220, altM: 1200, visible: true });
  assert.equal(cruise.wingtip, 0);
  assert.equal(cruise.lex, 0);
  assert.equal(cruise.shell, 0);

  // Slow speed even at high G -> suppressed
  const slow = computeVaporTargets({ gLoad: 7.5, alpha: 0.35, speed: 40, altM: 500, visible: true });
  assert.equal(slow.wingtip, 0);
  assert.equal(slow.lex, 0);
  assert.equal(slow.shell, 0);

  // High-G low-alt humid pull -> strong wingtip, LEX, and shell
  const hardDry = computeVaporTargets({ gLoad: 6.2, alpha: 0.28, speed: 230, altM: 600, coverage: 0.1, visible: true });
  const hardHumid = computeVaporTargets({ gLoad: 6.2, alpha: 0.28, speed: 230, altM: 600, coverage: 1.0, rain: 0.8, visible: true });
  assert.ok(hardDry.wingtip > 0.5 && hardDry.lex > 0.4 && hardDry.shell > 0.35);
  assert.ok(hardHumid.wingtip >= hardDry.wingtip);
  assert.ok(hardHumid.lex >= hardDry.lex);
  assert.ok(hardHumid.shell >= hardDry.shell);
  assert.ok(hardHumid.humid > 0.9);

  // High altitude dries out over-wing shell and LEX
  const highAlt = computeVaporTargets({ gLoad: 6.2, alpha: 0.28, speed: 230, altM: 9000, visible: true });
  assert.equal(highAlt.shell, 0);
  assert.equal(highAlt.lex, 0);
  assert.ok(highAlt.wingtip < hardDry.wingtip);

  // Hostile/NaN inputs remain finite and clamped to [0, 1]
  const hostile = computeVaporTargets({ gLoad: Number.NaN, alpha: Number.POSITIVE_INFINITY, speed: -5, altM: -100, visible: true });
  for (const k of ['wingtip', 'lex', 'shell', 'humid']) {
    assert.ok(Number.isFinite(hostile[k]) && hostile[k] >= 0 && hostile[k] <= 1);
  }
});

test('?debug&force=vapor override drives full condensation when visible, 0 when hidden', () => {
  const forced = computeVaporTargets({ gLoad: 1.0, alpha: 0.0, speed: 0, altM: 12000, visible: true }, true);
  assert.equal(forced.wingtip, 1);
  assert.equal(forced.lex, 1);
  assert.equal(forced.shell, 1);

  const hidden = computeVaporTargets({ gLoad: 9.0, alpha: 0.8, speed: 300, altM: 500, visible: false }, true);
  assert.equal(hidden.wingtip, 0);
  assert.equal(hidden.lex, 0);
  assert.equal(hidden.shell, 0);
});

test('aircraft profile compatibility: F22A vs F15C fallback', () => {
  assert.equal(getVaporProfile(true, 'F22A'), AIRCRAFT_VAPOR_PROFILES.F22A);
  assert.equal(getVaporProfile(false, 'F15C'), AIRCRAFT_VAPOR_PROFILES.F15C);
  assert.equal(getVaporProfile(false, 'UNKNOWN_JET'), AIRCRAFT_VAPOR_PROFILES.F15C);
});

test('Option A ribbon system: 2 draw calls, smooth damping, zero-alloc hot path', () => {
  const THREE = makeMockTHREE();
  const added = [];
  const jet = { add(...items) { added.push(...items); } };
  const lv = createLexVapor(THREE, { jet, isF22: true, aircraft: 'F22A', forceVapor: false });
  assert.equal(added.length, 2, 'Option A must attach exactly 2 ribbon meshes (1 per wing)');
  assert.equal(lv.visible, false);
  assert.equal(lv.drawCalls, 0);

  const tint = new THREE.Color(0.95, 0.97, 1.0);
  const input = { gLoad: 7.5, alpha: 0.35, speed: 240, altM: 500, rollRate: 0.5, highG: true, coverage: 0.8, rain: 0.2, inCloud: 0, cloudVortexT: 0, machVaporSurge: 0, visible: true };
  let ref = null;
  for (let i = 0; i < 60; i++) {
    const st = lv.update(input, i / 60, 1 / 60, tint);
    if (ref === null) ref = st;
    else assert.equal(st, ref, 'update must reuse scratch state object without allocating');
  }
  assert.equal(lv.visible, true);
  assert.equal(lv.drawCalls, 2);
  assert.ok(lv.vaporLevel > 0.8);
  assert.ok(lv.lexLevel > 0.8);

  // Force-vapor flag check via createLexVapor
  const forcedLv = createLexVapor(THREE, { jet, isF22: false, aircraft: 'F15C', forceVapor: true });
  forcedLv.update({ gLoad: 1.0, alpha: 0, speed: 0, altM: 12000, visible: true }, 1, 0.25, tint);
  assert.equal(forcedLv.visible, true);
  assert.equal(forcedLv.drawCalls, 2);

  lv.reset();
  assert.equal(lv.visible, false);
  assert.equal(lv.vaporLevel, 0);
  lv.dispose();
  assert.equal(lv.material.disposed, true);
});

test('logdepthbuf chunks present in shaders and pass hygiene check', () => {
  const combined = `${LEX_VAPOR_VERTEX_SHADER}\n${LEX_VAPOR_FRAGMENT_SHADER}`;
  for (const chunk of LOGDEPTH_CHUNKS) {
    assert.ok(combined.includes(`#include <${chunk}>`), `missing #include <${chunk}>`);
  }
  const src = fs.readFileSync(new URL('../../src/lex_vapor.js', import.meta.url), 'utf8');
  const errs = checkShaderLogDepth('src/lex_vapor.js', src);
  assert.deepEqual(errs, []);
});
