// @ts-check
// ANGELS ZERO — temporary ?debug-only live-tuning overlay for clouds, fog & atmosphere.
// Zero external dependencies; self-contained HTML/CSS. Delete this file + its 1-line
// dynamic import in index.html to remove completely.

/**
 * @typedef {{ label: string, key: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void }} SliderSpec
 * @typedef {{ label: string, key: string, get: () => string, set: (hex: string) => void }} ColorSpec
 */

const ATMO_PRESETS = ['DAYLIGHT', 'CLOUD_SEA', 'GOLDEN_HOUR', 'DAWN', 'DUSK', 'NIGHT'];
const WX_PRESETS = ['CLEAR', 'SCATTERED', 'CLOUD_SEA', 'OVERCAST_RAIN', 'THUNDERSTORM'];

const CSS = `
#azTuneBtn{position:fixed;right:12px;bottom:12px;z-index:99998;background:rgba(10,16,26,.85);color:#93c5fd;border:1px solid rgba(147,197,253,.4);padding:5px 10px;font:600 11px/1 monospace;cursor:pointer;border-radius:4px;letter-spacing:.05em}
#azTuneBtn:hover{background:#1e293b;color:#fff}
#azDebugTune{position:fixed;top:12px;right:12px;z-index:99999;width:305px;max-height:calc(100vh - 56px);overflow-y:auto;background:rgba(9,14,23,.92);color:#e2e8f0;border:1px solid rgba(148,163,184,.35);border-radius:6px;padding:10px 12px;font:11px/1.35 monospace;box-shadow:0 8px 28px rgba(0,0,0,.6);backdrop-filter:blur(6px);user-select:none}
#azDebugTune[hidden]{display:none}
#azDebugTune .azt-hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(148,163,184,.25);font-weight:700;color:#7dd3fc}
#azDebugTune .azt-sec{margin:8px 0 4px;font-size:10px;text-transform:uppercase;color:#94a3b8;letter-spacing:.08em}
#azDebugTune .azt-row{display:grid;grid-template-columns:1fr 110px 44px;gap:6px;align-items:center;margin:4px 0}
#azDebugTune .azt-crow{display:flex;justify-content:space-between;align-items:center;margin:4px 0}
#azDebugTune input[type=range]{width:100%;accent-color:#38bdf8;cursor:pointer}
#azDebugTune input[type=color]{width:42px;height:20px;border:1px solid #475569;background:none;padding:0;cursor:pointer}
#azDebugTune .azt-val{text-align:right;color:#bae6fd}
#azDebugTune .azt-btns{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}
#azDebugTune button{background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:3px;padding:3px 6px;font:10px/1.2 monospace;cursor:pointer}
#azDebugTune button:hover{background:#334155;border-color:#7dd3fc}
#azDebugTune .azt-foot{display:flex;gap:6px;margin-top:10px;padding-top:8px;border-top:1px solid rgba(148,163,184,.25)}
#azDebugTune .azt-foot button{flex:1;padding:5px;font-weight:700}
`;

