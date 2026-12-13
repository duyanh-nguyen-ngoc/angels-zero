// @ts-check
// ANGELS ZERO — Harbor Bay landmarks (24x24 km Dynamic Metropolis):
// (1) bay causeways + river bridges + elevated coastal highway + harbor port
// gantry cranes/containers (1 merged infrastructure draw), (2) open-bowl
// waterfront stadium (1), (3) instanced multi-lobe tree canopies (1),
// (4) 36 km fog-blended mainland apron + horizon silhouette skirt (1),
// (5) battle-smoke columns with an exported texture handle so the renderer
// can scroll UVs for rising smoke (1). Five draws, deterministic disposal
// via the parent city group.

/**
 * @typedef {Object} LandmarksEnv
 * @property {(geometries: any[]) => any} mergeGeometries
 * @property {(size: number, draw: (ctx: any) => void) => any} makeCanvasTexture
 */

/**
 * @typedef {Object} CityLandmarks
 * @property {any} group
 * @property {number} drawCalls
 * @property {number} tris
 * @property {any} smokeTex
 */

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
 * @param {any} THREE
 * @param {any} pack HarborPack (bridges, highwayLoop, stadium, smokePlumes, treeClusters, portCranes)
 * @param {LandmarksEnv} env
 * @returns {CityLandmarks}
 */
