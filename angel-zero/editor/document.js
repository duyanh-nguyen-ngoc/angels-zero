// ANGELS ZERO — Versioned Director Map Editor Document, Validation & Draft Store.
// Pure ES module (zero DOM or Three.js dependencies).
// Lifecycle: production source -> editor document -> isolated draft -> validated export -> reviewed source integration

export const SCHEMA_ID = 'angels-zero.map-editor';
export const DOCUMENT_VERSION = 1;
export const WORLD_VERSION = '2026.12';
export const DRAFT_STORAGE_KEY = 'az_map_editor_draft_v1';
export const LIFECYCLE_LABEL =
  'production source -> editor document -> isolated draft -> validated export -> reviewed source integration';

export const MAX_DOC_BYTES = 512 * 1024;
export const MAX_ENTITIES = 256;
export const COORD_LIMIT = 45000;
export const MAX_WAYPOINTS = 16;
export const HISTORY_LIMIT = 80;

export const ENTITY_KINDS = [
  'player_spawn',
  'carrier',
  'enemy_ship',
  'enemy_wave',
  'fortress',
  'gate',
  'runway',
  'gorge_prop',
];

export const ENEMY_KINDS = new Set(['enemy_ship', 'enemy_wave']);
export const PATROL_MODES = new Set(['hold', 'area', 'path']);

export function cloneDocument(doc) {
  if (typeof structuredClone === 'function') return structuredClone(doc);
  return JSON.parse(JSON.stringify(doc));
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function inRange(v, min, max) {
  return isFiniteNum(v) && v >= min && v <= max;
}

export function validateEnemySettings(settings, prefix, errors) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    errors.push(`${prefix}: enemy settings must be an object`);
    return;
  }
  if (!inRange(settings.aggroRadius, 500, 25000)) {
    errors.push(`${prefix}: aggroRadius must be in [500, 25000]`);
  }
  if (!inRange(settings.acquireSec, 0.2, 30)) {
    errors.push(`${prefix}: acquireSec must be in [0.2, 30]`);
  }
  if (!inRange(settings.targetLossSec, 1, 60)) {
    errors.push(`${prefix}: targetLossSec must be in [1, 60]`);
  }
  if (!inRange(settings.boundaryLingerSec, 0, 30)) {
    errors.push(`${prefix}: boundaryLingerSec must be in [0, 30]`);
  }
  if (!PATROL_MODES.has(settings.patrolMode)) {
    errors.push(`${prefix}: patrolMode must be hold, area, or path`);
  }
  if (!inRange(settings.patrolRadius, 0, 12000)) {
    errors.push(`${prefix}: patrolRadius must be in [0, 12000]`);
  }
  if (!Array.isArray(settings.waypoints) || settings.waypoints.length > MAX_WAYPOINTS) {
    errors.push(`${prefix}: waypoints must be an array of at most ${MAX_WAYPOINTS} items`);
  } else {
    for (let i = 0; i < settings.waypoints.length; i++) {
      const wp = settings.waypoints[i];
      if (!wp || typeof wp !== 'object' || !inRange(wp.x, -COORD_LIMIT, COORD_LIMIT) || !inRange(wp.z, -COORD_LIMIT, COORD_LIMIT)) {
        errors.push(`${prefix}: waypoint[${i}] must have finite x, z within [-${COORD_LIMIT}, ${COORD_LIMIT}]`);
      }
    }
  }
  if (!inRange(settings.leashRadius, 500, 30000)) {
    errors.push(`${prefix}: leashRadius must be in [500, 30000]`);
  }
  if (!inRange(settings.returnTolerance, 50, 2000)) {
    errors.push(`${prefix}: returnTolerance must be in [50, 2000]`);
  }
}

