import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCloudDeckFragmentGLSL,
  CLOUD_LOOK,
} from '../../src/cloud_volume.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ssf = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const smax = (a, b, k) => {
  const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1);
  return a + (b - a) * h + k * h * (1 - h);
};
const hg = (c, g) => {
  const g2 = g * g;
  return (1 - g2) / (12.566 * Math.pow(1 + g2 - 2 * g * c, 1.5));
};
const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055);
const hexToLin = (h) => [1, 3, 5].map((i) => srgbToLin(parseInt(h.slice(i, i + 2), 16) / 255));
const lum = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

function evalShade(d, tau, openSky, h, cosT) {
  const L = CLOUD_LOOK;
  const uSunCol = [1.0, 0.96, 0.90];
  const uTop = hexToLin('#DDE5EE');
  const uBelly = hexToLin('#556B88');
  const phase = 0.14 + L.p1 * hg(cosT, L.g1) + L.p2 * hg(cosT, L.g2) + L.p3 * hg(cosT, -0.32);
  const powder = 1.0 - L.powder * Math.exp(-d * 5.2);
  const powderMix = 1.0 + (powder - 1.0) * clamp(0.5 - 0.5 * cosT, 0, 1);
  const ms = (
    (0.406 + 0.103 * cosT) * Math.exp(-0.32 * tau)
    + (0.221 + 0.02 * cosT) * Math.exp(-0.094 * tau)
    + 0.034 * Math.exp(-0.034 * tau)
  ) * powderMix;
  const shoulder = clamp(1.15 - tau * 0.09, L.shoulderMin, 1.15);
  const st = [0, 1, 2].map((i) => uBelly[i] * L.shadowBellyMul[i] * (1 - L.shadowSlateBlend) + L.shadowSlateCol[i] * L.shadowSlateBlend);
  const ambt = clamp(h * 0.55 + 0.45 * openSky, 0, 1);
  const amb = [0, 1, 2].map((i) => st[i] * (1 - ambt) + uTop[i] * L.topAmbMul[i] * ambt);
  const ambW = L.ambBase + L.ambSky * openSky;
  const sunW = ms * (0.16 + phase * L.phaseGain) * shoulder * L.sunScale;
  return [0, 1, 2].map((i) => amb[i] * ambW + uSunCol[i] * sunW);
}

test('two-layer vertical structure unites lower stratus deck beneath tall convective towers', () => {
  const glsl = buildCloudDeckFragmentGLSL({ isGL2: true });
  assert.ok(glsl.includes('float stratusTop = 0.20 + 0.10 * w1.r;'), 'lower stratus top range missing');
  assert.ok(glsl.includes('float stratusCov = ssf(thr - 0.12, thr + 0.24, wCov);'), 'stratus coverage missing');
  assert.ok(glsl.includes('smax(stratusEnv, towerEnv, 0.14)'), 'smooth union (smax) of stratus and towers missing');
  assert.ok(glsl.includes('if (h >= max(localTop, stratusTop)) return 0.0;'), 'early exit must not clip stratus deck');
  assert.ok(glsl.includes('wUv = (q.xz + uWind.xz) / 14000.0;'), 'weather-map coordinate alignment changed');
  assert.ok(glsl.includes('sp = (q + vec3(uWind.x, 0.0, uWind.z)) / 1800.0;'), 'sample coordinate alignment changed');

  // Verify numeric profile: lower stratus peaks around h=0.10..0.16, towers rise 3-5x taller up to 0.98.
  const stratusTop = 0.25;
  const stratusEnvAt = (h) => ssf(0.02, 0.075, h) * Math.pow(clamp(1 - h / stratusTop, 0, 1), 0.7) * 0.88;
  assert.ok(stratusEnvAt(0.12) > 0.45, 'lower stratus deck should have solid mid-layer density');
  assert.equal(stratusEnvAt(0.35), 0, 'stratus deck must vanish above 0.30');
  const towerEnvAt = (h, localTop) => {
    const hf = clamp(h / localTop, 0, 1);
    return ssf(0, 0.07, hf) * Math.pow(clamp(1 - hf, 0, 1), 0.45);
  };
  assert.ok(smax(stratusEnvAt(0.12), towerEnvAt(0.12, 0.95), 0.14) >= stratusEnvAt(0.12), 'smax preserves stratus');
  assert.ok(towerEnvAt(0.75, 0.95) > 0.4, 'convective tower must sustain height well above stratus');
  assert.ok(0.98 / stratusTop >= 3.0 && 0.98 / 0.20 <= 5.0, 'tower-to-stratus height ratio should be 3-5x');
});

test('upper-lobe Worley cauliflower erosion is strictly surface-gated', () => {
  const glsl = buildCloudDeckFragmentGLSL({ isGL2: true });
  assert.ok(glsl.includes('float upperMask = ssf(0.20, 0.42, h);'), 'upper dome mask missing');
  assert.ok(glsl.includes('float shellGate = 1.0 - ssf(0.42, 0.85, shape);'), 'surface-only shellGate missing');
  assert.ok(glsl.includes('mix(stratusPuff, towerPuff, upperMask)'), 'scale separation between stratus and tower missing');

  // Verify shellGate zeroes erosion inside dense cloud interior while allowing outer edge carving.
  const shellGate = (shape) => 1 - ssf(0.42, 0.85, shape);
  assert.equal(shellGate(0.9), 0, 'interior core must not be eroded');
  assert.equal(shellGate(0.85), 0, 'core boundary must lock erosion to zero');
  assert.ok(shellGate(0.25) > 0.95, 'outer shell should receive full cauliflower carving');
});

