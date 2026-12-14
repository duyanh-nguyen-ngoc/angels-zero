// @ts-check
// ANGELS ZERO — lovisdotio/cloud-lab engine bridge.
// Vendored verbatim WebGL2 volumetric sky (vendor/cloud-lab/) rendered on an
// independent offscreen canvas and uploaded as scene.background, so terrain,
// ocean, city and aircraft composite in front of the real cloud-lab sky.
// The engine is loaded via a runtime-URL dynamic import (never bundled by
// esbuild) so its relative .glsl / cells.dat fetches resolve identically in
// dev and in dist/. All per-frame conversions reuse scratch state: zero
// heap allocations in update().

/**
 * @typedef {Object} CloudLabCameraState
 * @property {number[]} position [xKm, yKm, zKm]
 * @property {number} yaw
 * @property {number} pitch
 * @property {number} roll
 * @property {number} fov
 */

/**
 * @typedef {Object} CloudLabSunState
 * @property {number} bearing
 * @property {number} elevation
 */

/**
 * @typedef {Object} CloudLabPresetPick
 * @property {string} cloud
 * @property {string} lighting
 */

const _f = [0, 0, 0], _r = [0, 0, 0], _rr = [0, 0, 0], _uu = [0, 0, 0];
const _clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

function rotVec(qx, qy, qz, qw, vx, vy, vz, o) {
  const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
  o[0] = vx + qw * tx + (qy * tz - qz * ty);
  o[1] = vy + qw * ty + (qz * tx - qx * tz);
  o[2] = vz + qw * tz + (qx * ty - qy * tx);
}

/**
 * Convert a Three.js camera (position metres, quaternion, vertical fov deg)
 * into cloud-lab state: position km, yaw/pitch/roll radians in the engine's
 * +Z-forward / +Y-up convention (direction(yaw,pitch) = [sin·cosP, sinP, cos·cosP]).
 * @param {{ x: number, y: number, z: number }} pos
 * @param {{ x: number, y: number, z: number, w: number }} quat
 * @param {number} fovDeg
 * @param {CloudLabCameraState} out mutated result
 * @returns {CloudLabCameraState} the same out object
 */
export function cameraToCloudLab(pos, quat, fovDeg, out) {
  rotVec(quat.x, quat.y, quat.z, quat.w, 0, 0, -1, _f);       // three.js forward
  rotVec(quat.x, quat.y, quat.z, quat.w, 1, 0, 0, _r);        // three.js right
  // Mirror X to convert right-handed Three.js to cloud-lab's left-handed frame
  // so turning right and banking right match 1:1.
  const fx = -_f[0], fy = _f[1], fz = _f[2];
  const rx = -_r[0], ry = _r[1], rz = _r[2];
  const yaw = Math.atan2(fx, fz);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  // Left-handed cloud-lab screen-right reference: r_ref = (cos(yaw), 0, -sin(yaw))
  _rr[0] = cy; _rr[1] = 0; _rr[2] = -sy;
  // u_ref = cross(f, r_ref)
  _uu[0] = fy * _rr[2] - fz * _rr[1];
  _uu[1] = fz * _rr[0] - fx * _rr[2];
  _uu[2] = fx * _rr[1] - fy * _rr[0];
  out.position[0] = -pos.x / 1000;
  out.position[1] = _clamp(0.15 + (pos.y / 1000) * 0.65, 0.15, 6.5);
  out.position[2] = pos.z / 1000;
  out.yaw = yaw;
  out.pitch = Math.asin(_clamp(fy, -1, 1));
  out.roll = Math.atan2(rx * _uu[0] + ry * _uu[1] + rz * _uu[2], rx * _rr[0] + ry * _rr[1] + rz * _rr[2]);
  out.fov = fovDeg;
  return out;
}

/**
 * Convert a Three.js sun direction (unit, pointing toward the sun) into
 * cloud-lab bearing/elevation degrees (mirrored X to match camera frame).
 * @param {{ x: number, y: number, z: number }} sunDir
 * @param {CloudLabSunState} out mutated result
 * @returns {CloudLabSunState} the same out object
 */
export function sunToCloudLab(sunDir, out) {
  const len = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
  const y = _clamp(sunDir.y / len, -1, 1);
  out.bearing = Math.atan2(-sunDir.x, sunDir.z) * 180 / Math.PI;
  out.elevation = Math.max(-35, Math.min(89, Math.asin(y) * 180 / Math.PI));
  return out;
}

/**
 * Map ANGELS ZERO weather/coverage + sun elevation to infinite 360-deg
 * MIRRORED_REPEAT cloud-lab catalog keys (sea / stratocumulus).
 * @param {number} coverage 0..1 cloud coverage
 * @param {boolean} cloudSea cloud-sea mode
 * @param {number} sunY sun direction Y (1 = zenith, negative = below horizon)
 * @returns {CloudLabPresetPick}
 */
