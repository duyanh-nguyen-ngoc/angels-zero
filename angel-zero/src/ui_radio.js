// @ts-check
// ANGELS ZERO — Tactical Voice Box DOM machine, Reactive Tactical Radio watcher & CRT waveform bars.
export function createRadioUI(THREE, deps) {
  const {
    audio, createRadioQueue, state, combat, getCombatSys, getMission, getMissionId,
    getAppMode, getFlightMode, getSimTime, getSortie, getFreeFlight, getCat, getAutoland,
    getWorld, groundLevel, carrierLive, rtbOn, D2R, FT, DEBUG, Q,
  } = deps;

  const crtBox = document.getElementById('crtBox'), activePortrait = document.getElementById('activePortrait');
  const crtTag = document.getElementById('crtTag'), crtSub = document.getElementById('crtSub');
  const crtWave = document.getElementById('crtWave');
  const crtCtx = (/** @type {HTMLCanvasElement} */ (crtWave)).getContext('2d', { willReadFrequently: true });
  activePortrait.onerror = () => { activePortrait.hidden = true; };
  const PORTRAIT = {
    'AWACS': 'assets/portraits/awacs.webp',
    'WARDEN-1': 'assets/portraits/warden1.webp',
    'WARDEN-2': 'assets/portraits/warden2.webp',
    'WARDEN-3': 'assets/portraits/warden3.webp',
    'CRIMSON-1': 'assets/portraits/crimson1.webp',
    'CRIMSON-2': 'assets/portraits/crimson2.webp',
  };
  const portraitImg = {};
  for (const k in PORTRAIT) { const im = new Image(); im.onerror = () => { portraitImg[k].failed = true; }; portraitImg[k] = im; im.src = PORTRAIT[k]; }
  const CH_PORTRAIT = { AWACS: 'AWACS', WARDEN2: 'WARDEN-2', WARDEN3: 'WARDEN-3', CRIMSON: 'CRIMSON-1' };
  let crtFallbackTimer = 0, boxHoldUntil = 0;

  function syncCrtVisible() {
    const ff = getFreeFlight();
    const m = getMission();
    crtBox.hidden = getAppMode() !== 'PLAY' || ff.active || !!(m && m.freeFlight);
  }
  function clearBox() {
    boxHoldUntil = 0;
    crtBox.classList.remove('flash', 'talk', 'fade');
    crtBox.classList.add('fade');
    crtTag.textContent = 'COMMS // STANDBY';
    crtSub.textContent = '';
    activePortrait.hidden = true; activePortrait.classList.remove('crt-on');
    crtCtx.clearRect(0, 0, 176, 40);
  }
  function setBox(slot, fallbackSecs, voiced) {
    if (voiced) boxHoldUntil = performance.now() + Math.max(2600, (slot.dur || 2.6) * 1000);
    const ch = slot.ch || 'AWACS', cfg = audio.radioCh[ch] || audio.radioCh.DEFAULT;
    crtBox.style.setProperty('--rxCol', cfg.col);
    crtTag.textContent = cfg.tag;
    crtSub.textContent = slot.text || '';
    crtBox.classList.remove('flash', 'talk', 'fade', 'idle');
    void crtBox.offsetWidth;
    crtBox.classList.add('flash');
    setTimeout(() => { if (crtBox.classList.contains('flash')) { crtBox.classList.remove('flash'); crtBox.classList.add('talk'); } }, 90);
    const key = CH_PORTRAIT[ch], entry = key && PORTRAIT[key] ? portraitImg[key] : null;
    if (entry && !entry.failed) {
      activePortrait.hidden = false; (/** @type {HTMLImageElement} */ (activePortrait)).src = PORTRAIT[key];
      void activePortrait.offsetWidth;
      activePortrait.classList.remove('crt-on'); activePortrait.classList.add('crt-on');
    } else activePortrait.hidden = true;
    clearTimeout(crtFallbackTimer);
    if (fallbackSecs) crtFallbackTimer = setTimeout(clearBox, fallbackSecs * 1000);
  }
  function onWing(text, caption, tint, _force = false, _hold = 2600) {
    const rx = audio.radio.rxState;
    if (rx === 'OPEN' || rx === 'TALK' || rx === 'TAIL' || performance.now() < boxHoldUntil) return;
    let key = String(caption || '').toUpperCase();
    if (key === 'OVERLORD' || key === 'OVERLORD-1') key = 'AWACS';
    const ch = key === 'AWACS' ? 'AWACS' : /^CRIMSON/.test(key) ? 'CRIMSON'
      : key === 'WARDEN-2' ? 'WARDEN2' : key === 'WARDEN-3' ? 'WARDEN3' : 'DEFAULT';
    setBox({ ch, text: text || '', id: '' }, Math.max(1.6, String(text || '').length * 0.055));
  }
  function radioPlay(slot) {
    setBox(slot, 0, true);
    return audio.textLineSecs(slot.line || slot);
  }
  const rq = createRadioQueue(THREE, { audio, onTx: radioPlay, onIdle: clearBox, debug: DEBUG });
  function radioEvent(ev, opts) {
    const ff = getFreeFlight();
    const m = getMission();
    if (ff.active || (m && m.freeFlight)) return false;
    return rq.say(ev, opts);
  }
  function radioReset(gap = 0) { rq.clear(gap); clearBox(); audio.stopRadio(0.08); }
  function radioPump() { rq.update(performance.now() / 1000); }

  const RX_TICK = 0.5;
  const RX_CD = {
    CAT_LAUNCH: 20, GEAR_UP: 30, SEA_SKIM: 25, LOCK: 9, FOX2: 6, GUN_HITS: 10, SPLASH: 4, SHIP_SUNK: 4, MISSILE: 5, SAM: 8,
    HULL_LOW: 20, FLARES_OUT: 15, NAVAL_WAVE: 3, BUNKER_DOWN: 10, ACE_MERGE: 60, ACE_LOW: 60, RTB_5K: 30, RTB_2K: 30, AUTOLAND: 15, WIRE: 15, WAVE_OFF: 5, AMBUSH_CLEAR: 10,
  };
  const RX_URGENT_CAT = { MISSILE: 'MISSILE', SAM: 'MISSILE', WAVE_OFF: 'MISSILE', ACE_MERGE: 'MISSILE', BUNKER_DOWN: 'MISSILE', HULL_LOW: 'DMG', FLARES_OUT: 'DMG' };
  const RXT = {
    missionId: '', phase: 0, stage: 0, altFt: 0, speedKts: 0, hpPercent: 100, targetClass: 'bandit', targetBrg: 0, targetRangeKm: 0, targetAltFt: 0,
    incoming: 0, missileBrg: 0, banditsLeft: 0, shipsLeft: 0, shipBrg: 0, threatBrg: 0, threatRangeKm: 0, aceHpPercent: 100,
  };
  const RXW = {
    acc: 0, nextOk: Object.create(null), catPh: '', gear: true, kills: 0, ships: -1, fired: 0, gunHits: 0, lock: 'NONE', incoming: 0,
    ceil: 'CLEAR', climb: false, stage: 0, rtb: false, d5: false, d2: false, al: false, traps: 0, wo: 'IDLE', hullLow: false, flares: -1,
    skimT: 0, aceMerged: false, aceLow: false, fired_n: 0, log: DEBUG && Q.has('rxradio'),
  };
  const RX_LOG = DEBUG ? [] : null;
  const _rxP = new THREE.Vector3();
  const rxBrg = p => (Math.atan2(p.x - state.position.x, -(p.z - state.position.z)) / D2R + 360) % 360;

  function rxResetWatch() {
    const cat = getCat();
    RXW.acc = 0; for (const k in RXW.nextOk) RXW.nextOk[k] = 0;
    RXW.catPh = cat.ph; RXW.gear = !!state.gearDown; RXW.kills = combat.kills || 0; RXW.ships = -1; RXW.fired = combat.playerLaunches || 0;
    RXW.gunHits = combat.gunHitsP || 0; RXW.lock = combat.lockState || 'NONE'; RXW.incoming = 0; RXW.ceil = 'CLEAR'; RXW.climb = false;
    RXW.stage = combat.stage || 0; RXW.rtb = false; RXW.d5 = false; RXW.d2 = false; RXW.al = false; RXW.traps = combat.traps || 0;
    RXW.wo = 'IDLE'; RXW.hullLow = false; RXW.flares = -1; RXW.skimT = 0; RXW.aceMerged = false; RXW.aceLow = false;
  }
  function rxTelemetry() {
    const T = RXT, P = state.position, combatSys = getCombatSys();
    T.missionId = getMissionId(); T.phase = combat.missionPhase | 0; T.stage = combat.stage | 0;
    T.altFt = (state.radalt < 120 ? Math.max(0, state.radalt) : P.y) / FT;
    T.speedKts = (state.speed || 0) * 1.94384; T.hpPercent = Math.max(0, combat.health || 0);
    const tg = combat.lockTarget || combat.designated;
    if (tg && tg.pos) {
      const k = String(tg.type || tg.kind || 'bandit');
      T.targetClass = k === 'DDG' || k === 'DESTROYER' ? 'destroyer' : k === 'CG' ? 'cruiser' : k === 'CV_FLAG' || k === 'CARRIER' ? 'carrier' : k === 'DRONE' ? 'drone' : k === 'ACE' ? 'Crimson ace' : k;
      T.targetBrg = rxBrg(tg.pos); T.targetRangeKm = tg.pos.distanceTo(P) / 1000; T.targetAltFt = tg.pos.y / FT;
    } else { T.targetClass = 'bandit'; T.targetBrg = state.heading || 0; T.targetRangeKm = 0; T.targetAltFt = P.y / FT; }
    let n = 0, md = Infinity, bandits = 0, bd = Infinity, aceHp = 100;
    for (const m of combatSys.missiles) {
      if (!m.active || !m.enemy || !m.target || !m.target.isPlayer) continue;
      n++; const d = m.mesh.position.distanceToSquared(P); if (d < md) { md = d; T.missileBrg = rxBrg(m.mesh.position); }
    }
    for (const e of combatSys.enemies) {
      if (!e.alive) continue;
      bandits++; const d = e.pos.distanceToSquared(P);
      if (d < bd) { bd = d; T.threatBrg = rxBrg(e.pos); T.threatRangeKm = Math.sqrt(d) / 1000; }
      if (e.aceFlight && e.hpMax) aceHp = Math.min(aceHp, 100 * e.hp / e.hpMax);
    }
    let ships = 0, sd = Infinity;
    for (const t of combatSys.taskForce) {
      if (!t.alive) continue;
      ships++; const d = t.pos.distanceToSquared(P); if (d < sd) { sd = d; T.shipBrg = rxBrg(t.pos); }
    }
    T.incoming = n; T.banditsLeft = bandits; T.shipsLeft = ships; T.aceHpPercent = aceHp;
    return T;
  }
  function rxFire(kind, force = false) {
    const simTime = getSimTime();
    if (!force && simTime < (RXW.nextOk[kind] || 0)) return false;
    rxTelemetry();
    const line = audio.generateReactiveLine(kind, RXT);
    if (!line) return false;
    RXW.nextOk[kind] = simTime + (RX_CD[kind] || 6);
    const urgent = line.urgent;
    const ok = rq.say(line, urgent ? { pri: 3, bypass: true, cat: RX_URGENT_CAT[kind] || 'MISSILE', ch: line.ch } : { pri: 1, cat: 'REACT', ch: line.ch });
    if (RX_LOG) { RX_LOG.push(kind + (ok ? '' : '(dropped)') + ' | ' + line.caller + ' | ' + line.text); if (RX_LOG.length > 60) RX_LOG.shift(); }
    if (RXW.log) console.log('[ANGELS_ZERO] rx', kind, ok ? 'queued' : 'dropped', line.caller, '|', line.text);
    return ok;
  }
  function sayText(caller, text, urgent) {
    const prof = audio.callsigns[caller] || audio.callsigns.AWACS;
    const line = { id: 'tx_' + caller + '_' + text.length + '_' + (text.charCodeAt(0) || 0), text, ch: prof.ch, caller, textOnly: true, urgent: !!urgent };
    return rq.say(line, urgent ? { pri: 3, bypass: true, cat: 'MISSILE', ch: prof.ch } : { pri: 2, bypass: true, cat: 'STORY', ch: prof.ch });
  }
  function P_ALT_OK() { return state.position.y - groundLevel(state.position.x, state.position.z) > 15; }
  function updateReactiveRadio(dt) {
    const sortie = getSortie();
    if (getAppMode() !== 'PLAY' || !sortie.active || getFlightMode() !== 'FLY') return;
    RXW.acc += dt;
    if (RXW.acc < RX_TICK) return;
    RXW.acc = 0;
    const T = rxTelemetry(), W = RXW, missionId = getMissionId(), cat = getCat(), autoland = getAutoland(), world = getWorld();
    if (T.incoming > W.incoming) rxFire('MISSILE');
    W.incoming = T.incoming;
    const ceilSt = combat.ceil && combat.ceil.st || 'CLEAR';
    if (missionId === 'CANYON_RUN' && ceilSt !== 'CLEAR' && W.ceil === 'CLEAR') rxFire('SAM');
    W.ceil = ceilSt;
    if (!W.hullLow && T.hpPercent < 35 && T.hpPercent > 0) { W.hullLow = true; rxFire('HULL_LOW'); }
    else if (W.hullLow && T.hpPercent > 50) W.hullLow = false;
    const fl = combat.flares | 0;
    if (W.flares > 0 && fl === 0) rxFire('FLARES_OUT');
    W.flares = fl;
    const climb = !!(combat.climb && combat.climb.on);
    if (missionId === 'CANYON_RUN' && climb && !W.climb) rxFire('BUNKER_DOWN');
    W.climb = climb;
    if (missionId === 'ACE_DUEL' && !W.aceMerged && T.banditsLeft && T.threatRangeKm < 2.2 && cat.ph !== 'HOLD') { W.aceMerged = true; rxFire('ACE_MERGE'); }
    if (missionId === 'ACE_DUEL' && !W.aceLow && T.banditsLeft && T.aceHpPercent < 35) { W.aceLow = true; rxFire('ACE_LOW'); }
    if (W.catPh !== 'AIRBORNE' && cat.ph === 'AIRBORNE' && (W.catPh === 'LAUNCH' || W.catPh === 'HOLD')) rxFire('CAT_LAUNCH');
    W.catPh = cat.ph;
    const gearDown = !!state.gearDown;
    if (W.gear && !gearDown && !state.onGround && P_ALT_OK()) rxFire('GEAR_UP');
    W.gear = gearDown;
    const overWater = groundLevel(state.position.x, state.position.z) <= 0.5;
    let nearShip = false;
    if (carrierLive()) { const ar = combat.ally.root.position; nearShip = Math.hypot(state.position.x - ar.x, state.position.z - ar.z) < 2500; }
    const skim = overWater && !nearShip && !state.onGround && !autoland.on && state.radalt < 100 * FT && state.speed > 90 && cat.ph !== 'HOLD';
    W.skimT = skim ? W.skimT + RX_TICK : 0;
    if (W.skimT >= 1) { W.skimT = -6; rxFire('SEA_SKIM'); }
    const lock = combat.lockState || 'NONE';
    if (lock === 'LOCK' && W.lock !== 'LOCK') rxFire('LOCK');
    W.lock = lock;
    const fired = combat.playerLaunches || 0;
    if (fired > W.fired) rxFire('FOX2');
    W.fired = fired;
    const hits = combat.gunHitsP || 0;
    if (hits - W.gunHits >= 3) rxFire('GUN_HITS');
    W.gunHits = hits;
    const kills = combat.kills || 0;
    if (kills > W.kills) rxFire('SPLASH');
    W.kills = kills;
    if (W.ships >= 0 && T.shipsLeft < W.ships) rxFire('SHIP_SUNK');
    W.ships = T.shipsLeft;
    if (missionId === 'NAVAL_BATTLE' && T.stage > W.stage && !rtbOn()) rxFire('NAVAL_WAVE');
    W.stage = T.stage;
    const rtb = rtbOn();
    if (!rtb) { W.d5 = W.d2 = false; }
    else {
      let d = Infinity;
      if (combat.rtb && combat.rtb.type === 'CARRIER' && carrierLive()) {
        const a = combat.ally;
        _rxP.set(0, a.deckY, a.len / 2).applyQuaternion(a.root.quaternion).add(a.root.position);
        d = Math.hypot(state.position.x - _rxP.x, state.position.z - _rxP.z);
      } else if (world.runway) {
        d = Math.hypot(state.position.x - world.runway.x, state.position.z - world.runway.z1);
      }
      const agl = state.position.y - groundLevel(state.position.x, state.position.z);
      if (!W.d5 && d < 5000 && d > 2600 && agl < 1200) { W.d5 = true; rxFire('RTB_5K'); }
      if (!W.d2 && d < 2000 && d > 400 && agl < 600) { W.d2 = true; rxFire('RTB_2K'); }
    }
    if (autoland.on && !W.al) rxFire('AUTOLAND');
    W.al = !!autoland.on;
    const traps = combat.traps || 0;
    if (traps > W.traps) rxFire('WIRE');
    W.traps = traps;
  }

  let waveLast = 0;
  function drawCrtWave(now) {
    const st = audio.radio.rxState;
    if (st !== 'OPEN' && st !== 'TALK' && st !== 'TAIL') return;
    if (now - waveLast < 33.3) return;
    waveLast = now;
    const an = audio.radioAnalyser, freq = audio.radioFreq, time = audio.radioTime;
    if (!an || !freq || !time) return;
    an.getByteFrequencyData(freq); an.getByteTimeDomainData(time);
    const cfg = audio.radioCh[(rq.cur && rq.cur.ch) || 'AWACS'] || audio.radioCh.DEFAULT;
    crtCtx.clearRect(0, 0, 176, 40);
    crtCtx.fillStyle = cfg.col;
    for (let b = 0; b < 24; b++) {
      const v = Math.max(freq[2 + b * 2], freq[3 + b * 2]);
      const hgt = Math.pow(v / 255, 0.8) * 40;
      crtCtx.fillRect(b * 7 + 1, 40 - hgt, 6, hgt);
    }
    crtCtx.globalAlpha = 0.35; crtCtx.strokeStyle = cfg.col; crtCtx.beginPath();
    for (let i = 0; i < 128; i++) { const x = i / 127 * 176, y = time[i] / 255 * 40; if (i) crtCtx.lineTo(x, y); else crtCtx.moveTo(x, y); }
    crtCtx.stroke(); crtCtx.globalAlpha = 1;
  }

  return {
    rq, syncCrtVisible, clearBox, setBox, onWing, radioPlay, radioEvent, radioReset, radioPump,
    rxResetWatch, rxTelemetry, rxFire, sayText, updateReactiveRadio, drawCrtWave, RXW, RX_LOG,
  };
}
