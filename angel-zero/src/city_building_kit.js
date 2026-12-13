// @ts-check
// ANGELS ZERO — FREE_FLIGHT-style extruded building kit (Harbor Bay overhaul).
// Clean low-triangle footprint massing (rect / L / T / U-notch / 2-tier
// setback / twin hero shaft) inside each building's (hx, hz) collider box,
// painted from a muted 6-column coastal facade atlas (albedo + roughness +
// night emissive). Per-building deterministic hash drives footprint cuts,
// facade column, architectural tint jitter, vertical AO and UV phase offsets.

/**
 * @typedef {Object} BuildingSpec
 * @property {number} cx
 * @property {number} cz
 * @property {number} hx
 * @property {number} hz
 * @property {number} h
 * @property {number} yaw
 * @property {number} style
 * @property {number} idx
 */

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const fract = v => v - Math.floor(v);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {number} cx
 * @param {number} cz
 * @param {number} idx
 * @returns {number} deterministic per-building seed
 */
function buildingSeed(cx, cz, idx) {
  let s = (Math.round(cx) * 73856093) ^ (Math.round(cz) * 19349663) ^ (idx * 83492791);
  s = Math.imul(s ^ (s >>> 13), 1274126177);
  return (s ^ (s >>> 16)) >>> 0;
}

// 6 muted coastal facade columns (cool concrete, pale glass, smoked glass,
// limestone, terracotta, travertine). Mode 0 albedo / 1 roughness / 2 emissive.
const FACADE = [
  { spand: '#9aa0a3', panes: ['#7d8894', '#a7b2ba', '#66727e', '#93a5b1'], roughPane: '#8c8c8c', roughSpand: '#e6e6e6' },
  { spand: '#7e97a1', panes: ['#b9d6de', '#5f7f8f', '#d3e7ee', '#86a8b5'], roughPane: '#383838', roughSpand: '#d9d9d9' },
  { spand: '#454e58', panes: ['#66727f', '#39424c', '#79858f', '#4d5963'], roughPane: '#2e2e2e', roughSpand: '#cccccc' },
  { spand: '#d3bd9c', panes: ['#93a2ab', '#77848e', '#aebac2', '#66727e'], roughPane: '#c8c8c8', roughSpand: '#ededed' },
  { spand: '#a9785c', panes: ['#7d8b94', '#5d6a72', '#93a2ab', '#47525a'], roughPane: '#b4b4b4', roughSpand: '#e0e0e0' },
  { spand: '#ddcba9', panes: ['#9db0ba', '#7d8b96', '#bac6ce', '#66727e'], roughPane: '#bcbcbc', roughSpand: '#e6e6e6' }
];
const EMISSIVE_LIT = ['#ffb45c', '#000000', '#000000', '#cfe6ff', '#000000', '#ffd9a0', '#000000'];

/**
 * @param {any} ctx 2d context
 * @param {number} mode 0 albedo, 1 roughness, 2 night emissive
 * @param {number} [atlasSize]
 */
export function paintFacadeAtlas(ctx, mode, atlasSize = 1024) {
  const A = atlasSize, colW = A / 6, roofH = A * 0.05, sideY = A * 0.0625, bandH = A * (1 - sideY / A) / 8;
  for (let c = 0; c < 6; c++) {
    const x0 = c * colW, pal = FACADE[c];
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughSpand : pal.spand;
    ctx.fillRect(x0, 0, colW, A);
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#e0e0e0' : '#2b2f34';
    ctx.fillRect(x0, 0, colW, roofH);
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#b4b4b4' : '#aeb4ba';   // crisp parapet edge trim
    ctx.fillRect(x0, roofH - 4, colW, 4);
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#c8c8c8' : '#222527';
    ctx.fillRect(x0 + colW * 0.12, roofH * 0.2, colW * 0.27, roofH * 0.55);
    ctx.fillRect(x0 + colW * 0.55, roofH * 0.3, colW * 0.2, roofH * 0.45);
    ctx.fillRect(x0 + colW * 0.82, roofH * 0.15, colW * 0.13, roofH * 0.6);
    for (let y = sideY; y < A; y += bandH) {
      ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughSpand : pal.spand;
      ctx.fillRect(x0, y, colW, bandH);
      const bays = 8, bayW = colW / bays;
      for (let b = 0; b < bays; b++) {
        const x = x0 + b * bayW;
        const pick = ((b * 31 + Math.round(y) * 17 + c * 13) % 7 + 7) % 7;
        ctx.fillStyle = mode === 2 ? EMISSIVE_LIT[pick] : mode === 1 ? pal.roughPane : pal.panes[pick % pal.panes.length];
        const inset = c >= 3 ? bayW * 0.22 : bayW * 0.12;
        ctx.fillRect(x + inset, y + bandH * 0.28, bayW - inset * 2, bandH * 0.52);
        if (mode === 0) {
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(x + inset, y + bandH * 0.28, bayW - inset * 2, bandH * 0.07);
        }
        ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? pal.roughPane : '#1d2126';
        ctx.fillRect(x, y + bandH * 0.24, 2, bandH * 0.76);
      }
      if (mode !== 2) {
        ctx.fillStyle = mode === 1 ? pal.roughSpand : 'rgba(0,0,0,0.25)';
        ctx.fillRect(x0, y + bandH - 4, colW, 4);
      }
    }
    ctx.fillStyle = mode === 2 ? '#000000' : mode === 1 ? '#383838' : '#14161a';
    ctx.fillRect(x0, 0, 2, A);
  }
}

