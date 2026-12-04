// ANGELS ZERO — Director Map Editor Controller.
import * as THREE from 'three';
import {
  ENTITY_KINDS,
  ENEMY_KINDS,
  cloneDocument,
  createHistory,
  validateDocument,
  loadLocalDraft,
  saveLocalDraft,
  clearLocalDraft,
  exportProposalJson,
} from './document.js';
import { THEATRES, buildProductionDocument } from './adapter.js';
import { createEditorScene } from './scene.js';

const R2D = 180 / Math.PI;
const D2R = Math.PI / 180;

const el = id => document.getElementById(id);
const theatreSel = el('theatreSel');
const zoneSel = el('zoneSel');
const snapSel = el('snapSel');
const searchInput = el('searchInput');
const layersList = el('layersList');
const outlinerList = el('outlinerList');
const inspectorBody = el('inspectorBody');
const statusMsg = el('statusMsg');
const diffStats = el('diffStats');
const undoBtn = el('undoBtn');
const redoBtn = el('redoBtn');
const resetModal = el('resetModal');

for (const th of THEATRES) {
  const opt = document.createElement('option');
  opt.value = th;
  opt.textContent = th;
  theatreSel.appendChild(opt);
}

let prodPack = null;
let history = null;
let selectedId = null;
let persistenceArmed = false;

function setStatus(msg, tone = '') {
  statusMsg.textContent = msg;
  statusMsg.className = tone;
}

function currentEntity() {
  if (!history || !selectedId) return null;
  return history.current.entities.find(e => e.id === selectedId) || null;
}

const sceneCtrl = createEditorScene(THREE, el('viewport'), {
  onSelect(id, shouldFocus) {
    selectedId = id;
    sceneCtrl.setSelected(id);
    renderOutliner();
    renderInspector();
    if (shouldFocus && id) {
      const ent = currentEntity();
      if (ent) sceneCtrl.focusPoint(ent.position.x, ent.position.z);
    }
  },
  onDragPreview(id, x, z) {
    if (selectedId !== id) return;
    const xIn = el('insX');
    const zIn = el('insZ');
    if (xIn) xIn.value = String(Math.round(x));
    if (zIn) zIn.value = String(Math.round(z));
  },
  onDragCommit(id, x, z) {
    const next = cloneDocument(history.current);
    const ent = next.entities.find(e => e.id === id);
    if (!ent) return;
    if (ent.position.x === x && ent.position.z === z) return;
    ent.position.x = x;
    ent.position.z = z;
    commitDraft(next, `Moved ${ent.label} -> (${Math.round(x)}, ${Math.round(z)})`);
  },
});

function commitDraft(nextDoc, message) {
  history.commit(nextDoc);
  if (persistenceArmed) saveLocalDraft(localStorage, history.current);
  sceneCtrl.setDocument(history.current);
  sceneCtrl.setSelected(selectedId);
  syncToolbar();
  renderLayers();
  renderOutliner();
  renderInspector();
  if (message) setStatus(message, 'ok');
}

function syncToolbar() {
  undoBtn.disabled = !history.canUndo;
  redoBtn.disabled = !history.canRedo;
  const diffs = history.diffCount;
  diffStats.textContent = `${diffs} pending diff${diffs === 1 ? '' : 's'} // Draft only`;
}

function renderLayers() {
  layersList.innerHTML = '';
  const counts = new Map();
  for (const k of ENTITY_KINDS) counts.set(k, 0);
  for (const e of history.current.entities) counts.set(e.kind, (counts.get(e.kind) || 0) + 1);

  for (const k of ENTITY_KINDS) {
    const count = counts.get(k) || 0;
    if (!count) continue;
    const row = document.createElement('div');
    row.className = 'layer-row';
    const lbl = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.dataset.kind = k;
    cb.addEventListener('change', () => {
      sceneCtrl.setLayerVisible(k, cb.checked);
      renderOutliner();
    });
    lbl.append(cb, document.createTextNode(k));
    const cnt = document.createElement('span');
    cnt.className = 'cnt';
    cnt.textContent = `${count}`;
    row.append(lbl, cnt);
    layersList.appendChild(row);
  }
}