export function pickCloudLabPreset(coverage, cloudSea, sunY) {
  const cloud = (cloudSea || coverage >= 0.45) ? 'sea' : 'stratocumulus';
  let lighting;
  if (sunY < 0) lighting = 'moon';
  else if (sunY < 0.1) lighting = coverage > 0.6 ? 'ember' : 'gold';
  else if (sunY < 0.3) lighting = 'dawn';
  else if (coverage > 0.85) lighting = 'storm';
  else lighting = sunY > 0.55 ? 'alpine' : 'silver';
  return { cloud, lighting };
}

function isSoftwareRenderer(renderer) {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const str = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|Software|llvmpipe/i.test(str);
  } catch (_) {
    return false;
  }
}

/**
 * @param {any} THREE
 * @param {{ scene: any, renderer: any }} env
 * @returns {{ ready: boolean, setPreset: (coverage:number, cloudSea:boolean, sunY:number)=>void, update: (dt:number, simTime:number, camera:any, sunDir:any)=>void, resize: (w:number,h:number)=>void, dispose: ()=>void }}
 */
export function createCloudLabBridge(THREE, env) {
  const scene = env.scene;
  const renderer = env.renderer;
  const software = renderer ? isSoftwareRenderer(renderer) : true;
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  const camState = { position: [0, 0.1, 0], yaw: 0, pitch: 0, roll: 0, fov: 60 };
  const sunState = { bearing: 0, elevation: 20 };
  let drawOpts = { cloud: 'sea', lighting: 'alpine', seed: 18, bearing: 0, elevation: 20 };
  let clouds = null;
  let tex = null;
  let skyMesh = null;
  let prevBackground = null;
  let ready = false;
  let failed = false;
  let disposed = false;
  let capW = 854, capH = 480;
  if (typeof window !== 'undefined' && window.innerWidth) {
    capW = Math.min(854, Math.max(320, Math.round(window.innerWidth * 0.5)));
    capH = Math.round(capW * 9 / 16);
  }
  if (software) { capW = 480; capH = 270; }

  function resize(w, h) {
    if (!canvas || disposed) return;
    const scale = software ? 0.25 : 0.5;
    let nw = Math.max(160, Math.min(capW, Math.round(w * scale)));
    let nh = Math.max(90, Math.min(capH, Math.round(h * scale)));
    if (nw === canvas.width && nh === canvas.height) return;
    canvas.width = nw;
    canvas.height = nh;
  }
  if (canvas && typeof window !== 'undefined') resize(window.innerWidth || 1280, window.innerHeight || 720);

  (async () => {
    // Software WebGL (headless CI): a 2nd context would stall the suite — deck fallback stays live.
    if (!canvas || failed || disposed || software) return;
    try {
      const modUrl = new URL('./vendor/cloud-lab/index.mjs', window.location.href).href;
      const mod = await import(/* @vite-ignore */ modUrl);
      if (disposed) return;
      drawOpts = mod.scene({ cloud: drawOpts.cloud, lighting: drawOpts.lighting, seed: 18 });
      clouds = await mod.createCloudRenderer(canvas);
      if (disposed) { clouds.dispose(); clouds = null; return; }
      tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      prevBackground = scene.background;
      scene.background = tex;
      // The atmosphere sky dome (45000 m sphere) would occlude the background: hide it while live.
      scene.traverse((o) => {
        if (!skyMesh && o.isMesh && o.geometry && o.geometry.type === 'SphereGeometry' && o.geometry.parameters && o.geometry.parameters.radius === 45000) skyMesh = o;
      });
      if (skyMesh) skyMesh.visible = false;
      ready = true;
    } catch (_) {
      failed = true;
      ready = false;
    }
  })();

  return {
    get ready() { return ready; },
    setPreset(coverage, cloudSea, sunY) {
      const p = pickCloudLabPreset(coverage, cloudSea, sunY);
      drawOpts.cloud = p.cloud;
      drawOpts.lighting = p.lighting;
    },
    update(dt, simTime, camera, sunDir) {
      if (!ready || !clouds || !camera || !sunDir) return;
      cameraToCloudLab(camera.position, camera.quaternion, camera.fov, camState);
      sunToCloudLab(sunDir, sunState);
      // Quantize to 1deg steps: the engine re-bakes its lighting volume when these change.
      drawOpts.bearing = Math.round(sunState.bearing);
      drawOpts.elevation = Math.round(sunState.elevation);
      clouds.draw(drawOpts, camState, simTime, { quality: 1, accumulate: false });
      if (tex) tex.needsUpdate = true;
    },
    resize,
    dispose() {
      if (disposed) return;
      disposed = true;
      ready = false;
      if (clouds) { clouds.dispose(); clouds = null; }
      if (tex) { tex.dispose(); tex = null; }
      if (skyMesh) { skyMesh.visible = true; skyMesh = null; }
      if (scene && scene.background && prevBackground !== null) scene.background = prevBackground;
    }
  };
}
