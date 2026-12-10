# AGENTS.md — ANGELS ZERO Engineering Rules

Canonical instructions for human & AI contributors working in `d:\tech`. Keep this file concise and strictly synced with actual repo tooling.

## Architecture & Build Stack
- **Game root:** `angel-zero/` (`index.html` + modular ES files under `angel-zero/src/`).
- **Renderer:** Self-hosted Three.js r160 under `angel-zero/vendor/three/` (no `unpkg` CDN).
- **Bundler & Stamps:** `node angel-zero/scripts/stamp_versions.mjs` hashes module `?v=` tags; `node angel-zero/scripts/build_dist.mjs` bundles `angel-zero/dist/` with `esbuild` (`splitting: true`, `terrain_worker`).
- **CI & Deploy:** `.github/workflows/smoke.yml` runs fast checks (`lint`, `typecheck`, `hygiene`, `test:unit`, `stamp_versions --check`) + Playwright `smoke_test.mjs` against `dist/`, then deploys `angel-zero/dist/` to Cloudflare Pages (`https://angels-zero.pages.dev/`) on `main`.
- **Blender assets:** `scripts/prep_f15.py`, `scripts/prep_f22.py`, `scripts/build_f22_cockpit.py`. Never hand-edit `.glb` outputs; axes are `-Z` forward, `+Y` up, `+X` right.

## Gitflow Workflow (Mandatory)
- **`main`:** Production-ready only. **Never commit or push directly to `main`.**
- **`develop`:** Integration branch. All `feature/*` branches fork from and merge (`--no-ff`) back into `develop`.
- **`release/vX.Y.Z`:** Cut from `develop` only for QA, `patchnotes.js` bump, and full test gate; merges into **both** `main` (tagged `vX.Y.Z`) and `develop`.
- **`hotfix/*`:** Cut from `main` for urgent production fixes; merges into **both** `main` (tagged) and `develop`.

## Code & AI Guardrails
1. **No New God-File Bloat:** Keep every new or extracted module under **500–800 lines** (`< 400 lines` ideal). Never dump new subsystems inline into `angel-zero/index.html` or `angel-zero/src/combat.js`; extract focused modules under `angel-zero/src/` with `// @ts-check` and JSDoc `@typedef` types.
2. **Zero Per-Frame Heap Allocations:** Inside `update`, `tick`, `draw`, or physics loops, never allocate `new THREE.Vector3()`, `new THREE.Quaternion()`, `.clone()`, `[]`, or `{}` literals—reuse module-scope scratch objects and typed arrays.
3. **Shader & Canvas Rules:**
   - Every custom `ShaderMaterial` must include the 4 `logdepthbuf` chunks (`#include <logdepthbuf_pars_vertex>`, `#include <logdepthbuf_vertex>`, `#include <logdepthbuf_pars_fragment>`, `#include <logdepthbuf_fragment>`).
   - Live `<canvas>` textures must pass `{ willReadFrequently: true }`.
   - Never use non-zero `shadowBlur` in `angel-zero/src/hud.js` (use `labelText()`).
4. **File Safety & Hygiene:**
   - Never rewrite source files with PowerShell `Get-Content` / `Set-Content` (it corrupts UTF-8 em dashes).
   - Never mention "Ace Combat" anywhere in code, comments, UI, or commit messages.
   - Never commit `docs/context/`, `scratch/`, or `*.log`.
5. **Incremental `// @ts-check` (opt-in):** `jsconfig.json` keeps `"checkJs": false`. Any contributor modifying an existing `angel-zero/src/*.js` file, or creating a new module there, must enable `// @ts-check` at the top of the file and resolve its type errors (`npm.cmd run typecheck` exits 0) before merging.
6. **Hygiene Gate (`angel-zero/scripts/hygiene_check.mjs`):** every 3D `THREE.ShaderMaterial` must carry all 4 `logdepthbuf` chunks (only explicitly allow-listed 2D screen-space shaders exempted), and the God-files `angel-zero/index.html` / `angel-zero/src/combat.js` are ratchet-capped via `MAX_LINES` with zero slack — extract a module under `angel-zero/src/` instead of growing them, and lower the cap whenever lines are removed.

## Verification Before Merging
```powershell
npm run lint
npm run typecheck
npm run hygiene
npm run test:unit
npm run build
npm run test:editor
npm run test:smoke
```
Prepend a concise `PATCH_NOTES[0]` entry in `angel-zero/src/patchnotes.js` on releases, and run `node angel-zero/scripts/stamp_versions.mjs` whenever any `src/*.js` file changes.
