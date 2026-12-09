# ANGELS ZERO — Active Roadmap & Debug Hooks

> Build/test rules and Gitflow workflow: [`../AGENTS.md`](../AGENTS.md). Live site: https://angels-zero.pages.dev/.

## Current Baseline (`v1.2.67+`)
- **Flight & Controls:** 6-DOF aerodynamics (`src/flight.js`), `ARCADE` / `SIM` feel presets, neutral-stick PSM Cobra/Kulbit, `STICK` / `AIM` mouse modes, G-LOC (`src/gforce.js`), Gamepad & Touch (`src/input_ext.js`).
- **World & Terrain:** Baked GPU clipmap (`src/clipmap.js`, `src/terrainpack.js`, `LRU = 1` pack eviction, `src/mem.js`), streamed clutter (`src/clutter.js`), Gerstner/GGX ocean (`src/ocean.js`), dynamic weather & TOD (`src/weather.js`, `src/atmosphere.js`), Free Flight (`src/freeflight.js`).
- **Combat & Carriers:** BTT wingmen (`src/wingmen.js`), Ace BFM (`src/ace_bfm.js`), drone swarm (`src/drones.js`), swept missile proximity, Hit Stop, carrier hangar-elevator opening & catapult wheel steam (`src/carrier_deck.js`), F-15C & F-22A 3D cockpits (`src/cockpit3d.js`, `src/cockpit_f22.js`).
- **Tooling & CI:** ESLint, JSDoc `// @ts-check`, `hygiene_check.mjs`, fast `node:test` math/physics unit tests (`angel-zero/tests/unit/`), `esbuild` code-splitting (`scripts/build_dist.mjs`), Playwright `editor_test.mjs` + `smoke_test.mjs`.

## Active Engineering Backlog
- [ ] Complete modular extraction of pure subsystems out of `index.html` & `combat.js` (`< 400 line` `// @ts-check` modules with unit tests).
- [ ] Optional `theatres/` dynamic mount/unmount + sortie-scoped `audio.js` PCM buffer eviction + `smoke_test.mjs` memory-drift assertion.
- [ ] Git history / LFS binary asset slimming (optional team maintenance).

## Common `?debug` URL Flags
- `nointro`: skip standby intro; `nobgm`: mute music; `nowarm`: skip software-GL shader warmup
- `warp=s`: fast-forward sim `s` seconds and print `[ANGELS_ZERO] warp` telemetry
- `aircraft=F15C|F22A`, `mission=AIR_SUPERIORITY|NAVAL_BATTLE|CANYON_RUN|ACE_DUEL|FURBALL|FREE_FLIGHT|TRAINING`
- `at=airbase|canyon|carrier|carrierdeck|fleet|harbor|volcano|...`, `tod=DAWN|DAYLIGHT|GOLDEN_HOUR|DUSK|NIGHT`, `cockpit`, `nvg`, `psm`, `ab`, `highg`
