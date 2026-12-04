// ANGELS ZERO — Paused Three.js Director Scene (Orthographic Top-Down).
// No combat, no simulation, no physics, no save mutations.

import { CORE } from '../src/geography.js';
import { sampleTheatreHeight } from './adapter.js';
import { ENEMY_KINDS } from './document.js';

export const MIN_ZOOM = 0.02;   // zoomed out (~50 m/px on 1000 px viewport)
export const MAX_ZOOM = 1.4;    // zoomed in (~0.7 m/px)
export const DEFAULT_FOCUS_ZOOM = 0.22;

const KIND_STYLE = {
  player_spawn: { color: 0x38bdf8, shape: 'chevron', size: 220 },
  carrier:      { color: 0x22d3ee, shape: 'carrier', size: 320 },
  enemy_ship:   { color: 0xef4444, shape: 'diamond', size: 230 },
  enemy_wave:   { color: 0xf97316, shape: 'chevron', size: 250 },
  fortress:     { color: 0xf43f5e, shape: 'octagon', size: 290 },
  gate:         { color: 0xa855f7, shape: 'gate',    size: 200 },
  runway:       { color: 0x94a3b8, shape: 'runway',  size: 240 },
  gorge_prop:   { color: 0xfacc15, shape: 'square',  size: 160 },
};

export const OVERLAY_COLORS = {
  facing: 0x38bdf8,
  aggro:  0xf59e0b,
  leash:  0xef4444,
  patrol: 0x22c55e,
  path:   0xa855f7,
};

function makeRingGeometry(THREE, radius = 1, segments = 64) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

function makeMarkerGeometry(THREE, shape) {
  const g = new THREE.BufferGeometry();
  let verts;
  if (shape === 'chevron') {
    verts = new Float32Array([0, 0, -1, 0.78, 0, 0.85, 0, 0, 0.35, 0, 0, -1, 0, 0, 0.35, -0.78, 0, 0.85]);
  } else if (shape === 'diamond') {
    verts = new Float32Array([0, 0, -1, 0.75, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 1, -0.75, 0, 0]);
  } else if (shape === 'carrier') {
    verts = new Float32Array([-0.38, 0, -1.2, 0.38, 0, -1.2, 0.45, 0, 1.2, -0.38, 0, -1.2, 0.45, 0, 1.2, -0.45, 0, 1.2]);
  } else if (shape === 'runway') {
    verts = new Float32Array([-0.25, 0, -3.5, 0.25, 0, -3.5, 0.25, 0, 3.5, -0.25, 0, -3.5, 0.25, 0, 3.5, -0.25, 0, 3.5]);
  } else if (shape === 'gate') {
    verts = new Float32Array([-0.9, 0, -0.3, 0.9, 0, -0.3, 0.9, 0, 0.3, -0.9, 0, -0.3, 0.9, 0, 0.3, -0.9, 0, 0.3]);
  } else if (shape === 'octagon') {
    const arr = [];
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      arr.push(0, 0, 0, Math.cos(a0), 0, Math.sin(a0), Math.cos(a1), 0, Math.sin(a1));
    }
    verts = new Float32Array(arr);
  } else {
    verts = new Float32Array([-0.7, 0, -0.7, 0.7, 0, -0.7, 0.7, 0, 0.7, -0.7, 0, -0.7, 0.7, 0, 0.7, -0.7, 0, 0.7]);
  }
  g.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  return g;
}

