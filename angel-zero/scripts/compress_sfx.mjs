// ANGELS ZERO — one-time startup-payload pass: lossy-encode the F-15C / F-22A
// sample banks from uncompressed WAV to 44.1 kHz MP3 (libmp3lame -q:a 5).
// Originals are copied to scratch/sfx_wav_backup/ (never committed) before the
// WAVs are removed from assets/sfx/. Safe to re-run: existing MP3s are skipped.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BACKUP = path.resolve(ROOT, '..', 'scratch', 'sfx_wav_backup');
const DIRS = [path.join(ROOT, 'assets', 'sfx', 'f15'), path.join(ROOT, 'assets', 'sfx', 'f22')];
const mb = n => (n / (1024 * 1024)).toFixed(2) + ' MB';

const wavs = [];
for (const dir of DIRS) {
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    if (name.toLowerCase().endsWith('.wav')) wavs.push(path.join(dir, name));
  }
}
if (!wavs.length) { console.log('[SFX] no .wav files left — nothing to do'); process.exit(0); }

let before = 0, after = 0, skipped = 0;
for (const wav of wavs) {
  const mp3 = wav.slice(0, -4) + '.mp3';
  const rel = path.relative(ROOT, wav);
  const bytes = fs.statSync(wav).size;
  before += bytes;
  const copy = path.join(BACKUP, rel);
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  if (!fs.existsSync(copy)) fs.copyFileSync(wav, copy);
  if (fs.existsSync(mp3) && fs.statSync(mp3).size > 0) {
    after += fs.statSync(mp3).size;
    skipped++;
    fs.unlinkSync(wav);
    continue;
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav,
    '-codec:a', 'libmp3lame', '-q:a', '5', '-ar', '44100', mp3], { stdio: 'inherit' });
  const out = fs.statSync(mp3).size;
  if (out <= 0) throw new Error('[SFX] empty MP3: ' + mp3);
  after += out;
  console.log('[SFX] ' + rel + '  ' + mb(bytes) + ' -> ' + mb(out));
  fs.unlinkSync(wav);
}
console.log('[SFX] ' + wavs.length + ' clips (' + skipped + ' already encoded), ' +
  mb(before) + ' -> ' + mb(after) + ', saved ' + mb(before - after));
console.log('[SFX] WAV originals backed up to ' + BACKUP);
