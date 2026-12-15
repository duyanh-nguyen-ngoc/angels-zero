import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createGfxQuality } from '../../src/gfx_quality.js';
import { createPhotoMode } from '../../src/photo_mode.js';

globalThis.window = { devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720 };
globalThis.innerWidth = 1280; globalThis.innerHeight = 720;
globalThis.document = globalThis.document || { hidden: false, getElementById: () => null };

function makeGfx() {
  const renderer = {
    _pr: 1,
    info: { memory: { textures: 0 } },
    capabilities: { getMaxAnisotropy: () => 8 },
    getPixelRatio() { return this._pr; },
    setPixelRatio(v) { this._pr = v; },
    setSize() {},
  };
  const calls = { ray: null, distortion: null, post: null, refl: null, disp: null, cloudQ: null, cloudSteps: null };
  const g = createGfxQuality({
    THREE, renderer,
    nvg: { setSize() {}, setRayQuality(v) { calls.ray = v; }, setDistortion(v) { calls.distortion = v; }, setPostEnabled(v) { calls.post = v; } },
    scene: new THREE.Scene(),
    hwTier: { dprCap: 1.5, postEnabled: true, reflectScale: 0.5, skyRays: 32, cloudSteps: 32, maxAniso: 8 },
    oceanSys: { setReflection: (a, s) => { calls.refl = [a, s]; }, setDisplacement: v => { calls.disp = v; } },
    vfx: { setCloudQuality: v => { calls.cloudQ = v; }, setCloudSteps: v => { calls.cloudSteps = v; } },
    isPlay: () => true,
    initialMode: 'AUTO', initialLevel: 0, isLowMem: false,
  });
  return { g, calls, renderer };
}

test('gfx_quality: LOW mode pins DPR 1, kills post/rays/clouds to floor', () => {
  const { g, calls } = makeGfx();
  g.setGfxMode('LOW');
  g.applyGfx();
  assert.equal(g.gfx.dpr, 1);
  assert.equal(calls.ray, 0);
  assert.equal(calls.distortion, false);
  assert.equal(calls.post, false);
  assert.equal(calls.refl[0], false);
  assert.equal(calls.cloudSteps, 8);
});

test('gfx_quality: AUTO ladder steps down at avg>26ms and never past level 4', () => {
  const { g } = makeGfx();
  g.setGfxMode('AUTO');
  for (let i = 0; i < 200; i++) g.gfxTick(0.03);   // 30 ms frames
  assert.ok(g.gfx.level >= 1, `level=${g.gfx.level}`);
  assert.ok(g.gfx.level <= 4);
  for (let i = 0; i < 600; i++) g.gfxTick(0.03);
  assert.equal(g.gfx.level, 4, 'saturates at level 4');
  assert.equal(g.gfx.cockpit10Hz, true);
});

test('gfx_quality: AUTO recovers upward at avg<15ms after cooldown', () => {
  const { g } = makeGfx();
  g.setGfxMode('AUTO');
  g.gfx.level = 3;
  for (let i = 0; i < 400; i++) g.gfxTick(0.005);   // 5 ms frames
  assert.ok(g.gfx.level < 3, `recovered to ${g.gfx.level}`);
});

test('gfx_quality: invalid mode falls back to AUTO; ring resets on set', () => {
  const { g } = makeGfx();
  g.setGfxMode('ULTRA');
  assert.equal(g.gfx.mode, 'AUTO');
  assert.equal(g.gfx.n, 0);
  assert.equal(g.gfx.sum, 0);
});

test('gfx_quality: cockpitTick throttles to ~10 Hz at level 4 only', () => {
  const { g } = makeGfx();
  let calls = 0;
  const upd = () => { calls++; };
  g.cockpitTick(1 / 60, 0, null, null, upd);
  g.cockpitTick(1 / 60, 1, null, null, upd);
  assert.equal(calls, 2, 'full rate below level 4');
  g.gfx.level = 4; g.gfx.mode = 'AUTO'; g.applyGfx();
  assert.equal(g.gfx.cockpit10Hz, true);
  calls = 0;
  for (let i = 0; i < 60; i++) g.cockpitTick(1 / 60, i, null, null, upd);
  assert.ok(calls <= 11, `throttled calls=${calls} in 1 s`);
});

