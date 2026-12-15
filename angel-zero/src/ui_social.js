// @ts-check
// ANGELS ZERO — Social loop (shareable replay links + DOM-safe leaderboard) & Pilot Save/Cloud Sync UI.
export function createSocialUI(deps) {
  const {
    getMissionId, setMissionId, getAircraftId, getCombat, getSortie, setAppMode,
    sortieStats, getTele, EV, MISSIONS, computeRank, showDebrief, dbReplay, dbSubmitScore,
    onRefresh, encodeReplay, decodeReplay, buildReplayUrl, submitScore, fetchLeaderboard,
    exportPilotCode, importPilotCode, collectPilotSnapshot, applyPilotSnapshot,
    isSyncEnabled, setSyncEnabled, syncNow, getSyncId, setSyncId, setRefreshCallback, DEBUG,
  } = deps;

  const dbCallsign = /** @type {HTMLInputElement} */ (document.getElementById('dbCallsign'));
  const dbSocialMsg = document.getElementById('dbSocialMsg');
  const lbOverlay = document.getElementById('lbOverlay');
  let sharedReplay = null;
  try { dbCallsign.value = localStorage.getItem('az_callsign') || 'WARDEN-1'; } catch (_e) { dbCallsign.value = 'WARDEN-1'; }
  dbCallsign.addEventListener('change', () => {
    dbCallsign.value = (dbCallsign.value.toUpperCase().replace(/[^A-Z0-9\-_]/g, '') || 'WARDEN-1').slice(0, 14);
    try { localStorage.setItem('az_callsign', dbCallsign.value); } catch (_e) { /* storage unavailable */ }
  });
  async function flashSocial(text) {
    dbSocialMsg.textContent = text;
    await new Promise(r => setTimeout(r, 2500));
    if (dbSocialMsg.textContent === text) dbSocialMsg.textContent = '';
  }
  document.getElementById('dbShareBtn').addEventListener('click', async e => {
    e.stopPropagation();
    try {
      const st = sortieStats(), tele = getTele();
      const pts = [];
      for (let i = 0; i < tele.n; i++) pts.push({ x: tele.samples[i * 4], z: tele.samples[i * 4 + 1] });
      const evs = [];
      for (let i = 0; i < tele.ne; i++) {
        const o = i * 4;
        const kind = ['KILL', 'ACE', 'STRIKE', 'TRAP', 'MISS'][Math.max(0, Math.min(4, Math.round(tele.events[o + 3]) - 1))] || 'KILL';
        evs.push({ kind, x: tele.events[o], z: tele.events[o + 1], t: tele.events[o + 2] });
      }
      const combat = getCombat();
      const token = await encodeReplay({
        callsign: dbCallsign.value || 'WARDEN-1',
        mission: getMissionId(),
        aircraft: getAircraftId(),
        rank: document.getElementById('dbRank').textContent,
        score: st.score,
        kills: st.kills,
        timeS: st.time,
        outcome: combat.mode === 'FURBALL' ? 'FURBALL' : 'CLEARED',
      }, pts, evs);
      const url = buildReplayUrl(token);
      try { await navigator.clipboard.writeText(url); flashSocial('COPIED REPLAY LINK!'); }
      catch (_err) { window.prompt('COPY REPLAY LINK:', url); }
      if (DEBUG) console.log('[ANGELS_ZERO] replay link', url);
    } catch (_err) { flashSocial('SHARE FAILED'); }
  });
  document.getElementById('dbSubmitScore').addEventListener('click', async e => {
    e.stopPropagation();
    const sortie = getSortie();
    if (!sortie.active && !sharedReplay) { flashSocial('NO SORTIE TO SUBMIT'); return; }
    const st = sortieStats();
    const res = await submitScore({
      callsign: dbCallsign.value || 'WARDEN-1',
      mission: getMissionId(),
      aircraft: getAircraftId(),
      rank: document.getElementById('dbRank').textContent,
      score: st.score,
      kills: st.kills,
      timeS: st.time,
      replay: '',
    });
    flashSocial(res.ok ? 'SCORE SUBMITTED!' : 'SAVED TO LOCAL BOARD');
  });
  function closeBoard() { lbOverlay.hidden = true; }
  document.getElementById('lbClose').addEventListener('click', e => { e.stopPropagation(); closeBoard(); });
  lbOverlay.addEventListener('click', e => { if (e.target === lbOverlay) closeBoard(); });
  document.getElementById('dbBoardBtn').addEventListener('click', async e => {
    e.stopPropagation();
    const mid = getMissionId();
    lbOverlay.hidden = false;
    document.getElementById('lbTitle').textContent = '[ LEADERBOARD // ' + mid + ' ]';
    const rows = document.getElementById('lbRows');
    rows.textContent = 'LOADING…';
    const list = await fetchLeaderboard(mid);
    // DOM-safe: leaderboard rows come from a public KV store, never from innerHTML.
    rows.replaceChildren();
    if (!list.length) {
      const empty = document.createElement('div');
      empty.textContent = 'NO SCORES YET — BE THE FIRST.';
      rows.appendChild(empty);
    } else {
      for (let i = 0; i < list.length; i++) {
        const r = list[i], row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:10px;border-bottom:1px solid rgba(82,255,156,.18);padding:3px 0';
        const cell = (text, style) => { const s = document.createElement('span'); s.textContent = text; if (style) s.style.cssText = style; row.appendChild(s); };
        cell(String(i + 1).padStart(2, '0'));
        cell(String(r.callsign ?? ''), 'flex:1');
        cell(r.aircraft === 'F22A' ? 'F-22A' : 'F-15C');
        cell(String(r.rank ?? ''));
        cell(String(r.score ?? 0));
        cell(`${r.kills ?? 0} K`);
        if (r.replay) {
          const watch = document.createElement('button');
          watch.type = 'button'; watch.className = 'lbWatch'; watch.textContent = 'WATCH';
          watch.addEventListener('click', async () => {
            const decoded = await decodeReplay(r.replay);
            if (decoded) { lbOverlay.hidden = true; openSharedReplay(decoded); }
          });
          row.appendChild(watch);
        }
        rows.appendChild(row);
      }
    }
  });

  /** Open a decoded shared replay directly into the debrief trace map. */
  function openSharedReplay(r) {
    if (!r || !r.meta) return;
    sharedReplay = r;
    const m = r.meta;
    if (MISSIONS[m.mission]) setMissionId(m.mission);
    const evs = r.events.map(ev => ({
      x: ev.x, z: ev.z, t: ev.t,
      type: ({ KILL: EV.KILL, ACE: EV.ACE_KILL, STRIKE: EV.STRIKE_KILL, TRAP: EV.CARRIER_TRAP, MISS: EV.NEAR_MISS })[ev.kind] || EV.KILL,
    }));
    getTele().load(r.trace, evs);
    const st = {
      score: m.score, kills: m.kills, gunsKills: 0, wingsSevered: 0, bridges: 0, aceDown: false,
      peak: 1, time: m.timeS, phase: 1, brokenWing: false,
      rankInfo: computeRank({ score: m.score, kills: m.kills, time: m.timeS }, m.outcome),
    };
    const res = { rank: m.rank, unlocked: [], newBest: false, newBestRank: false };
    setAppMode('DEBRIEF');
    showDebrief(m.outcome === 'FAILED' ? 'FAILED' : 'CLEARED', st, res);
    document.getElementById('dbTitle').textContent = 'SHARED REPLAY // ' + m.callsign;
    document.getElementById('dbSub').textContent = `${m.mission} // ${m.aircraft === 'F22A' ? 'F-22A RAPTOR' : 'F-15C EAGLE'} // ${m.score} PTS // ${m.kills} KILLS`;
    dbReplay.textContent = '[ FLY THIS MISSION ]';
    dbSubmitScore.hidden = true;
  }

  /* ---- Pilot Save & Cloud Sync ---- */
  setRefreshCallback(onRefresh);
  const psMsg = document.getElementById('psMsg');
  function psFlash(text) {
    psMsg.textContent = text;
    setTimeout(() => { if (psMsg.textContent === text) psMsg.textContent = ''; }, 2500);
  }
  for (const el of [document.getElementById('psCodeInput')]) {
    el.addEventListener('mousedown', e => e.stopPropagation());
    el.addEventListener('keydown', e => e.stopPropagation());
    el.addEventListener('keyup', e => e.stopPropagation());
  }
  document.getElementById('psSyncId').textContent = 'SYNC ID: ' + getSyncId();
  const psSyncEnabled = /** @type {HTMLInputElement} */ (document.getElementById('psSyncEnabled'));
  psSyncEnabled.checked = isSyncEnabled();
  psSyncEnabled.addEventListener('change', e => {
    const on = (/** @type {HTMLInputElement} */ (e.target)).checked;
    setSyncEnabled(on);
    psFlash(on ? 'AUTO SYNC ON' : 'AUTO SYNC OFF');
  });
  document.getElementById('psCopyCode').addEventListener('click', async e => {
    e.stopPropagation();
    const code = await exportPilotCode();
    try { await navigator.clipboard.writeText(code); psFlash('COPIED!'); }
    catch (_err) { window.prompt('COPY PILOT CODE:', code); }
  });
  document.getElementById('psRestoreCode').addEventListener('click', async e => {
    e.stopPropagation();
    const res = await importPilotCode((/** @type {HTMLInputElement} */ (document.getElementById('psCodeInput'))).value);
    psFlash(res.ok ? 'RESTORED ' + res.keys + ' KEYS' : 'FAILED: ' + (res.reason || 'invalid'));
  });
  document.getElementById('psExportJson').addEventListener('click', e => {
    e.stopPropagation();
    const blob = new Blob([JSON.stringify(collectPilotSnapshot(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'angels-zero-pilot.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    psFlash('EXPORTED .JSON');
  });
  const psFile = document.createElement('input');
  psFile.type = 'file'; psFile.accept = '.json,application/json'; psFile.style.display = 'none';
  document.body.appendChild(psFile);
  psFile.addEventListener('change', async () => {
    const f = psFile.files && psFile.files[0];
    if (!f) return;
    try {
      const res = applyPilotSnapshot(JSON.parse(await f.text()));
      psFlash(res.ok ? 'IMPORTED ' + res.keys + ' KEYS' : 'FAILED: ' + (res.reason || 'invalid'));
    } catch (_err) { psFlash('INVALID FILE'); }
    psFile.value = '';
  });
  document.getElementById('psImportJson').addEventListener('click', e => { e.stopPropagation(); psFile.click(); });
  document.getElementById('psSyncNow').addEventListener('click', async e => {
    e.stopPropagation();
    psFlash('SYNCING…');
    const res = await syncNow();
    document.getElementById('psSyncId').textContent = 'SYNC ID: ' + getSyncId();
    psFlash(res.ok ? 'SYNC COMPLETE' : (res.offline ? 'OFFLINE — LOCAL ONLY' : 'SYNC UNAVAILABLE'));
  });
  document.getElementById('psLinkId').addEventListener('click', e => {
    e.stopPropagation();
    const id = window.prompt('ENTER PILOT SYNC ID (AZ-XXXX-XXXX):', getSyncId());
    if (id && setSyncId(id)) {
      document.getElementById('psSyncId').textContent = 'SYNC ID: ' + getSyncId();
      psFlash('ID LINKED');
    } else if (id) psFlash('INVALID ID');
  });

  return {
    openSharedReplay,
    closeBoard,
    get sharedReplay() { return sharedReplay; },
    setSharedReplay(v) { sharedReplay = v; },
  };
}
