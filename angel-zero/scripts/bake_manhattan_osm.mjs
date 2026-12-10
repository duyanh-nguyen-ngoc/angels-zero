#!/usr/bin/env node
// ANGELS ZERO — bake the Manhattan OSM city pack + satellite ground texture.
// Fetches real OpenFreeMap zoom-14 MVT tiles for Lower & Midtown Manhattan
// (lat 40.700..40.772, lon -74.022..-73.968), extracts building footprints
// (h >= 12 m), fits an oriented bounding box per tower, computes the
// 128x128 rooftop ceiling grid, and writes assets/cities/manhattan_osm.bin
// via src/city_pack.js. The MVT protobuf decoder below mirrors the
// freeflight.js building-layer pattern verbatim (same tile source).
// Ground texture: stitches real ESRI World Imagery z=14 tiles over the exact
// 8x8 km game extent into a 2048x2048 image, alpha-masking the Hudson /
// East River / Upper Bay (OpenFreeMap `water` polygons) plus a feathered
// outer border so the animated ocean meets the real coastline seamlessly.
// JPEG stitching/encoding runs in headless Chromium (playwright, devDep).
// Pass --synthetic-fallback to generate a deterministic procedural skyline
// instead (offline dev only; the committed pack is the real OSM bake).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeCityPack, CITY_GRID_N, CITY_HALF_EXTENT } from '../src/city_pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'cities', 'manhattan_osm.bin');
const GROUND_WEBP = path.join(ROOT, 'assets', 'cities', 'manhattan_ground.webp');
const GROUND_PNG = path.join(ROOT, 'assets', 'cities', 'manhattan_ground.png');
const TILE_URL = (z, x, y) => `https://tiles.openfreemap.org/planet/20261122_124456_pt/${z}/${x}/${y}.pbf`;
const ESRI_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
const Z = 14;
const GROUND_PX = 2048;
const LAT0 = 40.736, LON0 = -73.995;
const BBOX = { latMin: 40.700, latMax: 40.772, lonMin: -74.022, lonMax: -73.968 };
const M_PER_LAT = 110574, M_PER_LON = 111320 * Math.cos(LAT0 * Math.PI / 180);
const MAX_TOWERS = 10500, MIN_H = 12;

/* --- tile math (mirrors freeflight.js) --- */
function latLonToTileF(lat, lon, z) {
  const n = Math.pow(2, z);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = clampedLat * Math.PI / 180;
  return {
    tx: (lon + 180) / 360 * n,
    ty: (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n
  };
}
function tileToLatLon(tx, ty, z) {
  const n = Math.pow(2, z);
  const lon = tx / n * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / n))) * 180 / Math.PI;
  return { lat, lon };
}

/* --- minimal MVT protobuf decoder (building layer only, freeflight pattern) --- */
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
    const s = new TextDecoder('utf-8').decode(this.buf.subarray(this.pos, end));
    this.pos = end;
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
  let type = 0, tags = null, geom = null;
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
  let ring = null, x = 0, y = 0, i = 0;
  while (i < geom.length) {
    const cmdInt = geom[i++];
    const cmd = cmdInt & 0x7;
    const count = cmdInt >>> 3;
    if (cmd === 1) {
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        const dx = geom[i++], dy = geom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        if (k === 0) {
          if (ring && ring.length >= 6) rings.push(ring);
          ring = [x, y];
        } else ring.push(x, y);
      }
    } else if (cmd === 2) {
      if (!ring) ring = [x, y];
      for (let k = 0; k < count && i + 1 < geom.length; k++) {
        const dx = geom[i++], dy = geom[i++];
        x += (dx >>> 1) ^ -(dx & 1);
        y += (dy >>> 1) ^ -(dy & 1);
        ring.push(x, y);
      }
    } else if (cmd === 7) {
      if (ring && ring.length >= 6) { rings.push(ring); ring = null; }
    } else break;
  }
  if (ring && ring.length >= 6) rings.push(ring);
  return rings;
}

