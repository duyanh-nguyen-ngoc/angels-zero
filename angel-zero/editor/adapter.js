// ANGELS ZERO — Production-to-Document Adapter for the Director Map Editor.
// Derives all initial editor documents directly from src/maps.js, src/missions.js,
// src/gorgesites.js, and src/geography.js. Never invents an independent source of truth.

import {
  MAPS,
  _GORGE_FORT,
  GORGE_GATE_Z,
  GORGE_X0,
  GORGE_Z0,
  GORGE_BBOX,
  RUNWAY_BBOX,
  gorgeCentreX,
  gorgeHeading,
} from '../src/maps.js';
import { MISSIONS, MISSION_ORDER } from '../src/missions.js';
import { gorgePropSites } from '../src/gorgesites.js';
import { createNoise2D, fbm } from '../src/noise.js';
import { WORLD, CORE, RWY, createGeography } from '../src/geography.js';
import { SCHEMA_ID, DOCUMENT_VERSION, WORLD_VERSION } from './document.js';

const { analyticHeight, gorgeHeight, straitHeight } = createGeography({ createNoise2D, fbm });

export const THEATRES = ['ARCHIPELAGO', 'STRAIT', 'GORGE', 'CLOUD_ARENA'];

function defaultEnemySettings(overrides = {}) {
  return {
    aggroRadius: 9000,
    acquireSec: 2.0,
    targetLossSec: 12.0,
    boundaryLingerSec: 4.0,
    patrolMode: 'area',
    patrolRadius: 3200,
    waypoints: [],
    leashRadius: 14000,
    returnTolerance: 450,
    ...overrides,
  };
}

function waveAnchorFor(missionId, waveIndex) {
  if (missionId === 'AIR_SUPERIORITY') {
    return waveIndex === 0 ? { x: -1200, z: -4800, zone: 'NORTH_SECTOR' } : { x: 2400, z: -7200, zone: 'NORTH_SECTOR' };
  }
  if (missionId === 'NAVAL_BATTLE') {
    return waveIndex === 0 ? { x: -1600, z: -3200, zone: 'STRAIT_NORTH' } : { x: 1800, z: -6400, zone: 'STRAIT_NORTH' };
  }
  if (missionId === 'FURBALL') {
    return { x: 0, z: -6500, zone: 'FURBALL_RING' };
  }
  return { x: 0, z: -4000 - waveIndex * 2200, zone: 'PATROL_ZONE' };
}

export function sampleTheatreHeight(theatre, x, z) {
  if (theatre === 'ARCHIPELAGO') return analyticHeight(x, z);
  if (theatre === 'STRAIT') return straitHeight(x, z);
  if (theatre === 'GORGE') return gorgeHeight(x, z);
  return 0;
}

