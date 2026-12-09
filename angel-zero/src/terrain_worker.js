// Off-thread gunzip + height/splat/normal assembly for terrain v2 packs.
import { gunzipMaybe, assemblePack } from './terrainpack.js?v=4fb73a75';

self.onmessage = async ev => {
  const { id, meta, hBuf, sBuf, hzBuf } = ev.data || {};
  try {
    const [hb, sb, hzb] = await Promise.all([
      gunzipMaybe(hBuf),
      gunzipMaybe(sBuf),
      hzBuf ? gunzipMaybe(hzBuf) : null
    ]);
    const pack = assemblePack(meta, hb, sb, hzb);
    const xfer = [pack.q.buffer, pack.splat.buffer, pack.normal.buffer];
    if (pack.hzQ) xfer.push(pack.hzQ.buffer);
    self.postMessage({ id, ok: true, pack }, xfer);
  } catch (err) {
    self.postMessage({ id, ok: false, err: err && err.message ? err.message : String(err) });
  }
};