function decodePolygonLayer(arrayBuffer, layerName) {
  const pbf = new PbfReader(arrayBuffer);
  const out = [];
  while (pbf.pos < pbf.len) {
    const tag = pbf.readVarint();
    const field = tag >>> 3, wt = tag & 7;
    if (field === 3 && wt === 2) {
      const layerLen = pbf.readVarint();
      const layerEnd = pbf.pos + layerLen;
      let name = '', extent = 4096;
      const keys = [], values = [], rawFeatures = [];
      let abortedLayer = false;
      while (pbf.pos < layerEnd) {
        const lt = pbf.readVarint();
        const lf = lt >>> 3, lwt = lt & 7;
        if (lf === 1 && lwt === 2) {
          const l = pbf.readVarint();
          name = pbf.readString(pbf.pos + l);
          if (name !== layerName) { pbf.pos = layerEnd; abortedLayer = true; break; }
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
        } else pbf.skip(lwt);
      }
      if (!abortedLayer && name === layerName) {
        for (const rf of rawFeatures) {
          if (rf.type !== 3 || !rf.geom) continue;
          if (layerName === 'water') {   // generic polygon rings (coastline mask)
            const rings = decodeMvtPolygonRings(rf.geom);
            if (rings.length) out.push({ rings, extent });
            continue;
          }
          let hide3d = false, height = 12, minHeight = 0;
          if (rf.tags) {
            for (let t = 0; t + 1 < rf.tags.length; t += 2) {
              const k = keys[rf.tags[t]], v = values[rf.tags[t + 1]];
              if (k === 'hide_3d' && v) hide3d = true;
              else if (k === 'render_height' && typeof v === 'number') height = v;
              else if (k === 'render_min_height' && typeof v === 'number') minHeight = v;
            }
          }
          if (hide3d) continue;
          const rings = decodeMvtPolygonRings(rf.geom);
          if (rings.length === 0) continue;
          out.push({ rings, extent, height: Math.max(3, Math.min(680, height)), minHeight: Math.max(0, minHeight) });
        }
        return out;
      }
    } else pbf.skip(wt);
  }
  return out;
}

/* --- footprint -> oriented bounding box (metres, game axes: x east, z south) --- */
function footprintOBB(pts) {
  // pts: flat [x0,z0,x1,z1,...]; centroid + PCA principal axis
  const n = pts.length / 2;
  let cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += pts[2 * i]; cz += pts[2 * i + 1]; }
  cx /= n; cz /= n;
  let sxx = 0, szz = 0, sxz = 0;
  for (let i = 0; i < n; i++) {
    const dx = pts[2 * i] - cx, dz = pts[2 * i + 1] - cz;
    sxx += dx * dx; szz += dz * dz; sxz += dx * dz;
  }
  const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(theta), uz = Math.sin(theta);
  // three.js rotation.y = yaw maps local X to world (cos yaw, 0, -sin yaw);
  // align local X with the principal axis u -> yaw = atan2(-uz, ux).
  const yaw = Math.atan2(-uz, ux);
  const vx = Math.sin(yaw), vz = Math.cos(yaw);
  let minu = Infinity, maxu = -Infinity, minv = Infinity, maxv = -Infinity;
  for (let i = 0; i < n; i++) {
    const dx = pts[2 * i] - cx, dz = pts[2 * i + 1] - cz;
    const pu = dx * ux + dz * uz, pv = dx * vx + dz * vz;
    if (pu < minu) minu = pu;
    if (pu > maxu) maxu = pu;
    if (pv < minv) minv = pv;
    if (pv > maxv) maxv = pv;
  }
  return { cx, cz, hx: Math.max(4, (maxu - minu) / 2), hz: Math.max(4, (maxv - minv) / 2), yaw };
}

function tileRange() {
  const a = latLonToTileF(BBOX.latMax, BBOX.lonMin, Z);
  const b = latLonToTileF(BBOX.latMin, BBOX.lonMax, Z);
  return { x0: Math.floor(a.tx), x1: Math.floor(b.tx), y0: Math.floor(a.ty), y1: Math.floor(b.ty) };
}

