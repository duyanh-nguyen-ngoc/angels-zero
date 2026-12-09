import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../../src/state.js';
import { encodeReplay, decodeReplay } from '../../src/replay_share.js';

function makeMockTHREE() {
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    clone() { return new Vector3(this.x, this.y, this.z); }
  }
  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  }
  return { Vector3, Quaternion };
}

test('createGameState initializes finite flight and combat state contracts', () => {
  const { state, combat, SPAWN } = createGameState(makeMockTHREE());
  assert.equal(SPAWN.z, 7600);
  assert.notEqual(state.position, SPAWN);
  assert.equal(state.position.z, SPAWN.z);
  assert.equal(state.speed, 200);
  assert.equal(state.fuel, 13455);
  assert.equal(state.gearDown, false);
  assert.equal(combat.health, 100);
  assert.equal(combat.dead, false);
  assert.equal(typeof state.ctl.pitch, 'number');
});

test('encodeReplay and decodeReplay round-trip sortie metadata and trace cleanly', async () => {
  const token = await encodeReplay(
    {
      callsign: 'VIPER-1',
      mission: 'AIR_SUPERIORITY',
      aircraft: 'F22A',
      outcome: 'CLEARED',
      rank: 'S',
      score: 12450,
      kills: 5,
      timeS: 142
    },
    [[0, 0], [120, -340], [500, -1200]],
    [{ kind: 'KILL', x: 500, z: -1200, t: 88 }]
  );
  assert.equal(typeof token, 'string');
  assert.ok(token.length > 10);

  const decoded = await decodeReplay(token);
  assert.ok(decoded);
  assert.equal(decoded.meta.callsign, 'VIPER-1');
  assert.equal(decoded.meta.mission, 'AIR_SUPERIORITY');
  assert.equal(decoded.meta.aircraft, 'F22A');
  assert.equal(decoded.meta.outcome, 'CLEARED');
  assert.equal(decoded.meta.score, 12450);
  assert.equal(decoded.meta.kills, 5);
  assert.equal(decoded.trace.length, 3);
  assert.equal(decoded.events[0].kind, 'KILL');
});