export function createCityLandmarks(THREE, pack, env) {
  const group = new THREE.Group();
  group.name = 'harborLandmarks';
  let tris = 0;
  const tinted = (g, r, gg, b) => {
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) { arr[v * 3] = r; arr[v * 3 + 1] = gg; arr[v * 3 + 2] = b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g;
  };

  // --- (1) bridges + highway loop + port cranes/containers (1 merged draw) ---
  {
    const parts = [];
    const UP = new THREE.Vector3(0, 1, 0);
    const cable = (top, bot) => {
      const dir = bot.clone().sub(top), cl = dir.length();
      const cg = new THREE.CylinderGeometry(0.35, 0.35, cl, 5, 1);
      cg.translate(0, cl / 2, 0);
      cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
      cg.translate(top.x, top.y, top.z);
      parts.push(tinted(cg, 0.85, 0.88, 0.92));
    };
    for (const br of pack.bridges || []) {
      const dx = br.x1 - br.x0, dz = br.z1 - br.z0;
      const len = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
      const mx = (br.x0 + br.x1) / 2, mz = (br.z0 + br.z1) / 2, dy = br.deckY;
      const pylonH = dy > 70 ? 150 : 95;
      const local = (g) => { g.rotateY(yaw); g.translate(mx, dy, mz); parts.push(tinted(g, 1, 1, 1)); };
      local(new THREE.BoxGeometry(len + 60, 7, 34).translate(0, 4, 0));
      local(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, -16));
      local(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, 16));
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      const toWorld = (lx, ly, lz) => new THREE.Vector3(mx + lx * cosY + lz * sinY, dy + ly, mz - lx * sinY + lz * cosY);
      for (const t of [0.35, 0.65]) {
        const px = -len / 2 + len * t;
        for (const s of [-1, 1]) {
          const leg = new THREE.BoxGeometry(4, pylonH, 4);
          leg.translate(0, pylonH / 2, 0); leg.rotateZ(s * 0.16); leg.translate(px, 0, 0);
          local(leg);
        }
        local(new THREE.BoxGeometry(6, 5, 40).translate(px, pylonH - 2, 0));
        const spread = Math.min(220, len * 0.3);
        for (let off = -spread; off <= spread; off += 55) {
          if (Math.abs(off) < 20) continue;
          for (const s of [-1, 1]) cable(toWorld(px, pylonH - 4, s * 14), toWorld(px + off, 8, s * 17));
        }
      }
    }
    const hw = pack.highwayLoop;
    if (hw && hw.points) {
      const pts = hw.points, dy = hw.deckY;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
        const yaw = Math.atan2(-dz, dx);
        const deck = new THREE.BoxGeometry(len + 24, 6, 26);
        deck.rotateY(yaw); deck.translate((a.x + b.x) / 2, dy + 3, (a.z + b.z) / 2);
        parts.push(tinted(deck, 0.92, 0.94, 0.97));
        const nSup = Math.max(1, Math.floor(len / 130));
        for (let k = 1; k <= nSup; k++) {
          const t = k / (nSup + 1);
          const sup = new THREE.BoxGeometry(5, dy, 5);
          sup.translate(a.x + dx * t, dy / 2, a.z + dz * t);
          parts.push(tinted(sup, 0.8, 0.82, 0.85));
        }
      }
    }
    // Harbor port: gantry cranes + stacked containers on the south river quay.
    const rnd = mulberry32(4242);
    const contColors = [[0.62, 0.35, 0.28], [0.3, 0.42, 0.5], [0.55, 0.52, 0.4], [0.35, 0.48, 0.38]];
    for (const crane of pack.portCranes || []) {
      const { x, z } = crane;
      for (const [lx, lz] of [[-16, -9], [16, -9], [-16, 9], [16, 9]]) {
        const leg = new THREE.BoxGeometry(3, 54, 3);
        leg.translate(x + lx, 31, z + lz);
        parts.push(tinted(leg, 0.42, 0.46, 0.5));
      }
      const beam = new THREE.BoxGeometry(38, 4, 24);
      beam.translate(x, 60, z);
      parts.push(tinted(beam, 0.5, 0.54, 0.58));
      const boom = new THREE.BoxGeometry(64, 3, 4);
      boom.rotateZ(-0.32); boom.translate(x + 26, 56, z);
      parts.push(tinted(boom, 0.5, 0.54, 0.58));
    }
    for (let i = 0; i < 42; i++) {
      const yMin = 4, hh = 9, stack = 1 + Math.floor(rnd() * 3);
      for (let sIdx = 0; sIdx < stack; sIdx++) {
        const bx = 820 + rnd() * 1150, bz = 250 + rnd() * 130;
        const g = new THREE.BoxGeometry(26, hh, 11);
        g.rotateY((rnd() - 0.5) * 0.1);
        g.translate(bx, yMin + hh / 2 + sIdx * (hh + 0.5), bz);
        const c = contColors[Math.floor(rnd() * 4)];
        parts.push(tinted(g, c[0], c[1], c[2]));
      }
    }
    if (parts.length) {
      const merged = env.mergeGeometries(parts);
      for (const g of parts) g.dispose();
      if (merged) {
        tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
        const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.45 }));
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
      }
    }
  }

  // --- (2) open-bowl stadium (1 merged draw, vertex colors) ---
  if (pack.stadium) {
    const { x, z, r } = pack.stadium;
    const parts = [];
    const wall = new THREE.CylinderGeometry(r, r * 1.05, 34, 28, 1, true);
    wall.translate(x, 21, z);
    parts.push(tinted(wall, 0.74, 0.76, 0.77));
    const seating = new THREE.CylinderGeometry(r * 0.72, r * 0.97, 20, 28, 1, true);
    seating.translate(x, 46, z);
    parts.push(tinted(seating, 0.24, 0.27, 0.31));
    const turf = new THREE.CylinderGeometry(r * 0.72, r * 0.72, 3, 28, 1);
    turf.translate(x, 37, z);
    parts.push(tinted(turf, 0.22, 0.44, 0.19));
    const rim = new THREE.TorusGeometry(r * 0.86, 9, 8, 28);
    rim.rotateX(Math.PI / 2);
    rim.translate(x, 57, z);
    parts.push(tinted(rim, 0.82, 0.84, 0.85));
    const merged = env.mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide }));
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }

  // --- (3) instanced multi-lobe tree canopies (1 draw) ---
  if (pack.treeClusters && pack.treeClusters.length >= 3) {
    const cone = (r, h, y, ox, oz) => { const g = new THREE.ConeGeometry(r, h, 5, 1, true); g.translate(ox, y, oz); return g; };
    const trunk = new THREE.CylinderGeometry(1.2, 1.6, 7, 5, 1, true);
    trunk.translate(0, 3.5, 0);
    // 2-part trees: brown trunk + multi-lobe lush green crown (vertex colors).
    const treeParts = [
      tinted(cone(7.5, 19, 13, 0, 0), 0.16, 0.28, 0.15),
      tinted(cone(5, 13, 10, 4.5, 2), 0.19, 0.33, 0.18),
      tinted(cone(4.5, 11, 9, -4, -2), 0.13, 0.23, 0.12),
      tinted(trunk, 0.42, 0.3, 0.2)
    ];
    const treeGeo = env.mergeGeometries(treeParts);
    for (const g of treeParts) g.dispose();
    if (treeGeo) {
      const n = Math.floor(pack.treeClusters.length / 3);
      const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler();
      const pv = new THREE.Vector3(), sv = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const x = pack.treeClusters[i * 3], z = pack.treeClusters[i * 3 + 1], s = pack.treeClusters[i * 3 + 2];
        eul.set(0, (i * 37 % 360) * Math.PI / 180, 0);
        q.setFromEuler(eul);
        pv.set(x, 2, z);
        sv.set(s, s * (0.85 + (i % 5) * 0.08), s);
        m4.compose(pv, q, sv);
        trees.setMatrixAt(i, m4);
      }
      trees.instanceMatrix.needsUpdate = true;
      tris += n * (treeGeo.index ? treeGeo.index.count : treeGeo.attributes.position.count) / 3;
      trees.matrixAutoUpdate = false;
      trees.frustumCulled = false;
      group.add(trees);
    }
  }

  // --- (4) 36 km horizon: mainland ground apron + silhouette blocks (1 draw) ---
  {
    const rnd = mulberry32(777);
    const coast = z => 2000 + 420 * Math.sin(z * 0.00042) + 260 * Math.sin(z * 0.0013 + 1.7);
    const parts = [];
    // Ground apron strip west of the shoreline (under the playable slab).
    const stations = [];
    for (let z = -18000; z <= 18000; z += 750) stations.push(z);
    const pos = [], nor = [], uvA = [], colA = [], idxA = [];
    stations.forEach((z, i) => {
      const ex = coast(z) - 80;
      pos.push(ex, -1.5, z, -34000, -1.5, z);
      nor.push(0, 1, 0, 0, 1, 0);
      uvA.push(1, 0, 0, 0);
      colA.push(0.42, 0.44, 0.45, 0.42, 0.44, 0.45);
      if (i > 0) {
        const a = (i - 1) * 2;
        idxA.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    });
    const apron = new THREE.BufferGeometry();
    apron.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    apron.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    apron.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvA), 2));
    apron.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colA), 3));
    apron.setIndex(idxA);
    parts.push(apron);
    for (let k = 0; k < 900; k++) {
      let x, z;
      if (rnd() < 0.45) {   // north/south edge extensions along the coast
        z = (12100 + rnd() * 5400) * (rnd() < 0.5 ? -1 : 1);
        x = coast(z) - 200 - rnd() * 6000;
      } else {              // deep inland sprawl west of the shoreline
        z = -17500 + rnd() * 35000;
        x = coast(z) - 250 - rnd() * 15000;
      }
      const wdt = 70 + rnd() * 130, hgt = 22 + rnd() * rnd() * 170;
      const g = new THREE.BoxGeometry(wdt, hgt, wdt * (0.6 + rnd() * 0.7));
      const shade = 0.55 + rnd() * 0.3;
      const posA = g.attributes.position;
      const colArr = new Float32Array(posA.count * 3);
      for (let v = 0; v < posA.count; v++) {
        const topK = posA.getY(v) > 0 ? 1 : 0.55;
        colArr[v * 3] = shade * topK; colArr[v * 3 + 1] = shade * topK * 1.03; colArr[v * 3 + 2] = shade * topK * 1.1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
      g.rotateY(rnd() * Math.PI);
      g.translate(x, hgt / 2 - 4, z);
      parts.push(g);
    }
    const merged = env.mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
      const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }

  // --- (5) rising battle-smoke columns (1 merged draw, exported texture) ---
  let smokeTex = null;
  if (pack.smokePlumes && pack.smokePlumes.length) {
    smokeTex = env.makeCanvasTexture(128, (ctx) => {
      ctx.clearRect(0, 0, 128, 128);
      const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      grad.addColorStop(0, 'rgba(52,50,48,0.85)');
      grad.addColorStop(0.55, 'rgba(70,68,66,0.45)');
      grad.addColorStop(1, 'rgba(80,78,76,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = 'rgba(40,38,36,0.35)';
      ctx.fillRect(20, 0, 26, 128);
      ctx.fillRect(82, 0, 18, 128);
    });
    smokeTex.wrapS = smokeTex.wrapT = THREE.RepeatWrapping;
    const parts = [];
    for (const p of pack.smokePlumes) {
      const g = new THREE.CylinderGeometry(30, 11, p.h, 10, 3, true);
      g.translate(p.x, p.h / 2 + 20, p.z);
      parts.push(g);
    }
    const merged = env.mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
      const mesh = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({
        map: smokeTex, transparent: true, depthWrite: false, fog: true, opacity: 0.6, side: THREE.DoubleSide
      }));
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      group.add(mesh);
    }
  }

  return { group, drawCalls: group.children.length, tris: Math.round(tris), smokeTex };
}
