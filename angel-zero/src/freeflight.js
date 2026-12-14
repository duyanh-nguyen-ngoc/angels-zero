// @ts-check
// ─── FREE FLIGHT: REAL-WORLD STREAMING TERRAIN + 3D OSM BUILDINGS ─────────────
// Streams Mapterhorn Terrarium DEM (AWS Terrarium fallback), ESRI World Imagery
// satellite tiles, and OpenFreeMap MVT vectors at zoom 13 in a pooled 5x5 tile
// ring: 81x81 inner elevation meshes with -30 m edge skirts, extruded buildings,
// terrain-draped roads/bridges, glossy water, instanced trees (freeflight_layers.js).

export const FREE_FLIGHT_PRESETS = {
  TORONTO: { id: 'TORONTO', name: 'TORONTO', lat: 43.6426, lon: -79.3871, alt: 5500, hdg: 0.15, spd: 175, desc: 'High above the clouds over Lake Ontario & CN Tower' },
  TOKYO:   { id: 'TOKYO',   name: 'TOKYO',   lat: 35.6762, lon: 139.6503, alt: 5600, hdg: 0.85, spd: 175, desc: 'High above the clouds over Tokyo Bay & Skytree' },
  SF:      { id: 'SF',      name: 'SAN FRANCISCO', lat: 37.7955, lon: -122.3937, alt: 5500, hdg: 5.5, spd: 175, desc: 'High above the clouds over Golden Gate & the Bay' },
  NYC:     { id: 'NYC',     name: 'NEW YORK', lat: 40.7128, lon: -74.0060, alt: 5800, hdg: 0.35, spd: 178, desc: 'High above the clouds over Manhattan & the Hudson' },
  ALPS:    { id: 'ALPS',    name: 'SWISS ALPS', lat: 46.5472, lon: 7.9821, alt: 6800, hdg: 2.1, spd: 185, desc: 'High above the peaks & cloud sea over Jungfrau' },
};

const FF_CITY_KEY = 'az_ff_city';
export function loadFreeFlightCity() {
  try {
    const k = localStorage.getItem(FF_CITY_KEY);
    if (k && FREE_FLIGHT_PRESETS[k]) return k;
  } catch (_) {}
  return 'TORONTO';
}
export function saveFreeFlightCity(id) {
  try { if (FREE_FLIGHT_PRESETS[id] || id === 'CUSTOM') localStorage.setItem(FF_CITY_KEY, id); } catch (_) {}
}

const CUSTOM_KEY = 'az_ff_custom';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=';
let lastGeoAt = 0;
/** Resolve a city/airport name or raw "lat,lon" to {lat,lon,name,desc}. Never throws. */
export async function geocodePlace(query) {
  const q = String(query || '').trim();
  if (!q) return null;
  const xy = q.split(/[,;\s]+/).map(Number);
  if (xy.length >= 2 && xy.every(Number.isFinite) && Math.abs(xy[0]) <= 90 && Math.abs(xy[1]) <= 180) {
    return { lat: xy[0], lon: xy[1], name: 'CUSTOM', desc: 'Custom location — ' + q };
  }
  const wait = 1000 - (Date.now() - lastGeoAt);          // Nominatim policy: max 1 req/s
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastGeoAt = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(NOMINATIM + encodeURIComponent(q), { signal: ctrl.signal });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) return null;
    const hit = list[0], lat = Number(hit.lat), lon = Number(hit.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const name = String(hit.name || '').slice(0, 24).toUpperCase() || 'CUSTOM';
    return { lat, lon, name, desc: 'Custom location — ' + String(hit.display_name || q).slice(0, 90) };
  } catch (_e) { return null; }
  finally { clearTimeout(timer); }
}
export function loadCustomPlace() {
  try { const v = JSON.parse(localStorage.getItem(CUSTOM_KEY) || 'null'); return v && Number.isFinite(v.lat) && Number.isFinite(v.lon) ? v : null; }
  catch (_e) { return null; }
}
export function saveCustomPlace(loc) {
  try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(loc)); } catch (_e) { /* storage unavailable */ }
}

import { decodeExtraMvtLayers, buildTerrainSkirt, buildRoadsMesh, buildWaterMesh, createTreeGeometry, buildTreesMesh } from './freeflight_layers.js';

const ZOOM = 13;
const GRID_N = 49;          // outer-ring elevation samples per z=13 tile
const INNER_GRID_N = 81;    // inner 3x3 tiles get finer relief + edge skirts
const RING_RADIUS = 2;      // 5x5 tile ring around player
const REBASE_DIST = 25000;  // rebase local tangent origin when > 25km from (0,0)
const MAX_BLDG_TRIS = 60000;
const MAX_CONCURRENT_TILES = 6;
const DEFAULT_MVT_TEMPLATE = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';

