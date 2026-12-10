# AGENTS.md — `angel-zero/`

All engineering, Gitflow, shader, zero-allocation, and verification rules live in the canonical root [`../AGENTS.md`](../AGENTS.md).
See [`PLAN.md`](PLAN.md) for the active roadmap and `?debug` URL hooks.

Mirror of the root guardrails that apply inside this directory (keep 100% in sync with `../AGENTS.md`):

- **Incremental `// @ts-check` (opt-in):** `jsconfig.json` keeps `"checkJs": false`. Any contributor modifying an existing `angel-zero/src/*.js` file, or creating a new module there, must enable `// @ts-check` at the top of the file and resolve its type errors (`npm.cmd run typecheck` exits 0) before merging.
- **Hygiene gate (`scripts/hygiene_check.mjs`):** every 3D `THREE.ShaderMaterial` must carry all 4 `logdepthbuf` chunks (only explicitly allow-listed 2D screen-space shaders exempted), and the God-files `angel-zero/index.html` / `angel-zero/src/combat.js` are ratchet-capped via `MAX_LINES` with zero slack — extract a module under `angel-zero/src/` instead of growing them, and lower the cap whenever lines are removed.