export function validateDocument(doc, productionManifest = null) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { ok: false, errors: ['Document must be a JSON object'] };
  }
  let rawBytes = 0;
  try {
    rawBytes = JSON.stringify(doc).length;
  } catch {
    return { ok: false, errors: ['Document is not JSON-serializable'] };
  }
  if (rawBytes > MAX_DOC_BYTES) {
    return { ok: false, errors: [`Document exceeds ${MAX_DOC_BYTES} bytes`] };
  }
  if (doc.schema !== SCHEMA_ID) errors.push(`Invalid schema: expected ${SCHEMA_ID}`);
  if (doc.version !== DOCUMENT_VERSION) errors.push(`Unsupported document version: ${doc.version}`);
  if (typeof doc.worldVersion !== 'string' || !doc.worldVersion) errors.push('Missing worldVersion');
  if (typeof doc.theatre !== 'string' || !doc.theatre) errors.push('Missing theatre');
  if (typeof doc.savedAt !== 'string' || Number.isNaN(Date.parse(doc.savedAt))) errors.push('Invalid savedAt timestamp');

  if (!Array.isArray(doc.entities)) {
    errors.push('entities must be an array');
    return { ok: false, errors };
  }
  if (doc.entities.length > MAX_ENTITIES) {
    errors.push(`entities exceeds limit of ${MAX_ENTITIES}`);
    return { ok: false, errors };
  }

  const seenIds = new Set();
  const seenSourceIds = new Set();
  const kindSet = new Set(ENTITY_KINDS);

  for (let i = 0; i < doc.entities.length; i++) {
    const e = doc.entities[i];
    const pfx = `entities[${i}]`;
    if (!e || typeof e !== 'object' || Array.isArray(e)) {
      errors.push(`${pfx}: must be an object`);
      continue;
    }
    if (typeof e.id !== 'string' || !e.id) errors.push(`${pfx}: missing id`);
    else if (seenIds.has(e.id)) errors.push(`${pfx}: duplicate id ${e.id}`);
    else seenIds.add(e.id);

    if (typeof e.sourceId !== 'string' || !e.sourceId) errors.push(`${pfx}: missing sourceId`);
    else if (seenSourceIds.has(e.sourceId)) errors.push(`${pfx}: duplicate sourceId ${e.sourceId}`);
    else seenSourceIds.add(e.sourceId);

    if (!kindSet.has(e.kind)) errors.push(`${pfx}: unknown kind ${e.kind}`);
    if (typeof e.label !== 'string' || !e.label) errors.push(`${pfx}: missing label`);
    if (typeof e.zone !== 'string' || !e.zone) errors.push(`${pfx}: missing zone`);
    if (typeof e.assetPath !== 'string' || !e.assetPath) errors.push(`${pfx}: missing assetPath`);

    if (!e.position || typeof e.position !== 'object') {
      errors.push(`${pfx}: missing position`);
    } else {
      if (!inRange(e.position.x, -COORD_LIMIT, COORD_LIMIT)) errors.push(`${pfx}: position.x out of bounds`);
      if (e.position.y !== 0) errors.push(`${pfx}: position.y must be 0 (flat gameplay plane)`);
      if (!inRange(e.position.z, -COORD_LIMIT, COORD_LIMIT)) errors.push(`${pfx}: position.z out of bounds`);
    }
    if (!isFiniteNum(e.facing)) errors.push(`${pfx}: facing must be finite`);

    if (!e.settings || typeof e.settings !== 'object' || Array.isArray(e.settings)) {
      errors.push(`${pfx}: settings must be an object`);
    } else if (ENEMY_KINDS.has(e.kind)) {
      validateEnemySettings(e.settings, pfx, errors);
    }

    if (!e.sourceSettings || typeof e.sourceSettings !== 'object' || Array.isArray(e.sourceSettings)) {
      errors.push(`${pfx}: sourceSettings must be an object`);
    }

    if (productionManifest instanceof Map && typeof e.id === 'string') {
      const expected = productionManifest.get(e.id);
      if (!expected) {
        errors.push(`${pfx}: id ${e.id} does not exist in production manifest`);
      } else {
        if (e.sourceId !== expected.sourceId) errors.push(`${pfx}: sourceId mismatch for ${e.id}`);
        if (e.kind !== expected.kind) errors.push(`${pfx}: kind mismatch for ${e.id}`);
        if (e.zone !== expected.zone) errors.push(`${pfx}: zone mismatch for ${e.id}`);
      }
    }
  }

  if (productionManifest instanceof Map) {
    for (const [reqId] of productionManifest) {
      if (!seenIds.has(reqId)) errors.push(`Manifest entity missing: ${reqId}`);
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, doc };
}

