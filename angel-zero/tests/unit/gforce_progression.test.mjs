import test from 'node:test';
import assert from 'node:assert/strict';
import { createGForce } from '../../src/gforce.js';
import { createAudio } from '../../src/audio.js';

function makeMockTHREE() {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
    divideScalar(s) { this.x /= s; this.y /= s; this.z /= s; return this; }
    length() { return Math.hypot(this.x, this.y, this.z); }
    applyQuaternion() { return this; }
  }
  class Quaternion {
    copy() { return this; }
    invert() { return this; }
  }
  const MathUtils = {
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep: (x, min, max) => {
      if (x <= min) return 0;
      if (x >= max) return 1;
      const t = (x - min) / (max - min);
      return t * t * (3 - 2 * t);
    }
  };
  return { Vector3, Quaternion, MathUtils };
}

function makeRig({ difficulty = 'NORMAL', nogloc = false, debug = false, query = '' } = {}) {
  const THREE = makeMockTHREE();
  const state = {
    position: new THREE.Vector3(0, 3000, 0),
    velocity: new THREE.Vector3(0, 0, -250),
    quaternion: new THREE.Quaternion(),
    pitchRate: 0, rollRate: 0, yawRate: 0, alpha: 0, speed: 250,
    highG: false, stalled: false,
    gStrain: 0, negGStrain: 0, glocT: 0, glocWakeT: 0, pilotK: 1
  };
  const gsys = createGForce(THREE, {
    state,
    AC: { gMaxClean: 9, gMin: -3 },
    storeCounts: () => ({ msl: 4, bomb: 0 }),
    getDifficulty: () => difficulty,
    getBeatPhase: () => 0,
    nogloc,
    Q: new URLSearchParams(query),
    DEBUG: debug,
    isCameraActive: () => true,
    getTime: () => 1.25
  });
  return { THREE, state, gsys };
}

function makeAudioParam(init = 0) {
  return {
    value: init,
    _t: init,
    events: [],
    setValueAtTime(v) { this.value = v; this._t = v; },
    linearRampToValueAtTime(v) { this.value = v; this._t = v; },
    exponentialRampToValueAtTime(v) { this.value = v; this._t = v; },
    setTargetAtTime(v) { this.value = v; this._t = v; },
    cancelScheduledValues() { /* noop */ }
  };
}