/** @param {any} az */
export function initDebugTuning(az) {
  if (!az || typeof document === 'undefined' || document.getElementById('azDebugTune')) return;
  const u = az.vfx && az.vfx.deckMat && az.vfx.deckMat.uniforms;
  const ou = az.oceanSys && az.oceanSys.oceanUniforms;
  if (!u) return;

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  /** @type {Set<string>} */
  const overrides = new Set();
  /** @type {Record<string, any>} */
  const overrideVals = {};
  /** @type {Record<string, any> | null} */
  let initialSnap = null;
  let open = false;

  /** @type {SliderSpec[]} */
  const sliders = [
    { label: 'Coverage Thr', key: 'uThr', min: 0.15, max: 0.85, step: 0.01, get: () => u.uThr.value, set: v => { u.uThr.value = v; } },
    { label: 'Erosion', key: 'uErosion', min: 0, max: 1.5, step: 0.02, get: () => u.uErosion.value, set: v => { u.uErosion.value = v; } },
    { label: 'Wind Shear', key: 'uShear', min: 0, max: 1.2, step: 0.02, get: () => u.uShear.value, set: v => { u.uShear.value = v; } },
    { label: 'Base Alt (m)', key: 'deckBase', min: 200, max: 4500, step: 25, get: () => u.uDeckY.value.x, set: v => { u.uDeckY.value.x = v; } },
    { label: 'Thickness (m)', key: 'deckThick', min: 600, max: 4500, step: 50, get: () => u.uDeckY.value.y, set: v => { u.uDeckY.value.y = v; } },
    { label: 'Cloud Gain', key: 'uGain', min: 0.2, max: 2.0, step: 0.02, get: () => u.uGain.value, set: v => { u.uGain.value = v; } },
    { label: 'Highlight Cap', key: 'uCap', min: 0.8, max: 8.0, step: 0.1, get: () => u.uCap.value, set: v => { u.uCap.value = v; } },
    { label: 'Ray Steps', key: 'uCloudSteps', min: 8, max: 80, step: 2, get: () => u.uCloudSteps.value, set: v => { az.vfx.setCloudSteps(v); } },
    { label: 'Fog Density', key: 'fogDensity', min: 0, max: 0.00025, step: 0.000002, get: () => (az.scene?.fog ? az.scene.fog.density : 0), set: v => { if (az.scene?.fog) az.scene.fog.density = v; } },
    { label: 'Exposure', key: 'exposure', min: 0.4, max: 1.8, step: 0.02, get: () => az.renderer.toneMappingExposure, set: v => { az.renderer.toneMappingExposure = v; } }
  ];
  if (ou) {
    sliders.push(
      { label: 'Ocean Swell', key: 'uSwell', min: 0, max: 2.5, step: 0.05, get: () => ou.uSwell.value, set: v => { ou.uSwell.value = v; } },
      { label: 'Ocean Chop', key: 'uChop', min: 0, max: 1.0, step: 0.02, get: () => ou.uChop.value, set: v => { ou.uChop.value = v; } },
      { label: 'Sun Glitter', key: 'uGlitter', min: 0, max: 2.0, step: 0.05, get: () => ou.uGlitter.value, set: v => { ou.uGlitter.value = v; } },
      { label: 'Cloud Shadow', key: 'uCloudShadowK', min: 0, max: 1.5, step: 0.05, get: () => ou.uCloudShadowK.value, set: v => { ou.uCloudShadowK.value = v; } }
    );
  }

  /** @type {ColorSpec[]} */
  const colors = [
    { label: 'Cloud Top', key: 'uTop', get: () => '#' + u.uTop.value.getHexString(), set: hex => { u.uTop.value.set(hex); } },
    { label: 'Cloud Belly', key: 'uBelly', get: () => '#' + u.uBelly.value.getHexString(), set: hex => { u.uBelly.value.set(hex); } },
    { label: 'Sun Color', key: 'uSunCol', get: () => '#' + u.uSunCol.value.getHexString(), set: hex => { u.uSunCol.value.set(hex); } },
    { label: 'Fog Color', key: 'fogColor', get: () => (az.scene?.fog ? '#' + az.scene.fog.color.getHexString() : '#95b1cc'), set: hex => { if (az.scene?.fog) az.scene.fog.color.set(hex); } }
  ];
  if (ou) {
    colors.push(
      { label: 'Deep Water', key: 'uDeep', get: () => '#' + ou.uDeep.value.getHexString(), set: hex => { ou.uDeep.value.set(hex); } },
      { label: 'Shallow Water', key: 'uShallow', get: () => '#' + ou.uShallow.value.getHexString(), set: hex => { ou.uShallow.value.set(hex); } }
    );
  }

  const btn = document.createElement('button');
  btn.id = 'azTuneBtn';
  btn.type = 'button';
  btn.textContent = '[ TUNE ` ]';

  const panel = document.createElement('div');
  panel.id = 'azDebugTune';
  panel.hidden = true;

  const stop = (/** @type {Event} */ e) => { e.stopPropagation(); };
  for (const ev of ['keydown', 'keyup', 'mousedown', 'pointerdown', 'wheel']) {
    panel.addEventListener(ev, stop);
    btn.addEventListener(ev, stop);
  }

  const hd = document.createElement('div');
  hd.className = 'azt-hd';
  hd.innerHTML = '<span>CLOUD &amp; ATMO TUNING</span>';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = '×';
  closeBtn.onclick = () => toggle(false);
  hd.appendChild(closeBtn);
  panel.appendChild(hd);

  const addSec = (/** @type {string} */ title) => {
    const s = document.createElement('div');
    s.className = 'azt-sec';
    s.textContent = title;
    panel.appendChild(s);
  };

  /** @type {Record<string, { inp: HTMLInputElement, valEl: HTMLElement, spec: SliderSpec }>} */
  const sliderRefs = {};
  /** @type {Record<string, { inp: HTMLInputElement, spec: ColorSpec }>} */
  const colorRefs = {};
  /** @type {HTMLInputElement} */
  let seaChk;

  function captureSnapshot() {
    /** @type {Record<string, any>} */
    const snap = { cloudSea: !!az.vfx.cloudSea };
    for (const s of sliders) snap[s.key] = Number(s.get().toFixed(6));
    for (const c of colors) snap[c.key] = c.get();
    return snap;
  }

  function syncUI() {
    if (seaChk) seaChk.checked = !!az.vfx.cloudSea;
    for (const s of sliders) {
      const r = sliderRefs[s.key];
      const v = s.get();
      r.inp.value = String(v);
      r.valEl.textContent = s.step < 0.001 ? v.toExponential(1) : Number(v.toFixed(3)).toString();
    }
    for (const c of colors) colorRefs[c.key].inp.value = c.get();
  }

  addSec('Time of Day');
  const atmoRow = document.createElement('div');
  atmoRow.className = 'azt-btns';
  for (const name of ATMO_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name.replace('_', ' ');
    b.onclick = () => {
      overrides.clear();
      az.atmo.applyTimeOfDay(name, { instant: true });
      az.atmo.update(1 / 60, 0, false);
      syncUI();
    };
    atmoRow.appendChild(b);
  }
  panel.appendChild(atmoRow);

  addSec('Weather');
  const wxRow = document.createElement('div');
  wxRow.className = 'azt-btns';
  for (const w of WX_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = w.replace('_RAIN', '').replace('_', ' ');
    b.onclick = () => {
      overrides.clear();
      az.vfx.setCloudSea(w === 'CLOUD_SEA');
      az.weatherSys.set(w, { instant: true });
      syncUI();
    };
    wxRow.appendChild(b);
  }
  panel.appendChild(wxRow);

  addSec('Cloud & Atmosphere');
  const seaRow = document.createElement('label');
  seaRow.className = 'azt-crow';
  seaRow.textContent = 'Cloud Sea Mode (uHoleK)';
  seaChk = document.createElement('input');
  seaChk.type = 'checkbox';
  seaChk.onchange = () => {
    az.vfx.setCloudSea(seaChk.checked);
    overrides.add('uThr');
    overrideVals.uThr = u.uThr.value;
    syncUI();
  };
  seaRow.appendChild(seaChk);
  panel.appendChild(seaRow);

  for (const s of sliders) {
    const row = document.createElement('div');
    row.className = 'azt-row';
    const lbl = document.createElement('span');
    lbl.textContent = s.label;
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(s.min);
    inp.max = String(s.max);
    inp.step = String(s.step);
    const valEl = document.createElement('span');
    valEl.className = 'azt-val';
    inp.oninput = () => {
      const v = Number(inp.value);
      overrides.add(s.key);
      overrideVals[s.key] = v;
      s.set(v);
      valEl.textContent = s.step < 0.001 ? v.toExponential(1) : Number(v.toFixed(3)).toString();
    };
    row.append(lbl, inp, valEl);
    panel.appendChild(row);
    sliderRefs[s.key] = { inp, valEl, spec: s };
  }

  for (const c of colors) {
    const row = document.createElement('div');
    row.className = 'azt-crow';
    const lbl = document.createElement('span');
    lbl.textContent = c.label;
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.oninput = () => {
      overrides.add(c.key);
      overrideVals[c.key] = inp.value;
      c.set(inp.value);
    };
    row.append(lbl, inp);
    panel.appendChild(row);
    colorRefs[c.key] = { inp, spec: c };
  }

  const foot = document.createElement('div');
  foot.className = 'azt-foot';
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy Config';
  copyBtn.onclick = () => {
    const json = JSON.stringify(captureSnapshot(), null, 2);
    const done = () => {
      copyBtn.textContent = 'COPIED!';
      setTimeout(() => { copyBtn.textContent = 'Copy Config'; }, 1200);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(json).then(done).catch(() => {});
    else {
      const ta = document.createElement('textarea');
      ta.value = json;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      done();
    }
  };

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.textContent = 'Reset';
  resetBtn.onclick = () => {
    overrides.clear();
    if (initialSnap) {
      az.vfx.setCloudSea(!!initialSnap.cloudSea);
      for (const s of sliders) if (initialSnap[s.key] !== undefined) s.set(initialSnap[s.key]);
      for (const c of colors) if (initialSnap[c.key] !== undefined) c.set(initialSnap[c.key]);
    }
    syncUI();
  };
  foot.append(copyBtn, resetBtn);
  panel.appendChild(foot);

  document.body.append(btn, panel);

  // Re-apply only user-overridden parameters so atmo.update() / weatherSys don't clobber live drags.
  let rafId = 0;
  function tickOverrides() {
    if (overrides.size > 0) {
      for (const s of sliders) if (overrides.has(s.key)) s.set(overrideVals[s.key]);
      for (const c of colors) if (overrides.has(c.key)) c.set(overrideVals[c.key]);
    }
    rafId = requestAnimationFrame(tickOverrides);
  }

  /** @param {boolean} [next] */
  function toggle(next) {
    open = next !== undefined ? !!next : !open;
    panel.hidden = !open;
    if (open) {
      if (!initialSnap) initialSnap = captureSnapshot();
      syncUI();
      if (document.pointerLockElement) document.exitPointerLock?.();
      if (!rafId) rafId = requestAnimationFrame(tickOverrides);
    }
  }

  btn.onclick = () => toggle();
  window.addEventListener('keydown', e => {
    if (e.code === 'Backquote' && !e.repeat) {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    }
  }, true);
}
