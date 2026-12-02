// Cloudflare Pages Function — optional global leaderboard.
// Without the AZ_LEADERBOARD KV binding the endpoint answers 503 { offline:true }
// and the client falls back to its local personal board with no console noise.
//
// KV read-modify-write is kept deliberately simple: a per-IP rate key plus an
// in-list dedupe and a short optimistic retry absorb double-submits. Migrating
// the scoreboard to Cloudflare D1 / Durable Objects (true transactional writes)
// requires a dashboard binding change and a client feature flag — do not switch
// bindings here without updating the client and the Pages project configuration.

const ORDER = ['AIR_SUPERIORITY', 'NAVAL_BATTLE', 'CANYON_RUN', 'ACE_DUEL', 'FURBALL', 'FREE_FLIGHT', 'TRAINING'];
const MAX_ENTRIES = 50, TOP_N = 25, RATE_SECONDS = 15;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }
});

// Replay tokens from src/replay_share.js are base64url with a fixed binary header:
// [version:1][compression flag:0|1][callsign:14][mission:16] ... (min 44 bytes).
function validReplay(token) {
  if (!token) return true;
  if (typeof token !== 'string' || token.length > 2000 || !/^[A-Za-z0-9_-]+$/.test(token)) return false;
  try {
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    if (bin.length < 44) return false;
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b[0] === 1 && (b[1] === 0 || b[1] === 1);
  } catch (e) { return false; }
}

// Mission plausibility caps — stops a single mission from topping every board.
function plausible(mission, score, kills) {
  if (mission === 'ACE_DUEL') return kills <= 1 && score <= 50000;
  if (mission === 'CANYON_RUN') return kills <= 25 && score <= 150000;
  if (mission === 'AIR_SUPERIORITY' || mission === 'NAVAL_BATTLE') return kills <= 60 && score <= 250000;
  if (mission === 'FURBALL') return score <= Math.max(5000, kills * 4500);
  // Free flight / training are not combat scoreboards.
  if (mission === 'FREE_FLIGHT' || mission === 'TRAINING') return kills === 0 && score <= 10000;
  return false;
}

async function readList(kv, mission) {
  try {
    const list = JSON.parse((await kv.get(`mission:${mission}`)) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

export async function onRequest(context) {
  const { request, env } = context;
  const kv = env && env.AZ_LEADERBOARD;
  if (!kv) return json({ offline: true, entries: [] }, 503);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-AZ-Secret'
    } });
  }

  const url = new URL(request.url);

  if (request.method === 'GET') {
    const mission = (url.searchParams.get('mission') || 'AIR_SUPERIORITY').toUpperCase();
    if (!ORDER.includes(mission)) return json({ error: 'unknown mission' }, 400);
    const list = await readList(kv, mission);
    list.sort((a, b) => (b.score || 0) - (a.score || 0));
    return json({ mission, entries: list.slice(0, TOP_N) });
  }

  if (request.method === 'POST') {
    let row;
    try { row = await request.json(); } catch (e) { return json({ error: 'bad json' }, 400); }
    const mission = String(row.mission || '').toUpperCase();
    if (!ORDER.includes(mission)) return json({ error: 'unknown mission' }, 400);
    if (!['F15C', 'F22A'].includes(row.aircraft)) return json({ error: 'bad aircraft' }, 400);
    if (!/^[A-Za-z0-9_-]{2,14}$/.test(String(row.callsign || ''))) return json({ error: 'bad callsign' }, 400);
    if (!Number.isFinite(row.score) || row.score < 0 || row.score > 500000) return json({ error: 'bad score' }, 400);
    if (!Number.isFinite(row.kills) || row.kills < 0 || row.kills > 200) return json({ error: 'bad kills' }, 400);
    if (!Number.isFinite(row.timeS) || row.timeS < 10 || row.timeS > 7200) return json({ error: 'bad timeS' }, 400);
    if (!plausible(mission, row.score, row.kills)) return json({ error: 'implausible score' }, 400);
    const replay = String(row.replay || '');
    if (replay.length > 2000) return json({ error: 'replay too long' }, 400);
    if (!validReplay(replay)) return json({ error: 'bad replay token' }, 400);

    const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'local';
    const key = `rate:${ip}`;
    try {
      if (await kv.get(key)) return json({ error: 'rate limited' }, 429);
      await kv.put(key, '1', { expirationTtl: RATE_SECONDS });

      // Optimistic retry: re-read just before writing so a concurrent double-submit
      // cannot create two identical rows (KV has no compare-and-swap).
      const callsign = row.callsign, score = Math.round(row.score), kills = Math.round(row.kills), timeS = Math.round(row.timeS);
      const duplicate = list => list.some(e => e && e.callsign === callsign && e.score === score && e.timeS === timeS && (e.mission || mission) === mission);
      for (let attempt = 0; attempt < 2; attempt++) {
        const list = await readList(kv, mission);
        if (duplicate(list)) return json({ ok: true, duplicate: true });
        list.push({
          callsign, aircraft: row.aircraft, rank: String(row.rank || '—').slice(0, 2),
          score, kills, timeS, mission,
          date: String(row.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
          replay
        });
        list.sort((a, b) => (b.score || 0) - (a.score || 0));
        await kv.put(`mission:${mission}`, JSON.stringify(list.slice(0, MAX_ENTRIES)));
        return json({ ok: true });
      }
      return json({ error: 'storage error' }, 500);
    } catch (e) { return json({ error: 'storage error' }, 500); }
  }

  return json({ error: 'method not allowed' }, 405);
}