function buildTerrainTexture(THREE, theatre) {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = N;
  cv.height = N;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(N, N);
  const data = img.data;
  const half = CORE.SIZE / 2;

  for (let py = 0; py < N; py++) {
    const z = CORE.CZ - half + (py / (N - 1)) * CORE.SIZE;
    for (let px = 0; px < N; px++) {
      const x = CORE.CX - half + (px / (N - 1)) * CORE.SIZE;
      const h = sampleTheatreHeight(theatre, x, z);
      let r, g, b;
      if (h <= 0) {
        const d = Math.min(1, Math.abs(h) / 140);
        r = Math.round(14 - d * 6);
        g = Math.round(36 - d * 16);
        b = Math.round(62 - d * 20);
      } else {
        const k = Math.min(1, h / 1400);
        const contour = (Math.floor(h / 100) !== Math.floor((h + 18) / 100)) ? 14 : 0;
        r = Math.min(255, Math.round(28 + k * 92 + contour));
        g = Math.min(255, Math.round(52 + k * 76 + contour));
        b = Math.min(255, Math.round(38 + k * 70 + contour));
      }
      const idx = (py * N + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createEditorScene(THREE, container, callbacks = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x07101b, 1);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  camera.position.set(0, 1000, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);

  // Terrain backdrop
  const terrainGeo = new THREE.PlaneGeometry(CORE.SIZE, CORE.SIZE);
  terrainGeo.rotateX(-Math.PI / 2);
  const terrainMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.position.set(CORE.CX, -2, CORE.CZ);
  scene.add(terrainMesh);

  // Tactical grid
  const grid = new THREE.GridHelper(CORE.SIZE, 40, 0x264463, 0x13263a);
  grid.position.set(CORE.CX, -1, CORE.CZ);
  scene.add(grid);

  // Shared geometries & materials
  const unitRingGeo = makeRingGeometry(THREE, 1, 64);
  const proxyGeo = new THREE.CircleGeometry(1, 16);
  proxyGeo.rotateX(-Math.PI / 2);
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const selectRingGeo = makeRingGeometry(THREE, 1.35, 32);
  const selectRingMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  const facingGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0.2, 0),
    new THREE.Vector3(0, 0.2, -1.8),
    new THREE.Vector3(-0.32, 0.2, -1.25),
    new THREE.Vector3(0, 0.2, -1.8),
    new THREE.Vector3(0.32, 0.2, -1.25),
  ]);
  const facingMat = new THREE.LineBasicMaterial({ color: OVERLAY_COLORS.facing });
  const aggroMat = new THREE.LineBasicMaterial({ color: OVERLAY_COLORS.aggro });
  const leashMat = new THREE.LineBasicMaterial({ color: OVERLAY_COLORS.leash });
  const patrolMat = new THREE.LineBasicMaterial({ color: OVERLAY_COLORS.patrol });
  const gatePathMat = new THREE.LineBasicMaterial({ color: OVERLAY_COLORS.path });

  const markerGeos = new Map();
  const markerMats = new Map();
  for (const [k, st] of Object.entries(KIND_STYLE)) {
    markerGeos.set(k, makeMarkerGeometry(THREE, st.shape));
    markerMats.set(k, new THREE.MeshBasicMaterial({ color: st.color, side: THREE.DoubleSide }));
  }

  const entitiesRoot = new THREE.Group();
  scene.add(entitiesRoot);
  const gatePathGroup = new THREE.Group();
  scene.add(gatePathGroup);

  const entityNodes = new Map(); // id -> { root, marker, proxy, selRing, facingLine, aggroRing, leashRing, patrolRing, pathLine, entity }
  const proxies = [];
  const layerVis = new Map();
  const overlayVis = { facing: true, aggro: true, leash: true, patrol: true, path: true };
  let selectedId = null;
  let currentTerrainTex = null;
  let currentTheatre = null;

  // Camera view state (center X, center Z, zoom)
  const view = { x: 0, z: 0, zoom: 0.045 };
  let anim = null;
  let width = 800;
  let height = 600;

  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function applyCamera() {
    const hw = width / (2 * view.zoom);
    const hh = height / (2 * view.zoom);
    camera.left = -hw;
    camera.right = hw;
    camera.top = hh;
    camera.bottom = -hh;
    camera.position.set(view.x, 1000, view.z);
    camera.lookAt(view.x, 0, view.z);
    camera.updateProjectionMatrix();

    // Scale selection proxies & markers smoothly so picking stays reliable at all zooms
    const markerScale = Math.max(0.45, Math.min(2.6, 0.14 / view.zoom));
    for (const [, node] of entityNodes) {
      const base = (KIND_STYLE[node.entity.kind] || { size: 200 }).size;
      node.marker.scale.setScalar(base * markerScale);
      node.selRing.scale.setScalar(base * markerScale);
      node.facingLine.scale.setScalar(base * markerScale);
      node.proxy.scale.setScalar(Math.max(base * markerScale * 1.45, 22 / view.zoom));
    }
  }

  function cancelAnim() {
    anim = null;
  }

  function focusPoint(x, z, opts = {}) {
    // Never zoom out when focusing an entity the user is already viewing closely.
    const minTargetZoom = opts.minZoom ?? DEFAULT_FOCUS_ZOOM;
    const targetZoom = Math.min(MAX_ZOOM, Math.max(view.zoom, minTargetZoom));
    if (reducedMotion() || opts.immediate) {
      cancelAnim();
      view.x = x;
      view.z = z;
      view.zoom = targetZoom;
      applyCamera();
      return;
    }
    anim = {
      x0: view.x, z0: view.z, zoom0: view.zoom,
      x1: x, z1: z, zoom1: targetZoom,
      t: 0, dur: 0.24,
    };
  }

  function fitBounds(bounds, immediate = false) {
    if (!bounds) return;
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cz = (bounds.minZ + bounds.maxZ) / 2;
    const bw = Math.max(1000, bounds.maxX - bounds.minX);
    const bh = Math.max(1000, bounds.maxZ - bounds.minZ);
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, 0.86 * Math.min(width / bw, height / bh)));
    if (reducedMotion() || immediate) {
      cancelAnim();
      view.x = cx;
      view.z = cz;
      view.zoom = z;
      applyCamera();
      return;
    }
    anim = { x0: view.x, z0: view.z, zoom0: view.zoom, x1: cx, z1: cz, zoom1: z, t: 0, dur: 0.24 };
  }

  function setTheatre(theatre) {
    if (currentTheatre === theatre) return;
    currentTheatre = theatre;
    if (currentTerrainTex) currentTerrainTex.dispose();
    currentTerrainTex = buildTerrainTexture(THREE, theatre);
    terrainMat.map = currentTerrainTex;
    terrainMat.needsUpdate = true;
  }

  function clearEntities() {
    for (const [, node] of entityNodes) {
      if (node.pathLine) node.pathLine.geometry.dispose();
      entitiesRoot.remove(node.root);
    }
    entityNodes.clear();
    proxies.length = 0;
    while (gatePathGroup.children.length) {
      const c = gatePathGroup.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
  }

  function syncEntityOverlays(node, entity) {
    node.root.position.set(entity.position.x, 0, entity.position.z);
    node.marker.rotation.y = -entity.facing;
    node.facingLine.rotation.y = -entity.facing;
    node.facingLine.visible = overlayVis.facing;
    node.selRing.visible = entity.id === selectedId;

    if (ENEMY_KINDS.has(entity.kind) && entity.settings) {
      const s = entity.settings;
      if (node.aggroRing) {
        node.aggroRing.scale.setScalar(s.aggroRadius);
        node.aggroRing.visible = overlayVis.aggro;
      }
      if (node.leashRing) {
        node.leashRing.scale.setScalar(s.leashRadius);
        node.leashRing.visible = overlayVis.leash;
      }
      if (node.patrolRing) {
        node.patrolRing.scale.setScalar(Math.max(50, s.patrolRadius));
        node.patrolRing.visible = overlayVis.patrol && s.patrolMode === 'area' && s.patrolRadius > 0;
      }
      if (node.pathLine) {
        node.root.remove(node.pathLine);
        node.pathLine.geometry.dispose();
        node.pathLine = null;
      }
      if (s.patrolMode === 'path' && Array.isArray(s.waypoints) && s.waypoints.length > 0) {
        const pts = [new THREE.Vector3(0, 0.25, 0)];
        for (const wp of s.waypoints) {
          pts.push(new THREE.Vector3(wp.x - entity.position.x, 0.25, wp.z - entity.position.z));
        }
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        node.pathLine = new THREE.Line(g, patrolMat);
        node.pathLine.visible = overlayVis.patrol;
        node.root.add(node.pathLine);
      }
    }
  }

  function setDocument(doc) {
    setTheatre(doc.theatre);
    clearEntities();
    const gates = [];

    for (const entity of doc.entities) {
      const root = new THREE.Group();
      const vis = layerVis.has(entity.kind) ? layerVis.get(entity.kind) : true;
      root.visible = vis;

      const marker = new THREE.Mesh(
        markerGeos.get(entity.kind) || markerGeos.get('gorge_prop'),
        markerMats.get(entity.kind) || markerMats.get('gorge_prop')
      );
      marker.position.y = 0.3;
      root.add(marker);

      const proxy = new THREE.Mesh(proxyGeo, proxyMat);
      proxy.userData.entityId = entity.id;
      root.add(proxy);
      proxies.push(proxy);

      const selRing = new THREE.LineLoop(selectRingGeo, selectRingMat);
      selRing.position.y = 0.4;
      selRing.visible = entity.id === selectedId;
      root.add(selRing);

      const facingLine = new THREE.LineSegments(facingGeo, facingMat);
      root.add(facingLine);

      let aggroRing = null, leashRing = null, patrolRing = null;
      if (ENEMY_KINDS.has(entity.kind)) {
        aggroRing = new THREE.LineLoop(unitRingGeo, aggroMat);
        aggroRing.position.y = 0.12;
        root.add(aggroRing);

        leashRing = new THREE.LineLoop(unitRingGeo, leashMat);
        leashRing.position.y = 0.1;
        root.add(leashRing);

        patrolRing = new THREE.LineLoop(unitRingGeo, patrolMat);
        patrolRing.position.y = 0.14;
        root.add(patrolRing);
      }

      const node = {
        root, marker, proxy, selRing, facingLine,
        aggroRing, leashRing, patrolRing, pathLine: null, entity,
      };
      syncEntityOverlays(node, entity);
      entitiesRoot.add(root);
      entityNodes.set(entity.id, node);

      if (entity.kind === 'gate') gates.push(entity);
    }

    if (gates.length > 1) {
      gates.sort((a, b) => (a.settings?.gateIndex || 0) - (b.settings?.gateIndex || 0));
      const pts = gates.map(g => new THREE.Vector3(g.position.x, 0.16, g.position.z));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gatePathMat);
      line.visible = overlayVis.path;
      gatePathGroup.add(line);
    }
    applyCamera();
  }

  function updateEntity(entity) {
    const node = entityNodes.get(entity.id);
    if (!node) return;
    node.entity = entity;
    syncEntityOverlays(node, entity);
    applyCamera();
  }

  function setSelected(id) {
    selectedId = id;
    for (const [eid, node] of entityNodes) {
      node.selRing.visible = eid === selectedId;
    }
  }

  function setLayerVisible(kind, visible) {
    layerVis.set(kind, !!visible);
    for (const [, node] of entityNodes) {
      if (node.entity.kind === kind) node.root.visible = !!visible;
    }
  }

  function setOverlayVisible(key, visible) {
    overlayVis[key] = !!visible;
    for (const [, node] of entityNodes) syncEntityOverlays(node, node.entity);
    for (const c of gatePathGroup.children) c.visible = overlayVis.path;
  }

  // Pointer & keyboard interaction (atomic drag + pan + zoom)
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hitPt = new THREE.Vector3();

  let snapM = 100;
  let spaceDown = false;
  let mode = null; // 'pan' | 'drag'
  let dragId = null;
  let dragStartX = 0, dragStartY = 0;
  let dragOffsetX = 0, dragOffsetZ = 0;
  let dragMoved = false;
  let panLastX = 0, panLastY = 0;

  function clientToWorld(clientX, clientY, out) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, out);
  }

  function snapVal(v) {
    const out = snapM > 0 ? Math.round(v / snapM) * snapM : Math.round(v * 10) / 10;
    return out === 0 ? 0 : out;
  }

  const onPointerDown = ev => {
    cancelAnim();
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    if (ev.button === 1 || ev.button === 2 || (ev.button === 0 && spaceDown)) {
      mode = 'pan';
      panLastX = ev.clientX;
      panLastY = ev.clientY;
      renderer.domElement.setPointerCapture(ev.pointerId);
      ev.preventDefault();
      return;
    }

    if (ev.button !== 0) return;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(proxies, false).filter(h => h.object.parent && h.object.parent.visible);
    if (!hits.length) {
      if (callbacks.onSelect) callbacks.onSelect(null, false);
      return;
    }
    const entityId = hits[0].object.userData.entityId;
    const node = entityNodes.get(entityId);
    if (!node) return;

    mode = 'drag';
    dragId = entityId;
    dragStartX = ev.clientX;
    dragStartY = ev.clientY;
    dragMoved = false;
    if (clientToWorld(ev.clientX, ev.clientY, hitPt)) {
      dragOffsetX = node.entity.position.x - hitPt.x;
      dragOffsetZ = node.entity.position.z - hitPt.z;
    } else {
      dragOffsetX = 0;
      dragOffsetZ = 0;
    }
    if (callbacks.onSelect) callbacks.onSelect(entityId, false);
    renderer.domElement.setPointerCapture(ev.pointerId);
  };

  const onPointerMove = ev => {
    if (mode === 'pan') {
      const dx = ev.clientX - panLastX;
      const dy = ev.clientY - panLastY;
      panLastX = ev.clientX;
      panLastY = ev.clientY;
      view.x -= dx / view.zoom;
      view.z -= dy / view.zoom;
      applyCamera();
      return;
    }
    if (mode === 'drag' && dragId) {
      const distPx = Math.hypot(ev.clientX - dragStartX, ev.clientY - dragStartY);
      if (!dragMoved && distPx < 4) return;
      dragMoved = true;
      if (!clientToWorld(ev.clientX, ev.clientY, hitPt)) return;
      const nx = snapVal(hitPt.x + dragOffsetX);
      const nz = snapVal(hitPt.z + dragOffsetZ);
      const node = entityNodes.get(dragId);
      if (node) {
        node.root.position.set(nx, 0, nz);
      }
      if (callbacks.onDragPreview) callbacks.onDragPreview(dragId, nx, nz);
    }
  };

  const onPointerUp = ev => {
    try { renderer.domElement.releasePointerCapture(ev.pointerId); } catch {}
    if (mode === 'drag' && dragId) {
      const id = dragId;
      const node = entityNodes.get(id);
      if (dragMoved && node && callbacks.onDragCommit) {
        callbacks.onDragCommit(id, node.root.position.x, node.root.position.z);
      } else if (!dragMoved && callbacks.onSelect) {
        callbacks.onSelect(id, true); // click without movement -> select & focus
      }
    }
    mode = null;
    dragId = null;
    dragMoved = false;
  };

  const onWheel = ev => {
    ev.preventDefault();
    cancelAnim();
    const before = clientToWorld(ev.clientX, ev.clientY, hitPt) ? { x: hitPt.x, z: hitPt.z } : null;
    const factor = Math.exp(-ev.deltaY * 0.0012);
    view.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.zoom * factor));
    applyCamera();
    if (before && clientToWorld(ev.clientX, ev.clientY, hitPt)) {
      view.x += before.x - hitPt.x;
      view.z += before.z - hitPt.z;
      applyCamera();
    }
  };

  const onContextMenu = ev => ev.preventDefault();
  const onKeyDown = ev => { if (ev.code === 'Space') spaceDown = true; };
  const onKeyUp = ev => { if (ev.code === 'Space') spaceDown = false; };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
  renderer.domElement.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  function resize() {
    width = Math.max(100, container.clientWidth || 800);
    height = Math.max(100, container.clientHeight || 600);
    renderer.setSize(width, height, false);
    applyCamera();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  let rafId = 0;
  let lastTs = performance.now();
  function tick(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    if (anim) {
      anim.t = Math.min(1, anim.t + dt / anim.dur);
      const k = 1 - Math.pow(1 - anim.t, 3);
      view.x = anim.x0 + (anim.x1 - anim.x0) * k;
      view.z = anim.z0 + (anim.z1 - anim.z0) * k;
      view.zoom = anim.zoom0 + (anim.zoom1 - anim.zoom0) * k;
      applyCamera();
      if (anim.t >= 1) anim = null;
    }
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  }
  rafId = requestAnimationFrame(tick);

  function dispose() {
    cancelAnimationFrame(rafId);
    ro.disconnect();
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointermove', onPointerMove);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('wheel', onWheel);
    renderer.domElement.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    clearEntities();
    terrainGeo.dispose();
    terrainMat.dispose();
    if (currentTerrainTex) currentTerrainTex.dispose();
    unitRingGeo.dispose();
    proxyGeo.dispose();
    proxyMat.dispose();
    selectRingGeo.dispose();
    selectRingMat.dispose();
    facingGeo.dispose();
    facingMat.dispose();
    aggroMat.dispose();
    leashMat.dispose();
    patrolMat.dispose();
    gatePathMat.dispose();
    for (const g of markerGeos.values()) g.dispose();
    for (const m of markerMats.values()) m.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
  }

  return {
    setDocument,
    updateEntity,
    setSelected,
    setLayerVisible,
    setOverlayVisible,
    setSnap(m) { snapM = Number(m) || 0; },
    focusPoint,
    fitBounds,
    getView() { return { ...view, animating: !!anim }; },
    dispose,
  };
}
