import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_PATH = path.resolve(__dirname, '../../src/cockpit_f22.js');
const SRC = fs.readFileSync(SRC_PATH, 'utf8');

function extractEnvMapIntensity(matName) {
  const m = SRC.match(/if \(envTex\) \{([\s\S]*?)\n      \}/);
  assert.ok(m, 'envTex material tuning block should exist');
  const body = m[1];
  const branches = [...body.matchAll(/(?:if|else if) \(\/(.+?)\/\.test\(m\.name\)\) m\.envMapIntensity = ([0-9.]+);/g)];
  for (const [, pattern, value] of branches) {
    if (new RegExp(pattern).test(matName)) return Number(value);
  }
  const fallback = body.match(/else m\.envMapIntensity = ([0-9.]+);/);
  return fallback ? Number(fallback[1]) : null;
}

test('cockpit_f22 removes cartoon solid orange/blue attitude fills', () => {
  const bannedColors = ['#0284c7', '#c26a28', 'rgba(2,132,199,0.55)', 'rgba(194,106,40,0.55)'];
  for (const color of bannedColors) {
    assert.equal(SRC.includes(color), false, `cartoon attitude color ${color} should not appear in cockpit_f22.js`);
  }
  // Dark-field tactical displays & green weapons bay schematic markers
  assert.ok(SRC.includes("'#020b16'") || SRC.includes("'#030a12'"), 'dark-field radar background expected');
  assert.ok(SRC.includes("'SMS // WEAPONS BAY'"), 'SMFD_C dark-green weapons bay schematic expected');
  assert.ok(SRC.includes("'#020b07'"), 'SMFD_C dark-green background expected');
  assert.ok(SRC.includes('Dark-field pitch ladder'), 'UFD_R dark-field attitude ladder expected');
});

test('cockpit_f22 damps matte dielectric envMapIntensity to 0.25-0.35 while preserving metal/lens', () => {
  const matteMats = [
    'ckp_shroud',
    'ckp_shroud_main',
    'ckp_panel_hero',
    'ckp_tubwall_sec',
    'ckp_bezel',
    'ckp_osb',
    'ckp_key',
    'ckp_black',
    'ckp_seat',
    'ckp_floor'
  ];
  for (const name of matteMats) {
    const intensity = extractEnvMapIntensity(name);
    assert.ok(intensity !== null, `${name} should resolve an envMapIntensity`);
    assert.ok(
      intensity >= 0.25 && intensity <= 0.35,
      `${name} envMapIntensity=${intensity} should be within [0.25, 0.35]`
    );
  }
  assert.ok(extractEnvMapIntensity('ckp_metal') >= 1.0, 'bare metal specular reflection preserved');
  assert.ok(extractEnvMapIntensity('ckp_lens') >= 1.0, 'optics lens reflection preserved');
  assert.ok(extractEnvMapIntensity('ckp_sill') > 0.35, 'diamond-plate sill retains metallic glint');
});

test('cockpit_f22 preserves all 11 GLB node bindings and guardrails', () => {
  const requiredNodes = [
    'Screen_PMFD',
    'Screen_SMFD_L',
    'Screen_SMFD_R',
    'Screen_UFD_L',
    'Screen_UFD_R',
    'Screen_SMFD_C',
    'HUD_Anchor',
    'Stick_Gimbal',
    'Throttle_L',
    'Throttle_R',
    'Gear_Handle'
  ];
  for (const node of requiredNodes) {
    const needle = node === 'HUD_Anchor' ? 'HUD_ANCHOR' : node;
    assert.ok(SRC.includes(needle), `GLB binding ${node} must remain present`);
  }
  assert.ok(SRC.startsWith('// @ts-check'), 'file must keep // @ts-check');
  assert.ok(SRC.includes('willReadFrequently: true'), 'live canvases must pass willReadFrequently: true');
});