// Muted architectural tints per facade column (vertex-color multipliers).
const COL_TINTS = [
  [0.95, 0.97, 1.0], [0.92, 1.0, 1.04], [0.9, 0.95, 1.02],
  [1.03, 0.98, 0.88], [1.02, 0.92, 0.82], [1.04, 1.0, 0.92]
];

/**
 * @param {any} THREE
 * @param {BuildingSpec} spec
 * @param {any[]} list merged-chunk geometry list to push parts into
 * @param {number[]} beaconPos shared beacon position sink
 * @returns {number} top Y of the building (for beacon placement)
 */
export function emitBuildingGeometry(THREE, spec, list, beaconPos) {
  const { cx, cz, hx, hz, h, yaw, style } = spec;
  const rnd = mulberry32(buildingSeed(cx, cz, spec.idx));
  const col = Math.min(5, Math.floor(rnd() * 6));
  const tintBase = COL_TINTS[col];
  const tj = 0.88 + rnd() * 0.2;
  const tint = [tintBase[0] * tj, tintBase[1] * (0.9 + rnd() * 0.16), tintBase[2] * tj];
  const uOff = rnd(), vOff = rnd();
  const u0 = col / 6, colW = 1 / 6;
  const w = hx * 2, d = hz * 2;

  function paintBox(geo, bw, bd, hh, yBase, mode) {
    const uv = geo.attributes.uv, posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    for (let v = 0; v < posA.count; v++) {
      const face = Math.floor(v / 4);
      const worldY = yBase + posA.getY(v) + hh / 2;
      let ao;
      if (mode === 'dark') {
        uv.setXY(v, u0 + 0.02 + fract(uv.getX(v) * (bw / 6) + uOff) * colW * 0.9, 0.975);
        ao = 0.5;
      } else if (face === 2) {   // flat roof: darkened 0.84-0.90
        uv.setXY(v, u0 + fract(uv.getX(v) * (bw / 6) + uOff) * colW, 0.975);
        ao = 0.84 + rnd() * 0.0 + 0.03 * fract(spec.idx * 0.37);
      } else if (face === 3) {
        uv.setXY(v, u0 + 0.01, 0.02);
        ao = 0.66;
      } else {
        const along = (face === 0 || face === 1) ? bd : bw;
        uv.setXY(v, u0 + fract(uv.getX(v) * (along / 6) + uOff) * colW, fract(uv.getY(v) * (hh / 3.4) + vOff) * 0.94);
        ao = 0.52 + 0.52 * clamp01(worldY / Math.max(h, 1));
      }
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return geo;
  }
  function paintCyl(geo, r, hh, yBase, darkK) {
    const uv = geo.attributes.uv, posA = geo.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    const circ = 2 * Math.PI * Math.max(r, 1);
    for (let v = 0; v < posA.count; v++) {
      const worldY = yBase + posA.getY(v) + hh / 2;
      uv.setXY(v, u0 + fract(uv.getX(v) * (circ / 6) + uOff) * colW, fract(uv.getY(v) * (hh / 3.4) + vOff) * 0.94);
      const ao = (0.52 + 0.52 * clamp01(worldY / Math.max(h, 1))) * (darkK === undefined ? 1 : darkK);
      colArr[v * 3] = tint[0] * ao;
      colArr[v * 3 + 1] = tint[1] * ao;
      colArr[v * 3 + 2] = tint[2] * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    return geo;
  }
  const addBox = (bw, hh, bd, lx, yBase, lz, mode) => {
    const g = paintBox(new THREE.BoxGeometry(bw, hh, bd), bw, bd, hh, yBase, mode);
    g.translate(lx, yBase + hh / 2, lz); g.rotateY(yaw); g.translate(cx, 0, cz);
    list.push(g);
  };
  const addCyl = (rt, rb, hh, seg, lx, yBase, lz, darkK) => {
    const g = paintCyl(new THREE.CylinderGeometry(rt, rb, hh, seg, 1), rb, hh, yBase, darkK);
    g.translate(lx, yBase + hh / 2, lz); g.rotateY(yaw); g.translate(cx, 0, cz);
    list.push(g);
  };

  let topY = h;
  if (style === 1) {   // L-shape: back bar + seeded side leg
    const tw = 0.38 + rnd() * 0.2, sx = rnd() < 0.5 ? -1 : 1, sz = rnd() < 0.5 ? -1 : 1;
    addBox(w, h, d * tw, 0, 0, sz * (hz - d * tw / 2), 'side');
    addBox(w * tw, h, d, sx * (hx - w * tw / 2), 0, 0, 'side');
  } else if (style === 2) {   // T-shape: seeded bar edge + offset stem
    const sz = rnd() < 0.5 ? -1 : 1, stemOff = (rnd() - 0.5) * hx * 0.9;
    addBox(w, h, d * 0.42, 0, 0, sz * (hz - d * 0.21), 'side');
    addBox(w * 0.42, h, d * 0.62, stemOff, 0, -sz * hz * 0.31, 'side');
  } else if (style === 3) {   // U-courtyard: back bar + two legs, seeded open side
    const sz = rnd() < 0.5 ? -1 : 1;
    addBox(w, h, d * 0.34, 0, 0, sz * (hz - d * 0.17), 'side');
    for (const s of [-1, 1]) addBox(w * 0.3, h, d * 0.68, s * (hx - w * 0.15), 0, -sz * hz * 0.34, 'side');
  } else if (style === 4) {   // clean 2-tier setback (seeded split + top scale)
    const split = 0.45 + rnd() * 0.25, topSc = 0.55 + rnd() * 0.23;
    addBox(w, h * split, d, 0, 0, 0, 'side');
    addBox(w * topSc, h * (1 - split), d * topSc, (rnd() - 0.5) * hx * 0.3, h * split, (rnd() - 0.5) * hz * 0.3, 'side');
  } else if (style === 5) {   // twin hero shaft: slab + crown
    addBox(w, h * 0.88, d, 0, 0, 0, 'side');
    addBox(w * 0.86, h * 0.12, d * 0.86, 0, h * 0.88, 0, 'side');
  } else {   // 0 rectangular slab + subtle roof cap on tall blocks
    addBox(w, h, d, 0, 0, 0, 'side');
    if (h >= 180) {
      const capH = Math.max(3, h * 0.04);
      addBox(w * 0.88, capH, d * 0.88, 0, h, 0, 'side');
      topY = h + capH;
    }
  }
  // Minimal rooftop plant on tall towers only + slender spire on some supertalls.
  if (h >= 240 && style !== 5) {
    const pentH = Math.max(4, h * 0.045);
    addBox(w * 0.34, pentH, d * 0.34, (rnd() - 0.5) * hx * 0.5, topY, (rnd() - 0.5) * hz * 0.5, 'dark');
    topY += pentH;
  }
  if (h >= 280 && rnd() < 0.2) {
    const spH = Math.max(14, Math.min(36, h * 0.1));
    addCyl(0.6, Math.max(2, hx * 0.12), spH, 6, 0, topY, 0, 0.6);
    topY += spH;
  }
  if (h >= 150) beaconPos.push(cx, topY + 2, cz);
  return topY;
}

/**
 * Twin Skybridge truss span between the hero shafts (glass core + chords +
 * posts), emitted into a chunk list in world space (no yaw).
 * @param {any} THREE
 * @param {{ cx: number, cz: number, hx: number, hz: number, y0: number, y1: number }} span
 * @param {any[]} list
 */
export function emitSkybridge(THREE, span, list) {
  const { cx, cz, hx, hz, y0, y1 } = span;
  const spanX = hx * 2, glassH = (y1 - y0) * 0.55, glassY = y0 + (y1 - y0) * 0.22;
  const mk = (bw, bh, bd, lx, ly, lz) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    const uv = g.attributes.uv, posA = g.attributes.position;
    const colArr = new Float32Array(posA.count * 3);
    for (let v = 0; v < posA.count; v++) {
      uv.setXY(v, uv.getX(v) * 0.16, uv.getY(v) * 0.5);
      colArr[v * 3] = 0.55; colArr[v * 3 + 1] = 0.58; colArr[v * 3 + 2] = 0.62;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    g.translate(lx, ly, lz);
    list.push(g);
  };
  mk(spanX, glassH, hz * 2 * 0.7, cx, glassY + glassH / 2, cz);
  mk(spanX, 4, hz * 2, cx, y0 + 2, cz);
  mk(spanX, 4, hz * 2, cx, y1 - 2, cz);
  for (let bx = -hx + 8; bx <= hx - 8; bx += 24) {
    for (const s of [-1, 1]) mk(3, y1 - y0, 3, cx + bx, y0 + (y1 - y0) / 2, cz + s * (hz - 2));
  }
}
