import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dispersionOmega, buildWaveSpectrum, MACRO_SWELLS, OCEAN_WAVE_TABLE, getOceanPreset } from '../../src/ocean_spectrum.js';

const oceanSrc = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/ocean.js'), 'utf8');

function stormMultOf(text) {
  const m = text.match(/\(1(?:\.0)? \+ ([\d.]+) \*/);
  return m ? Number(m[1]) : null;
}

test('ocean clock parity: vertex/fragment/CPU storm multipliers identical and <= 1.2x', () => {
  const vertTw = oceanSrc.match(/float tw = uTime \* \(1\.0 \+ ([\d.]+) \* uChop\);/g) || [];
  assert.equal(vertTw.length, 2, `expected vertex+fragment tw sites, found ${vertTw.length}`);
  const mults = vertTw.map(s => stormMultOf(s));
  const cpu = oceanSrc.match(/waveT \+= dt \* \(1 \+ ([\d.]+) \* chop\)/);
  assert.ok(cpu, 'CPU waveT site found');
  const cpuMult = Number(cpu[1]);
  for (const m of mults) assert.equal(m, cpuMult, 'GPU/CPU storm multiplier parity');
  assert.ok(1 + cpuMult <= 1.2, `storm cap ${1 + cpuMult}x exceeds 1.2x`);
  assert.equal(cpuMult, 0.15, 'physical 1.15x cap at chop=1');
});

test('ocean drift bounds: sDrift and foam scroll at physical Stokes speeds', () => {
  const drifts = [...oceanSrc.matchAll(/sDrift = uWindDir \* tw \* ([\d.]+)/g)].map(m => Number(m[1]));
  assert.equal(drifts.length, 2);
  for (const d of drifts) assert.ok(d <= 2.0, `sDrift ${d} exceeds 2.0 m/s bound`);
  const foam = oceanSrc.match(/U\.uFoamOff\.value\.set\(fract\(ox \/ 9 - waveT \* ([\d.]+) \*/);
  assert.ok(foam, 'uFoamOff scroll site found');
  assert.ok(Number(foam[1]) <= 0.012, `uFoamOff scroll ${foam[1]} exceeds 0.012`);
  const detA = oceanSrc.match(/waveT \* ([\d.]+) \* wx\), fract\(oz \/ 19/);
  assert.ok(detA && Number(detA[1]) <= 0.012);
});

test('dispersionOmega: gravity + capillary, positive and strictly increasing', () => {
  let prev = -1;
  for (const L of [320, 165, 92, 47, 19, 7.7, 3.1, 1.0, 0.5]) {
    const k = (2 * Math.PI) / L;
    const w = dispersionOmega(k);
    assert.ok(Number.isFinite(w) && w > 0, `omega(${k}) = ${w}`);
    assert.ok(w > prev, `omega not increasing at L=${L}: ${w} <= ${prev}`);
    prev = w;
  }
  // Capillary term dominates at short wavelengths: omega(0.5m) >> omega(320m).
  assert.ok(dispersionOmega((2 * Math.PI) / 0.5) > dispersionOmega((2 * Math.PI) / 320) * 10);
});

test('buildWaveSpectrum: 8 waves, sum(Q) <= 0.92, unit dirs, finite QA, 3 cascades', () => {
  const ws = buildWaveSpectrum(1.05);
  assert.equal(ws.length, 8);
  const sumQ = ws.reduce((s, w) => s + w.Q, 0);
  assert.ok(sumQ <= 0.92, `sumQ=${sumQ}`);
  for (const w of ws) {
    assert.ok(Math.abs(Math.hypot(w.dx, w.dz) - 1) < 1e-9, `dir not unit: ${w.dx},${w.dz}`);
    assert.ok(Number.isFinite(w.QA) && Number.isFinite(w.k) && Number.isFinite(w.omega), 'non-finite wave');
    assert.ok(w.omega > 0);
  }
  assert.ok(ws.some(w => w.L >= 60), 'missing mid cascade');
  assert.ok(ws.some(w => w.L >= 12 && w.L <= 80), 'missing mid band');
  assert.ok(ws.some(w => w.L <= 6), 'missing capillary cascade');
  assert.equal(OCEAN_WAVE_TABLE.length, 8);
});

test('MACRO_SWELLS: 320 m primary + cross-sea non-collinear headings', () => {
  assert.equal(MACRO_SWELLS.length, 3);
  assert.ok(MACRO_SWELLS.some(s => s.L >= 280), 'missing >= 280 m primary swell');
  assert.ok(MACRO_SWELLS.some(s => s.L >= 150 && s.L < 280), 'missing cross swell');
  assert.ok(MACRO_SWELLS.some(s => s.L >= 80 && s.L < 150), 'missing secondary swell');
  for (let i = 0; i < MACRO_SWELLS.length; i++) {
    const a = MACRO_SWELLS[i];
    assert.ok(Math.abs(Math.hypot(a.dx, a.dz) - 1) < 1e-6, 'macro dir not unit');
    for (let j = i + 1; j < MACRO_SWELLS.length; j++) {
      const b = MACRO_SWELLS[j];
      const dot = a.dx * b.dx + a.dz * b.dz;
      assert.ok(Math.abs(dot) < 0.95, `collinear macro headings ${i},${j}: dot=${dot}`);
    }
  }
});

test('ocean DST: spectrum invariants hold across 200 randomized wind headings', () => {
  let a = 2463534242;
  const rnd = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < 200; i++) {
    const ws = buildWaveSpectrum((rnd() - 0.5) * Math.PI * 4);
    assert.equal(ws.length, 8);
    for (const w of ws) {
      assert.ok(Number.isFinite(w.QA) && w.QA > 0, `heading ${i}: QA`);
      assert.ok(Math.abs(Math.hypot(w.dx, w.dz) - 1) < 1e-9, `heading ${i}: unit dir`);
    }
  }
});

test('getOceanPreset: calibrated per-theatre presets + safe fallback', () => {
  const valid = p => p && Number.isInteger(p.deep) && Number.isInteger(p.shallow) &&
    p.deep > 0 && p.shallow > 0 && p.swell > 0 && p.chop >= 0 && p.chop <= 1;
  for (const key of ['archipelago', 'strait', 'gorge', 'manhattan']) {
    assert.ok(valid(getOceanPreset(key)), `preset ${key} invalid`);
  }
  assert.ok(valid(getOceanPreset(null)), 'null fallback invalid');
  assert.ok(valid(getOceanPreset('unknown')), 'unknown fallback invalid');
  assert.ok(valid(getOceanPreset(undefined)), 'undefined fallback invalid');
  const arch = getOceanPreset('archipelago'), strait = getOceanPreset('strait');
  assert.notEqual(arch.deep, strait.deep, 'theatre presets must differ');
  assert.ok(strait.swell > arch.swell, 'strait should carry heavier swells');
  assert.ok(getOceanPreset('manhattan').swell < 1, 'harbor bay should be calmer');
});