function renderOutliner() {
  const q = searchInput.value.trim().toLowerCase();
  outlinerList.innerHTML = '';
  for (const e of history.current.entities) {
    if (q) {
      const hay = `${e.label} ${e.sourceId} ${e.zone} ${e.kind}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ent-btn${e.id === selectedId ? ' active' : ''}`;
    btn.dataset.id = e.id;
    const title = document.createElement('strong');
    title.textContent = e.label;
    const sub = document.createElement('span');
    sub.className = 'ent-sub';
    sub.textContent = `${e.zone} · ${e.sourceId}`;
    btn.append(title, sub);
    btn.addEventListener('click', () => {
      selectedId = e.id;
      sceneCtrl.setSelected(e.id);
      sceneCtrl.focusPoint(e.position.x, e.position.z);
      renderOutliner();
      renderInspector();
    });
    outlinerList.appendChild(btn);
  }
}

function numField(labelText, id, value, step, onCommit) {
  const row = document.createElement('div');
  row.className = 'field';
  const lbl = document.createElement('label');
  lbl.htmlFor = id;
  lbl.textContent = labelText;
  const inp = document.createElement('input');
  inp.id = id;
  inp.type = 'number';
  inp.step = String(step);
  inp.value = String(value);
  inp.addEventListener('change', () => {
    const v = Number(inp.value);
    if (Number.isFinite(v)) onCommit(v);
  });
  row.append(lbl, inp);
  return row;
}

function roField(labelText, value) {
  const row = document.createElement('div');
  row.className = 'field';
  const lbl = document.createElement('label');
  lbl.textContent = labelText;
  const box = document.createElement('div');
  box.className = 'ro';
  box.textContent = value;
  row.append(lbl, box);
  return row;
}

function renderInspector() {
  const ent = currentEntity();
  if (!ent) {
    inspectorBody.textContent = 'Select an entity in the viewport or outliner.';
    return;
  }
  inspectorBody.innerHTML = '';

  const idSec = document.createElement('div');
  idSec.className = 'sec';
  idSec.append(
    roField('ID', ent.id),
    roField('Source ID', ent.sourceId),
    roField('Kind', ent.kind),
    roField('Zone', ent.zone),
    roField('Asset', ent.assetPath),
  );
  inspectorBody.appendChild(idSec);

  const trSec = document.createElement('div');
  trSec.className = 'sec';
  const hTr = document.createElement('h2');
  hTr.textContent = 'Gameplay Plane Transform';
  trSec.appendChild(hTr);
  trSec.appendChild(numField('X (m)', 'insX', Math.round(ent.position.x), 25, v => {
    const next = cloneDocument(history.current);
    const t = next.entities.find(x => x.id === ent.id);
    t.position.x = Math.max(-45000, Math.min(45000, v));
    commitDraft(next, `Updated ${ent.label} X`);
  }));
  trSec.appendChild(numField('Z (m)', 'insZ', Math.round(ent.position.z), 25, v => {
    const next = cloneDocument(history.current);
    const t = next.entities.find(x => x.id === ent.id);
    t.position.z = Math.max(-45000, Math.min(45000, v));
    commitDraft(next, `Updated ${ent.label} Z`);
  }));
  trSec.appendChild(numField('Facing (deg)', 'insFacing', Math.round(ent.facing * R2D), 5, deg => {
    const next = cloneDocument(history.current);
    const t = next.entities.find(x => x.id === ent.id);
    t.facing = deg * D2R;
    commitDraft(next, `Updated ${ent.label} facing`);
  }));
  inspectorBody.appendChild(trSec);

  if (ENEMY_KINDS.has(ent.kind)) {
    const aiSec = document.createElement('div');
    aiSec.className = 'sec';
    const hAi = document.createElement('h2');
    hAi.textContent = 'Enemy AI Contract';
    aiSec.appendChild(hAi);

    const updateAi = (patch, msg) => {
      const next = cloneDocument(history.current);
      const t = next.entities.find(x => x.id === ent.id);
      Object.assign(t.settings, patch);
      const check = validateDocument(next, prodPack.manifest);
      if (!check.ok) {
        setStatus(check.errors[0], 'error');
        renderInspector();
        return;
      }
      commitDraft(next, msg);
    };

    aiSec.appendChild(numField('Aggro Radius (m)', 'insAggro', ent.settings.aggroRadius, 100, v => updateAi({ aggroRadius: v }, 'Updated aggro radius')));
    aiSec.appendChild(numField('Acquire (s)', 'insAcq', ent.settings.acquireSec, 0.2, v => updateAi({ acquireSec: v }, 'Updated acquisition time')));
    aiSec.appendChild(numField('Target Loss (s)', 'insLoss', ent.settings.targetLossSec, 0.5, v => updateAi({ targetLossSec: v }, 'Updated target-loss time')));
    aiSec.appendChild(numField('Linger (s)', 'insLinger', ent.settings.boundaryLingerSec, 0.5, v => updateAi({ boundaryLingerSec: v }, 'Updated boundary linger')));

    const modeRow = document.createElement('div');
    modeRow.className = 'field';
    const modeLbl = document.createElement('label');
    modeLbl.textContent = 'Patrol Mode';
    const modeSel = document.createElement('select');
    modeSel.id = 'insPatrolMode';
    for (const pm of ['hold', 'area', 'path']) {
      const o = document.createElement('option');
      o.value = pm;
      o.textContent = pm;
      o.selected = ent.settings.patrolMode === pm;
      modeSel.appendChild(o);
    }
    modeSel.addEventListener('change', () => updateAi({ patrolMode: modeSel.value }, `Patrol mode -> ${modeSel.value}`));
    modeRow.append(modeLbl, modeSel);
    aiSec.appendChild(modeRow);

    aiSec.appendChild(numField('Patrol Radius (m)', 'insPatrolR', ent.settings.patrolRadius, 100, v => updateAi({ patrolRadius: v }, 'Updated patrol radius')));
    aiSec.appendChild(numField('Leash Radius (m)', 'insLeash', ent.settings.leashRadius, 250, v => updateAi({ leashRadius: v }, 'Updated leash radius')));
    aiSec.appendChild(numField('Return Tol (m)', 'insRetTol', ent.settings.returnTolerance, 25, v => updateAi({ returnTolerance: v }, 'Updated return tolerance')));

    const wpWrap = document.createElement('div');
    wpWrap.innerHTML = '<div style="color:#94a3b8;font-size:11px;margin:6px 0 4px">Waypoints (path mode)</div>';
    const wpList = document.createElement('div');
    wpList.id = 'wpList';
    (ent.settings.waypoints || []).forEach((wp, idx) => {
      const r = document.createElement('div');
      r.className = 'wp-row';
      const wx = document.createElement('input');
      wx.type = 'number'; wx.value = String(Math.round(wp.x));
      const wz = document.createElement('input');
      wz.type = 'number'; wz.value = String(Math.round(wp.z));
      const del = document.createElement('button');
      del.type = 'button'; del.textContent = 'x';
      const applyWps = nextWps => updateAi({ waypoints: nextWps }, 'Updated waypoints');
      wx.addEventListener('change', () => {
        const copy = ent.settings.waypoints.map((p, i) => (i === idx ? { x: Number(wx.value), z: p.z } : { ...p }));
        applyWps(copy);
      });
      wz.addEventListener('change', () => {
        const copy = ent.settings.waypoints.map((p, i) => (i === idx ? { x: p.x, z: Number(wz.value) } : { ...p }));
        applyWps(copy);
      });
      del.addEventListener('click', () => {
        applyWps(ent.settings.waypoints.filter((_, i) => i !== idx));
      });
      r.append(wx, wz, del);
      wpList.appendChild(r);
    });
    const addWp = document.createElement('button');
    addWp.type = 'button';
    addWp.textContent = '+ Add Waypoint';
    addWp.style.marginTop = '6px';
    addWp.addEventListener('click', () => {
      const nextWps = [...(ent.settings.waypoints || []), { x: Math.round(ent.position.x + 1000), z: Math.round(ent.position.z - 1000) }];
      updateAi({ patrolMode: 'path', waypoints: nextWps }, 'Added patrol waypoint');
    });
    wpWrap.append(wpList, addWp);
    aiSec.appendChild(wpWrap);
    inspectorBody.appendChild(aiSec);
  }

  const roSec = document.createElement('div');
  roSec.className = 'sec';
  roSec.style.borderBottom = '0';
  const hRo = document.createElement('h2');
  hRo.textContent = 'Source Settings (Read-Only)';
  const pre = document.createElement('pre');
  pre.className = 'ro';
  pre.style.margin = '0';
  pre.style.whiteSpace = 'pre-wrap';
  pre.textContent = JSON.stringify(ent.sourceSettings, null, 2);
  roSec.append(hRo, pre);
  inspectorBody.appendChild(roSec);
}

function loadTheatre(theatre, fitImmediate = false) {
  persistenceArmed = false;
  theatreSel.value = theatre;
  prodPack = buildProductionDocument(theatre);

  zoneSel.innerHTML = '';
  for (const z of Object.keys(prodPack.zones)) {
    const o = document.createElement('option');
    o.value = z;
    o.textContent = z;
    zoneSel.appendChild(o);
  }

  // Restore valid local draft BEFORE enabling automatic persistence.
  const restored = loadLocalDraft(localStorage, theatre, prodPack.manifest);
  const initialDoc = restored.restored ? restored.doc : prodPack.doc;
  history = createHistory(initialDoc, prodPack.doc);
  selectedId = initialDoc.entities[0] ? initialDoc.entities[0].id : null;

  sceneCtrl.setDocument(history.current);
  sceneCtrl.setSelected(selectedId);
  sceneCtrl.fitBounds(prodPack.bounds, fitImmediate);

  persistenceArmed = true;
  if (restored.restored) {
    setStatus(`Restored isolated local draft for ${theatre}.`, 'ok');
  } else if (restored.reason) {
    setStatus(restored.reason, 'error');
  } else {
    setStatus(`Loaded ${theatre} from production source.`, '');
  }

  syncToolbar();
  renderLayers();
  renderOutliner();
  renderInspector();
}

// Toolbar & UI events
theatreSel.addEventListener('change', () => loadTheatre(theatreSel.value));
snapSel.addEventListener('change', () => sceneCtrl.setSnap(Number(snapSel.value)));
el('fitAllBtn').addEventListener('click', () => sceneCtrl.fitBounds(prodPack.bounds));
el('fitZoneBtn').addEventListener('click', () => {
  const zb = prodPack.zones[zoneSel.value];
  if (zb) sceneCtrl.fitBounds(zb);
});
searchInput.addEventListener('input', renderOutliner);

for (const cb of document.querySelectorAll('#legend input[data-ov]')) {
  cb.addEventListener('change', () => sceneCtrl.setOverlayVisible(cb.dataset.ov, cb.checked));
}

undoBtn.addEventListener('click', () => {
  if (!history.undo()) return;
  if (persistenceArmed) saveLocalDraft(localStorage, history.current);
  sceneCtrl.setDocument(history.current);
  sceneCtrl.setSelected(selectedId);
  syncToolbar();
  renderOutliner();
  renderInspector();
  setStatus('Undid last edit.', '');
});

redoBtn.addEventListener('click', () => {
  if (!history.redo()) return;
  if (persistenceArmed) saveLocalDraft(localStorage, history.current);
  sceneCtrl.setDocument(history.current);
  sceneCtrl.setSelected(selectedId);
  syncToolbar();
  renderOutliner();
  renderInspector();
  setStatus('Redid edit.', '');
});

el('exportBtn').addEventListener('click', () => {
  const res = exportProposalJson(history.current, prodPack.doc, prodPack.manifest);
  if (!res.ok) {
    setStatus(`Export rejected: ${res.errors[0]}`, 'error');
    return;
  }
  const blob = new Blob([res.json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `angels-zero-${history.current.theatre.toLowerCase()}-proposal.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  setStatus(`Exported validated proposal (${res.diffCount} diffs).`, 'ok');
});

const importFile = el('importFile');
el('importBtn').addEventListener('click', () => importFile.click());
importFile.addEventListener('change', async () => {
  const f = importFile.files && importFile.files[0];
  importFile.value = '';
  if (!f) return;
  if (f.size > 512 * 1024) {
    setStatus('Import rejected: file exceeds 512 KB limit.', 'error');
    return;
  }
  let parsed = null;
  try {
    parsed = JSON.parse(await f.text());
  } catch {
    setStatus('Import rejected: unreadable JSON.', 'error');
    return;
  }
  const check = validateDocument(parsed, prodPack.manifest);
  if (!check.ok) {
    setStatus(`Import rejected: ${check.errors[0]}`, 'error');
    return;
  }
  commitDraft(check.doc, 'Imported validated draft.');
});

el('resetBtn').addEventListener('click', () => resetModal.classList.add('open'));
el('resetCancelBtn').addEventListener('click', () => resetModal.classList.remove('open'));
el('resetConfirmBtn').addEventListener('click', () => {
  resetModal.classList.remove('open');
  clearLocalDraft(localStorage, history.current.theatre);
  history.reset(prodPack.doc);
  sceneCtrl.setDocument(history.current);
  sceneCtrl.setSelected(selectedId);
  syncToolbar();
  renderLayers();
  renderOutliner();
  renderInspector();
  setStatus('Draft reset to production source.', 'ok');
});

window.addEventListener('keydown', ev => {
  const tag = (ev.target && ev.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (ev.key === 'f' || ev.key === 'F') {
    ev.preventDefault();
    sceneCtrl.fitBounds(prodPack.bounds);
  } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !ev.shiftKey) {
    ev.preventDefault();
    undoBtn.click();
  } else if ((ev.ctrlKey || ev.metaKey) && (ev.key.toLowerCase() === 'y' || (ev.key.toLowerCase() === 'z' && ev.shiftKey))) {
    ev.preventDefault();
    redoBtn.click();
  } else if (ev.key === 'Escape') {
    resetModal.classList.remove('open');
  }
});

window.addEventListener('beforeunload', () => sceneCtrl.dispose());

loadTheatre('ARCHIPELAGO', true);

window.__azEditor = {
  getTheatre: () => history.current.theatre,
  getDocument: () => cloneDocument(history.current),
  getProduction: () => cloneDocument(prodPack.doc),
  getHistory: () => ({ undo: history.undoCount, redo: history.redoCount, diffs: history.diffCount }),
  getSelectedId: () => selectedId,
  getView: () => sceneCtrl.getView(),
  getStatus: () => statusMsg.textContent,
  selectEntity: id => {
    selectedId = id;
    sceneCtrl.setSelected(id);
    const ent = currentEntity();
    if (ent) sceneCtrl.focusPoint(ent.position.x, ent.position.z, { immediate: true });
    renderOutliner();
    renderInspector();
  },
  importJsonString: raw => {
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { setStatus('Import rejected: unreadable JSON.', 'error'); return false; }
    const check = validateDocument(parsed, prodPack.manifest);
    if (!check.ok) { setStatus(`Import rejected: ${check.errors[0]}`, 'error'); return false; }
    commitDraft(check.doc, 'Imported validated draft.');
    return true;
  },
  exportJsonResult: () => exportProposalJson(history.current, prodPack.doc, prodPack.manifest),
  dispose: () => sceneCtrl.dispose(),
};
