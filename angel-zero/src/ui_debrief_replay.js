// @ts-check
// ANGELS ZERO — Debrief screen, 2D tactical trace map & 3D Replay Theater
// (extracted from index.html, v1.3.2 Wave 3A). Dependency-injected factory
// following src/ui_social.js / src/ui_radio.js: all host state flows through
// deps getters/callbacks; DOM elements are looked up locally by id.

/**
 * @typedef {Object} DebriefReplayDeps
 * @property {any} THREE
 * @property {any} combat
 * @property {() => any} getCombatSys
 * @property {() => any} getTele
 * @property {any} EV
 * @property {number} EV_MAX
 * @property {any} world
 * @property {() => any} getHud
 * @property {any} sortie
 * @property {any} sortieRecorder
 * @property {number} REC_STRIDE
 * @property {number} REC_RATE
 * @property {any} jet
 * @property {any} camera
 * @property {any} EYE
 * @property {(x: number, z: number) => number} groundLevel
 * @property {any} profile
 * @property {(id: string) => any} liveryById
 * @property {any} campaign
 * @property {() => any} getLastCampaign
 * @property {() => any} getAudio
 * @property {() => any} getRadioSys
 * @property {() => () => void} getRadioReset
 * @property {() => void} clearFlightInput
 * @property {() => void} resetMission
 * @property {() => void} resetPhysInterp
 * @property {() => void} resetAmbient
 * @property {() => any[]} keys
 * @property {any} mouse
 * @property {any} hBadge
 * @property {() => string} getAppMode
 * @property {(m: string) => void} setAppMode
 * @property {() => string} getMissionId
 * @property {(id: string) => void} setMissionId
 * @property {(id: string) => void} saveMission
 * @property {() => any} getSharedReplay
 * @property {(v: any) => void} setSharedReplay
 * @property {() => boolean} isFirstPerson
 * @property {() => any} getViewBeforeEject
 * @property {() => boolean} isMenuPreviewCockpit
 * @property {(v: boolean) => void} setView
 * @property {() => () => void} getSyncCrtVisible
 * @property {() => void} startSortie
 * @property {(kind: string) => void} showMenu
 * @property {(id: string) => void} setLivery
 * @property {(v: number) => void} setLastTime
 * @property {boolean} DEBUG
 * @property {URLSearchParams} Q
 */

/**
 * @typedef {Object} DebriefReplayUI
 * @property {(outcome: string, st: any, res: any) => void} showDebrief
 * @property {(st: any, outcome: string) => any} computeRank
 * @property {() => void} debriefToBriefing
 * @property {(equipId?: string | null) => void} replaySortie
 * @property {(dt: number) => void} updateReplay
 * @property {boolean} replayOn
 * @property {string | null} equipId
 * @property {any} dbReplayEl
 * @property {any} el
 */

/**
 * @param {DebriefReplayDeps} deps
 * @returns {DebriefReplayUI}
 */