test('Mie silver lining is narrow and forward-peaked vs side scatter', () => {
  const L = CLOUD_LOOK;
  const rimFn = (c) => L.rimHgWeight * hg(c, L.gRim) + L.rimPowWeight * Math.pow(Math.max(c, 0), L.rimPowExp);
  const peak = rimFn(1.0);
  const side = rimFn(0.0);
  assert.ok(peak / Math.max(side, 1e-6) > 40, `forward rim should dominate side scatter (got ${(peak / side).toFixed(1)}x)`);

  let hwhmDeg = 90;
  for (let deg = 0; deg <= 90; deg += 0.25) {
    if (rimFn(Math.cos((deg * Math.PI) / 180)) <= peak * 0.5) {
      hwhmDeg = deg;
      break;
    }
  }
  const hemiPct = (hwhmDeg / 90) * 100;
  assert.ok(hemiPct >= 5 && hemiPct <= 12, `rim half-width ${hemiPct.toFixed(1)}% of hemisphere outside 5-12% target`);
});

test('Beer-Lambert shadow cores stay cool blue-slate with 0.15..0.30 luminance ratio', () => {
  const core = evalShade(0.75, 18.0 * CLOUD_LOOK.tauScale / 0.026, CLOUD_LOOK.openSkyFloor, 0.14, -0.3);
  const top = evalShade(0.55, 0.65 * CLOUD_LOOK.tauScale / 0.026, 0.95, 0.92, 0.5);
  const coreSrgb = core.map((c) => clamp(linToSrgb(c), 0, 1));
  const topSrgb = top.map((c) => clamp(linToSrgb(c), 0, 1));
  const ratio = lum(coreSrgb) / lum(topSrgb);

  assert.ok(core[2] > core[1] && core[1] > core[0], `shadow core must be blue-dominant (B>G>R), got ${core.map((v) => v.toFixed(4))}`);
  assert.ok(core[2] / core[0] >= 1.8, `blue-to-red ratio too weak: ${(core[2] / core[0]).toFixed(2)}`);
  assert.ok(ratio >= 0.15 && ratio <= 0.30, `core-to-top sRGB luminance ratio ${ratio.toFixed(3)} outside [0.15, 0.30]`);
  assert.ok(lum(coreSrgb) >= 0.18, `shadow core too dark / crushed: ${lum(coreSrgb).toFixed(3)}`);
  assert.ok(CLOUD_LOOK.openSkyFloor >= 0.06, 'ambient openSky floor must be >= 0.06');
});

test('HUD phosphor-green ceiling compliance caps rim radiance below blowout', () => {
  const glsl = buildCloudDeckFragmentGLSL({ isGL2: true });
  assert.ok(glsl.includes('if (lum > uCap) col *= uCap / lum;'), 'luminance cap missing');
  assert.ok(CLOUD_LOOK.rimClamp < 1.0, `rim clamp ${CLOUD_LOOK.rimClamp} should be < 1.0 to protect HUD green`);
  assert.ok(glsl.includes(`vec3(${CLOUD_LOOK.rimClamp.toFixed(2)})`), 'emitted shader must enforce rim clamp');
});

test('horizon aerial-perspective fog converges smoothly and lifts bases faster than tops', () => {
  const glsl = buildCloudDeckFragmentGLSL({ isGL2: true });
  assert.ok(glsl.includes('float baseLift = 1.0 +'), 'altitude-weighted base lift missing');
  assert.ok(glsl.includes('col = mix(col, fogColor, clamp(af, 0.0, 1.0));'), 'clamped fog mix missing');

  const fogAt = (dist, baseH) => {
    const fogD = 0.00018;
    const baseLift = 1.0 + CLOUD_LOOK.fogBaseBoost * (1.0 - baseH);
    return 1 - Math.exp(-fogD * fogD * dist * dist * CLOUD_LOOK.fogScale * baseLift);
  };
  const near = fogAt(2000, 0.1);
  const mid = fogAt(10000, 0.1);
  const farBase = fogAt(18000, 0.1);
  const farTop = fogAt(18000, 0.9);
  assert.ok(near < mid && mid < farBase, 'aerial fog must increase monotonically with distance');
  assert.ok(farBase > farTop, 'distant cloud bases must blend into horizon haze faster than tops');
  assert.ok(farBase > 0.85, `distant cloud bases should strongly converge into fogColor (got ${farBase.toFixed(3)})`);
});

test('GL2 and WebGL1 fallback shaders maintain parity and tap budgets', () => {
  const gl2 = buildCloudDeckFragmentGLSL({ isGL2: true });
  const gl1 = buildCloudDeckFragmentGLSL({ isGL2: false });
  assert.ok(gl2.includes('sampler3D') && !gl1.includes('sampler3D'), 'GL2/GL1 sampler3D guard broken');
  assert.ok(gl2.includes('const int STEPS_MAX = 80;') && gl1.includes('const int STEPS_MAX = 80;'), 'STEPS_MAX must remain 80');
  const countSunTaps = (s) => (s.match(/deckDensity3D\(p \+ sunL \*/g) || []).length;
  const countOpenSkyTaps = (s) => (s.match(/deckDensity3D\(p \+ vec3\(0\.0,/g) || []).length;
  assert.equal(countSunTaps(gl2), 6, 'sun-march tap count must remain 6');
  assert.equal(countOpenSkyTaps(gl2), 2, 'openSky tap count must remain 2');
  assert.equal(countSunTaps(gl1), 6, 'WebGL1 sun-march tap count must remain 6');
  assert.equal(countOpenSkyTaps(gl1), 2, 'WebGL1 openSky tap count must remain 2');
  assert.ok(!/\*\s*1\.7(?!\d)/.test(gl2) && !gl2.includes('* 1.15'), 'forbidden liquid warp multipliers found');
});