test('gfx_quality: tuneTexture caps aniso once and fixes data colorSpace', () => {
  const { g } = makeGfx();
  const tex = {
    isTexture: true, image: { width: 256, height: 256 }, generateMipmaps: true,
    colorSpace: 'srgb', anisotropy: 1, minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter, needsUpdate: false,
  };
  g.tuneTexture(tex, true);
  assert.equal(tex.anisotropy, g.MAX_ANISO);
  assert.equal(tex.colorSpace, THREE.NoColorSpace);
  assert.equal(tex.needsUpdate, true);
  assert.equal(g.texStats.textures, 1);
  g.tuneTexture(tex, true);
  assert.equal(g.texStats.textures, 1, 'WeakSet: tuned once');
});

function makePhoto() {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 10000);
  const state = { position: new THREE.Vector3(0, 1000, 0) };
  const renderer = { domElement: {} };
  const calls = { setView: [], released: false, sideFx: 0 };
  const pm = createPhotoMode({
    THREE, camera, state, renderer,
    setView: v => calls.setView.push(v),
    getCamMode: () => 'CHASE',
    canEnter: () => true,
    releaseFreeLook: () => { calls.released = true; },
    pokeClock: () => {},
    syncCameraSideEffects: () => { calls.sideFx++; },
  });
  return { pm, camera, calls };
}

test('photo_mode: enter seeds orbit defaults and positions camera on the shell', () => {
  const { pm, camera, calls } = makePhoto();
  pm.enterPhotoMode();
  assert.equal(pm.photo.on, true);
  assert.equal(calls.released, true);
  const dist = camera.position.distanceTo(new THREE.Vector3(0, 1000, 0));
  assert.ok(Math.abs(dist - 24) < 1e-6, `dist=${dist}`);
  assert.ok(Math.abs(camera.fov - 46) < 0.06);
  assert.ok(calls.sideFx >= 1);
});

test('photo_mode: drag/wheel math clamps pitch and distance', () => {
  const { pm } = makePhoto();
  pm.enterPhotoMode();
  pm.handleMouseDown({ button: 0 });
  const yaw0 = pm.photo.yaw;
  pm.handleMouseMove({ movementX: 10, movementY: 10000 });
  assert.ok(pm.photo.yaw < yaw0);
  assert.ok(pm.photo.pitch <= 1.35);
  pm.handleWheel({ deltaY: 120, preventDefault() {} });
  assert.ok(pm.photo.dist > 24);
  pm.handleWheel({ deltaY: -120, preventDefault() {} });
  pm.handleWheel({ deltaY: -120, preventDefault() {} });
  pm.handleWheel({ deltaY: -120, preventDefault() {} });
  assert.ok(pm.photo.dist >= 8 && pm.photo.dist <= 90, `dist clamp respected: ${pm.photo.dist}`);
  for (let i = 0; i < 30; i++) pm.handleWheel({ deltaY: -120, preventDefault() {} });
  assert.equal(pm.photo.dist, 8, 'dist floors at 8');
  pm.handleMouseDown({ button: 0 });
  pm.handleMouseMove({ movementX: 0, movementY: -100000 });
  assert.equal(pm.photo.pitch, -1.25, 'pitch floors at -1.25');
  pm.handleMouseUp({ button: 0 });
});

test('photo_mode: exit restores camera mode/FOV; capture arms snapshot', () => {
  const { pm, camera, calls } = makePhoto();
  pm.enterPhotoMode();
  pm.capturePhotoPNG();
  assert.equal(pm.photo.snapNext, true);
  pm.takeSnapshotIfPending();
  assert.equal(pm.photo.snapNext, false);
  pm.exitPhotoMode();
  assert.equal(pm.photo.on, false);
  assert.equal(camera.fov, 60);
  assert.deepEqual(calls.setView, ['CHASE']);
});
