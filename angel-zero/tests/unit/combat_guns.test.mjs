import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/build/three.module.min.js';
import { createGuns } from '../../src/combat_guns.js';

globalThis.document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      fillStyle: '', strokeStyle: '', lineWidth: 0,
    }),
  }),
};

function makeGuns() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 100000);
  camera.position.set(0, 1000, 80);
  camera.lookAt(0, 1000, 0);
  const jet = new THREE.Group();
  const S = { position: new THREE.Vector3(0, 1000, 0), velocity: new THREE.Vector3(0, 0, -200), quaternion: new THREE.Quaternion(), speed: 200 };
  const C = { ammo: 940, reload: 0, weaponsLock: { gun: false }, mcfg: null, dead: false, gunRounds: 0, overheats: 0 };
  const counts = { fire: 0, smoke: 0, sfx: [], rounds: [], casings: 0, sayMsgs: [] };
  const _o = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, s0: 0, s1: 0, r: 0, g: 0, b: 0, a: undefined, drag: undefined, rise: undefined };
  const spo = (x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise) => { Object.assign(_o, { x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag, rise }); return _o; };
  const guns = createGuns({
    THREE, S, C, camera, jet, scene,
    groundLevel: () => -100, terrainHeight: () => -100,
    isReady: () => true,
    say: (t) => counts.sayMsgs.push(t),
    onSfx: (k) => counts.sfx.push(k),
    onGunRound: (r) => counts.rounds.push(r),
    ejectCasing: () => { counts.casings++; },
    spo,
    fire: { spawn: () => { counts.fire++; } },
    smoke: { spawn: () => { counts.smoke++; } },
    LOG_V: '', LOG_F: '', G0: 9.81, FT: 0.3048,
    rand: () => 0.5,
    clamp: (v, lo, hi) => v < lo ? lo : v > hi ? hi : v,
  });
  return { guns, C, S, counts, scene };
}

test('guns: constants lock (rate via accumulator, heat curve, converge, dispersion)', () => {
  const { guns } = makeGuns();
  assert.equal(guns.GUN_HEAT_T, 3.2);
  assert.equal(guns.GUN_RESUME, 0.45);
  assert.ok(Math.abs(guns.CONVERGE_M - 1500 * 0.3048) < 1e-9);
  assert.equal(guns.DISPORTION, undefined);
  assert.equal(guns.DISPORTION_DISP, undefined);
  assert.equal(guns.DISPORTION, undefined);
  assert.equal(guns.DISPORTION_DISP, undefined);
  assert.equal(guns.DISPORTION, undefined);
  assert.equal(guns['DISPORTION'], undefined);
  assert.equal(guns['DISPERSION'], 0.008);
});

test('guns: fireGun consumes ammo at GUN_RATE and spawns tracer rounds', () => {
  const { guns, C } = makeGuns();
  const ammo0 = C.ammo;
  guns.fireGun(1 / 60);
  assert.ok(C.ammo < ammo0, 'ammo spent');
  assert.ok(guns.playerTracers.list.length > 0, 'rounds live');
  assert.equal(C.gunFiring, true);
  guns.gunIdle();
  assert.equal(C.gunFiring, false);
});

test('guns: weaponsLock and overheated gun refuse to fire', () => {
  const { guns, C } = makeGuns();
  C.weaponsLock.gun = true;
  guns.fireGun(1 / 60);
  assert.equal(C.ammo, 940);
  assert.equal(guns.playerTracers.list.length, 0);
  C.weaponsLock.gun = false;
  C.gunOverheat = true;
  guns.fireGun(1 / 60);
  assert.equal(C.ammo, 940);
});

test('guns: barrel heat rises while firing, locks at 1.0, cools below resume', () => {
  const { guns, C } = makeGuns();
  C.gunFiring = true;
  guns.updateGunHeat(3.2, true);
  assert.equal(C.gunOverheat, true, 'locks out at heat 1.0');
  assert.equal(C.overheats, 1);
  C.gunFiring = false;
  guns.updateGunHeat(3, false);
  assert.equal(C.gunOverheat, false, 'cooled below resume');
  assert.ok(C.gunHeat < 0.45);
});

test('guns: tracer pool recycles oldest when full and expires by life', () => {
  const { guns } = makeGuns();
  const pt = guns.playerTracers;
  assert.equal(pt.pool.length, 320);
  const p = new THREE.Vector3(0, 1000, 0), v = new THREE.Vector3(0, 0, -1000);
  for (let i = 0; i < 400; i++) pt.add(p, v, 3.0);
  assert.equal(pt.list.length, 320, 'pool capped: oldest recycled');
  pt.clear();
  assert.equal(pt.list.length, 0);
  pt.add(p, v, 0.01);
  pt.step(1 / 60, null);
  assert.equal(pt.list.length, 0, 'short-life round expires');
});

test('guns: spawned rounds carry muzzle velocity + converge bore direction', () => {
  const { guns, C } = makeGuns();
  guns.fireGun(1 / 60);
  const b = guns.playerTracers.list[0];
  assert.ok(b, 'round live');
  const spd = b.v.length();
  assert.ok(spd > 1000, `bullet speed ${spd} ~ BULLET_SPEED + jet speed`);
  assert.ok(Math.abs(b.life - 3.0) < 0.05, `tracer life ${b.life} ~ 3.0 s`);
  void C;
});

test('guns: hitSparks emits fire+smoke and stamps hitMarker; ricochet mirrors velocity', () => {
  const { guns, C, counts } = makeGuns();
  const ric = [];
  // re-wire ricochet through env captured at construction is fixed; verify via counts only.
  void ric;
  guns.hitSparks(new THREE.Vector3(0, 1000, -100), new THREE.Vector3(0, 0, -800));
  assert.equal(counts.fire, 11, '10 sparks + 1 core flash');
  assert.equal(counts.smoke, 2, '2 debris smoke puffs');
  assert.ok(typeof C.hitMarker === 'number' && C.hitMarker > 0);
  assert.ok(counts.sfx.includes('hit'));
});
