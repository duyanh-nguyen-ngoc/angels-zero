// @ts-check
// ANGELS ZERO — Harbor Bay landmarks: bay causeway bridges + elevated coastal
// highway (1 merged draw), waterfront stadium (1), instanced tree clusters
// (1), distant horizon city skirt fading into fog (1), and rising battle-
// smoke columns (1). Five lightweight layers over the animated ocean.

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
 * @param {any} pack HarborPack (bridges, highwayLoop, stadium, smokePlumes, treeClusters)
 * @param {LandmarksEnv} env
 * @returns {CityLandmarks}
 */
export function createCityLandmarks(THREE, pack, env) {
  const group = new THREE.Group();
  group.name = 'harborLandmarks';
  let tris = 0;

  // --- (1) bay causeway bridges + elevated coastal highway (1 merged draw) ---
  {
    const parts = [];
    const UP = new THREE.Vector3(0, 1, 0);
    const local = (g, mx, mz, dy, yaw) => { g.rotateY(yaw); g.translate(mx, dy, mz); parts.push(g); };
    const cable = (top, bot) => {
      const dir = bot.clone().sub(top), cl = dir.length();
      const cg = new THREE.CylinderGeometry(0.35, 0.35, cl, 5, 1);
      cg.translate(0, cl / 2, 0);
      cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
      cg.translate(top.x, top.y, top.z);
      parts.push(cg);
    };
    for (const br of pack.bridges || []) {
      const dx = br.x1 - br.x0, dz = br.z1 - br.z0;
      const len = Math.hypot(dx, dz), yaw = Math.atan2(-dz, dx);
      const mx = (br.x0 + br.x1) / 2, mz = (br.z0 + br.z1) / 2, dy = br.deckY;
      const at = (g) => local(g, mx, mz, dy, yaw);
      at(new THREE.BoxGeometry(len + 60, 7, 34).translate(0, 4, 0));
      at(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, -16));
      at(new THREE.BoxGeometry(len + 60, 2.5, 2).translate(0, 9, 16));
      for (const t of [0.35, 0.65]) {
        const px = -len / 2 + len * t;
        for (const s of [-1, 1]) {
          const leg = new THREE.BoxGeometry(4, 150, 4);
          leg.translate(0, 75, 0); leg.rotateZ(s * 0.16); leg.translate(px, 0, 0);
          at(leg);
        }
        at(new THREE.BoxGeometry(6, 5, 40).translate(px, 148, 0));
        // stay cables in world space (bridge-local -> world via yaw rotation)
        const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
        const toWorld = (lx, ly, lz) => new THREE.Vector3(
          mx + lx * cosY + lz * sinY, dy + ly, mz - lx * sinY + lz * cosY);
        for (let off = -220; off <= 220; off += 55) {
          if (Math.abs(off) < 20) continue;
          for (const s of [-1, 1]) cable(toWorld(px, 146, s * 14), toWorld(px + off, 8, s * 17));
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
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        const deck = new THREE.BoxGeometry(len + 24, 6, 26);
        local(deck, mx, mz, dy, yaw);
        const nSup = Math.max(1, Math.floor(len / 130));
        for (let k = 1; k <= nSup; k++) {
          const t = k / (nSup + 1);
          const sup = new THREE.BoxGeometry(5, dy, 5);
          sup.translate(a.x + dx * t, dy / 2, a.z + dz * t);
          parts.push(sup);
        }
      }
    }
    if (parts.length) {
      const merged = env.mergeGeometries(parts);
      for (const g of parts) g.dispose();
      if (merged) {
        tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
        const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: 0.55, roughness: 0.45 }));
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
      }
    }
  }

  // --- (2) waterfront stadium bowl (1 merged draw) ---
  if (pack.stadium) {
    const { x, z, r } = pack.stadium;
    const parts = [];
    const base = new THREE.CylinderGeometry(r, r * 1.04, 30, 28, 1);
    base.translate(x, 19, z);
    parts.push(base);
    const bowl = new THREE.CylinderGeometry(r * 0.94, r * 0.98, 26, 28, 1, true);
    bowl.translate(x, 43, z);
    parts.push(bowl);
    const rim = new THREE.TorusGeometry(r * 0.94, 10, 8, 28);
    rim.rotateX(Math.PI / 2);
    rim.translate(x, 56, z);
    parts.push(rim);
    const merged = env.mergeGeometries(parts);
    for (const g of parts) g.dispose();
    if (merged) {
      tris += (merged.index ? merged.index.count : merged.attributes.position.count) / 3;
      const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.85, metalness: 0.05 }));
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }

  // --- (3) instanced tree clusters (1 draw) ---
  if (pack.treeClusters && pack.treeClusters.length >= 3) {
    const cone = new THREE.ConeGeometry(7, 18, 6);
    cone.translate(0, 13, 0);
    const trunk = new THREE.CylinderGeometry(1.2, 1.6, 7, 5, 1);
    trunk.translate(0, 3.5, 0);
    const treeGeo = env.mergeGeometries([cone, trunk]);
    cone.dispose(); trunk.dispose();
    if (treeGeo) {
      const n = Math.floor(pack.treeClusters.length / 3);
      const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ color: 0x2e4a2c, roughness: 1, metalness: 0 }), n);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const eul = new THREE.Euler();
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

  // --- (4) distant horizon city skirt (1 merged draw, fog-faded) ---
  {
    const rnd = mulberry32(777);
    const parts = [];
    for (let k = 0; k < 720; k++) {
      const th = k / 720 * Math.PI * 2 + (rnd() - 0.5) * 0.01;
      const rad = 10200 + rnd() * 8500;
      const x = Math.cos(th) * rad, z = Math.sin(th) * rad;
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
      g.translate(x, hgt / 2 - 6, z);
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

  // --- (5) rising battle-smoke columns (1 merged draw) ---
  if (pack.smokePlumes && pack.smokePlumes.length) {
    const smokeTex = env.makeCanvasTexture(128, (ctx) => {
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

  return { group, drawCalls: group.children.length, tris: Math.round(tris) };
}