const TERRARIUM_URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const MAPTERHORN_URL = (z, x, y) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`;
const ESRI_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;

function latLonToTileF(lat, lon, z) {
  const n = Math.pow(2, z);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = clampedLat * Math.PI / 180;
  const tx = (lon + 180) / 360 * n;
  const ty = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n;
  return { tx, ty };
}

function tileToLatLon(tx, ty, z) {
  const n = Math.pow(2, z);
  const lon = tx / n * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n)));
  const lat = latRad * 180 / Math.PI;
  return { lat, lon };
}

// ─── MINIMAL MVT PROTOBUF DECODER (BUILDING LAYER ONLY) ─────────────────────
class PbfReader {
  constructor(buf) {
    this.buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.pos = 0;
    this.len = this.buf.length;
  }
  readVarint() {
    let val = 0, shift = 0, b;
    while (this.pos < this.len) {
      b = this.buf[this.pos++];
      if (shift < 28) val |= (b & 0x7f) << shift;
      else val += (b & 0x7f) * Math.pow(2, shift);
      if ((b & 0x80) === 0) return val >>> 0;
      shift += 7;
    }
    return val >>> 0;
  }
  readSVarint() {
    const n = this.readVarint();
    return (n >>> 1) ^ -(n & 1);
  }
  readString(end) {
    if (typeof TextDecoder !== 'undefined') {
      const s = new TextDecoder('utf-8').decode(this.buf.subarray(this.pos, end));
      this.pos = end;
      return s;
    }
    let s = '';
    while (this.pos < end) s += String.fromCharCode(this.buf[this.pos++]);
    return s;
  }
  readFloat() {
    const dv = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 4);
    this.pos += 4;
    return dv.getFloat32(0, true);
  }
  readDouble() {
    const dv = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return dv.getFloat64(0, true);
  }
  skip(wireType) {
    if (wireType === 0) { while (this.pos < this.len && (this.buf[this.pos++] & 0x80)) {} }
    else if (wireType === 1) this.pos += 8;
    else if (wireType === 2) { const l = this.readVarint(); this.pos += l; }
    else if (wireType === 5) this.pos += 4;
    else this.pos = this.len;
  }
}

function decodeMvtValue(pbf, end) {
  let val = null;
  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 1 && wt === 2) { const l = pbf.readVarint(); val = pbf.readString(pbf.pos + l); }
    else if (field === 2 && wt === 5) val = pbf.readFloat();
    else if (field === 3 && wt === 1) val = pbf.readDouble();
    else if (field === 4 && wt === 0) val = pbf.readVarint();
    else if (field === 5 && wt === 0) val = pbf.readVarint();
    else if (field === 6 && wt === 0) val = pbf.readSVarint();
    else if (field === 7 && wt === 0) val = !!pbf.readVarint();
    else pbf.skip(wt);
  }
  return val;
}

function decodeMvtFeature(pbf, end) {
  let type = 0;
  let tags = null;
  let geom = null;
  while (pbf.pos < end) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 2 && wt === 2) {
      const l = pbf.readVarint(), e = pbf.pos + l;
      tags = [];
      while (pbf.pos < e) tags.push(pbf.readVarint());
    } else if (field === 3 && wt === 0) {
      type = pbf.readVarint();
    } else if (field === 4 && wt === 2) {
      const l = pbf.readVarint(), e = pbf.pos + l;
      geom = [];
      while (pbf.pos < e) geom.push(pbf.readVarint());
    } else {
      pbf.skip(wt);
    }
  }
  return { type, tags, geom };
}

function decodeMvtPolygonRings(geom) {
  if (!geom || geom.length === 0) return [];
  const rings = [];
  let ring = null;
  let x = 0, y = 0, i = 0;
  while (i < geom.length) {
    const cmdInt = geom[i++];
    const cmd = cmdInt & 0x7;
    const count = cmdInt >>> 3;
    if (cmd === 1) { // MoveTo
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        const dx = geom[i++], dy = geom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        if (k === 0) {
          if (ring && ring.length >= 6) rings.push(ring);
          ring = [x, y];
        } else {
          ring.push(x, y);
        }
      }
    } else if (cmd === 2) { // LineTo
      if (!ring) ring = [x, y];
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        const dx = geom[i++], dy = geom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        ring.push(x, y);
      }
    } else if (cmd === 7) { // ClosePath
      if (ring && ring.length >= 6) {
        rings.push(ring);
        ring = null;
      }
    } else {
      break;
    }
  }
  if (ring && ring.length >= 6) rings.push(ring);
  return rings;
}

function decodeBuildingLayer(arrayBuffer) {
  const pbf = new PbfReader(arrayBuffer);
  const buildings = [];
  while (pbf.pos < pbf.len) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 3 && wt === 2) {
      const layerLen = pbf.readVarint();
      const layerEnd = pbf.pos + layerLen;
      let name = '';
      let extent = 4096;
      const keys = [];
      const values = [];
      const rawFeatures = [];
      let abortedNonBuilding = false;
      while (pbf.pos < layerEnd) {
        const lt = pbf.readVarint();
        const lf = lt >>> 3, lwt = lt & 7;
        if (lf === 1 && lwt === 2) {
          const l = pbf.readVarint();
          name = pbf.readString(pbf.pos + l);
          if (name !== 'building') {
            pbf.pos = layerEnd;
            abortedNonBuilding = true;
            break;
          }
        } else if (lf === 2 && lwt === 2) {
          const l = pbf.readVarint();
          rawFeatures.push(decodeMvtFeature(pbf, pbf.pos + l));
        } else if (lf === 3 && lwt === 2) {
          const l = pbf.readVarint();
          keys.push(pbf.readString(pbf.pos + l));
        } else if (lf === 4 && lwt === 2) {
          const l = pbf.readVarint();
          values.push(decodeMvtValue(pbf, pbf.pos + l));
        } else if (lf === 5 && lwt === 0) {
          extent = pbf.readVarint() || 4096;
        } else {
          pbf.skip(lwt);
        }
      }
      if (!abortedNonBuilding && name === 'building') {
        for (let i = 0; i < rawFeatures.length; i++) {
          const rf = rawFeatures[i];
          if (rf.type !== 3 || !rf.geom) continue;
          let hide3d = false;
          let height = 12;
          let minHeight = 0;
          let colour = null;
          if (rf.tags) {
            for (let t = 0; t + 1 < rf.tags.length; t += 2) {
              const k = keys[rf.tags[t]];
              const v = values[rf.tags[t + 1]];
              if (k === 'hide_3d' && v) hide3d = true;
              else if (k === 'render_height' && typeof v === 'number') height = v;
              else if (k === 'render_min_height' && typeof v === 'number') minHeight = v;
              else if (k === 'colour' && typeof v === 'string') colour = v;
            }
          }
          if (hide3d) continue;
          const rings = decodeMvtPolygonRings(rf.geom);
          if (rings.length === 0) continue;
          buildings.push({ rings, extent, height: Math.max(3, Math.min(680, height)), minHeight: Math.max(0, minHeight), colour });
        }
        return buildings;
      }
    } else {
      pbf.skip(wt);
    }
  }
  return buildings;
}

// ─── AEROWAY (OSM RUNWAYS / TAXIWAYS) FROM MVT ─────────────────────────────
function decodeMvtLine(geom) {
  if (!geom || !geom.length) return [];
  const lines = [];
  let line = null, x = 0, y = 0, i = 0;
  while (i < geom.length) {
    const cmdInt = geom[i++], cmd = cmdInt & 0x7, count = cmdInt >>> 3;
    if (cmd === 1) {
      if (line && line.length >= 4) lines.push(line);
      line = [];
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        line.push(x, y);
      }
    } else if (cmd === 2 && line) {
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        x += (geom[i++] >>> 1) ^ -(geom[i++] & 1);
        line.push(x, y);
      }
    } else break;
  }
  if (line && line.length >= 4) lines.push(line);
  return lines;
}
function decodeAerowayLayer(arrayBuffer) {
  const pbf = new PbfReader(arrayBuffer);
  const out = [];
  while (pbf.pos < pbf.len) {
    const tag = pbf.readVarint(), field = tag >>> 3, wt = tag & 7;
    if (field !== 3 || wt !== 2) { pbf.skip(wt); continue; }
    const layerEnd = pbf.pos + pbf.readVarint();
    let name = '', extent = 4096;
    const keys = [], values = [], raw = [];
    while (pbf.pos < layerEnd) {
      const lt = pbf.readVarint(), lf = lt >>> 3, lwt = lt & 7;
      if (lf === 1 && lwt === 2) { const l = pbf.readVarint(); name = pbf.readString(pbf.pos + l); }
      else if (lf === 2 && lwt === 2) { const l = pbf.readVarint(); raw.push(decodeMvtFeature(pbf, pbf.pos + l)); }
      else if (lf === 3 && lwt === 2) { const l = pbf.readVarint(); keys.push(pbf.readString(pbf.pos + l)); }
      else if (lf === 4 && lwt === 2) { const l = pbf.readVarint(); values.push(decodeMvtValue(pbf, pbf.pos + l)); }
      else if (lf === 5 && lwt === 0) extent = pbf.readVarint() || 4096;
      else pbf.skip(lwt);
    }
    if (name !== 'aeroway') continue;
    for (const f of raw) {
      let cls = '';
      if (f.tags) for (let t = 0; t + 1 < f.tags.length; t += 2) if (keys[f.tags[t]] === 'class') cls = String(values[f.tags[t + 1]] || '');
      if (cls !== 'runway' && cls !== 'taxiway' && cls !== 'apron') continue;
      const lines = decodeMvtLine(f.geom);
      for (const line of lines) out.push({ cls, line, extent });
    }
    return out;
  }
  return out;
}

// ─── FAST 2D EAR-CLIPPING POLYGON TRIANGULATOR ──────────────────────────────
function ringSignedArea(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += (pts[i] * pts[j + 1] - pts[j] * pts[i + 1]);
  }
  return a * 0.5;
}

function pointInTri(px, pz, ax, az, bx, bz, cx, cz) {
  const v0x = cx - ax, v0z = cz - az;
  const v1x = bx - ax, v1z = bz - az;
  const v2x = px - ax, v2z = pz - az;
  const d00 = v0x * v0x + v0z * v0z;
  const d01 = v0x * v1x + v0z * v1z;
  const d02 = v0x * v2x + v0z * v2z;
  const d11 = v1x * v1x + v1z * v1z;
  const d12 = v1x * v2x + v1z * v2z;
  const denom = d00 * d11 - d01 * d01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (d11 * d02 - d01 * d12) * inv;
  const v = (d00 * d12 - d01 * d02) * inv;
  return u >= 0 && v >= 0 && (u + v) <= 1;
}

function triangulate2D(flatXZ) {
  const n = flatXZ.length >> 1;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];

  // Ensure CCW in (x, z)
  const idx = [];
  if (ringSignedArea(flatXZ) > 0) {
    for (let i = 0; i < n; i++) idx.push(i);
  } else {
    for (let i = n - 1; i >= 0; i--) idx.push(i);
  }

  const tris = [];
  let guard = n * 4;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = idx.length;
    for (let i = 0; i < m; i++) {
      const i0 = idx[(i + m - 1) % m];
      const i1 = idx[i];
      const i2 = idx[(i + 1) % m];
      const ax = flatXZ[i0 * 2], az = flatXZ[i0 * 2 + 1];
      const bx = flatXZ[i1 * 2], bz = flatXZ[i1 * 2 + 1];
      const cx = flatXZ[i2 * 2], cz = flatXZ[i2 * 2 + 1];
      const cross = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (cross <= 1e-8) continue;

      let inside = false;
      for (let k = 0; k < m; k++) {
        const ik = idx[k];
        if (ik === i0 || ik === i1 || ik === i2) continue;
        if (pointInTri(flatXZ[ik * 2], flatXZ[ik * 2 + 1], ax, az, bx, bz, cx, cz)) {
          inside = true;
          break;
        }
      }
      if (!inside) {
        tris.push(i0, i1, i2);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push(idx[0], idx[1], idx[2]);
  return tris;
}

// ─── COLOR & FACADE TEXTURE HELPERS ─────────────────────────────────────────
const HIGHRISE_PALETTE = [
  [0.58, 0.72, 0.86], // ice-blue curtain glass
  [0.48, 0.61, 0.76], // sapphire steel tower
  [0.75, 0.80, 0.86], // silver-platinum glass
  [0.77, 0.73, 0.66], // champagne-bronze tower
  [0.50, 0.67, 0.72], // seafoam-teal skyscraper
  [0.64, 0.69, 0.76], // cool slate corporate
];
const MIDRISE_PALETTE = [
  [0.80, 0.77, 0.71], // limestone
  [0.68, 0.71, 0.76], // architectural concrete
  [0.75, 0.67, 0.60], // warm sandstone
  [0.61, 0.66, 0.71], // blue-slate midrise
  [0.83, 0.80, 0.75], // cream precast
  [0.69, 0.64, 0.61], // taupe masonry
];
const LOWRISE_PALETTE = [
  [0.82, 0.79, 0.74], // warm stucco
  [0.75, 0.63, 0.56], // brick / terracotta
  [0.71, 0.73, 0.75], // light urban grey
  [0.78, 0.73, 0.66], // sandstone rowhouse
  [0.66, 0.68, 0.70], // slate residential
  [0.85, 0.82, 0.77], // chalk limestone
];

function parseColorRGB(hex, seed, height = 20) {
  if (hex && hex[0] === '#' && hex.length === 7) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r / 255, g / 255, b / 255];
    }
  }
  const idx = Math.abs(Math.floor(seed * 97.31)) % 6;
  if (height >= 72) return HIGHRISE_PALETTE[idx];
  if (height >= 26) return MIDRISE_PALETTE[idx];
  return LOWRISE_PALETTE[idx];
}

function createFacadeTexture(THREE) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d', { willReadFrequently: true });

  // Seamless 16-floor x 16-bay architectural curtain-wall & masonry grid
  ctx.fillStyle = '#bcc3cc';
  ctx.fillRect(0, 0, 512, 512);

  const cols = 16, rows = 16;
  const cw = 512 / cols, rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Spandrel floor slab + subtle lintel shadow
    ctx.fillStyle = (r % 4 === 0) ? '#8e97a3' : '#9da6b2';
    ctx.fillRect(0, y0, 512, 6);
    ctx.fillStyle = '#cdd3db';
    ctx.fillRect(0, y0 + 6, 512, 2);

    // Coherent lit-office floor streaks mixed with individual rooms
    const floorBand = ((r * 37 + 11) % 17) < 5;
    for (let col = 0; col < cols; col++) {
      const x0 = col * cw;
      // Vertical mullion / pilaster highlight
      ctx.fillStyle = (col % 4 === 0) ? '#aeb6c1' : '#c0c7d0';
      ctx.fillRect(x0, y0 + 6, cw, rh - 6);

      const h = (r * 31 + col * 17 + ((r ^ col) * 13)) % 29;
      const warmLit = (floorBand && h < 14) || h < 5;
      const coolLit = !warmLit && h >= 5 && h < 8;

      if (warmLit) {
        const g = ctx.createLinearGradient(0, y0 + 8, 0, y0 + rh - 3);
        g.addColorStop(0, '#fff0c2');
        g.addColorStop(1, '#e6be74');
        ctx.fillStyle = g;
      } else if (coolLit) {
        ctx.fillStyle = '#9ec0d8';
      } else {
        const g = ctx.createLinearGradient(0, y0 + 8, 0, y0 + rh - 3);
        g.addColorStop(0, '#3a4b5e');
        g.addColorStop(0.55, '#283646');
        g.addColorStop(1, '#44576c');
        ctx.fillStyle = g;
      }
      ctx.fillRect(x0 + 3, y0 + 8, cw - 6, rh - 10);

      // Subtle interior blind / mullion split
      ctx.fillStyle = 'rgba(18, 26, 36, 0.28)';
      ctx.fillRect(x0 + (cw >> 1), y0 + 8, 1, rh - 10);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ─── MAIN FREE FLIGHT SYSTEM ────────────────────────────────────────────────
export function createFreeFlight(THREE, scene, envTex = null) {
  const root = new THREE.Group();
  root.name = 'freeFlightRoot';
  root.visible = false;
  scene.add(root);

  const facadeTex = createFacadeTexture(THREE);
  const bldgMat = new THREE.MeshStandardMaterial({
    map: facadeTex,
    vertexColors: true,
    roughness: 0.44,
    metalness: 0.22,
    envMap: envTex,
    envMapIntensity: 0.85,
    side: THREE.FrontSide,
  });
  bldgMat.customProgramCacheKey = () => 'az-ff-bldg-v2';
  bldgMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <map_fragment>',
      `
      float azIsRoof = step(vMapUv.x, -0.5);
      float azWindowGlow = 0.0;
      float azGlassPane = 0.0;
      if (azIsRoof > 0.5) {
        diffuseColor.rgb *= 0.88;
      } else {
        vec4 sampledDiffuseColor = texture2D( map, vMapUv );
        diffuseColor *= sampledDiffuseColor;
        azWindowGlow = smoothstep(0.62, 0.88, sampledDiffuseColor.r) * step(sampledDiffuseColor.b * 1.06, sampledDiffuseColor.r);
        azGlassPane = step(sampledDiffuseColor.r * 1.08, sampledDiffuseColor.b) * (1.0 - smoothstep(0.18, 0.42, sampledDiffuseColor.g));
      }
      `
    ).replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      roughnessFactor = azIsRoof > 0.5 ? 0.86 : mix(0.68, 0.16, azGlassPane);
      `
    ).replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      totalEmissiveRadiance += vec3(1.0, 0.82, 0.48) * (azWindowGlow * 0.34);
      `
    );
  };

  const applySatWaterShader = (mat) => {
    mat.customProgramCacheKey = () => 'az-ff-sat-v2';
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `
        #include <roughnessmap_fragment>
        float azLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float azBlueDom = smoothstep(0.004, 0.032, diffuseColor.b - diffuseColor.r * 1.04)
                        * smoothstep(-0.008, 0.022, diffuseColor.g - diffuseColor.r * 0.92);
        float azWaterK = azBlueDom * (1.0 - smoothstep(0.14, 0.28, azLuma));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 1.02, 1.18) + vec3(0.003, 0.012, 0.024), azWaterK * 0.75);
        roughnessFactor = mix(roughnessFactor, 0.17, azWaterK);
        `
      );
    };
    return mat;
  };

  const placeholderGroundMat = new THREE.MeshStandardMaterial({
    color: 0x3b4840,
    roughness: 0.9,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });

  let active = false;
  let currentPreset = FREE_FLIGHT_PRESETS.TORONTO;
  let aerowayCount = 0;
  let cityId = 'TORONTO';
  let originLat = FREE_FLIGHT_PRESETS.TORONTO.lat;
  let originLon = FREE_FLIGHT_PRESETS.TORONTO.lon;
  let mPerDegLat = 111320;
  let mPerDegLon = 111320 * Math.cos(originLat * Math.PI / 180);

  let mvtTemplate = DEFAULT_MVT_TEMPLATE;
  let mvtTemplateResolved = false;

  const tiles = new Map(); // key "tx,ty" -> tile record
  const landmarksGroup = new THREE.Group();
  root.add(landmarksGroup);

  let buildingsTotal = 0;
  let inFlightCount = 0;

  async function ensureMvtTemplate() {
    if (mvtTemplateResolved) return mvtTemplate;
    mvtTemplateResolved = true;
    try {
      const res = await fetch('https://tiles.openfreemap.org/planet');
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.tiles) && json.tiles[0]) {
          mvtTemplate = json.tiles[0];
        }
      }
    } catch (_) {}
    return mvtTemplate;
  }

  function latLonToXZ(lat, lon) {
    return {
      x: (lon - originLon) * mPerDegLon,
      z: -(lat - originLat) * mPerDegLat,
    };
  }

  function xzToLatLon(x, z) {
    return {
      lon: originLon + x / mPerDegLon,
      lat: originLat - z / mPerDegLat,
    };
  }

  function sampleTileHeight(tile, x, z) {
    if (!tile.elevGrid) return 0;
    const GN = tile.gridN || GRID_N;
    const u = Math.max(0, Math.min(1, (x - tile.x0) / tile.w));
    const v = Math.max(0, Math.min(1, (z - tile.z0) / tile.d));
    const fx = u * (GN - 1);
    const fz = v * (GN - 1);
    const ix = Math.min(GN - 2, Math.floor(fx));
    const iz = Math.min(GN - 2, Math.floor(fz));
    const tx = fx - ix, tz = fz - iz;
    const g = tile.elevGrid;
    const h00 = g[iz * GN + ix];
    const h10 = g[iz * GN + ix + 1];
    const h01 = g[(iz + 1) * GN + ix];
    const h11 = g[(iz + 1) * GN + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  function heightAt(x, z) {
    if (!active) return 0;
    const { lat, lon } = xzToLatLon(x, z);
    const { tx, ty } = latLonToTileF(lat, lon, ZOOM);
    const key = `${Math.floor(tx)},${Math.floor(ty)}`;
    const tile = tiles.get(key);
    if (!tile) return 0;
    // Transform world (x, z) into tile's local frame (accounting for group offset)
    const lx = x - tile.group.position.x;
    const lz = z - tile.group.position.z;
    return sampleTileHeight(tile, lx, lz);
  }

  function buildTerrainMesh(tile) {
    const GN = tile.gridN || GRID_N;
    const geom = new THREE.BufferGeometry();
    const verts = new Float32Array(GN * GN * 3);
    const uvs = new Float32Array(GN * GN * 2);
    const indices = [];

    for (let iz = 0; iz < GN; iz++) {
      const vz = iz / (GN - 1);
      const z = tile.z0 + vz * tile.d;
      for (let ix = 0; ix < GN; ix++) {
        const ux = ix / (GN - 1);
        const x = tile.x0 + ux * tile.w;
        const idx = iz * GN + ix;
        const y = tile.elevGrid ? tile.elevGrid[idx] : 0;
        verts[idx * 3] = x;
        verts[idx * 3 + 1] = y;
        verts[idx * 3 + 2] = z;
        uvs[idx * 2] = ux;
        uvs[idx * 2 + 1] = 1 - vz;
      }
    }
    for (let iz = 0; iz < GN - 1; iz++) {
      for (let ix = 0; ix < GN - 1; ix++) {
        const a = iz * GN + ix;
        const b = a + 1;
        const c = a + GN;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    // -30 m edge skirts (crack-free borders); skirt UVs replicate border texels.
    const sk = buildTerrainSkirt(verts, indices, GN, 30);
    const uvFull = new Float32Array(sk.positions.length / 3 * 2);
    uvFull.set(uvs);
    const border = [];
    for (let ix = 0; ix < GN; ix++) border.push(ix);
    for (let iz = 1; iz < GN; iz++) border.push(iz * GN + GN - 1);
    for (let ix = GN - 2; ix >= 0; ix--) border.push((GN - 1) * GN + ix);
    for (let iz = GN - 2; iz >= 1; iz--) border.push(iz * GN);
    for (let sIdx = 0; sIdx < border.length; sIdx++) {
      const ba = border[sIdx], bb = border[(sIdx + 1) % border.length];
      const vo = (GN * GN + sIdx * 2) * 2;
      uvFull[vo] = uvs[ba * 2]; uvFull[vo + 1] = uvs[ba * 2 + 1];
      uvFull[vo + 2] = uvs[bb * 2]; uvFull[vo + 3] = uvs[bb * 2 + 1];
    }
    geom.setAttribute('position', new THREE.BufferAttribute(sk.positions, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvFull, 2));
    geom.setIndex(sk.indices);
    geom.computeVertexNormals();

    if (tile.groundMesh) {
      tile.groundMesh.geometry.dispose();
      tile.groundMesh.geometry = geom;
    } else {
      tile.groundMesh = new THREE.Mesh(geom, tile.satMat || placeholderGroundMat);
      tile.groundMesh.receiveShadow = false;
      tile.group.add(tile.groundMesh);
    }
  }

  const aerowayMat = new THREE.MeshStandardMaterial({
    color: 0x30353c, roughness: 0.86, metalness: 0.05, vertexColors: true,
    polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3, side: THREE.DoubleSide
  });
  const MAX_AEROWAY_TRIS = 4000;
  // Shared three-map-terrain layer resources (one material per layer, one tree geometry).
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x2e3236, roughness: 0.92, metalness: 0.05,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2a6b7d, roughness: 0.14, metalness: 0.25,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2
  });
  const treeGeo = createTreeGeometry(THREE);
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  function buildAerowayMesh(tile, features) {
    if (!features || !features.length || tile.disposed) return;
    const pos = [], col = [];
    let tris = 0;
    for (let f = 0; f < features.length && tris < MAX_AEROWAY_TRIS; f++) {
      const feat = features[f], line = feat.line, ext = feat.extent || 4096;
      const qx = feat.qx || 0, qy = feat.qy || 0, qs = feat.qs || 1;
      const width = feat.cls === 'runway' ? 45 : 18;
      const n = line.length >> 1;
      if (n < 2) continue;
      for (let i = 0; i < n - 1 && tris < MAX_AEROWAY_TRIS; i++) {
        const ax = tile.x0 + (qx + (line[i * 2] / ext) * qs) * tile.w;
        const az = tile.z0 + (qy + (line[i * 2 + 1] / ext) * qs) * tile.d;
        const bx = tile.x0 + (qx + (line[(i + 1) * 2] / ext) * qs) * tile.w;
        const bz = tile.z0 + (qy + (line[(i + 1) * 2 + 1] / ext) * qs) * tile.d;
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        if (len < 0.5 || len > 4000) continue;
        const nx = -dz / len * width * 0.5, nz = dx / len * width * 0.5;
        const y0 = sampleTileHeight(tile, ax, az) + 1.2, y1 = sampleTileHeight(tile, bx, bz) + 1.2;
        if (tris + 2 > MAX_AEROWAY_TRIS) break;
        pos.push(ax + nx, y0, az + nz, ax - nx, y0, az - nz, bx - nx, y1, bz - nz,
          ax + nx, y0, az + nz, bx - nx, y1, bz - nz, bx + nx, y1, bz + nz);
        col.push(0.78, 0.80, 0.82, 0.62, 0.64, 0.66, 0.62, 0.64, 0.66,
          0.78, 0.80, 0.82, 0.62, 0.64, 0.66, 0.78, 0.80, 0.82);
        tris += 2;
      }
    }
    if (!pos.length) return;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.computeBoundingSphere();
    const mesh = new THREE.Mesh(geom, aerowayMat);
    mesh.name = `aeroway_${tile.key}`;
    tile.aerowayMesh = mesh;
    tile.aerowayTris = tris;
    aerowayCount += tris;
    tile.group.add(mesh);
  }
  function buildBuildingsMesh(tile, features) {
    if (!features || features.length === 0 || tile.disposed) return;

    const pos = [];
    const norm = [];
    const uv = [];
    const col = [];
    let triCount = 0;
    let builtCount = 0;

    for (let f = 0; f < features.length; f++) {
      if (triCount >= MAX_BLDG_TRIS) break;
      const feat = features[f];
      const ext = feat.extent || 4096;
      const qx = feat.qx || 0;
      const qy = feat.qy || 0;
      const qs = feat.qs || 1;

      for (let r = 0; r < feat.rings.length; r++) {
        if (triCount >= MAX_BLDG_TRIS) break;
        const outer = feat.rings[r];
        if (!outer || outer.length < 6) continue;

        // Remove duplicate closing vertex if present
        let len = outer.length;
        if (len >= 8 && outer[0] === outer[len - 2] && outer[1] === outer[len - 1]) len -= 2;
        if (len < 6) continue;

        const flatXZ = new Array(len);
        let cx = 0, cz = 0;
        for (let i = 0; i < len; i += 2) {
          const wx = tile.x0 + (qx + (outer[i] / ext) * qs) * tile.w;
          const wz = tile.z0 + (qy + (outer[i + 1] / ext) * qs) * tile.d;
          flatXZ[i] = wx;
          flatXZ[i + 1] = wz;
          cx += wx;
          cz += wz;
        }
        const nPts = len >> 1;
        cx /= nPts;
        cz /= nPts;

        // Determine winding in (x, z); skip interior holes (negative signed area) when r > 0
        const area = ringSignedArea(flatXZ);
        if (r > 0 && area <= 0) continue;
        const flip = area < 0;

        const baseY = sampleTileHeight(tile, cx, cz);
        const yBot = baseY + feat.minHeight - (feat.minHeight <= 0 ? 4 : 0);
        const yTop = baseY + feat.height;
        const wallH = yTop - yBot;
        if (wallH < 1) continue;

        const [cr, cg, cb] = parseColorRGB(feat.colour, cx * 0.13 + cz * 0.07, feat.height);
        const roofTris = triangulate2D(flatXZ);
        const wallTrisNeeded = nPts * 2;
        const roofTrisNeeded = (roofTris.length / 3) | 0;
        if (triCount + wallTrisNeeded + roofTrisNeeded > MAX_BLDG_TRIS) continue;

        const bayW = feat.height >= 72 ? 64 : 52;
        const bayH = feat.height >= 72 ? 58 : 54;
        const uOff = ((Math.abs(Math.floor(cx * 3.7 + cz * 2.3)) % 16) / 16);
        const vOff = ((Math.abs(Math.floor(cx * 1.9 - cz * 4.1)) % 16) / 16);
        const botAO = 0.56, topAO = 1.04;
        const br = cr * botAO, bg = cg * botAO, bb = cb * botAO;
        const tr = Math.min(1, cr * topAO), tg = Math.min(1, cg * topAO), tb = Math.min(1, cb * topAO);

      // Walls
      for (let i = 0; i < nPts; i++) {
        const j = (i + 1) % nPts;
        const ax = flatXZ[i * 2], az = flatXZ[i * 2 + 1];
        const bx = flatXZ[j * 2], bz = flatXZ[j * 2 + 1];
        const ex = bx - ax, ez = bz - az;
        const edgeLen = Math.hypot(ex, ez);
        if (edgeLen < 0.2) continue;

        // Outward normal in (x, z)
        let nx = flip ? ez : -ez;
        let nz = flip ? -ex : ex;
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl; nz /= nl;

        const u0 = uOff, u1 = uOff + Math.max(0.125, edgeLen / bayW);
        const vBot = vOff, vTop = vOff + Math.max(0.0625, wallH / bayH);

        // Two triangles (CCW outward) with street-level AO gradient
        if (!flip) {
          pos.push(ax, yBot, az, bx, yBot, bz, bx, yTop, bz);
          pos.push(ax, yBot, az, bx, yTop, bz, ax, yTop, az);
        } else {
          pos.push(bx, yBot, bz, ax, yBot, az, ax, yTop, az);
          pos.push(bx, yBot, bz, ax, yTop, az, bx, yTop, bz);
        }
        uv.push(u0, vBot, u1, vBot, u1, vTop, u0, vBot, u1, vTop, u0, vTop);
        col.push(br, bg, bb, br, bg, bb, tr, tg, tb, br, bg, bb, tr, tg, tb, tr, tg, tb);
        for (let k = 0; k < 6; k++) norm.push(nx, 0, nz);
        triCount += 2;
      }

      // Roof (triangulate2D returns CCW in (x, z); in Three.js +Y up, (a, c, b) faces +Y)
      const rShade = feat.height >= 72 ? 0.72 : 0.78;
      for (let t = 0; t + 2 < roofTris.length; t += 3) {
        const i0 = roofTris[t], i1 = roofTris[t + 1], i2 = roofTris[t + 2];
        pos.push(
          flatXZ[i0 * 2], yTop, flatXZ[i0 * 2 + 1],
          flatXZ[i2 * 2], yTop, flatXZ[i2 * 2 + 1],
          flatXZ[i1 * 2], yTop, flatXZ[i1 * 2 + 1]
        );
        for (let k = 0; k < 3; k++) {
          norm.push(0, 1, 0);
          uv.push(-1, -1); // sentinel for matte gravel/concrete rooftop in bldgMat shader
          col.push(cr * rShade, cg * rShade, cb * rShade);
        }
        triCount += 1;
      }
      builtCount++;
      }
    }

    if (pos.length === 0) return;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geom.computeBoundingSphere();

    const mesh = new THREE.Mesh(geom, bldgMat);
    mesh.name = `bldg_${tile.key}`;
    tile.bldgMesh = mesh;
    tile.bldgCount = builtCount;
    buildingsTotal += builtCount;
    tile.group.add(mesh);
  }

  function decodeTerrariumImage(img, gridN = GRID_N) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d', { willReadFrequently: true });   // read back below
    ctx.drawImage(img, 0, 0, 256, 256);
    const data = ctx.getImageData(0, 0, 256, 256).data;
    const grid = new Float32Array(gridN * gridN);
    for (let iz = 0; iz < gridN; iz++) {
      const py = Math.min(255, Math.round((iz / (gridN - 1)) * 255));
      for (let ix = 0; ix < gridN; ix++) {
        const px = Math.min(255, Math.round((ix / (gridN - 1)) * 255));
        const off = (py * 256 + px) * 4;
        const h = (data[off] * 256 + data[off + 1] + data[off + 2] / 256) - 32768;
        grid[iz * gridN + ix] = Math.max(0, h);
      }
    }
    return grid;
  }
  function loadImageTimeout(url, ms) {
    return Promise.race([
      loadImageCORS(url),
      new Promise((_, rej) => setTimeout(() => rej(new Error('dem timeout')), ms))
    ]);
  }
  // Mapterhorn Terrarium DEM first (crisper relief); silent AWS fallback.
  async function loadElevationImage(tx, ty) {
    try {
      return await loadImageTimeout(MAPTERHORN_URL(ZOOM, tx, ty), 7000);
    } catch (_) {
      return loadImageCORS(TERRARIUM_URL(ZOOM, tx, ty));
    }
  }

  function loadImageCORS(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = url;
    });
  }

  async function loadTileData(tile) {
    inFlightCount++;
    try {
      const ctrl = new AbortController();
      tile.abortCtrl = ctrl;

      // 1. ESRI satellite imagery
      const satPromise = loadImageCORS(ESRI_URL(ZOOM, tile.tx, tile.ty))
        .then((img) => {
          if (tile.disposed) return;
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = 4;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.needsUpdate = true;
          tile.satTex = tex;
          tile.satMat = applySatWaterShader(new THREE.MeshStandardMaterial({
            map: tex,
            roughness: 0.88,
            metalness: 0.04,
            envMap: envTex,
            envMapIntensity: 0.48,
            polygonOffset: true,
            polygonOffsetFactor: 2,
            polygonOffsetUnits: 2,
          }));
          if (tile.groundMesh) tile.groundMesh.material = tile.satMat;
        })
        .catch(() => {});

      // 2. Mapterhorn Terrarium DEM (AWS fallback inside loadElevationImage)
      const terrPromise = loadElevationImage(tile.tx, tile.ty)
        .then((img) => {
          if (tile.disposed) return;
          try {
            tile.elevGrid = decodeTerrariumImage(img, tile.gridN || GRID_N);
            buildTerrainMesh(tile);
          } catch (_) {}
        })
        .catch(() => {});

      // 3. OpenFreeMap MVT buildings (z=14 sub-tiles for inner 3x3 for per-building heights, z=13 for outer ring)
      const tpl = await ensureMvtTemplate();
      if (tile.disposed) return;
      const emptyMvt = () => ({ bldg: [], air: [], roads: [], water: [], green: [] });
      const fetchMvtSub = (mz, mx, my, qx, qy, qs) => {
        const url = tpl.replace('{z}', mz).replace('{x}', mx).replace('{y}', my);
        return fetch(url, { signal: ctrl.signal })
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((buf) => {
            if (!buf || tile.disposed) return emptyMvt();
            const feats = decodeBuildingLayer(buf);
            const air = decodeAerowayLayer(buf);
            const ex = decodeExtraMvtLayers(buf);
            const stamp = (arr) => { for (let i = 0; i < arr.length; i++) { arr[i].qx = qx; arr[i].qy = qy; arr[i].qs = qs; } };
            stamp(feats); stamp(air); stamp(ex.roads); stamp(ex.water); stamp(ex.green);
            for (let i = 0; i < air.length; i++) air[i].aeroway = true;
            return { bldg: feats, air, roads: ex.roads, water: ex.water, green: ex.green };
          })
          .catch(() => emptyMvt());
      };

      const mvtParts = tile.isInner
        ? await Promise.all([
            fetchMvtSub(ZOOM + 1, tile.tx * 2,     tile.ty * 2,     0,   0,   0.5),
            fetchMvtSub(ZOOM + 1, tile.tx * 2 + 1, tile.ty * 2,     0.5, 0,   0.5),
            fetchMvtSub(ZOOM + 1, tile.tx * 2,     tile.ty * 2 + 1, 0,   0.5, 0.5),
            fetchMvtSub(ZOOM + 1, tile.tx * 2 + 1, tile.ty * 2 + 1, 0.5, 0.5, 0.5),
          ])
        : [await fetchMvtSub(ZOOM, tile.tx, tile.ty, 0, 0, 1)];
      await Promise.all([satPromise, terrPromise]);
      if (tile.disposed) return;
      const agg = emptyMvt();
      for (const p of mvtParts) { agg.bldg.push(...p.bldg); agg.air.push(...p.air); agg.roads.push(...p.roads); agg.water.push(...p.water); agg.green.push(...p.green); }
      if (agg.bldg.length) buildBuildingsMesh(tile, agg.bldg);
      if (agg.air.length) buildAerowayMesh(tile, agg.air);
      if (agg.roads.length) {
        tile.roadMesh = buildRoadsMesh(THREE, tile, agg.roads, sampleTileHeight, roadMat);
        if (tile.roadMesh) tile.group.add(tile.roadMesh);
      }
      if (agg.water.length) {
        tile.waterMesh = buildWaterMesh(THREE, tile, agg.water, sampleTileHeight, waterMat, triangulate2D);
        if (tile.waterMesh) tile.group.add(tile.waterMesh);
      }
      if (agg.green.length) {
        // Avoid trees on roads/water: world-space segment + ring lists.
        const roadSegs = [], waterRings = [];
        const toWorld = (feat, px, py) => {
          const ext = feat.extent || 4096, qs2 = feat.qs || 1;
          return [tile.x0 + ((feat.qx || 0) + (px / ext) * qs2) * tile.w, tile.z0 + ((feat.qy || 0) + (py / ext) * qs2) * tile.d];
        };
        for (const f of agg.roads) for (const line of f.lines) {
          for (let i = 0; i + 3 < line.length; i += 2) {
            const [ax, az] = toWorld(f, line[i], line[i + 1]);
            const [bx, bz] = toWorld(f, line[i + 2], line[i + 3]);
            roadSegs.push(ax, az, bx, bz);
          }
        }
        for (const f of agg.water) for (const ring of f.rings) {
          const flat = [];
          for (let i = 0; i + 1 < ring.length; i += 2) { const [wx, wz] = toWorld(f, ring[i], ring[i + 1]); flat.push(wx, wz); }
          waterRings.push(flat);
        }
        const avoidCheck = (x, z) => {
          for (let i = 0; i + 3 < roadSegs.length; i += 4) {
            const ax = roadSegs[i], az = roadSegs[i + 1], bx = roadSegs[i + 2], bz = roadSegs[i + 3];
            const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
            let t = ((x - ax) * dx + (z - az) * dz) / len2;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            if (Math.hypot(x - (ax + dx * t), z - (az + dz * t)) < 14) return true;
          }
          for (const flat of waterRings) {
            let inside = false;
            for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
              const xi = flat[i], zi = flat[i + 1], xj = flat[j], zj = flat[j + 1];
              if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
            }
            if (inside) return true;
          }
          return false;
        };
        tile.treeMesh = buildTreesMesh(THREE, tile, agg.green, sampleTileHeight, treeGeo, treeMat, avoidCheck);
        if (tile.treeMesh) tile.group.add(tile.treeMesh);
      }
      tile.loaded = true;
    } finally {
      inFlightCount = Math.max(0, inFlightCount - 1);
      tile.abortCtrl = null;
    }
  }

  function spawnTile(tx, ty, isInner = false) {
    const key = `${tx},${ty}`;
    if (tiles.has(key)) return;
    const nw = tileToLatLon(tx, ty, ZOOM);
    const se = tileToLatLon(tx + 1, ty + 1, ZOOM);
    const p0 = latLonToXZ(nw.lat, nw.lon);
    const p1 = latLonToXZ(se.lat, se.lon);

    const tile = {
      key, tx, ty, isInner,
      gridN: isInner ? INNER_GRID_N : GRID_N,
      x0: p0.x, z0: p0.z,
      w: p1.x - p0.x, d: p1.z - p0.z,
      group: new THREE.Group(),
      elevGrid: null,
      groundMesh: null,
      bldgMesh: null,
      bldgCount: 0,
      aerowayMesh: null,
      aerowayTris: 0,
      roadMesh: null,
      waterMesh: null,
      treeMesh: null,
      satTex: null,
      satMat: null,
      loaded: false,
      disposed: false,
      abortCtrl: null,
    };
    root.add(tile.group);
    buildTerrainMesh(tile); // flat placeholder mesh immediately
    tiles.set(key, tile);
    loadTileData(tile);
  }

  function disposeTile(tile) {
    tile.disposed = true;
    if (tile.abortCtrl) {
      try { tile.abortCtrl.abort(); } catch (_) {}
    }
    if (tile.groundMesh) {
      tile.groundMesh.geometry.dispose();
      tile.groundMesh = null;
    }
    if (tile.bldgMesh) {
      tile.bldgMesh.geometry.dispose();
      buildingsTotal = Math.max(0, buildingsTotal - tile.bldgCount);
      tile.bldgMesh = null;
    }
    if (tile.aerowayMesh) {
      tile.aerowayMesh.geometry.dispose();
      aerowayCount = Math.max(0, aerowayCount - (tile.aerowayTris || 0));
      tile.aerowayMesh = null;
    }
    if (tile.roadMesh) { tile.roadMesh.geometry.dispose(); tile.roadMesh = null; }
    if (tile.waterMesh) { tile.waterMesh.geometry.dispose(); tile.waterMesh = null; }
    if (tile.treeMesh) { if (tile.treeMesh.dispose) tile.treeMesh.dispose(); tile.treeMesh = null; }
    if (tile.satTex) { tile.satTex.dispose(); tile.satTex = null; }
    if (tile.satMat) { tile.satMat.dispose(); tile.satMat = null; }
    root.remove(tile.group);
    tiles.delete(tile.key);
  }

  // ─── PARAMETRIC 3D LANDMARKS ──────────────────────────────────────────────
  const landmarkAnchors = [];

  function clearLandmarks() {
    landmarkAnchors.length = 0;
    landmarksGroup.position.set(0, 0, 0);
    while (landmarksGroup.children.length > 0) {
      const ch = landmarksGroup.children[0];
      ch.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      landmarksGroup.remove(ch);
    }
  }

  function syncLandmarkElevations() {
    for (let i = 0; i < landmarkAnchors.length; i++) {
      const lm = landmarkAnchors[i];
      if (lm.snapped || lm.seaLevel) continue;
      const wx = landmarksGroup.position.x + lm.group.position.x;
      const wz = landmarksGroup.position.z + lm.group.position.z;
      const { lat, lon } = xzToLatLon(wx, wz);
      const { tx, ty } = latLonToTileF(lat, lon, ZOOM);
      const tile = tiles.get(`${Math.floor(tx)},${Math.floor(ty)}`);
      if (tile && tile.elevGrid) {
        const lx = wx - tile.group.position.x;
        const lz = wz - tile.group.position.z;
        lm.group.position.y = Math.max(0, sampleTileHeight(tile, lx, lz) - 2);
        lm.snapped = true;
      }
    }
  }

  function buildLandmarks() {
    clearLandmarks();
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd4d8e0, roughness: 0.72, metalness: 0.08, envMap: envTex, envMapIntensity: 0.5 });
    const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xdad2c4, roughness: 0.76, metalness: 0.06, envMap: envTex, envMapIntensity: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x6f9ec4, roughness: 0.18, metalness: 0.55, envMap: envTex, envMapIntensity: 1.1 });
    const spireMat = new THREE.MeshStandardMaterial({ color: 0xeaeef4, roughness: 0.35, metalness: 0.45, envMap: envTex, envMapIntensity: 0.9 });
    const ggOrangeMat = new THREE.MeshStandardMaterial({ color: 0xc0362c, roughness: 0.52, metalness: 0.28, envMap: envTex, envMapIntensity: 0.65 });
    const tokyoRedMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.48, metalness: 0.30, envMap: envTex, envMapIntensity: 0.65 });
    const darkDeckMat = new THREE.MeshStandardMaterial({ color: 0x383e46, roughness: 0.82, metalness: 0.15 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });

    const placeLandmark = (lat, lon, baseElev, seaLevel, builder) => {
      const { x, z } = latLonToXZ(lat, lon);
      if (Math.hypot(x, z) > 35000) return;
      const g = new THREE.Group();
      g.position.set(x, seaLevel ? 0 : baseElev, z);
      builder(g);
      landmarksGroup.add(g);
      landmarkAnchors.push({ group: g, seaLevel: !!seaLevel, snapped: false });
    };

    const addPart = (g, geom, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geom, mat);
      m.position.set(x, y, z);
      if (rx || ry || rz) m.rotation.set(rx, ry, rz);
      g.add(m);
      return m;
    };

    // 1. CN Tower (Toronto) — 553 m with 3 flared support fins, SkyPod & SpaceDeck
    placeLandmark(43.642566, -79.387057, 76, false, (g) => {
      addPart(g, new THREE.CylinderGeometry(6.5, 16, 342, 12), concreteMat, 0, 171, 0);
      for (let k = 0; k < 3; k++) {
        const a = (k * Math.PI * 2) / 3;
        const fin = addPart(g, new THREE.BoxGeometry(5.5, 270, 22), concreteMat, Math.sin(a) * 10, 135, Math.cos(a) * 10, 0, a, 0);
        fin.geometry.translate(0, 0, 4);
      }
      addPart(g, new THREE.CylinderGeometry(24, 15, 11, 20), concreteMat, 0, 340, 0);
      addPart(g, new THREE.CylinderGeometry(25.5, 24, 15, 20), glassMat, 0, 353, 0);
      addPart(g, new THREE.CylinderGeometry(18, 25.5, 9, 20), concreteMat, 0, 365, 0);
      addPart(g, new THREE.CylinderGeometry(3.8, 7.6, 88, 10), concreteMat, 0, 412, 0);
      addPart(g, new THREE.CylinderGeometry(7.2, 6.4, 9, 14), glassMat, 0, 447, 0);
      addPart(g, new THREE.CylinderGeometry(0.6, 2.8, 102, 8), spireMat, 0, 502, 0);
      addPart(g, new THREE.SphereGeometry(2.2, 8, 8), beaconMat, 0, 554, 0);
    });

    // 2. Rogers Centre / SkyDome (Toronto) — stadium drum + white dome adjacent to CN Tower
    placeLandmark(43.641438, -79.389353, 76, false, (g) => {
      addPart(g, new THREE.CylinderGeometry(104, 108, 36, 28), concreteMat, 0, 18, 0);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(102, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.42), spireMat);
      dome.scale.set(1, 0.52, 1);
      dome.position.y = 34;
      g.add(dome);
    });

    // 3. Tokyo Skytree — 634 m neo-futuristic lattice silhouette
    placeLandmark(35.710063, 139.810700, 4, false, (g) => {
      addPart(g, new THREE.CylinderGeometry(13, 36, 346, 6), spireMat, 0, 173, 0);
      addPart(g, new THREE.CylinderGeometry(22, 19, 20, 18), glassMat, 0, 352, 0);
      addPart(g, new THREE.CylinderGeometry(7, 13, 96, 12), spireMat, 0, 408, 0);
      addPart(g, new THREE.CylinderGeometry(14.5, 13.5, 13, 18), glassMat, 0, 452, 0);
      addPart(g, new THREE.CylinderGeometry(0.9, 5.2, 176, 8), spireMat, 0, 546, 0);
      addPart(g, new THREE.SphereGeometry(2.4, 8, 8), beaconMat, 0, 635, 0);
    });

    // 4. Tokyo Tower — 333 m International Orange & white lattice landmark
    placeLandmark(35.658581, 139.745433, 18, false, (g) => {
      const bands = [
        [34, 46, 48, tokyoRedMat], [24, 34, 48, spireMat], [17, 24, 48, tokyoRedMat],
        [13, 17, 46, spireMat], [9.5, 13, 46, tokyoRedMat], [5.5, 9.5, 44, spireMat], [1.2, 5.5, 53, tokyoRedMat],
      ];
      let y = 0;
      for (let i = 0; i < bands.length; i++) {
        const [rt, rb, h, mat] = bands[i];
        addPart(g, new THREE.CylinderGeometry(rt, rb, h, 4), mat, 0, y + h * 0.5, 0, 0, Math.PI * 0.25, 0);
        y += h;
      }
      addPart(g, new THREE.BoxGeometry(44, 14, 44), spireMat, 0, 125, 0);
      addPart(g, new THREE.BoxGeometry(46, 8, 46), glassMat, 0, 126, 0);
      addPart(g, new THREE.CylinderGeometry(13, 13, 10, 12), glassMat, 0, 225, 0);
      addPart(g, new THREE.SphereGeometry(2.0, 8, 8), beaconMat, 0, 334, 0);
    });

    // 5. One World Trade Center (NYC) — 541 m chamfered glass tower & podium
    placeLandmark(40.712743, -74.013379, 8, false, (g) => {
      addPart(g, new THREE.BoxGeometry(61, 56, 61), concreteMat, 0, 28, 0);
      addPart(g, new THREE.CylinderGeometry(23, 35, 361, 8), glassMat, 0, 236.5, 0, 0, Math.PI * 0.125, 0);
      addPart(g, new THREE.CylinderGeometry(18, 18, 9, 16), spireMat, 0, 421, 0);
      addPart(g, new THREE.CylinderGeometry(0.7, 3.2, 118, 8), spireMat, 0, 483, 0);
      addPart(g, new THREE.SphereGeometry(2.2, 8, 8), beaconMat, 0, 542, 0);
    });

    // 6. Empire State Building (NYC) — 443 m Art Deco limestone setbacks & spire
    placeLandmark(40.748441, -73.985664, 14, false, (g) => {
      addPart(g, new THREE.BoxGeometry(118, 68, 58), limestoneMat, 0, 34, 0);
      addPart(g, new THREE.BoxGeometry(88, 56, 48), limestoneMat, 0, 96, 0);
      addPart(g, new THREE.BoxGeometry(62, 185, 40), limestoneMat, 0, 216.5, 0);
      addPart(g, new THREE.BoxGeometry(46, 48, 32), limestoneMat, 0, 333, 0);
      addPart(g, new THREE.CylinderGeometry(11, 16, 26, 12), spireMat, 0, 370, 0);
      addPart(g, new THREE.CylinderGeometry(0.7, 3.4, 60, 8), spireMat, 0, 413, 0);
    });

    // 7. Transamerica Pyramid (San Francisco) — 260 m quartz pyramid + elevator wing shafts
    placeLandmark(37.795182, -122.402778, 8, false, (g) => {
      addPart(g, new THREE.ConeGeometry(31, 260, 4), spireMat, 0, 130, 0, 0, Math.PI * 0.25, 0);
      addPart(g, new THREE.BoxGeometry(10, 155, 16), concreteMat, 15, 108, 0);
      addPart(g, new THREE.BoxGeometry(10, 155, 16), concreteMat, -15, 108, 0);
      addPart(g, new THREE.ConeGeometry(6.5, 36, 4), glassMat, 0, 242, 0, 0, Math.PI * 0.25, 0);
    });

    // 8. Salesforce Tower (San Francisco) — 326 m tapered glass obelisk
    placeLandmark(37.789744, -122.397234, 7, false, (g) => {
      addPart(g, new THREE.CylinderGeometry(20, 29, 292, 16), glassMat, 0, 146, 0);
      addPart(g, new THREE.CylinderGeometry(16, 20, 34, 16), spireMat, 0, 309, 0);
    });

    // 9. Golden Gate Bridge (San Francisco) — 2,737 m span, twin 227 m Art Deco towers
    placeLandmark(37.819929, -122.478255, 0, true, (g) => {
      const bridge = new THREE.Group();
      bridge.rotation.y = -0.14; // NNW alignment across the Golden Gate strait
      g.add(bridge);
      // Orthotropic roadway deck + side stiffening trusses (y = 67 m above water)
      addPart(bridge, new THREE.BoxGeometry(28, 5.5, 2460), darkDeckMat, 0, 66, 0);
      addPart(bridge, new THREE.BoxGeometry(30.5, 6.5, 2460), ggOrangeMat, 0, 67.5, 0);
      // Concrete shore anchorages
      addPart(bridge, new THREE.BoxGeometry(38, 58, 72), concreteMat, 0, 29, -1210);
      addPart(bridge, new THREE.BoxGeometry(38, 58, 72), concreteMat, 0, 29, 1210);
      // Twin 227 m stepped Art Deco towers at z = +/- 640 m (1,280 m main span)
      for (const tz of [-640, 640]) {
        addPart(bridge, new THREE.BoxGeometry(42, 18, 26), concreteMat, 0, 9, tz);
        for (const lx of [-13.2, 13.2]) {
          addPart(bridge, new THREE.BoxGeometry(7.2, 218, 10.5), ggOrangeMat, lx, 118, tz);
        }
        for (const sy of [68, 114, 158, 198, 222]) {
          addPart(bridge, new THREE.BoxGeometry(33, 6.5, 8.5), ggOrangeMat, 0, sy, tz);
        }
        addPart(bridge, new THREE.SphereGeometry(2.0, 8, 8), beaconMat, -13.2, 229, tz);
        addPart(bridge, new THREE.SphereGeometry(2.0, 8, 8), beaconMat, 13.2, 229, tz);
      }
      // Parabolic main suspension cables + vertical suspender ropes
      const zPts = [];
      for (let s = -24; s <= 24; s++) zPts.push((s / 24) * 1210);
      for (let i = 0; i < zPts.length - 1; i++) {
        const z0 = zPts[i], z1 = zPts[i + 1];
        const cableY = (z) => {
          const az = Math.abs(z);
          if (az <= 640) {
            const u = z / 640;
            return 74 + 151 * u * u;
          }
          const u = (az - 640) / 570;
          return 225 - 167 * Math.pow(u, 0.88);
        };
        const y0 = cableY(z0), y1 = cableY(z1);
        const dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
        const rx = Math.atan2(dy, dz);
        for (const cx of [-13.2, 13.2]) {
          const seg = addPart(bridge, new THREE.BoxGeometry(1.4, 1.4, len + 1.2), ggOrangeMat, cx, (y0 + y1) * 0.5, (z0 + z1) * 0.5, -rx, 0, 0);
          if (i % 2 === 0 && (y0 + y1) * 0.5 > 73) {
            const hH = (y0 + y1) * 0.5 - 69;
            addPart(bridge, new THREE.BoxGeometry(0.55, hH, 0.55), ggOrangeMat, cx, 69 + hH * 0.5, (z0 + z1) * 0.5);
          }
          void seg;
        }
      }
    });
  }

  function start(presetId, customLatLon) {
    clearAll();
    active = true;
    root.visible = true;
    const base = FREE_FLIGHT_PRESETS[presetId] || FREE_FLIGHT_PRESETS.TORONTO;
    const custom = customLatLon && Number.isFinite(customLatLon.lat) && Number.isFinite(customLatLon.lon) ? customLatLon : null;
    const p = custom ? { ...base, id: 'CUSTOM', name: custom.name || 'CUSTOM', desc: custom.desc || 'Custom location',
      lat: custom.lat, lon: custom.lon, alt: custom.alt || base.alt, hdg: custom.hdg || base.hdg, spd: custom.spd || base.spd } : base;
    currentPreset = p;
    cityId = custom ? 'CUSTOM' : p.id;
    originLat = p.lat;
    originLon = p.lon;
    mPerDegLon = 111320 * Math.cos(originLat * Math.PI / 180);
    buildLandmarks();
    update(0, 0);
    return p;
  }

  function clearAll() {
    for (const tile of Array.from(tiles.values())) disposeTile(tile);
    tiles.clear();
    roadMat.dispose(); waterMat.dispose(); treeMat.dispose(); treeGeo.dispose();
    clearLandmarks();
    buildingsTotal = 0; aerowayCount = 0;
    active = false;
    root.visible = false;
  }

  function update(playerX, playerZ) {
    if (!active) return null;

    let rebaseDelta = null;
    if (Math.hypot(playerX, playerZ) > REBASE_DIST) {
      const { lat, lon } = xzToLatLon(playerX, playerZ);
      originLat = lat;
      originLon = lon;
      mPerDegLon = 111320 * Math.cos(originLat * Math.PI / 180);
      for (const tile of tiles.values()) {
        tile.group.position.x -= playerX;
        tile.group.position.z -= playerZ;
      }
      landmarksGroup.position.x -= playerX;
      landmarksGroup.position.z -= playerZ;
      rebaseDelta = { dx: -playerX, dz: -playerZ };
      playerX = 0;
      playerZ = 0;
    }

    const { lat, lon } = xzToLatLon(playerX, playerZ);
    const { tx, ty } = latLonToTileF(lat, lon, ZOOM);
    const ctx = Math.floor(tx);
    const cty = Math.floor(ty);

    // Dispose out-of-range tiles
    for (const tile of Array.from(tiles.values())) {
      if (Math.abs(tile.tx - ctx) > RING_RADIUS + 1 || Math.abs(tile.ty - cty) > RING_RADIUS + 1) {
        disposeTile(tile);
      }
    }

    // Queue missing tiles within ring, closest first
    const wanted = [];
    for (let dy = -RING_RADIUS; dy <= RING_RADIUS; dy++) {
      for (let dx = -RING_RADIUS; dx <= RING_RADIUS; dx++) {
        const ntx = ctx + dx, nty = cty + dy;
        const key = `${ntx},${nty}`;
        if (!tiles.has(key)) {
          wanted.push({ tx: ntx, ty: nty, dist: dx * dx + dy * dy, isInner: Math.abs(dx) <= 1 && Math.abs(dy) <= 1 });
        }
      }
    }
    wanted.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < wanted.length && inFlightCount < MAX_CONCURRENT_TILES; i++) {
      spawnTile(wanted[i].tx, wanted[i].ty, wanted[i].isInner);
    }
    // Fine-layer culling past 12 km (scalar checks only, zero allocations).
    for (const tile of tiles.values()) {
      const dx = tile.group.position.x + tile.x0 + tile.w * 0.5 - playerX;
      const dz = tile.group.position.z + tile.z0 + tile.d * 0.5 - playerZ;
      const far = dx * dx + dz * dz > 144000000;   // 12 km^2
      if (tile.roadMesh) tile.roadMesh.visible = !far;
      if (tile.treeMesh) tile.treeMesh.visible = !far;
    }
    syncLandmarkElevations();

    return rebaseDelta;
  }

  function getStats() {
    let tilesLoaded = 0;
    let buildingMeshes = 0;
    for (const t of tiles.values()) {
      if (t.loaded) tilesLoaded++;
      if (t.bldgMesh) buildingMeshes++;
    }
    return {
      active,
      city: cityId,
      tilesActive: tiles.size,
      tilesLoaded,
      inFlight: inFlightCount,
      buildingsTotal,
      buildingMeshes,
      aerowayCount,
      currentPreset: currentPreset.name,
      landmarksCount: landmarksGroup.children.length,
      originLat,
      originLon,
    };
  }

  return {
    start,
    clearAll,
    update,
    heightAt,
    getStats,
    get currentPreset() { return currentPreset; },
    get active() { return active; },
  };
}