export function createDebriefReplay(deps) {
  const { THREE, combat, getCombatSys, getTele, EV, EV_MAX, world, getHud, sortie, sortieRecorder,
    REC_STRIDE, REC_RATE, jet, camera, EYE, groundLevel, profile, liveryById, campaign,
    getLastCampaign, getAudio, getRadioSys, getRadioReset, clearFlightInput, resetMission,
    resetPhysInterp, resetAmbient, keys, mouse, hBadge, getAppMode, setAppMode,
    setMissionId, saveMission, getSharedReplay, setSharedReplay,
    isFirstPerson, getViewBeforeEject, isMenuPreviewCockpit, setView, getSyncCrtVisible,
    startSortie, showMenu, setLivery, setLastTime, DEBUG, Q } = deps;

  /* Debrief screen ------------------------------------------------------------ */
  const debriefEl = document.getElementById('debrief');
  const dbReplay = document.getElementById('dbReplay'), dbEquip = document.getElementById('dbEquip'), dbBrief = document.getElementById('dbBrief');
  let dbEquipId = null;
  const fmtClock = s => { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const swatchCss = L => `linear-gradient(90deg, ${L.body} 0 62%, ${L.trim} 62% 100%)`;

  // Composite rank: time / damage / accuracy / objectives (100 points total).
  function computeRank(st, outcome) {
    const cl = THREE.MathUtils.clamp;
    const furball = combat.mode === 'FURBALL';
    const valid = outcome === 'CLEARED' || (furball && (st.kills || 0) >= 1);
    const killsPerMin = (st.kills || 0) / Math.max(1, Math.max(0, st.time || 0) / 60);
    const ptsTime = furball ? 30 * cl(killsPerMin / 2.5, 0, 1) : 30 * cl((900 - Math.max(0, st.time || 0)) / 600, 0, 1);
    const ptsDmg = 25 * (1 - Math.min(100, combat.maxDmg || 0) / 100);
    const gunAcc = Math.min(1, 4 * (combat.gunHitsP || 0) / Math.max(1, combat.gunRounds || 0));
    const shotsMsl = combat.mslFiredP || 0;
    const mslAcc = shotsMsl ? (combat.mslHitsP || 0) / shotsMsl : 0;
    const gunWeight = shotsMsl ? 0.5 : 1;
    const ptsAcc = 25 * (gunWeight * gunAcc + (shotsMsl ? 0.5 * mslAcc : 0));
    const aceK = combat.aceDowns || 0;
    const allStrikes = getCombatSys().strikeTargets.length > 0 && getCombatSys().strikeTargets.every(t => !t.alive);
    const traps = combat.traps || 0;
    const ptsObj = (aceK ? 8 : 0) + (allStrikes ? 6 : 0) + (traps ? 6 : 0);
    const total = ptsTime + ptsDmg + ptsAcc + ptsObj;
    let rank = total >= 85 ? 'S' : total >= 70 ? 'A' : total >= 50 ? 'B' : 'C';
    if (!valid && (rank === 'S' || rank === 'A')) rank = 'B';
    return { ptsTime, ptsDmg, ptsAcc, ptsObj, total, rank, gunAcc, mslAcc, aceK, allStrikes, traps, furball, killsPerMin };
  }

  // Tactical trace map: DOM 2D only (no WebGL programs or draw calls).
  const dbCanvas = /** @type {HTMLCanvasElement} */ (document.getElementById('dbMap')), dbCtx = dbCanvas.getContext('2d', { willReadFrequently: true });
  const DB_SIZE = 360, dbPop = new Float32Array(EV_MAX);
  let dbRAF = 0, dbStart = 0, dbView = null;
  function stopDebriefMap() { if (dbRAF) cancelAnimationFrame(dbRAF); dbRAF = 0; }
  function prepareDebriefMap() {
    const tele = getTele();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const add = (x, z) => { if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z; };
    for (let i = 0; i < tele.n; i++) add(tele.samples[i * 4], tele.samples[i * 4 + 1]);
    const marks = [];
    if (world.runway) marks.push({ x: world.runway.x, z: (world.runway.z0 + world.runway.z1) / 2, label: 'ARCHIPELAGO AFB' });
    const br = world.bridges && world.bridges[0];
    if (br) marks.push({ x: (br.a.x + br.b.x) / 2, z: (br.a.z + br.b.z) / 2, label: 'BRIDGE' });
    if (world.canyonCenter) marks.push({ x: world.canyonCenter.x, z: world.canyonCenter.z, label: 'CANYON' });
    if (combat.ally) marks.push({ x: combat.ally.pos.x, z: combat.ally.pos.z, label: 'CARRIER' });
    for (const m of marks) add(m.x, m.z);
    for (let i = 0; i < tele.ne; i++) add(tele.events[i * 4], tele.events[i * 4 + 1]);
    if (!Number.isFinite(minX)) { minX = maxX = 0; minZ = maxZ = 0; }
    const span = Math.max(200, maxX - minX, maxZ - minZ) * 1.2;   // 10 % padding on every side
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, scale = DB_SIZE / span;
    dbView = { cx, cz, scale, marks, sx: x => (x - cx) * scale + DB_SIZE / 2, sy: z => (z - cz) * scale + DB_SIZE / 2 };
    dbPop.fill(-1);
  }
  function dbIcon(type, x, y, k) {
    const c = dbCtx, s = 0.4 + 0.6 * k;
    c.save(); c.translate(x, y); c.scale(s, s); c.lineWidth = 1.5;
    if (type === EV.KILL) {
      c.strokeStyle = '#00ff66'; c.beginPath(); c.moveTo(-4, -4); c.lineTo(4, 4); c.moveTo(4, -4); c.lineTo(-4, 4); c.stroke();
    } else if (type === EV.ACE_KILL) {
      c.fillStyle = '#ffd45a'; c.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.2 : 7; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
      c.closePath(); c.fill();
    } else if (type === EV.STRIKE_KILL) {
      c.fillStyle = '#ffbf3f'; c.beginPath(); c.moveTo(0, -6); c.lineTo(6, 0); c.lineTo(0, 6); c.lineTo(-6, 0); c.closePath(); c.fill();
    } else if (type === EV.CARRIER_TRAP) {
      c.strokeStyle = '#5fe8ff'; c.beginPath(); c.moveTo(0, -6); c.lineTo(0, 5); c.moveTo(-4, -2); c.lineTo(4, -2); c.arc(0, 2, 4, 0, Math.PI); c.stroke();
    } else if (type === EV.NEAR_MISS) {
      c.strokeStyle = '#00ff66'; c.beginPath(); c.arc(0, 0, 5, 0, Math.PI * 2); c.moveTo(0, -3); c.lineTo(0, 1); c.moveTo(0, 3); c.lineTo(0, 3.5); c.stroke();
    }
    c.restore();
  }
  function drawDebriefMap() {
    const now = performance.now(), ph = THREE.MathUtils.clamp((now - dbStart) / 4000, 0, 1);
    const tele = getTele();
    const v = dbView, n = tele.n, s = tele.samples, e = tele.events, c = dbCtx;
    c.clearRect(0, 0, DB_SIZE, DB_SIZE);
    c.fillStyle = '#010a05'; c.fillRect(0, 0, DB_SIZE, DB_SIZE);
    const topo = getHud().topoCanvas;
    if (topo) {
      c.save(); c.globalAlpha = 0.35;
      c.drawImage(topo.cv, v.sx(topo.x0), v.sy(topo.z0), topo.size * v.scale, topo.size * v.scale);
      c.restore();
    }
    c.font = "10px 'Share Tech Mono', monospace"; c.textAlign = 'left'; c.textBaseline = 'middle';
    for (const m of v.marks) {
      const x = v.sx(m.x), y = v.sy(m.z);
      c.strokeStyle = '#00ff66'; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 3, 0, Math.PI * 2); c.stroke();
      c.fillStyle = '#7cdcb0'; c.fillText(m.label, x + 6, y);
    }
    let maxAlt = 1;
    for (let i = 0; i < n; i++) maxAlt = Math.max(maxAlt, s[i * 4 + 2]);
    const upto = Math.max(1, Math.floor(n * ph));
    c.lineWidth = 1.5;
    for (let i = 1; i < upto; i++) {
      const a = (i - 1) * 4, b = i * 4, br = 0.45 + 0.55 * s[b + 2] / maxAlt;
      c.strokeStyle = `rgba(0,255,102,${br.toFixed(3)})`;
      c.beginPath(); c.moveTo(v.sx(s[a]), v.sy(s[a + 1])); c.lineTo(v.sx(s[b]), v.sy(s[b + 1])); c.stroke();
    }
    if (upto > 0) {
      const o = (upto - 1) * 4;
      c.fillStyle = '#00ff66'; c.beginPath(); c.arc(v.sx(s[o]), v.sy(s[o + 1]), 3, 0, Math.PI * 2); c.fill();
    }
    const t0 = n ? s[3] : 0, t1 = n ? s[(n - 1) * 4 + 3] : 0, nowT = t0 + (t1 - t0) * ph;
    let animating = ph < 1;
    for (let i = 0; i < tele.ne; i++) {
      const o = i * 4; if (e[o + 2] > nowT) continue;
      if (dbPop[i] < 0) dbPop[i] = now;
      const age = now - dbPop[i];
      dbIcon(e[o + 3], v.sx(e[o]), v.sy(e[o + 1]), THREE.MathUtils.clamp(age / 200, 0, 1));
      if (age < 200) animating = true;
    }
    if (animating) dbRAF = requestAnimationFrame(drawDebriefMap); else dbRAF = 0;
  }
  function startDebriefMap() {
    stopDebriefMap(); prepareDebriefMap(); dbStart = performance.now();
    dbRAF = requestAnimationFrame(drawDebriefMap);
  }
  function showDebrief(outcome, st, res) {
    if (!getSharedReplay()) {
      document.getElementById('dbSubmitScore').hidden = false;
      dbReplay.textContent = '[ SORTIE AGAIN ]';
    }
    const cleared = outcome === 'CLEARED' || (outcome === 'FURBALL' && (st.kills || 0) >= 1);
    const fur = combat.mode === 'FURBALL';
    debriefEl.classList.toggle('failed', !cleared);
    document.getElementById('dbTitle').textContent = fur ? (cleared ? 'FURBALL COMPLETE' : 'FURBALL ENDED')
      : cleared ? 'SORTIE CLEARED' : 'SORTIE FAILED';
    document.getElementById('dbSub').textContent = fur
      ? `${st.kills || 0} BANDITS SPLASHED // ${fmtClock(st.time)} ON STATION`
      : cleared ? `ACE SOL-1 "CRIMSON VULTURE" DESTROYED // ${fmtClock(st.time)} ON STATION`
      : `${sortie.failReason || 'AIRCRAFT LOST'} // PHASE ${st.phase} // ${fmtClock(st.time)} ON STATION`;
    const rk = document.getElementById('dbRank');
    rk.textContent = res.rank; rk.className = 'db-rank rank-' + res.rank;
    const flags = [];
    if (res.newBest) flags.push('NEW HIGH SCORE');
    if (res.newBestRank) flags.push('NEW BEST RANK');
    if (st.brokenWing) flags.push('★ BROKEN WING');
    if (!cleared && res.rank === 'B' && profile.rankFor(st.score, true) !== 'B') flags.push('RANK CAPPED AT B — SORTIE NOT CLEARED');
    document.getElementById('dbFlags').innerHTML = flags.map(f => `<span>${f}</span>`).join('');
    const ri = st.rankInfo || computeRank(st, outcome);
    const tele = getTele();
    const evCount = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < tele.ne; i++) { const t = tele.events[i * 4 + 3]; if (t >= 1 && t <= 6) evCount[t]++; }
    const cells = [
      ['SCORE', String(st.score).padStart(6, '0')],
      ['KILLS AIR / ACE / STRIKE', `${evCount[EV.KILL]} / ${evCount[EV.ACE_KILL]} / ${evCount[EV.STRIKE_KILL]}`],
      ['DMG MAX %', Math.round(combat.maxDmg || 0) + '%'],
      ['GUN ACC %', Math.round(ri.gunAcc * 100) + '%'],
      ['MSL x/y', `${combat.mslHitsP || 0}/${combat.mslFiredP || 0}`],
      ['TRAPS / NEAR MISS', `${ri.traps} / ${evCount[EV.NEAR_MISS]}`],
      ['WINGMEN SAVED', evCount[EV.WING_SAVED]],
      ['CLEAR TIME', fmtClock(st.time)],
      ['GUNS KILLS', st.gunsKills],
      ['WINGS SEVERED', st.wingsSevered],
      ['BRIDGE THREADS', st.bridges],
      ['PEAK COMBO', 'x' + st.peak.toFixed(2).replace(/0$/, '')],
      ...(st.brokenWing ? [['BROKEN WING', '★ +2000']] : []),
      ['ACE', st.aceDown ? 'DOWN' : '—'],
      ['PTS TIME / DMG', `${ri.ptsTime.toFixed(1)} / ${ri.ptsDmg.toFixed(1)}`],
      ['PTS ACC / OBJ', `${ri.ptsAcc.toFixed(1)} / ${ri.ptsObj.toFixed(1)}`],
      ['RANK TOTAL', ri.total.toFixed(1) + ' / 100']
    ];
    if (fur) {
      cells.push(['MODE FURBALL', 'ENDLESS'], ['KILLS/MIN', ri.killsPerMin.toFixed(2)],
        ['ACE PAIRS DOWNED', Math.floor((combat.furballKills || 0) / 5)]);
    }
    document.getElementById('dbStats').innerHTML = cells.map(([k, v]) => `<div class="db-cell"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('');
    startDebriefMap();
    document.getElementById('dbWatch').hidden = sortieRecorder.frames < 20;
    const lastCampaign = getLastCampaign();
    const campHtml = lastCampaign
      ? `<div class="db-unlock">[ THEATER WAR ] +${lastCampaign.creditsEarned} CREDITS // BAL ${campaign.credits}` +
        lastCampaign.unlocked.map(u => ` // ${u.label}`).join('') +
        (campaign.data.ace.alive ? ` // ACE ESCALATION ${campaign.data.ace.escalation}/5` : ' // ACE DOWN — FOR NOW') + '</div>'
      : '';
    document.getElementById('dbUnlocks').innerHTML = res.unlocked.map(id => {
      const L = liveryById(id);
      return `<div class="db-unlock"><span class="sw" style="background:${swatchCss(L)}"></span>[ LIVERY UNLOCKED: ${L.name} ]</div>`;
    }).join('') + campHtml;
    dbEquipId = res.unlocked.length ? res.unlocked[res.unlocked.length - 1] : null;
    dbEquip.hidden = !dbEquipId;
    if (dbEquipId) dbEquip.title = `Equip ${liveryById(dbEquipId).name} and replay the sortie`;
    debriefEl.hidden = false;
    (dbEquipId ? dbEquip : dbReplay).focus({ preventScroll: true });
  }
  function replaySortie(equipId) {
    if (getAppMode() !== 'DEBRIEF') return;
    stopDebriefMap();
    if (equipId && profile.select(equipId)) setLivery(equipId);
    debriefEl.hidden = true;
    const fp = getViewBeforeEject() || isFirstPerson();
    clearFlightInput();
    resetMission();
    setAppMode('PLAY');
    getSyncCrtVisible()();
    setLastTime(performance.now());
    for (const k in keys) keys[k] = false;
    mouse.nx = 0; mouse.ny = 0;
    getAudio().init(); getAudio().resume();
    if (!(DEBUG && Q.has('bgmtrack'))) getAudio().setAuto(true);
    setView(fp);
    hBadge.style.display = 'block';
    getCombatSys().say('SORTIE RESTARTED — WEAPONS FREE', 2.4);
    getRadioSys().event('LAUNCH');
    startSortie();
  }
  // --- 3D Cinematic Replay Theater (Wave 5) -----------------------------------
  // Plays the typed-array sortie recording back over the live scene: the jet is
  // posed from the keyframes and the camera follows CHASE / COCKPIT / TOWER /
  // ORBIT coverage with play-pause, speed and timeline scrub. Esc exits.
  const replay = { on: false, t: 0, playing: true, speed: 1, cam: 0, scrubbing: false, cams: ['CHASE', 'COCKPIT', 'TOWER', 'ORBIT'] };
  const _rpP0 = new THREE.Vector3(), _rpP1 = new THREE.Vector3(), _rpQ0 = new THREE.Quaternion(), _rpQ1 = new THREE.Quaternion();
  const _rpPos = new THREE.Vector3(), _rpQuat = new THREE.Quaternion(), _rpOff = new THREE.Vector3(0, 4.4, 26), _rpEye = new THREE.Vector3();
  const dbPanelEl = document.getElementById('dbPanel'), dbReplayBar = document.getElementById('dbReplayBar');
  const dbRpScrub = /** @type {HTMLInputElement} */ (document.getElementById('dbRpScrub'));
  function replayReadFrame(i, outP, outQ) {
    const o = i * REC_STRIDE, d = sortieRecorder.data;
    outP.set(d[o], d[o + 1], d[o + 2]);
    outQ.set(d[o + 3], d[o + 4], d[o + 5], d[o + 6]);
  }
  function updateReplay(dt) {
    const dur = sortieRecorder.duration;
    if (dur <= 0) return;
    if (replay.playing) replay.t += dt * replay.speed;
    if (replay.t >= dur) replay.t = replay.t % dur;
    if (replay.scrubbing) replay.t = (Number(dbRpScrub.value) / 1000) * dur;
    else dbRpScrub.value = String(Math.round((replay.t / dur) * 1000));
    const ff = replay.t * REC_RATE;
    const i0 = Math.max(0, Math.min(sortieRecorder.frames - 2, Math.floor(ff)));
    const fr = Math.max(0, Math.min(1, ff - i0));
    replayReadFrame(i0, _rpP0, _rpQ0);
    replayReadFrame(i0 + 1, _rpP1, _rpQ1);
    _rpPos.lerpVectors(_rpP0, _rpP1, fr);
    _rpQuat.slerpQuaternions(_rpQ0, _rpQ1, fr);
    jet.visible = true;
    jet.position.copy(_rpPos); jet.quaternion.copy(_rpQuat); jet.updateMatrixWorld();
    const camModeR = replay.cams[replay.cam];
    if (camModeR === 'COCKPIT') {
      _rpEye.copy(EYE).applyQuaternion(_rpQuat);
      camera.position.copy(_rpPos).add(_rpEye);
      camera.quaternion.copy(_rpQuat);
    } else if (camModeR === 'TOWER') {
      camera.position.set(_rpPos.x + 260, groundLevel(_rpPos.x, _rpPos.z) + 45, _rpPos.z + 260);
      camera.up.set(0, 1, 0); camera.lookAt(_rpPos);
    } else if (camModeR === 'ORBIT') {
      const a = replay.t * 0.35;
      camera.position.set(_rpPos.x + Math.sin(a) * 42, _rpPos.y + 9, _rpPos.z + Math.cos(a) * 42);
      camera.up.set(0, 1, 0); camera.lookAt(_rpPos);
    } else {
      _rpEye.copy(_rpOff).applyQuaternion(_rpQuat);
      camera.position.copy(_rpPos).add(_rpEye);
      camera.up.set(0, 1, 0).applyQuaternion(_rpQuat);
      camera.lookAt(_rpPos);
    }
    camera.updateMatrixWorld();
  }
  function startReplayTheater() {
    if (sortieRecorder.frames < 20 || replay.on) return;
    replay.on = true; replay.t = 0; replay.playing = true; replay.speed = 1; replay.cam = 0;
    stopDebriefMap();
    dbPanelEl.hidden = true;
    dbReplayBar.hidden = false;
    document.getElementById('dbRpPlay').textContent = '[❚❚ PAUSE]';
    document.getElementById('dbRpSpeed').textContent = '[ 1.0x ]';
    document.getElementById('dbRpCam').textContent = '[ CAM: CHASE ]';
    if (getAudio().mfdClick) getAudio().mfdClick();
  }
  function exitReplayTheater() {
    if (!replay.on) return;
    resetPhysInterp();
    replay.on = false;
    dbPanelEl.hidden = false;
    dbReplayBar.hidden = true;
    debriefToBriefing();   // sets appMode MENU + hides debrief + resets the jet
  }
  document.getElementById('dbWatch').addEventListener('click', e => { e.stopPropagation(); startReplayTheater(); });
  document.getElementById('dbRpPlay').addEventListener('click', e => {
    e.stopPropagation();
    replay.playing = !replay.playing;
    (/** @type {HTMLElement} */ (e.currentTarget)).textContent = replay.playing ? '[❚❚ PAUSE]' : '[▶ PLAY]';
  });
  document.getElementById('dbRpSpeed').addEventListener('click', e => {
    e.stopPropagation();
    replay.speed = replay.speed >= 2 ? 0.5 : replay.speed * 2;
    (/** @type {HTMLElement} */ (e.currentTarget)).textContent = '[ ' + replay.speed.toFixed(1) + 'x ]';
  });
  document.getElementById('dbRpCam').addEventListener('click', e => {
    e.stopPropagation();
    replay.cam = (replay.cam + 1) % replay.cams.length;
    (/** @type {HTMLElement} */ (e.currentTarget)).textContent = '[ CAM: ' + replay.cams[replay.cam] + ' ]';
  });
  document.getElementById('dbRpExit').addEventListener('click', e => { e.stopPropagation(); exitReplayTheater(); });
  dbRpScrub.addEventListener('pointerdown', () => { replay.scrubbing = true; });
  addEventListener('pointerup', () => { replay.scrubbing = false; });
  addEventListener('keydown', e => { if (replay.on && e.key === 'Escape') { e.preventDefault(); exitReplayTheater(); } }, true);

  function debriefToBriefing() {
    if (getAppMode() !== 'DEBRIEF') return;
    getRadioReset()();
    getAudio().clearSortieBuffers();                              // v1.2.68: release per-sortie radio PCM on return to Standby
    clearFlightInput();
    stopDebriefMap();
    debriefEl.hidden = true;
    resetMission();
    resetAmbient();
    if (!(DEBUG && Q.has('bgmtrack'))) getAudio().setAuto(true);
    setAppMode('MENU');
    getAudio().silenceFlight();
    getAudio().resume();
    showMenu('brief');
    setView(isMenuPreviewCockpit());
  }
  document.getElementById('dbTrace').addEventListener('click', e => { e.stopPropagation(); startDebriefMap(); });
  dbReplay.addEventListener('click', e => {
    e.stopPropagation();
    const shared = getSharedReplay();
    if (shared) { setMissionId(shared.meta.mission); saveMission(shared.meta.mission); setSharedReplay(null); debriefToBriefing(); }
    else replaySortie();
  });
  dbEquip.addEventListener('click', e => { e.stopPropagation(); replaySortie(dbEquipId); });
  dbBrief.addEventListener('click', e => { e.stopPropagation(); setSharedReplay(null); debriefToBriefing(); });
  debriefEl.addEventListener('mousedown', e => e.stopPropagation());

  return {
    showDebrief, computeRank, debriefToBriefing, replaySortie, updateReplay,
    get replayOn() { return replay.on; },
    get equipId() { return dbEquipId; },
    dbReplayEl: dbReplay,
    el: debriefEl
  };
}
