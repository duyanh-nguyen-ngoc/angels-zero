// @ts-check
// ANGELS ZERO — freeze-frame photo mode (extracted from index.html).
// Orbit/zoom/FOV camera around the jet plus PNG capture. Input listeners are
// registered here; the host supplies the live camera/state/DOM handles through
// env so index.html only wires key toggles at its keydown site.

/**
 * @typedef {Object} PhotoEnv
 * @property {any} THREE
 * @property {any} camera
 * @property {{ position: any }} state
 * @property {any} renderer
 * @property {() => void} [syncCameraSideEffects]
 * @property {() => void} [onOceanCam]
 * @property {(view:string) => void} setView
 * @property {() => string} getCamMode
 * @property {() => boolean} canEnter
 * @property {() => void} releaseFreeLook
 * @property {() => void} pokeClock
 */

/**
 * @param {PhotoEnv} env
 * @returns {{ photo: any, enterPhotoMode: () => void, exitPhotoMode: () => void, capturePhotoPNG: () => void, updatePhotoCam: () => void, handleMouseMove: (e:any) => boolean, handleMouseDown: (e:any) => void, handleMouseUp: (e:any) => void, handleWheel: (e:any) => boolean, takeSnapshotIfPending: () => void }}
 */
export function createPhotoMode(env) {
  const { THREE, camera, state, renderer } = env;
  const photo = { on: false, yaw: 0.65, pitch: 0.18, dist: 24, fov: 46, drag: false, prevCam: 'CHASE', prevFov: 60, prevHud: '', snapNext: false };
  const photoBar = typeof document !== 'undefined' ? document.getElementById('photoBar') : null;
  const photoFlash = typeof document !== 'undefined' ? document.getElementById('photoFlash') : null;
  const _phOff = new THREE.Vector3();
  function updatePhotoCam() {
    const cp = Math.cos(photo.pitch), sp = Math.sin(photo.pitch);
    _phOff.set(Math.sin(photo.yaw) * cp * photo.dist, sp * photo.dist, Math.cos(photo.yaw) * cp * photo.dist);
    camera.position.copy(state.position).add(_phOff);
    if (Math.abs(camera.fov - photo.fov) > 0.05) { camera.fov = photo.fov; camera.updateProjectionMatrix(); }
    camera.lookAt(state.position);
    camera.updateMatrixWorld();
    if (env.syncCameraSideEffects) env.syncCameraSideEffects();
    if (env.onOceanCam) env.onOceanCam();
  }
  function enterPhotoMode() {
    if (photo.on || !env.canEnter()) return;
    env.releaseFreeLook();
    photo.prevCam = env.getCamMode(); photo.prevFov = camera.fov;
    const hudEl = typeof document !== 'undefined' ? document.getElementById('hud') : null;
    photo.prevHud = hudEl ? hudEl.style.display : '';
    if (hudEl) hudEl.style.display = 'none';
    const cm = env.getCamMode();
    if (cm === 'COCKPIT' || cm === 'NOSE') env.setView('CHASE');
    photo.on = true; photo.drag = false; photo.snapNext = false;
    photo.yaw = 0.65; photo.pitch = 0.18; photo.dist = 24; photo.fov = 46;
    if (photoBar) photoBar.style.display = 'block';
    updatePhotoCam();
  }
  function exitPhotoMode() {
    if (!photo.on) return;
    photo.on = false; photo.drag = false; photo.snapNext = false;
    if (photoBar) photoBar.style.display = 'none';
    const hudEl = typeof document !== 'undefined' ? document.getElementById('hud') : null;
    if (hudEl) hudEl.style.display = photo.prevHud;
    camera.fov = photo.prevFov; camera.updateProjectionMatrix();
    env.setView(photo.prevCam);
    env.pokeClock();
  }
  function capturePhotoPNG() {
    if (!photo.on) return;
    if (photoBar) photoBar.style.display = 'none';
    photo.snapNext = true;
  }
  /** @param {any} e @returns {boolean} true when consumed */
  function handleMouseMove(e) {
    if (!photo.on) return false;
    if (photo.drag || (typeof document !== 'undefined' && document.pointerLockElement === renderer.domElement)) {
      photo.yaw -= (e.movementX || 0) * 0.0055;
      photo.pitch = THREE.MathUtils.clamp(photo.pitch + (e.movementY || 0) * 0.0045, -1.25, 1.35);
    }
    return true;
  }
  /** @param {any} e */
  function handleMouseDown(e) { if (photo.on && e.button === 0) photo.drag = true; }
  /** @param {any} e */
  function handleMouseUp(e) { if (photo.on && e.button === 0) photo.drag = false; }
  /** @param {any} e @returns {boolean} true when consumed */
  function handleWheel(e) {
    if (!photo.on) return false;
    e.preventDefault();
    photo.dist = THREE.MathUtils.clamp(photo.dist * (1 + Math.sign(e.deltaY) * 0.1), 8, 90);
    return true;
  }
  function takeSnapshotIfPending() {
    if (!photo.on || !photo.snapNext) return;
    photo.snapNext = false;
    try {
      const a = document.createElement('a');
      a.href = renderer.domElement.toDataURL('image/png');
      a.download = 'angels-zero-' + Date.now() + '.png';
      a.click();
      if (photoFlash) { photoFlash.style.opacity = '0.75'; setTimeout(() => { photoFlash.style.opacity = '0'; }, 90); }
    } catch (_err) { /* ignore */ }
    if (photoBar) photoBar.style.display = 'block';
  }
  return { photo, enterPhotoMode, exitPhotoMode, capturePhotoPNG, updatePhotoCam, handleMouseMove, handleMouseDown, handleMouseUp, handleWheel, takeSnapshotIfPending };
}