export function buildProductionDocument(theatre = 'ARCHIPELAGO') {
  const m = MAPS[theatre];
  if (!m) throw new Error(`Unknown theatre: ${theatre}`);

  const entities = [];
  const manifest = new Map();
  const zoneBuckets = new Map();

  function addEntity(entity) {
    entities.push(entity);
    manifest.set(entity.id, {
      sourceId: entity.sourceId,
      kind: entity.kind,
      zone: entity.zone,
    });
    if (!zoneBuckets.has(entity.zone)) {
      zoneBuckets.set(entity.zone, {
        zone: entity.zone,
        minX: Infinity, maxX: -Infinity,
        minZ: Infinity, maxZ: -Infinity,
      });
    }
    const b = zoneBuckets.get(entity.zone);
    b.minX = Math.min(b.minX, entity.position.x);
    b.maxX = Math.max(b.maxX, entity.position.x);
    b.minZ = Math.min(b.minZ, entity.position.z);
    b.maxZ = Math.max(b.maxZ, entity.position.z);
  }

  // 1. Runway (authoritative RWY in geography.js)
  if (m.runway) {
    addEntity({
      id: `${theatre}_runway_36`,
      sourceId: 'geography.RWY.36',
      kind: 'runway',
      label: 'ARCHIPELAGO AFB RWY 18/36',
      zone: 'AFB_SOUTH',
      assetPath: 'src/world.js',
      position: { x: RWY.x, y: 0, z: (RWY.z0 + RWY.z1) / 2 },
      facing: 0,
      settings: { widthM: RWY.width, lengthM: RWY.z1 - RWY.z0 },
      sourceSettings: { elevM: RWY.elev, z0: RWY.z0, z1: RWY.z1, bbox: RUNWAY_BBOX },
    });
  }

  // 2. Allied Carrier (authoritative MAPS[theatre].carrier)
  if (m.carrier) {
    addEntity({
      id: `${theatre}_carrier`,
      sourceId: `maps.${theatre}.carrier`,
      kind: 'carrier',
      label: 'USS ENTERPRISE (CVN-65)',
      zone: 'CARRIER_BOX',
      assetPath: 'assets/models/uss_enterprise.glb',
      position: { x: m.carrier.pos[0], y: 0, z: m.carrier.pos[2] },
      facing: m.carrier.hdg || 0,
      settings: { speedMs: m.carrier.spd || 4.1 },
      sourceSettings: { pos: [...m.carrier.pos], hdg: m.carrier.hdg, spd: m.carrier.spd },
    });
  }

  // 3. Map Fleet Ships (authoritative MAPS[theatre].fleet)
  for (let i = 0; i < (m.fleet || []).length; i++) {
    const sh = m.fleet[i];
    addEntity({
      id: `${theatre}_fleet_${i}`,
      sourceId: `maps.${theatre}.fleet[${i}]`,
      kind: 'enemy_ship',
      label: `${sh.kind} ESCORT #${i + 1}`,
      zone: 'FLEET_LANE',
      assetPath: 'src/combat.js',
      position: { x: sh.pos[0], y: 0, z: sh.pos[2] },
      facing: Math.PI,
      settings: defaultEnemySettings({
        aggroRadius: 8500,
        patrolMode: 'path',
        patrolRadius: 1800,
        waypoints: [
          { x: sh.pos[0], z: sh.pos[2] },
          { x: sh.pos[0] + 400, z: sh.pos[2] - 1800 },
        ],
        leashRadius: 11000,
      }),
      sourceSettings: { shipKind: sh.kind, pos: [...sh.pos] },
    });
  }

  // 4. Mission spawns, stage ships, targets, and CAP waves
  for (const mId of MISSION_ORDER) {
    const mis = MISSIONS[mId];
    if (!mis || mis.mapTag !== theatre) continue;

    addEntity({
      id: `${mId}_spawn`,
      sourceId: `missions.${mId}.spawn`,
      kind: 'player_spawn',
      label: `${mis.title} SPAWN`,
      zone: mis.launch === 'CATAPULT' ? 'CARRIER_BOX' : 'PLAYER_ENTRY',
      assetPath: 'assets/angels_zero_f22.glb',
      position: { x: mis.spawn.pos[0], y: 0, z: mis.spawn.pos[2] },
      facing: mis.spawn.hdg || 0,
      settings: { altitudeM: mis.spawn.pos[1], speedMs: mis.spawn.spd },
      sourceSettings: { launch: mis.launch, onDeck: !!mis.spawn.onDeck, pos: [...mis.spawn.pos] },
    });

    for (let wi = 0; wi < (mis.waves || []).length; wi++) {
      const w = mis.waves[wi];
      const anc = waveAnchorFor(mId, wi);
      addEntity({
        id: `${mId}_wave_${wi}`,
        sourceId: `missions.${mId}.waves[${wi}]`,
        kind: 'enemy_wave',
        label: `${mis.title} ${w.kind} W${wi + 1} (${w.n}x)`,
        zone: anc.zone,
        assetPath: 'assets/angels_zero_jet.glb',
        position: { x: anc.x, y: 0, z: anc.z },
        facing: Math.PI,
        settings: defaultEnemySettings({
          aggroRadius: 11000,
          patrolMode: 'area',
          patrolRadius: 3600,
          leashRadius: 16000,
        }),
        sourceSettings: { count: w.n, triggerSec: w.t, altM: w.alt, waveKind: w.kind },
      });
    }

    if (Array.isArray(mis.stages)) {
      for (let si = 0; si < mis.stages.length; si++) {
        const st = mis.stages[si];
        for (let j = 0; j < (st.ships || []).length; j++) {
          const sh = st.ships[j];
          addEntity({
            id: `${mId}_s${si}_ship_${j}`,
            sourceId: `missions.${mId}.stages[${si}].ships[${j}]`,
            kind: 'enemy_ship',
            label: `${st.label}: ${sh.kind}`,
            zone: `STAGE_${si + 1}`,
            assetPath: 'src/combat.js',
            position: { x: sh.pos[0], y: 0, z: sh.pos[2] },
            facing: Math.PI,
            settings: defaultEnemySettings({
              aggroRadius: sh.kind === 'CV_FLAG' ? 12000 : 9000,
              patrolMode: 'hold',
              patrolRadius: 1200,
              leashRadius: 12500,
            }),
            sourceSettings: { stageLabel: st.label, shipKind: sh.kind, hp: sh.hp, chance: sh.chance ?? 1 },
          });
        }
      }
    }

    for (let ti = 0; ti < (mis.targets || []).length; ti++) {
      const tg = mis.targets[ti];
      if (tg.kind === 'FORT') {
        addEntity({
          id: `${mId}_target_${ti}`,
          sourceId: `missions.${mId}.targets[${ti}]`,
          kind: 'fortress',
          label: 'CRATER FORTRESS CITADEL',
          zone: 'CRATER_BASIN',
          assetPath: 'src/world.js',
          position: { x: tg.pos[0], y: 0, z: tg.pos[2] },
          facing: 0,
          settings: { hp: tg.hp },
          sourceSettings: { kind: tg.kind, hp: tg.hp, pos: [...tg.pos] },
        });
      }
    }
  }

  // 5. Gorge gates & props (GORGE theatre)
  if (theatre === 'GORGE') {
    for (let i = 0; i < GORGE_GATE_Z.length; i++) {
      const gz = GORGE_GATE_Z[i];
      const gx = gorgeCentreX(gz);
      addEntity({
        id: `GORGE_gate_${i}`,
        sourceId: `maps.GORGE_GATE_Z[${i}]`,
        kind: 'gate',
        label: `CANYON GATE ${i + 1}`,
        zone: 'TRENCH_CORRIDOR',
        assetPath: 'src/maps.js',
        position: { x: gx, y: 0, z: gz },
        facing: gorgeHeading(gz),
        settings: { gateIndex: i + 1 },
        sourceSettings: { z: gz, centreX: Math.round(gx) },
      });
    }
    const sites = gorgePropSites();
    for (let i = 0; i < sites.bridges.length; i++) {
      const b = sites.bridges[i];
      addEntity({
        id: `GORGE_bridge_${i}`,
        sourceId: `gorgesites.bridges[${i}]`,
        kind: 'gorge_prop',
        label: `TRUSS BRIDGE ${i + 1}`,
        zone: 'TRENCH_CORRIDOR',
        assetPath: 'src/gorgesites.js',
        position: { x: b.bcx, y: 0, z: b.bz },
        facing: b.yaw || 0,
        settings: { propType: 'bridge' },
        sourceSettings: { gateIndex: b.gi ?? i },
      });
    }
    for (let i = 0; i < sites.towers.length; i++) {
      const t = sites.towers[i];
      addEntity({
        id: `GORGE_tower_${i}`,
        sourceId: `gorgesites.towers[${i}]`,
        kind: 'gorge_prop',
        label: `CITADEL TOWER ${i + 1}`,
        zone: 'CRATER_BASIN',
        assetPath: 'src/gorgesites.js',
        position: { x: t.x, y: 0, z: t.z },
        facing: 0,
        settings: { propType: 'tower', heightM: t.h },
        sourceSettings: { heightM: t.h, offsetX: t.ox },
      });
    }
  }

  const zones = {};
  for (const [k, b] of zoneBuckets) {
    zones[k] = {
      zone: k,
      minX: b.minX - 1800, maxX: b.maxX + 1800,
      minZ: b.minZ - 1800, maxZ: b.maxZ + 1800,
    };
  }

  const bounds = theatre === 'GORGE'
    ? { minX: GORGE_BBOX.x[0] - 2000, maxX: Math.max(GORGE_BBOX.x[1], GORGE_X0 + 1800), minZ: GORGE_BBOX.z[1] - 1200, maxZ: GORGE_Z0 + 6800 }
    : { minX: CORE.CX - WORLD.SIZE * 0.65, maxX: CORE.CX + WORLD.SIZE * 0.65, minZ: CORE.CZ - WORLD.SIZE * 0.65, maxZ: CORE.CZ + WORLD.SIZE * 0.65 };

  const doc = {
    schema: SCHEMA_ID,
    version: DOCUMENT_VERSION,
    worldVersion: WORLD_VERSION,
    theatre,
    savedAt: new Date().toISOString(),
    entities,
  };

  return { doc, manifest, zones, bounds };
}
