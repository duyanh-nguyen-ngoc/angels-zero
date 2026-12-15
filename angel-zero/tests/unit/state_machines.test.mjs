import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createTelemetry, TELE_MAX, TELE_DT, EV_MAX } from '../../src/telemetry.js';
import { createRadioQueue, PRI, Q_N } from '../../src/radioQueue.js';
import { performance } from 'node:perf_hooks';
import { disposeObject3D, disposeMaterialTextures, disposeTexture } from '../../src/mem.js';

test('telemetry: tick samples at TELE_DT cadence; buffer caps hold', () => {
  const tele = createTelemetry();
  const s = { position: { x: 1, y: 2, z: 3 } };
  tele.tick(0.1, s, 0);
  assert.equal(tele.n, 0, 'below cadence: no sample');
  tele.tick(TELE_DT, s, TELE_DT);
  assert.equal(tele.n, 1);
  assert.equal(tele.samples[0], 1);
  assert.equal(tele.samples[2], 2);
  for (let i = 0; i < TELE_MAX + 50; i++) tele.tick(TELE_DT, s, i);
  assert.equal(tele.n, TELE_MAX, 'sample buffer saturates, never overflows');
  tele.reset();
  assert.equal(tele.n, 0);
});

test('telemetry: reset zeroes counters; tick with dt<=0 never samples', () => {
  const tele = createTelemetry();
  const s = { position: { x: 0, y: 0, z: 0 } };
  tele.tick(-5, s, 0);
  tele.tick(0, s, 0);
  assert.equal(tele.n, 0);
  tele.tick(TELE_DT, s, 1);
  tele.event(1, 0, 0, 0);
  tele.reset();
  assert.equal(tele.n, 0);
  assert.equal(tele.ne, 0);
});

test('telemetry: events cap at EV_MAX; load() rejects malformed points', () => {
  const tele = createTelemetry();
  for (let i = 0; i < EV_MAX + 10; i++) tele.event(2, i, i, i);
  assert.equal(tele.ne, EV_MAX);
  tele.load([{ x: 1, z: 2, y: 3, t: 4 }, null, { x: NaN, z: 1 }, [5, 6, 7, 8]], [{ x: 9, z: 9, t: 1, type: 3 }, { z: 1 }]);
  assert.equal(tele.n, 2, 'valid points only (object + array forms)');
  assert.equal(tele.samples[0], 1);
  assert.equal(tele.samples[4], 5);
  assert.equal(tele.ne, 1);
  tele.load('garbage', 42);
  assert.equal(tele.n, 0);
  assert.equal(tele.ne, 0);
});

function makeRadio() {
  const txs = [];
  let idles = 0;
  const q = createRadioQueue(THREE, {
    audio: {},
    onTx: slot => { txs.push(slot.id); return 1.0; },
    onIdle: () => { idles++; },
  });
  return { q, txs, getIdles: () => idles };
}
const line = (id, pri, cat) => ({ id, pri, cat, ch: 'AWACS', text: id });

test('radio queue: priority order — CRITICAL preempts COMBAT/AMBIENT', () => {
  const { q, txs } = makeRadio();
  assert.equal(q.say(line('a1', PRI.AMBIENT, 'AMBIENT'), { bypass: true }), true);
  assert.equal(q.say(line('c1', PRI.COMBAT, 'COMBAT'), { bypass: true }), true);
  assert.equal(q.say(line('x1', PRI.CRITICAL, 'CRITICAL'), { bypass: true }), true);
  const first = q.update(performance.now() / 1000);
  assert.equal(first.id, 'x1', 'critical transmits first');
  assert.deepEqual(txs, ['x1']);
  q.clear();
});

test('radio queue: gap enforcement and TTL expiry', () => {
  const { q } = makeRadio();
  q.say(line('c1', PRI.COMBAT, 'COMBAT'), { bypass: true });
  // update() takes absolute audio-clock seconds; anchor near performance.now()/1000
  // because say() stamps slots with wall-clock now.
  const t0 = performance.now() / 1000;
  const first = q.update(t0);
  assert.ok(first, 'first transmits immediately');
  assert.equal(q.update(t0 + 0.5), null, 'still transmitting / in tail gap');
  assert.equal(q.update(t0 + 10), null, 'idle after drain (gap elapsed, nothing queued)');
  q.say(line('old', PRI.COMBAT, 'COMBAT'), { bypass: true });
  assert.equal(q.update(t0 + 10 + 100), null, 'stale line expired via TTL');
  q.clear();
});

test('radio queue: cooldowns + duplicate guard reject spam; clear() resets clocks', () => {
  const { q } = makeRadio();
  const p = line('dup', PRI.COMBAT, 'COMBAT');
  assert.equal(q.say(p), true, 'first say accepted');
  assert.equal(q.say(p), false, 'same line inside LINE_CD rejected');
  assert.equal(q.say(p, { bypass: true }), false, 'duplicate queued line rejected even bypassed');
  q.clear(0);
  assert.equal(q.say(p), true, 'clear() resets clocks so the line can go again');
});

test('radio queue: full queue wraps safely (bounded slots)', () => {
  const { q } = makeRadio();
  for (let i = 0; i < Q_N + 6; i++) q.say(line('q' + i, PRI.COMBAT, 'COMBAT'), { bypass: true });
  const st = q.state;
  assert.ok(st.q.length + (st.cur ? 1 : 0) <= Q_N);
  q.clear();
});

test('mem disposal: geometry/material/texture disposal respects shared-material flag', () => {
  let geoDisposed = 0, texDisposed = 0, matDisposed = 0;
  const tex = { isTexture: true, dispose() { texDisposed++; }, image: { width: 4, height: 4 } };
  const mat = { map: tex, normalMap: tex, dispose() { matDisposed++; } };
  const geo = { dispose() { geoDisposed++; } };
  const child = new THREE.Object3D();
  child.geometry = geo; child.material = mat;
  const root = new THREE.Object3D();
  root.add(child);
  disposeObject3D(root, { materials: false });
  assert.equal(geoDisposed, 1, 'geometry freed');
  assert.equal(matDisposed, 0, 'shared material preserved');
  assert.equal(texDisposed, 0);
  disposeObject3D(root);
  assert.equal(geoDisposed, 2);
  assert.equal(texDisposed, 2, 'map+normalMap disposed');
  assert.equal(matDisposed, 1, 'material disposed once (shared map/normalMap instance walked once)');
  disposeObject3D(null);
  disposeTexture(null);
  disposeMaterialTextures(null);
});