async function fetchBuildings() {
  const { x0, x1, y0, y1 } = tileRange();
  const seen = new Set();
  const out = [];
  let tiles = 0;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const url = TILE_URL(Z, tx, ty);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`tile fetch ${url} -> HTTP ${res.status}`);
      const buildings = decodePolygonLayer(await res.arrayBuffer(), 'building');
      tiles++;
      for (const b of buildings) {
        if (b.height < MIN_H) continue;
        // outer ring = most points
        let ring = null;
        for (const r of b.rings) if (!ring || r.length > ring.length) ring = r;
        if (!ring || ring.length < 6) continue;
        const pts = [];
        for (let i = 0; i + 1 < ring.length; i += 2) {
          const { lat, lon } = tileToLatLon(tx + ring[i] / b.extent, ty + ring[i + 1] / b.extent, Z);
          pts.push((lon - LON0) * M_PER_LON, -(lat - LAT0) * M_PER_LAT);
        }
        const obb = footprintOBB(pts);
        if (Math.abs(obb.cx) > CITY_HALF_EXTENT || Math.abs(obb.cz) > CITY_HALF_EXTENT) continue;
        const key = `${Math.round(obb.cx / 6)},${Math.round(obb.cz / 6)},${Math.round(b.height)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...obb, h: b.height });
      }
      console.log(`[BAKE] tile ${tx},${ty}: cumulative ${out.length} towers`);
    }
  }
  console.log(`[BAKE] fetched ${tiles} tiles`);
  return out;
}

function syntheticBuildings() {
  // Deterministic procedural skyline (offline dev fallback only).
  let seed = 1234567;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const out = [];
  for (let i = 0; i < 5200; i++) {
    const x = -3900 + rnd() * 7800, z = -3900 + rnd() * 7800;
    if (x < -2600 || x > 3100) continue;                    // river bands stay clear
    const centre = Math.exp(-((x * x) + (z + 600) * (z + 600)) / (2 * 1600 * 1600));
    const h = Math.max(13, Math.min(470, 12 + Math.pow(rnd(), 2.6) * 140 + centre * 320 * rnd()));
    out.push({ cx: x, cz: z, hx: 10 + rnd() * 26, hz: 10 + rnd() * 26, h, yaw: (rnd() - 0.5) * 0.2 });
  }
  out.push({ cx: -250, cz: -700, hx: 55, hz: 55, h: 443, yaw: 0 });      // Empire-State-scale landmark
  out.push({ cx: 300, cz: 1500, hx: 45, hz: 45, h: 387, yaw: 0 });       // Chrysler-scale landmark
  return out;
}

function bakeManhattan(buildings) {
  // Prioritise the Manhattan Island core (dense Midtown/FiDi wall-to-wall),
  // then the waterfronts (Brooklyn / Jersey City / Queens); tallest first
  // within each band so the cap never drops a supertall for a shed.
  const coreRank = b => (b.cx > -2100 && b.cx < 2100 && b.cz > -3900) ? 0 : 1;
  buildings.sort((a, b) => coreRank(a) - coreRank(b) || b.h - a.h);
  const kept = buildings.slice(0, MAX_TOWERS);
  const ceilGrid = new Uint16Array(CITY_GRID_N * CITY_GRID_N);
  const cell = (2 * CITY_HALF_EXTENT) / CITY_GRID_N;
  const inputs = kept.map(b => {
    // Facade-atlas columns (renderer): 0 glass supertall, 1 silver-steel tower,
    // 2 sunlit limestone mid-rise, 3 dark bronze/granite low-rise.
    const style = b.h >= 240 ? 0 : b.h >= 150 ? 1 : b.h >= 55 ? 2 : 3;
    // ceiling coverage: rotated-corner AABB cells
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
    let mnx = Infinity, mxx = -Infinity, mnz = Infinity, mxz = -Infinity;
    for (const [lx, lz] of [[-b.hx, -b.hz], [b.hx, -b.hz], [b.hx, b.hz], [-b.hx, b.hz]]) {
      const wx = b.cx + lx * c + lz * s, wz = b.cz - lx * s + lz * c;
      if (wx < mnx) mnx = wx;
      if (wx > mxx) mxx = wx;
      if (wz < mnz) mnz = wz;
      if (wz > mxz) mxz = wz;
    }
    const gx0 = Math.max(0, Math.floor((mnx + CITY_HALF_EXTENT) / cell)), gx1 = Math.min(CITY_GRID_N - 1, Math.floor((mxx + CITY_HALF_EXTENT) / cell));
    const gz0 = Math.max(0, Math.floor((mnz + CITY_HALF_EXTENT) / cell)), gz1 = Math.min(CITY_GRID_N - 1, Math.floor((mxz + CITY_HALF_EXTENT) / cell));
    const hh = Math.round(b.h);
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const idx = gz * CITY_GRID_N + gx;
      if (hh > ceilGrid[idx]) ceilGrid[idx] = hh;
    }
    return { cx: b.cx, cz: b.cz, hx: b.hx, hz: b.hz, h: b.h, yaw: b.yaw, style, flags: b.h >= 150 ? 1 : 0 };
  });
  return encodeCityPack({ halfExtent: CITY_HALF_EXTENT, gridN: CITY_GRID_N, buildings: inputs, ceilGrid });
}

/* --- satellite ground: ESRI z=14 stitch + OSM water alpha mask --- */
// Game-plane extent in lat/lon (the ground plane is exactly [-4000, 4000]^2 m).
function geoTileRange(z) {
  const latMax = LAT0 + CITY_HALF_EXTENT / M_PER_LAT, latMin = LAT0 - CITY_HALF_EXTENT / M_PER_LAT;
  const lonMin = LON0 - CITY_HALF_EXTENT / M_PER_LON, lonMax = LON0 + CITY_HALF_EXTENT / M_PER_LON;
  const a = latLonToTileF(latMax, lonMin, z), b = latLonToTileF(latMin, lonMax, z);
  return { x0: Math.floor(a.tx), x1: Math.floor(b.tx), y0: Math.floor(a.ty), y1: Math.floor(b.ty) };
}
function metresToPx(x, z) {
  return [(x + CITY_HALF_EXTENT) / (2 * CITY_HALF_EXTENT) * GROUND_PX,
          (z + CITY_HALF_EXTENT) / (2 * CITY_HALF_EXTENT) * GROUND_PX];
}
function latLonToMetres(lat, lon) {
  return [(lon - LON0) * M_PER_LON, -(lat - LAT0) * M_PER_LAT];
}

async function fetchWaterFeaturesPx() {
  const { x0, x1, y0, y1 } = geoTileRange(Z);
  const featsPx = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const res = await fetch(TILE_URL(Z, tx, ty));
      if (!res.ok) throw new Error(`water tile fetch ${tx},${ty} -> HTTP ${res.status}`);
      const feats = decodePolygonLayer(await res.arrayBuffer(), 'water');
      for (const f of feats) {
        // Keep the whole feature (outer ring + land holes) together: the
        // browser fills it even-odd so islands inside ocean polygons survive.
        const rings = [];
        let inside = false;
        for (const ring of f.rings) {
          if (ring.length < 6) continue;
          const px = [];
          for (let i = 0; i + 1 < ring.length; i += 2) {
            const { lat, lon } = tileToLatLon(tx + ring[i] / f.extent, ty + ring[i + 1] / f.extent, Z);
            const [mx, mz] = latLonToMetres(lat, lon);
            const [qx, qy] = metresToPx(mx, mz);
            if (qx >= -8 && qx <= GROUND_PX + 8 && qy >= -8 && qy <= GROUND_PX + 8) inside = true;
            px.push(Math.round(qx), Math.round(qy));
          }
          if (px.length >= 6) rings.push(px);
        }
        if (inside && rings.length) featsPx.push(rings);
      }
    }
  }
  return featsPx;
}

async function bakeGroundSatellite() {
  const { x0, x1, y0, y1 } = geoTileRange(Z);
  const tiles = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const url = ESRI_URL(Z, tx, ty);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`ESRI tile fetch ${url} -> HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const nwLL = tileToLatLon(tx, ty, Z), seLL = tileToLatLon(tx + 1, ty + 1, Z);
      const nw = latLonToMetres(nwLL.lat, nwLL.lon), se = latLonToMetres(seLL.lat, seLL.lon);
      const [px0, py0] = metresToPx(nw[0], nw[1]), [px1, py1] = metresToPx(se[0], se[1]);
      tiles.push({ url: 'data:image/jpeg;base64,' + buf.toString('base64'), x0: px0, y0: py0, x1: px1, y1: py1 });
    }
  }
  console.log(`[BAKE] fetched ${tiles.length} ESRI tiles`);
  const water = await fetchWaterFeaturesPx();
  console.log(`[BAKE] water mask features: ${water.length}`);
  if (!water.length) throw new Error('no water polygons decoded — coastline mask would be empty');

  let chromium;
  try { ({ chromium } = await import('playwright')); }
  catch { throw new Error('playwright is required to stitch/encode the satellite ground (npm i --no-save playwright)'); }
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  let result;
  try {
    const page = await browser.newPage();
    result = await page.evaluate(async ({ tiles, water, px }) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = px;
      const ctx = cv.getContext('2d');
      for (const t of tiles) {
        const img = new globalThis.Image(); img.src = t.url;
        await img.decode();
        ctx.drawImage(img, t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0);
      }
      // Water mask: fill every water ring on a scratch canvas, erase with a soft edge.
      const mask = document.createElement('canvas'); mask.width = mask.height = px;
      const mctx = mask.getContext('2d');
      mctx.fillStyle = '#ffffff';
      for (const feat of water) {
        mctx.beginPath();
        for (const ring of feat) {
          mctx.moveTo(ring[0], ring[1]);
          for (let i = 2; i + 1 < ring.length; i += 2) mctx.lineTo(ring[i], ring[i + 1]);
          mctx.closePath();
        }
        mctx.fill('evenodd');   // land holes inside ocean polygons stay opaque
      }
      ctx.globalCompositeOperation = 'destination-out';
      ctx.filter = 'blur(2px)';
      ctx.drawImage(mask, 0, 0);
      ctx.filter = 'none';
      // Feathered outer border (400 m) so the plane edge dissolves into the ocean.
      const F = px * 400 / 8000;
      const edge = (x0, y0, x1, y1, rx, ry, rw, rh) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      };
      edge(0, 0, 0, F, 0, 0, px, F);
      edge(0, px, 0, px - F, 0, px - F, px, F);
      edge(0, 0, F, 0, 0, 0, F, px);
      edge(px, 0, px - F, 0, px - F, 0, F, px);
      ctx.globalCompositeOperation = 'source-over';
      let blob = await new Promise(r => cv.toBlob(r, 'image/webp', 0.82));
      let kind = 'webp';
      if (!blob) { blob = await new Promise(r => cv.toBlob(r, 'image/png')); kind = 'png'; }
      if (!blob) throw new Error('canvas encode failed');
      const dataUrl = await new Promise((res, rej) => {
        const fr = new globalThis.FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('FileReader failed'));
        fr.readAsDataURL(blob);
      });
      return { kind, dataUrl };
    }, { tiles, water, px: GROUND_PX });
  } finally {
    await browser.close().catch(() => {});
  }
  const bytes = Buffer.from(result.dataUrl.split(',')[1], 'base64');
  const outPath = result.kind === 'png' ? GROUND_PNG : GROUND_WEBP;
  const stalePath = result.kind === 'png' ? GROUND_WEBP : GROUND_PNG;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, bytes);
  fs.rmSync(stalePath, { force: true });
  console.log(`[BAKE] wrote ${outPath} — ${bytes.byteLength} bytes (${result.kind}, ${GROUND_PX}x${GROUND_PX})`);
  return { path: outPath, bytes: bytes.byteLength, kind: result.kind };
}

async function main() {
  const synthetic = process.argv.includes('--synthetic-fallback');
  let buildings;
  try {
    buildings = synthetic ? syntheticBuildings() : await fetchBuildings();
  } catch (e) {
    console.error('[BAKE] FAILED:', e && e.message || e);
    console.error('[BAKE] re-run with --synthetic-fallback for an offline procedural skyline.');
    process.exit(1);
  }
  if (!buildings.length) { console.error('[BAKE] no buildings extracted'); process.exit(1); }
  const bytes = bakeManhattan(buildings);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, bytes);
  let maxH = 0;
  for (const b of buildings) if (b.h > maxH) maxH = b.h;
  console.log(`[BAKE] wrote ${OUT} — ${bytes.byteLength} bytes, ${Math.min(buildings.length, MAX_TOWERS)} towers, max height ${Math.round(maxH)} m${synthetic ? ' (SYNTHETIC)' : ''}`);
  if (!synthetic) {
    const ground = await bakeGroundSatellite();
    console.log(`[BAKE] ground ${ground.kind} ${ground.bytes} bytes -> ${ground.path}`);
  }
}

main().catch(e => { console.error('[BAKE] FAILED:', e && e.message || e); process.exit(1); });
