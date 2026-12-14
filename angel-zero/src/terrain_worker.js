// @ts-check
// Off-thread gunzip + height/splat/normal assembly for terrain v2 packs.
import { gunzipMaybe, assemblePack } from './terrainpack.js';

/** @type {any} */ const _self = self;
_self.onmessage = async (/** @type {any} */ ev) => {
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
    _self.postMessage({ id, ok: true, pack }, xfer);
  } catch (err) {
    _self.postMessage({ id, ok: false, err: err && err.message ? err.message : String(err) });
  }
};
