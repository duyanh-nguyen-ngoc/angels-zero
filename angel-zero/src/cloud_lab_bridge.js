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
  // r_ref = normalize(f x worldUp(0,1,0)) = normalize((-f.z, 0, f.x))
  let rx = -_f[2]; const ry = 0; let rz = _f[0];
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl; rz /= rl;
  _rr[0] = rx; _rr[1] = ry; _rr[2] = rz;
  // u_ref = r_ref x f
  _uu[0] = _rr[1] * _f[2] - _rr[2] * _f[1];
  _uu[1] = _rr[2] * _f[0] - _rr[0] * _f[2];
  _uu[2] = _rr[0] * _f[1] - _rr[1] * _f[0];
  out.position[0] = pos.x / 1000;
  out.position[1] = pos.y / 1000;
  out.position[2] = pos.z / 1000;
  out.yaw = Math.atan2(_f[0], _f[2]);
  out.pitch = Math.asin(_clamp(_f[1], -1, 1));
  out.roll = Math.atan2(_r[0] * _uu[0] + _r[1] * _uu[1] + _r[2] * _uu[2], _r[0] * _rr[0] + _r[1] * _rr[1] + _r[2] * _rr[2]);
  out.fov = fovDeg;
  return out;
}

/**
 * Convert a Three.js sun direction (unit, pointing toward the sun) into
 * cloud-lab bearing/elevation degrees (bearing azimuth from +Z toward +X).
 * @param {{ x: number, y: number, z: number }} sunDir
 * @param {CloudLabSunState} out mutated result
 * @returns {CloudLabSunState} the same out object
 */
export function sunToCloudLab(sunDir, out) {
  const len = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
  const y = _clamp(sunDir.y / len, -1, 1);
  out.bearing = Math.atan2(sunDir.x, sunDir.z) * 180 / Math.PI;
  out.elevation = Math.max(-35, Math.min(89, Math.asin(y) * 180 / Math.PI));
  return out;
}

/**
 * Map ANGELS ZERO weather/coverage + sun elevation to cloud-lab catalog keys.
 * @param {number} coverage 0..1 cloud coverage
 * @param {boolean} cloudSea cloud-sea mode
 * @param {number} sunY sun direction Y (1 = zenith, negative = below horizon)
 * @returns {CloudLabPresetPick}
 */
export function pickCloudLabPreset(coverage, cloudSea, sunY) {
  const cloud = cloudSea ? 'sea' : coverage >= 0.72 ? 'cumulonimbus' : coverage >= 0.35 ? 'cumulus' : 'stratocumulus';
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
  const drawOpts = { cloud: 'cumulus', lighting: 'alpine', seed: 18, bearing: 0, elevation: 20 };
  let clouds = null;
  let tex = null;
  let skyMesh = null;
  let prevBackground = null;
  let ready = false;
  let failed = false;
  let disposed = false;
  let capW = 960, capH = 540;
  if (typeof window !== 'undefined' && window.innerWidth) {
    capW = Math.min(960, Math.max(320, Math.round(window.innerWidth * 0.5)));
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
      // Wrap the horizontal km position into the cloud volume neighbourhood.
      for (const ax of [0, 2]) {
        let v = camState.position[ax];
        v = ((v + 9.5) % 19 + 19) % 19 - 9.5;
        camState.position[ax] = v;
      }
      if (camState.position[1] < 0.05) camState.position[1] = 0.05;
      if (camState.position[1] > 12) camState.position[1] = 12;
      sunToCloudLab(sunDir, sunState);
      // Quantize to 1deg steps: the engine re-bakes its lighting volume when these change.
      drawOpts.bearing = Math.round(sunState.bearing);
      drawOpts.elevation = Math.round(sunState.elevation);
      clouds.draw(drawOpts, camState, simTime, { quality: 0, accumulate: false });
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
