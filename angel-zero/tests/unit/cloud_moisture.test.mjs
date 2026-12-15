import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudMoisture } from '../../src/cloud_moisture.js';

const step = (cm, dt, inCloud, rainHere, sunVisible, seconds) => {
  const n = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < n; i++) cm.update(dt, inCloud, rainHere, sunVisible);
};

test('cloud exit in sunlight: canopyWet impulse > 0.6, rainbow > 0.5, then smooth decay to 0', () => {
  const cm = createCloudMoisture();
  step(cm, 1 / 60, 0.9, 0, 1, 0.5);            // burrow into a thick cumulus core
  cm.update(1 / 60, 0.05, 0, 1);               // punch out into sunlit air
  assert.ok(cm.canopyWet > 0.6, `canopyWet impulse ${cm.canopyWet} <= 0.6`);
  step(cm, 1 / 60, 0, 0, 1, 2);                // rainbow fade-in (~1.2 s)
  assert.ok(cm.rainbow > 0.5, `rainbow ${cm.rainbow} <= 0.5 after fade-in`);
  step(cm, 1 / 60, 0, 0, 1, 30);               // hold expires, long decay tail
  assert.ok(cm.rainbow < 0.05, `rainbow did not decay: ${cm.rainbow}`);
  assert.ok(cm.canopyWet < 0.01, `canopyWet did not decay: ${cm.canopyWet}`);
});

test('night exit: rainbow suppressed to exactly 0 while canopyWet still fires', () => {
  const cm = createCloudMoisture();
  step(cm, 1 / 60, 0.9, 0.4, 0, 0.5);          // deep cloud at night, raining
  cm.update(1 / 60, 0.02, 0.4, 0);             // emerge in the dark
  assert.ok(cm.canopyWet > 0.6, `canopyWet impulse ${cm.canopyWet} <= 0.6 at night`);
  step(cm, 1 / 60, 0, 0.4, 0, 2);
  assert.equal(cm.rainbow, 0);
});

test('cloud moisture: repeated exits re-arm the wetness impulse', () => {
  const cm = createCloudMoisture();
  for (let i = 0; i < 60; i++) cm.update(1 / 60, 1, 0, 1);
  for (let i = 0; i < 60; i++) cm.update(1 / 60, 0, 0, 1);
  assert.ok(cm.canopyWet > 0.3, 'first exit impulse');
  for (let i = 0; i < 60; i++) cm.update(1 / 60, 1, 0, 1);
  for (let i = 0; i < 30; i++) cm.update(1 / 60, 0, 0, 1);
  assert.ok(cm.canopyWet > 0.3, 'second exit re-arms wetness');
});

test('extreme dt and hostile inputs: outputs stay finite and in [0, 1]', () => {
  const cm = createCloudMoisture();
  const dts = [0, 0.5, 1 / 60, 2, -1, Number.NaN, Number.POSITIVE_INFINITY];
  const ics = [0, 0.25, 1, -0.5, 2, Number.NaN];
  for (const dt of dts) {
    for (const ic of ics) {
      cm.update(dt, ic, 0.3, 0.8);
      assert.ok(Number.isFinite(cm.canopyWet) && cm.canopyWet >= 0 && cm.canopyWet <= 1,
        `canopyWet out of range dt=${dt} inCloud=${ic}: ${cm.canopyWet}`);
      assert.ok(Number.isFinite(cm.rainbow) && cm.rainbow >= 0 && cm.rainbow <= 1,
        `rainbow out of range dt=${dt} inCloud=${ic}: ${cm.rainbow}`);
    }
  }
});