export function diffAgainstProduction(prodDoc, draftDoc) {
  const prodBySource = new Map();
  for (const e of prodDoc.entities) prodBySource.set(e.sourceId, e);
  const diffs = [];
  for (const e of draftDoc.entities) {
    const p = prodBySource.get(e.sourceId);
    if (!p) continue;
    const changes = {};
    if (p.position.x !== e.position.x || p.position.z !== e.position.z) {
      changes.position = { from: { ...p.position }, to: { ...e.position } };
    }
    if (p.facing !== e.facing) {
      changes.facing = { from: p.facing, to: e.facing };
    }
    const pSet = JSON.stringify(p.settings);
    const eSet = JSON.stringify(e.settings);
    if (pSet !== eSet) {
      changes.settings = { from: p.settings, to: e.settings };
    }
    if (Object.keys(changes).length) {
      diffs.push({ id: e.id, sourceId: e.sourceId, kind: e.kind, label: e.label, zone: e.zone, changes });
    }
  }
  return diffs;
}

export function createHistory(initialDoc, productionDoc = initialDoc) {
  const past = [];
  const future = [];
  let current = cloneDocument(initialDoc);

  return {
    get current() { return current; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    get undoCount() { return past.length; },
    get redoCount() { return future.length; },
    get diffCount() { return diffAgainstProduction(productionDoc, current).length; },
    commit(nextDoc) {
      const snap = cloneDocument(nextDoc);
      snap.savedAt = new Date().toISOString();
      past.push(current);
      if (past.length > HISTORY_LIMIT) past.shift();
      future.length = 0;
      current = snap;
      return current;
    },
    undo() {
      if (!past.length) return null;
      future.push(current);
      current = past.pop();
      return current;
    },
    redo() {
      if (!future.length) return null;
      past.push(current);
      current = future.pop();
      return current;
    },
    reset(prodDoc) {
      const snap = cloneDocument(prodDoc);
      snap.savedAt = new Date().toISOString();
      past.push(current);
      if (past.length > HISTORY_LIMIT) past.shift();
      future.length = 0;
      current = snap;
      return current;
    },
  };
}

function draftKey(theatre) {
  return `${DRAFT_STORAGE_KEY}:${theatre}`;
}

export function loadLocalDraft(storage, theatre, productionManifest) {
  if (!storage) return { restored: false, reason: 'Storage unavailable' };
  let raw = null;
  try {
    raw = storage.getItem(draftKey(theatre));
  } catch {
    return { restored: false, reason: 'Storage read failed' };
  }
  if (!raw) return { restored: false, reason: null };
  if (raw.length > MAX_DOC_BYTES) {
    return { restored: false, reason: 'Local draft exceeded size cap; loaded production source' };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { restored: false, reason: 'Local draft JSON corrupted; loaded production source' };
  }
  const check = validateDocument(parsed, productionManifest);
  if (!check.ok) {
    return { restored: false, reason: `Invalid local draft ignored (${check.errors[0]}); loaded production source` };
  }
  return { restored: true, doc: check.doc, reason: null };
}

export function saveLocalDraft(storage, doc) {
  if (!storage || !doc) return false;
  try {
    storage.setItem(draftKey(doc.theatre), JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalDraft(storage, theatre) {
  if (!storage) return false;
  try {
    storage.removeItem(draftKey(theatre));
    return true;
  } catch {
    return false;
  }
}

export function exportProposalJson(doc, prodDoc, productionManifest = null) {
  const check = validateDocument(doc, productionManifest);
  if (!check.ok) return { ok: false, errors: check.errors };
  const diffs = prodDoc ? diffAgainstProduction(prodDoc, doc) : [];
  const payload = {
    ...cloneDocument(doc),
    proposal: true,
    lifecycle: LIFECYCLE_LABEL,
    exportedAt: new Date().toISOString(),
    diffCount: diffs.length,
    diffs,
  };
  return { ok: true, json: JSON.stringify(payload, null, 2), diffCount: diffs.length };
}