function makeMockAudioEnv() {
  const makeNode = (extra = {}) => ({
    connect() { return arguments[0] || this; },
    disconnect() { /* noop */ },
    start() { /* noop */ },
    stop() { /* noop */ },
    ...extra
  });
  class MockAudioContext {
    constructor() {
      this.currentTime = 0;
      this.sampleRate = 48000;
      this.state = 'running';
      this.destination = makeNode();
      this.listener = {
        positionX: makeAudioParam(0), positionY: makeAudioParam(0), positionZ: makeAudioParam(0),
        forwardX: makeAudioParam(0), forwardY: makeAudioParam(0), forwardZ: makeAudioParam(-1),
        upX: makeAudioParam(0), upY: makeAudioParam(1), upZ: makeAudioParam(0)
      };
    }
    resume() { return Promise.resolve(); }
    suspend() { return Promise.resolve(); }
    createGain() { return makeNode({ gain: makeAudioParam(1) }); }
    createOscillator() { return makeNode({ type: 'sine', frequency: makeAudioParam(440), detune: makeAudioParam(0) }); }
    createBiquadFilter() { return makeNode({ type: 'lowpass', frequency: makeAudioParam(1000), Q: makeAudioParam(0.7), gain: makeAudioParam(0) }); }
    createDynamicsCompressor() { return makeNode({ threshold: makeAudioParam(-24), knee: makeAudioParam(30), ratio: makeAudioParam(12), attack: makeAudioParam(0.003), release: makeAudioParam(0.25) }); }
    createAnalyser() { return makeNode({ fftSize: 2048, getFloatTimeDomainData() { /* noop */ } }); }
    createBuffer(ch, len) { return { length: len, numberOfChannels: ch, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return makeNode({ buffer: null, loop: false, playbackRate: makeAudioParam(1) }); }
    createWaveShaper() { return makeNode({ curve: null, oversample: 'none' }); }
    createStereoPanner() { return makeNode({ pan: makeAudioParam(0) }); }
    createPanner() { return makeNode({ positionX: makeAudioParam(0), positionY: makeAudioParam(0), positionZ: makeAudioParam(0), orientationX: makeAudioParam(0), orientationY: makeAudioParam(0), orientationZ: makeAudioParam(-1) }); }
    createDelay() { return makeNode({ delayTime: makeAudioParam(0) }); }
    createConvolver() { return makeNode({ buffer: null, normalize: true }); }
    createChannelMerger() { return makeNode(); }
    createChannelSplitter() { return makeNode(); }
    decodeAudioData() { return Promise.reject(new Error('no samples in unit test')); }
  }
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  globalThis.window = { AudioContext: MockAudioContext };
  globalThis.fetch = () => Promise.reject(new Error('no fetch in unit test'));
  return {
    restore() {
      if (prevWin === undefined) delete globalThis.window;
      else globalThis.window = prevWin;
      if (prevFetch === undefined) delete globalThis.fetch;
      else globalThis.fetch = prevFetch;
    }
  };
}

test('normal 5G dogfight turn stays clear of greyout, tunnel, and blackout', () => {
  const { state, gsys } = makeRig({ difficulty: 'NORMAL' });
  const ctx = { active: true, overrideG: 5.0, gFelt: 5.0 };
  for (let i = 0; i < 600; i++) gsys.tick(1 / 60, ctx);
  assert.equal(state.gf.greyout, 0);
  assert.equal(state.gf.tunnel, 0);
  assert.equal(state.gf.blackout, 0);
  assert.equal(state.gf.phase, 'NORMAL');
  assert.equal(state.gf.perfusion, 1);
});

test('sustained 7-9G progresses monotonically greyout -> tunnel -> blackout', () => {
  const glocTimes = [];
  for (const g of [7, 8, 9]) {
    const { state, gsys } = makeRig({ difficulty: 'NORMAL' });
    const ctx = { active: true, overrideG: g, gFelt: g };
    let prevGrey = 0, prevTun = 0, prevBlack = 0;
    let tGrey = -1, tTun = -1, tBlack = -1;
    let sawGreyBeforeTunnel = false;

    for (let i = 1; i <= 3600; i++) {
      gsys.tick(1 / 60, ctx);
      const t = i / 60;
      const gf = state.gf;
      if (tBlack < 0) {
        // Before GLOC exits, each stage must be monotonic non-decreasing.
        assert.ok(gf.greyout + 1e-9 >= prevGrey, `${g}G greyout regressed at t=${t}`);
        assert.ok(gf.tunnel + 1e-9 >= prevTun, `${g}G tunnel regressed at t=${t}`);
        assert.ok(gf.blackout + 1e-9 >= prevBlack, `${g}G blackout regressed at t=${t}`);
        assert.ok(gf.greyout + 1e-9 >= gf.tunnel, `${g}G tunnel exceeded greyout at t=${t}`);
      }
      if (tGrey < 0 && gf.greyout > 0.01) tGrey = t;
      if (gf.greyout > 0.05 && gf.tunnel === 0) sawGreyBeforeTunnel = true;
      if (tTun < 0 && gf.tunnel > 0.01) tTun = t;
      if (tBlack < 0 && gf.phase === 'GLOC') {
        tBlack = t;
        assert.equal(gf.blackout, 1);
        break;
      }
      prevGrey = gf.greyout;
      prevTun = gf.tunnel;
      prevBlack = gf.blackout;
    }

    assert.ok(tGrey > 0, `${g}G must enter greyout`);
    assert.ok(tTun > tGrey, `${g}G must narrow tunnel after greyout (${tGrey} -> ${tTun})`);
    assert.ok(tBlack > tTun, `${g}G must black out after tunnel (${tTun} -> ${tBlack})`);
    assert.ok(sawGreyBeforeTunnel, `${g}G must show peripheral greyout before tunnel starts`);
    glocTimes.push(tBlack);
  }
  assert.ok(glocTimes[2] < glocTimes[1] && glocTimes[1] < glocTimes[0],
    `9G < 8G < 7G GLOC time order violated: ${glocTimes.join(', ')}`);
});

test('ROOKIE mode (gloc: false) never enters GLOC under sustained 9G', () => {
  const { state, gsys } = makeRig({ difficulty: 'ROOKIE' });
  const ctx = { active: true, overrideG: 9.0, gFelt: 9.0 };
  for (let i = 0; i < 1800; i++) {
    gsys.tick(1 / 60, ctx);
    assert.notEqual(state.gf.phase, 'GLOC');
    assert.equal(state.gf.blackout, 0);
    assert.equal(state.gf.glocT, 0);
  }
  assert.equal(state.gf.greyout, 1);
  assert.equal(state.gf.tunnel, 1);
});

test('?debug&perf= overrides postPack.perfusion only when DEBUG is true', () => {
  const dbg = makeRig({ debug: true, query: 'perf=0.45' });
  assert.equal(dbg.gsys.post('COCKPIT').perfusion, 0.45);
  dbg.gsys.tick(1 / 60, { active: true, overrideG: 9.0, gFelt: 9.0 });
  assert.equal(dbg.gsys.post('COCKPIT').perfusion, 0.45);

  const prod = makeRig({ debug: false, query: 'perf=0.45' });
  assert.equal(prod.gsys.post('COCKPIT').perfusion, 1);
});

test('audioPack and Web Audio N.tunnel sweep + AGSM strain stay bounded', () => {
  const { gsys } = makeRig({ difficulty: 'NORMAL' });
  const mock = makeMockAudioEnv();
  try {
    const audio = createAudio({ aircraft: 'F22A' });
    assert.equal(audio.init(), true);
    audio.resume();

    const samples = [];
    for (const perf of [1.0, 0.65, 0.45, 0.25]) {
      const ctx = { active: true, overrideG: 8.5, gFelt: 8.5 };
      gsys.tick(1 / 60, ctx);
      gsys.state.perfusion = perf;
      gsys.state.agsm = perf < 0.7 ? 0.9 : 0.4;
      gsys.state.stamina = perf;
      const pack = gsys.audioMix();
      assert.ok(pack.agsm >= 0 && pack.agsm <= 1);
      assert.ok(pack.exertion >= 0 && pack.exertion <= 1);
      assert.ok(pack.stamina >= 0 && pack.stamina <= 1);
      assert.ok(pack.perfusion >= 0 && pack.perfusion <= 1.5);

      audio.update({
        dt: 1 / 60, speed: 250, throttle: 0.9, cockpit: true, onGround: false, engineOn: true,
        gLoad: 8.5, gStrain: 1 - perf, gloc: false, gNeg: 0, g: pack
      });
      samples.push({ perf, tunnel: audio.gmix.lp, grunt: audio.gmix.grunt, hiss: audio.gmix.hiss });
    }

    // Tunnel low-pass must sweep strictly downward as perfusion falls 1.0 -> 0.25.
    assert.equal(samples[0].tunnel, 14000);
    assert.ok(samples[1].tunnel < samples[0].tunnel);
    assert.ok(samples[2].tunnel < samples[1].tunnel);
    assert.ok(samples[3].tunnel <= 330 && samples[3].tunnel >= 200);
    // AGSM grunt and G-suit hiss stay active and bounded.
    assert.ok(samples[3].grunt > 0 && samples[3].grunt <= 1);
    assert.ok(samples[0].hiss > 0 && samples[0].hiss <= 0.5);

    // GLOC clamps tunnel to 200 Hz and mutes AGSM grunt.
    gsys.state.phase = 'GLOC';
    const glocPack = gsys.audioMix();
    assert.equal(glocPack.gloc, true);
    audio.update({
      dt: 1 / 60, speed: 250, throttle: 0.9, cockpit: true, onGround: false, engineOn: true,
      gLoad: 9.0, gStrain: 1, gloc: true, gNeg: 0, g: glocPack
    });
    assert.equal(audio.gmix.lp, 200);
    assert.equal(audio.gmix.grunt, 0);
  } finally {
    mock.restore();
  }
});

test('hot-path methods reuse preallocated objects with zero per-frame allocations', () => {
  const { gsys, state } = makeRig({ difficulty: 'NORMAL' });
  const ctx = { active: true, overrideG: 8.0, gFelt: 8.0 };
  const p0 = gsys.post('COCKPIT');
  const a0 = gsys.audioMix();
  const h0 = gsys.updateHead(1 / 60, 'COCKPIT');
  const gf0 = state.gf;
  const keyCount0 = Object.keys(state.gf).length;

  for (let i = 0; i < 300; i++) {
    gsys.tick(1 / 60, ctx);
    assert.equal(gsys.post('COCKPIT'), p0);
    assert.equal(gsys.audioMix(), a0);
    assert.equal(gsys.updateHead(1 / 60, 'COCKPIT'), h0);
    assert.equal(state.gf, gf0);
  }
  assert.equal(Object.keys(state.gf).length, keyCount0);
});
