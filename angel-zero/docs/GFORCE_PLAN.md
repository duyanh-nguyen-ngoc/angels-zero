# ANGELS ZERO — Realistic G-Force System: Implementation Plan

Status: **PLAN ONLY**. No code has been changed. Audited against `main` @ `69d04c0` (v1.2.29).
Line numbers are as of that commit. Another agent may be editing concurrently, so re-grep before you edit.

> **Key finding:** ANGELS ZERO already has a first-generation G system. It has a scalar `gLoad`, a `gStrain` accumulator, G-LOC with a wake phase, a G post-pass, a head spring, and an audio heartbeat, breathing and tinnitus. This plan therefore **replaces and consolidates** that system rather than bolting a second one alongside it. Every existing consumer keeps working through back-compat aliases until it is migrated.

---

## 1. Codebase Audit

### 1.1 Frame loop and sim step (`angel-zero/index.html`)
| What | Where | Notes |
|---|---|---|
| `animate()` | `index.html:6760` | `dt = min(real, 0.05)` (`:6764`); `sdt = dt * timeScale` (`:6768`) |
| `stepSim(sdt)` | `index.html:6639`, called `:6772` | **Variable step, not fixed.** Slow-mo scales `sdt`; there is no accumulator. |
| `updatePhysics` wrapper | `index.html:3930` → `src/flight.js:7` | `createFlightPhysics(THREE, env)` is built at `index.html:7039`; the env destructure is `flight.js:5` |
| Debug `gforce=G:s` hook | `index.html:1396-1397`, `:6658-6663` | Holds a commanded load: it drives the stick at `flight.js:180-183` and overrides `gLoad` at `:443` |
| VWS OVER G | `index.html:6728` | Hard-coded `gLoad > 9` for 0.3 s |
| `updateCameraAndVisuals(sdt)` | `index.html:4282`, called `:6775` | Runs after `stepSim` |
| `updateAudio()` | `index.html:5055`; the G fields are at `:5080-5082` | Builds the `audio.update({...})` object every frame |
| `nvg.render(...)` | `index.html:6783` | Owns the frame render |
| `hud.draw()` | `index.html:6801` | Runs after the render |
| `window.__az.gState` | `index.html:6862` | Debug snapshot (`G`, `S`, `pilotK`, `gloc`, `neg`, `gPeak`, `head`) |
| `[ANGELS_ZERO] warp` gloc JSON | `index.html:6566` | Logs `G`, `S`, `pilotK`, `gloc`, `neg`, `bpm`, `lp`, `filter` |

### 1.2 Shared state
- `combat` lives at `index.html:1309`. The stores are `combat.missiles` and `combat.bombs`, read through `storeCounts()` at `:1330`. `aircraftMass()` at `:1331` is `17600 + 85·msl + 230·bomb`.
- `state` lives at `index.html:1339-1351`:
  - `position`, `velocity`, `quaternion`
  - `gLoad`, `gStrain`, `negGStrain`, `gHoldT`, `glocT`, `glocWakeT`, `gPeak`, `gNeg`, `gPushPull`, `gSmooth`, `pilotK`
  - `fuel: 13455` lb internal, `alpha`, `ctl`, `highG`, `psm`
- The G constants are at `index.html:1378-1383`: `G_ONSET 5.0`, `G_RATE_*`, `GLOC_T 6.0`, `GLOC_WAKE_S`, `GNEG_*`, `PILOTK_*`.
- The `AIRCRAFT` registry is at `index.html:1262-1270` (F15C / F22A). Each entry carries per-aircraft factors, including `tipY`, the wingtip y-band that `:5907` uses to find the tip vertex.
- **Naming collisions to avoid:** `gforce` is already the debug-hold object (`:1396`) and `gfx` is the graphics state. Name the new instance **`gsys`**.

### 1.3 Flight physics (`src/flight.js`)
| What | Line |
|---|---|
| High-G gate: Shift or `?highg` plus pull > 0.6 | `flight.js:46`, `:185-186` |
| `pilotK` from `gStrain` (G-LOC → 0) | `:187-188` |
| Store inertia | `:196-200` |
| FCS G limit: `gMax = psm ? 12 : highG ? 9 : 7.5`; `nCmd *= pilotK` | `:210-213` |
| Roll authority × `pilotK` | `:293` |
| Velocity integration from `_force` | `:404-411` |
| **AoA coupling rotates `velocity` toward the nose with no force** | `:416-424` |
| Current G: `gFelt = (_force·up + W·up.y)/W`, low-passed at 14/s | `:437-439` |
| Physiology block: strain, G-LOC, wake, push-pull, neg-G | `:441-482` |
| Position integration | `:483` |

> **Implication:** `gFelt` ignores the centripetal acceleration that the AoA coupling adds. A Δv/dt measurement will read slightly higher in hard pulls and much higher in PSM. That is more physical, but it will shift tuning (see §6).

### 1.4 Cameras
- **Cockpit (F-15C):** `cockpit.update(...)` at `index.html:4358`. The camera is owned by `src/cockpit3d.js:1226-1270`:
  - G slump on pitch: `:1243-1245`
  - G compression `-0.07·smooth(gLoad,1.2,9)` and rate sway into `head.off`: `:1251-1256`
  - Free-look read: `:1261`
  - `Math.random()` vibration: `:1264`
  - Camera write: `:1269-1270`
  - OVER G and OXYGEN caution lights keyed to `gLoad > 8.6` and `gStrain`: `:1139-1140`
- **Cockpit (F-22A):** `src/cockpit_f22.js:468-486` duplicates the same head logic.
- **Second head spring:** `updateHeadG(dt)` at `index.html:4256-4272` is applied at `:4452-4459` on top of whichever camera is active.
  - **Bug:** `step(v, vel, target)` never writes `vel` back to `head.vy/vz/vr`. The "spring" is therefore a slow first-order lag with no oscillation.
- **NOSE cam:** `index.html:4359-4375`. It has random vibration above 4 G and a FOV squeeze driven by `gLoad`.
- **Chase cam:** `index.html:4376-4419`. A spring offset, with the FOV tightened by 6° when `highG` (`:4408`).
- **Global buffet:** `index.html:4659-4662` applies `Math.random()` rotation in every view, driven by AoA and G.
- **Free look:** `src/freelook.js`. Constants are `SENS 0.0042` and `FOLLOW 22` (`:29-30`); the target comes from `movementX/Y` (`:95-96`); the spring is in `update` (`:114-131`). There is no G scaling.

### 1.5 Render path (`src/nvg.js`)
- `createNVG` is built at `index.html:5182` with `{ EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass }`, imported at `:936-938`. **An EffectComposer and bloom already exist.**
- The composer chain (`nvg.js:143-258`) is:
  1. `RenderPass` (HalfFloat RT with a depth texture)
  2. `rayPass`
  3. `distortPass`
  4. `UnrealBloomPass` (¼ res)
  5. `OutputPass`
  6. `gradePass` (`:184-256`; it already has a `uAspect` uniform)
  7. **`gPass`** (`:257-258`)
- **The existing `gPass`:**
  - Uniforms are at `:274-277` and the fragment shader at `:279-294`. It handles desat, contrast, a tunnel, a pulse, black and red.
  - **Its radial distance is not aspect-corrected** (`vec2(1.0,1.0)` at `:288`).
  - `setG(o)` at `:298-305` enables the pass only when active. It uses `Object.keys(u).forEach`, which **allocates an array every frame**.
- **NVG path:** `nvg.js:424-440`. A second `gMat` copy renders through `gRT` after the phosphor composite.
- **LOW graphics:** `nvg.setPostEnabled(!low)` at `index.html:5255` → `nvg.js:400` calls `renderer.render` directly. **No G pass runs.**
- **Triple-stacked greyout today:**
  - A CSS `filter: saturate() brightness()` on the canvas (`index.html:4634-4639`), always applied
  - `nvg.setG` (`:4640-4657`)
  - The HUD canvas vignette `drawGLoc` (`hud.js:2880-2913`), which allocates two `CanvasGradient`s per frame
- `state.glocWakeT` is decremented in the camera stage (`index.html:4658`), not in physics.

### 1.6 HUD (`src/hud.js`)
- G / AOA readout: `hud.js:1458-1459` (warning colour above 7.5 G). Pitch-ladder G term and `maxG`: `:228-234`.
- Strain dimming and jitter of the HUD: `:2461-2467`. It keys off `gStrain > 0.85` and `glocT`.
- `drawGLoc`: `:2880-2913`. It draws the tunnel, grey haze, heartbeat dim, redout, the `[ G-LOC WARNING ]` banner (`gStrain > 0.72`) and a big `x.x G` above 8 G.

### 1.7 Audio (`src/audio.js`)
- The header (`:5-6`) lists buffet, G-strain breathing, heartbeat and the over-G chime.
- Samples: `buffet`, `breath`, `chime` (`:92`), `f15StallBuffet` (`:95`). The buffet and breath loops are at `:1125-1131` (**bug:** `N.breathGain` for `gloc_breathing_heartbeat.mp3` is initialized to `gain(0)` and never ramped anywhere in `update()`, so the recorded breathing sample is permanently muted).
- Body bus: breath band-pass envelope, gasp, G-suit hiss (`:230-253`).
- Slipstream and AoA buffet bus: 140-360 Hz band-pass (`:525-535`). A low hull rumble lowpass exists only for spray (`:479`).
- VWS: `OVER_G` priority and cooldown (`:1159-1163`), with the Betty sample `f15BettyOverG` (`:1177`).
- `gasp()`: `:1221`. `breathCycle()`: `:1255` (creates an oscillator per cycle, currently never called). Procedural `heartbeat()`: `:1272`.
- **G mix in `update()`, `:2231-2299`:**
  - Tunnel lowpass from `gStrain`
  - AGSM breath: a 3 s cycle from 4 G
  - G-suit hiss at ≥ 4 G
  - Heartbeat: 110→165 BPM, from `gStrain > 0.25`
  - Tinnitus
  - `glocWarn` chime
  - Exposes `N.gmix` (including `beatPhase`, which the post-pass pulse uses)

### 1.8 Control surfaces and GLB hierarchy
- `src/surfaces.js:28-34` traverses `userData.hinge_kind`, and `:64-90` rotates each `Ctrl_*` about its hinge. `surfaces.update` is called at `index.html:4624-4626`.
- `scripts/prep_f15.py:372-378` re-parents **every mesh flat under the `Airframe` empty**.
  - The wings are not separate nodes; they are inside the merged `F15_Object_*` meshes.
  - `Pylon_*` origins are moved to their bounds centre (`:731-746`). Each pylon is an individually transformable node, visible while loaded and hidden at launch.
- **Consequence:** pylon droop can be done per node. Wingtip flex needs vertex displacement (`onBeforeCompile`), because there is no wing node to rotate.

### 1.9 VFX
- `vfx.update(dt, now, state, ...)` is called at `index.html:4559`. It reads `state.gLoad` and `state.alpha` directly for the wing vapor, LEX vortices and vapor shells (`vfx.js:443`, `:485-626`).
- Keeping `state.gLoad` as an alias means no VFX change is required.

### 1.10 Keybinds (for the AGSM decision)
The flight keys are almost fully allocated (`index.html:3543-3610`):

| Key | Binding |
|---|---|
| W, S, A, D, Q, E | Throttle and yaw axes |
| **Shift** | High-G |
| Ctrl | — |
| Arrows | — |
| F | Gun |
| M | Missile |
| R | Weapon |
| Z / X | Chaff / flares |
| J | ECM |
| L | — |
| G | Wing order |
| B | Brake |
| U | Cruise |
| C | Designate |
| T | Padlock |
| Y | — |
| N | NVG |
| K | Music |
| V | Roll |
| P | Eject |
| O | — |
| H / Esc | Pause |
| Space | View |
| Alt / MMB | Free look |
| `,` `.` `/` | Music |
| Shift+C | Photo |

There is also gamepad mapping in `src/input_ext.js`.

---

## 2. Architecture & Data Flow

### 2.1 New modules
| File | Contents |
|---|---|
| `src/gforce.js` | `createGForce(THREE, env)` → `gsys`. Holds the 3-axis G measurement, the structural limit, the pilot physiology state machine, the AGSM automaton, the head spring-damper, the post-pass uniform packer and the audio mix packer. All scratch objects are pre-allocated, and the module owns no DOM or GL resources. |
| `src/gforceShader.js` | `export const GForceShader = { uniforms(), vertexShader, fragmentShader }`. It is a ShaderPass-compatible greyout, tunnel and redout shader, consumed by `nvg.js` both as the composer `gPass` and as the NVG-path `gMat`. |

### 2.2 Changes to existing files
| File | Change |
|---|---|
| `index.html` | <ul><li>Import and construct `gsys` before `createFlightPhysics`, then pass it into the flight env.</li><li>Add `AC.gMaxClean` and `AC.gMaxHeavy` to `AIRCRAFT`.</li><li>Call `gsys.resetVelocity()` at every velocity discontinuity (§6).</li><li>Replace `updateHeadG` and its apply block (`:4256-4272`, `:4452-4459`).</li><li>Replace the CSS filter and `nvg.setG` packing (`:4634-4658`) with `nvg.setG(gsys.post(view))`.</li><li>Feed `gsys.audio` fields into `audio.update` (`:5080-5082`).</li><li>Make the VWS over-G (`:6728`) use `gsys.isOverG`.</li><li>Add the new debug hooks; replace the `__az.gState` snapshot; add a `gsys` line to the `warp` log.</li></ul> |
| `src/flight.js` | <ul><li>Replace `:437-482` with `gsys.tick(dt, ctx)`.</li><li>Feed `pilotK` from `gsys`.</li><li>Change the FCS limit `:210` to `min(gsys.maxStructuralG, highG ? 9 : 7.5)`; PSM stays unlimited, so over-G is possible.</li><li>Remove the G constants from the destructure once they are unused.</li></ul> |
| `src/nvg.js` | <ul><li>Swap `gUniforms/gFrag` for `GForceShader`.</li><li>Keep `uAspect` in sync in `setSize` (`:381-396`).</li><li>Rewrite `setG` to assign fields explicitly, without `Object.keys`.</li><li>Expose `get gPassLive()`, true when the composer is in use or the NVG path is active.</li></ul> |
| `src/cockpit3d.js`, `src/cockpit_f22.js` | <ul><li>Delete the G compression and G slump terms.</li><li>Add `S.gHead` (jet-frame metres) to `_offT`.</li><li>Replace `Math.random()` vibration with the `gsys` deterministic buffet.</li><li>Caution lights read `isOverG` and `perfusion`.</li></ul> |
| `src/freelook.js` | Add an optional `env.lookScale()` multiplier on `SENS` and `FOLLOW`; free look is disabled while `glocT > 0`. |
| `src/hud.js` | <ul><li>`drawGLoc` keeps only its text (the banner and the big G) whenever `A.gPassLive()`; its gradients become a LOW-graphics fallback.</li><li>The G readout shows a structural-limit caret and flashes on `isOverG`.</li></ul> |
| `src/audio.js` | Drive the existing G mix from `perfusion`, `stamina`, `agsm` and `buffet`. Add a low-pass buffet rumble and a pre-allocated over-G warble. |
| `src/surfaces.js` (Phase 6) | Add an optional `flex(gZ)` for `Pylon_*` droop. |
| `PLAN.md`, `src/patchnotes.js` | Follow the pre-push checklist every phase. |

### 2.3 State contract
`gsys` owns one object, published as **`state.gf`**: it is created once and mutated in place, and **no consumer allocates**.

```js
state.gf = {
  // --- measurement (gforce.tick, sim step) ---
  gX: 0, gY: 0, gZ: 1,          // body-frame load factors (G). gZ +up (eyeballs-down), gY +fwd accel
                                // (eyeballs-in), gX +right. Low-passed (tau 0.06 s).
  gZRaw: 1,                     // unfiltered gZ (debug)
  onset: 0,                     // d(gZ)/dt, G/s (filtered), drives rapid-onset penalty
  maxStructuralG: 9, minStructuralG: -3,
  isOverG: false, overGT: 0, overGCount: 0, overGPeak: 0,
  // --- physiology ---
  stamina: 1,                   // 0..1
  perfusion: 1,                 // 0..1.5, baseline 1
  tolerance: 4.2,               // current +Gz tolerance (G)
  agsm: 0,                      // 0..1 strain level (auto with onset delay)
  suit: 0,                      // 0..1 G-suit inflation
  phase: 'NORMAL',              // NORMAL | GREYOUT | GLOC | WAKE | REDOUT
  glocT: 0, wakeT: 0,
  greyout: 0, tunnel: 0, redout: 0, blackout: 0,   // 0..1 visual drives
  pilotK: 1,                    // control authority 0..1
  lookScale: 1,                 // free-look multiplier 1 -> 0.2
  // --- head rig (camera stage) ---
  head: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, pitch: 0, bx: 0, by: 0 }, // m / rad (jet frame), buffet rad
  buffet: 0                     // 0..1 airframe buffet (camera, audio)
};
```

**Back-compat aliases.** `gsys.tick` writes these at the end of every tick, so the HUD, vfx, cockpits, telemetry and the debug logs keep working unchanged:

| Alias | Value |
|---|---|
| `state.gLoad` | `gf.gZ` |
| `state.gStrain` | `clamp((1 − perfusion)/0.75, 0, 1)`. Perfusion 1.0→0, 0.70→0.40, 0.46→0.72 (old warning), 0.25→1.0 (G-LOC). |
| `state.glocT` | `gf.glocT` |
| `state.glocWakeT` | `gf.wakeT` |
| `state.gNeg` and `state.negGStrain` | `clamp((perfusion − 1)/0.45, 0, 1)` |
| `state.pilotK` | `gf.pilotK` |
| `state.gPeak` | Max `gStrain` since the last unload |

**Producers and consumers:**

```
flight.js updatePhysics(sdt) ── velocity final ──► gsys.tick(sdt, ctx)
                                                    │ writes state.gf + aliases
            ┌───────────────────────┬───────────────┼──────────────────┬───────────────────────┐
            ▼                       ▼               ▼                  ▼                       ▼
flight.js FCS (next tick)   updateCameraAndVisuals  updateAudio()      hud.draw()            vfx.update
 gf.maxStructuralG, pilotK  gsys.updateHead(sdt,v)  gsys.audioMix()    gf.gZ/isOverG/        state.gLoad
                            → state.gHead (Vector3) → audio.update({   maxStructuralG,       (unchanged)
                            cockpit3d/f22 _offT      g: {perfusion,     phase (banner)
                            freelook.lookScale()     stamina, agsm,
                            nvg.setG(gsys.post(v))   buffet, overG}})
```

**Module API (`gsys`):**

| Method | When it runs | Purpose |
|---|---|---|
| `tick(dt, ctx)` | Sim step | `ctx = { active, onGround, overrideG }` (pre-allocated by the caller). Measures, applies the limits and steps the physiology. |
| `resetVelocity()` | Any external velocity write | Re-seeds `vPrev` and holds the last `a` for one tick |
| `updateHead(dt, view)` | Camera stage | `view = 'COCKPIT' \| 'NOSE' \| 'CHASE'`. Returns the shared `state.gHead`. |
| `post(view)` | Before render | Returns the pre-allocated `{ perfusion, pulse, wake, strength, blackout }` for `nvg.setG` |
| `audioMix()` | Audio | Returns the pre-allocated `{ perfusion, stamina, agsm, buffet, overG, gZ, gloc }` |
| `debug()` | `?debug` only | Allocating snapshot for `__az` and logs |

**Order within one frame:** `stepSim` → `gsys.tick` (last statement of the physics block) → `updateCameraAndVisuals` → `gsys.updateHead` and `nvg.setG(gsys.post)` → `updateAudio` → `nvg.render` → `hud.draw`. That is the same ordering the existing systems already rely on.

---

## 3. Phased Implementation Steps

Every phase ends with the pre-push checklist:
- A patch bump with a 2–4 bullet `PATCH_NOTES` entry
- Run `node angel-zero/scripts/stamp_versions.mjs` and `node angel-zero/scripts/stamp_versions.mjs --check` (required by CI `smoke.yml`; never bump `?v=` tags by hand, and never import bare `'three'` specifiers in `gforce.js` or `gforceShader.js` so `modulepreload` stays safe on cached reloads)
- `PLAN.md` updated
- A headless check with zero errors and a 60 FPS sample
- A push

Never commit `docs/context/` or `scratch/`.

### Phase 0 — Measurement only (no behaviour change)
1. Create `src/gforce.js` containing only the measurement part:
   - **Scratch:** `_vPrev`, `_a`, `_aF`, `_tmp` (`Vector3`); `_qInv` (`Quaternion`); `G_VEC = (0, −9.81, 0)` as a frozen const vector. Set `seeded = false`.
   - **Per tick:**
     - If `!seeded || dt < 1e-4`, copy `velocity` into `_vPrev` and return.
     - Compute `_a = (v − _vPrev)/dt`.
     - **Spike guard:** if `|Δv| > 40 m/s` in one step, or `|_a| > 30·9.81`, treat it as a discontinuity and keep `_aF`.
     - **AoA-coupling guard:** sample aerodynamic acceleration before `flight.js`'s `AOA_COUPLE` velocity rotation (or exclude the coupling Δv from `onset` and `isOverG`) so high-speed AoA snaps and PSM entries do not false-trigger over-G or rapid-onset G-LOC.
     - Low-pass `_aF += (_a − _aF)·(1 − e^(−dt/0.06))`.
     - Compute `_tmp = (_aF − G_VEC)/9.81`, then `_tmp.applyQuaternion(_qInv.copy(q).invert())`.
     - Set `gZ = _tmp.y`, `gY = −_tmp.z` (nose is −Z), `gX = _tmp.x`.
     - Set `onset` as the filtered `(gZ − gZprev)/dt`.
     - Copy `velocity` into `_vPrev`.
2. Call `gsys.tick` at the end of `flight.js` physics, after `:483`. Add `gsys.resetVelocity()` at the discontinuities listed in §6.
3. Add `?debug&gsys`: every 0.5 s sim, log `[ANGELS_ZERO] gsys {gX,gY,gZ,gFelt,dt}`, keeping the old `gFelt` next to `gZ`.
4. **Acceptance:**
   - Level flight reads `gZ` 1.00 ± 0.05 and `gX`, `gY` ≈ 0.
   - A steady 60° bank reads ≈ 2.0.
   - In normal pulls, `gZ` and `gFelt` agree within ±0.4 G. Record the PSM divergence.
   - Zero allocations per tick (Chrome DevTools allocation sampling, or the §5 probe).

### Phase 1 — Structural limit, over-G and switching `gLoad`
1. Add `gMaxClean: 9.0, gMaxHeavy: 7.0, gMin: −3.0` to both `AIRCRAFT` entries (`index.html:1263-1269`). The F-22A uses the same values.
2. **`maxStructuralG`:**
   - `storeK = clamp((85·msl + 230·bomb) / (85·4 + 230·12), 0, 1)`, using `storeCounts()`.
   - `heavyK = clamp(storeK, 0, 1)` (weight by external heavy stores only, not internal fuel — especially on F-22A with internal bays — so clean A2A / ACE DUEL at 100% fuel keeps full `9.0 G` instead of being nerfed to `8.3 G`).
   - `maxStructuralG = lerp(gMaxClean, gMaxHeavy, heavyK)`. A full bomb load reads ≈ 7.0 G, and clean / AAM loadouts read `9.0 G`.
3. **`isOverG`:**
   - It sets when `gZ > maxStructuralG + 0.15` or `gZ < gMin − 0.15` for at least 0.15 s, and clears below the limit minus 0.3 (hysteresis).
   - Track `overGT`, `overGPeak` and `overGCount` (rising edges).
4. **FCS:** at `flight.js:210`, set `gMax = psm ? 12 : Math.min(gsys.maxStructuralG, highG ? 9 : 7.5)`. The non-PSM limiter now honours stores, and PSM can still over-G.
5. **VWS:** at `index.html:6728`, trigger on `gsys.state.isOverG`; `VWS_CD` handles repeats. The cockpit OVER G light (`cockpit3d.js:1140`, plus the F-22 equivalent) uses `isOverG`.
6. Switch the `state.gLoad` alias to `gf.gZ`, delete the old `gFelt` lines (`flight.js:437-439`), and keep the debug `overrideG` from the `gforce=` hook (`flight.js:443`).
7. **Acceptance:**
   - With `wpn=bomb`, the limiter tops out at ≈ 7 G.
   - Clean with `highg`, it reaches 9 G.
   - `gforce=10.5:2` → `isOverG` within 0.2 s and the OVER G VWS fires once.

### Phase 2 — Pilot physiology state machine (replaces `flight.js:441-482`)
1. **AGSM decision: automatic with onset delay.** Shift acts as a "pre-strain" modifier; there is no new key.
   - **Justification:** every practical key is already bound (§1.10), and Shift already means "High-G pull" (`flight.js:46`). A pilot who commits to a High-G pull is exactly the one who would strain, so pairing them is intuitive and costs no keybind or gamepad mapping.
   - A dedicated strain key would also collide with the throttle hand on WASD layouts.
   - **Behaviour:**
     - When `gZ > 4.0` is held for `AGSM_DELAY = 0.6 s`, `agsm` ramps 0→1 over 0.35 s.
     - With Shift (`state.highG`) there is no delay, but stamina drains 1.3× faster.
     - `agsm` decays at 1.5/s once `gZ < 3.0`.
     - `difficulty.js` scales `AGSM_DELAY` (`ROOKIE` 0.3 s, `NORMAL` 0.6 s, `ACE` 0.9 s), and `ROOKIE` disables G-LOC (greyout only).
2. **G-suit:** `suit` inflates (0→1 in 0.5 s) above 2.5 G and deflates below 2.0 G.
3. **Stamina** (0..1):
   - Drains while `|gZ| > 3.5` at `0.011·(|gZ| − 3.5)·(0.5 + 0.5·agsm)·(highG ? 1.3 : 1)` per second.
   - Recovers at `0.07/s` **only** while `|gZ| < 2.2`.
   - Holds between those bands.
   - Tuning target: a fresh pilot holds 9 G for ≈ 12–15 s and 7 G for ≈ 40 s before stamina is gone.
4. **Tolerance:** `tolerance = 4.2 + 1.0·suit + 2.2·agsm·(0.35 + 0.65·stamina)`. That gives 7.4 G fresh and straining, 5.6 G when exhausted, and 5.2 G with no AGSM.
5. **Perfusion** (0..1.5, baseline 1.0):
   - **Positive G:** if `gZ > tolerance`, `P −= 0.045·(gZ − tolerance)·(1 + 0.25·smoothstep(1.5, 6, onset))·dt`. The second factor is the rapid-onset penalty (capped at 1.25× so brief spikes don't instant-blackout).
   - **Negative G:** if `gZ < −1.5`, `P += 0.12·(−1.5 − gZ)·dt`.
   - **Otherwise** P relaxes toward 1.0: by `0.22/s` from below and `0.18/s` from above. Recovery from below is halved while `gZ > 3`.
   - Clamp to 0..1.5. The push-pull effect (old `gPushPull`) is kept: after negative G, `tolerance −= 1.2·smoothstep(1.0, 1.25, Pmax)`, decaying over 8 s.
6. **Phase machine and visual drives** (always use ascending `smoothstep(low, high, x)`, e.g. `1 - smoothstep(0.40, 0.70, P)` — never reversed `smoothstep(high, low, x)`):

   | Phase | Condition | Effect |
   |---|---|---|
   | `GREYOUT` | `P < 0.70` | `greyout = 1 - smoothstep(0.40, 0.70, P)`, `tunnel = 1 - smoothstep(0.27, 0.70, P)` |
   | `GLOC` | `P < 0.25` | Latch `glocT = GLOC_T` (6 s, plus up to 4 s if `P` was driven < 0.1); `blackout = 1`; `pilotK = 0`, so the stick is ignored and the FCS unloads to about 1 G (the existing `nCmd *= pilotK` path); free look is disabled. `P` recovers at 0.30/s during G-LOC. Unless `?nogloc`. |
   | `WAKE` | `glocT` expires and `P ≥ 0.45` | 1.2 s (`wakeT`). `blackout` fades out over 0.35 s, `tunnel` opens, and `pilotK` ramps 0.2→1 over 2.5 s (relative incapacitation). Calls `audio.gasp(true)`. |
   | `REDOUT` | `P > 1.10` | `redout = smoothstep(1.10, 1.45, P)`; `pilotK ×= 1 − 0.3·redout` |

   Otherwise `pilotK = lerp(0.35, 1, smoothstep(0.25, 0.55, P))`, which matches the old `PILOTK_MIN`. Move the `glocWakeT` decrement from `index.html:4658` into `tick`.
7. **Gates:** physiology steps only under the existing gate (`flight.js:442`: `FLY`, not autoland or cat, not on the ground). Outside it, stamina and P relax toward 1 and `glocT` keeps counting down.
8. Remove the `G_*`, `GNEG_*` and `PILOTK_*` constants from `index.html:1378-1383` and from the `flight.js:5` destructure. `GLOC_T` and `GLOC_WAKE_S` are also exported at `index.html:7171-7172`, so check that list.
9. **Acceptance:**
   - `gforce=9:20` produces greyout at about 4–6 s, the tunnel at about 7–9 s, and G-LOC at about 10–14 s.
   - The same run with `&stamina=0.2` reaches G-LOC in under 6 s.
   - `gforce=-2.5:6` drives redout above 0.5.
   - After G-LOC the jet unloads and the pilot wakes in 6–8 s.
   - All old consumers (HUD banner, cockpit OXYGEN light, audio) still react through the aliases.

### Phase 3 — Spring-damper head rig, buffet and free-look scaling
1. **`gsys.updateHead(dt, view)`** replaces `updateHeadG` (`index.html:4256-4272`) and deletes the apply block at `:4452-4459`.
   - It is a semi-implicit Euler damped oscillator per axis with `k = 55` (ω ≈ 7.4 rad/s ≈ 1.2 Hz) and `ζ = 0.55`:
     ```
     v += (−k·(x − target) − 2ζ√k·v)·dt
     x += v·dt
     ```
     Velocities **are written back**, which fixes the existing bug.
   - **Targets** (jet frame, metres; +Y up, +Z aft):

     | Axis | Target | Clamp |
     |---|---|---|
     | y | `−0.011·(gZ − 1)` | −0.10..+0.05 |
     | z | `+0.012·gY` (acceleration pushes the head aft) | −0.06..+0.08 |
     | x | `−0.013·gX` | ±0.07 |
     | pitch slump | `−0.0045·(gZ − 1)` rad | −0.05..+0.03 |

     During G-LOC the head drops forward: pitch `−0.20` rad and y `−0.06`.
   - **Canopy box clamp:** a per-aircraft `AC.headBox`, defaulting to the values above. The F-22 clip box sits lower, so verify it with `&aircraft=F22A&cockpit`.
   - Sub-step when `dt > 1/45`, so the spring stays stable at the 50 ms dt cap.
   - Write `state.gHead` (a pre-allocated `Vector3`) and `head.pitch`.
2. **Cockpits:** in `cockpit3d.js:1243-1256` and `cockpit_f22.js:468-474`:
   - Delete the `gLoad` slump and compression terms.
   - Add `S.gHead` to `_offT` and `S.gf.head.pitch` to the pitch Euler.
   - Keep the roll-inertia and look-into-turn springs, which are rate-driven and not G.
3. **Micro-buffet** (cockpit and NOSE only):
   - `amp = 0.0022·smoothstep(5, 9, gZ) + 0.0030·smoothstep(14°, 24°, AoA) + 0.002·stalled` rad.
   - It is **deterministic**: `bx = amp·(sin(t·2π·11.3) + 0.5·sin(t·2π·17.1 + 1.3))`, with `by` similar at 9.7 and 14.9 Hz. That replaces `Math.random()` at `index.html:4662` and `cockpit3d.js:1264` / `cockpit_f22.js:481`, so headless screenshots become reproducible.
   - The chase view keeps a 0.35× version of the existing buffet.
   - `gf.buffet = clamp(amp/0.006, 0, 1)` goes to audio.
4. **Free look:**
   - Add `lookScale: () => gsys.state.lookScale` to the `createFreeLook` env.
   - In `freelook.js:95-96`, multiply `SENS` by `env.lookScale ? env.lookScale() : 1`; in `:117`, scale `FOLLOW` the same way, with a floor of 0.35.
   - `lookScale = lerp(1, 0.2, smoothstep(2.5, 7, gZ))`, and 0 during G-LOC (which also releases the hold).
5. **Acceptance:**
   - A step into 7 G gives a visible head dip with a single small overshoot that settles in under 1 s.
   - Free-look yaw rate at 7.5 G is about 20% of the 1 G rate.
   - `?debug&cockpit&gforce=8:5` screenshots are identical across two runs.

### Phase 4 — GLSL greyout, tunnel and redout pass
1. Write **`src/gforceShader.js`**:
   - **Uniforms:** `tDiffuse`, `uPerfusion` (1), `uAspect`, plus `uPulse` (heartbeat, 0..1), `uWake` (0..1 grey bloom-back), `uStrength` (1 = full, about 0.35 = chase) and `uBlackout` (0..1, explicit G-LOC fade).
   - **Fragment shader (display-referred, post-grade):**
     ```glsl
     vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
     float d = length(p) / (0.5 * length(vec2(uAspect, 1.0)));     // 0 centre .. 1 corner
     vec4 s = texture2D(tDiffuse, vUv); vec3 c = s.rgb;
     float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
     float grey = 1.0 - smoothstep(0.40, 0.85, uPerfusion);        // desat starts before visible tunnel (ascending edge0 < edge1!)
     float tun  = 1.0 - smoothstep(0.27, 0.70, uPerfusion);
     c = mix(c, vec3(l), grey * uStrength);                        // luminance desaturation
     c *= 1.0 - 0.30 * grey * uStrength;                           // dimming
     float r0 = mix(1.25, 0.08, tun) - 0.04 * uPulse;              // tunnel radius, heartbeat pulse
     float vig = smoothstep(r0 - 0.30, r0 + 0.02, d);              // 0 inside, 1 outside
     c *= 1.0 - vig * clamp(tun * 1.15, 0.0, 1.0) * uStrength;     // black tunnel
     float red = smoothstep(1.10, 1.45, uPerfusion) * uStrength;
     vec3 crimson = vec3(l * 0.9 + 0.12, l * 0.08, l * 0.07);
     c = mix(c, crimson, red * 0.8);                               // crimson redout
     c *= 1.0 - 0.45 * red * smoothstep(0.4, 1.0, d);              // red edge darkening
     c = mix(c, vec3(l * 0.6), uWake);                             // wake: grey world blooms back
     c *= 1.0 - uBlackout;
     gl_FragColor = vec4(max(c, 0.0), s.a);
     ```
   - It is a full-screen quad that neither reads nor writes depth, so the four logdepthbuf chunks are **not** needed. That rule targets scene `ShaderMaterial`s, and the existing `gPass` and `gradePass` have none. Add a comment saying so.
2. **`nvg.js`:**
   - Replace `gUniforms/gVert/gFrag` (`:274-294`) with `GForceShader` for both `gPass` (`:257`) and `gMat` (`:295`).
   - Set `uAspect` in `setSize` (`:392` region) for both.
   - Rewrite `setG(o)` (`:298-305`) to assign fields explicitly, with no `Object.keys`, and `active = perfusion < 0.86 || perfusion > 1.08 || blackout > 0.001 || wake > 0.001`.
   - `gPass` stays **last in the chain, after `gradePass`**, so the tunnel black is never bloomed or graded back up and the bloom is "inside" the vision.
   - The NVG path keeps its existing `gRT` hop (`:433-440`), so the tunnel applies over the phosphor image.
   - Add `get gPassLive() { return active || (composer && postEnabled); }`.
3. **`index.html`:**
   - Replace `:4634-4657` with `nvg.setG(gsys.post(view))`.
   - **Delete the CSS canvas filter path** (`glFilter`). Keep it only as the fallback when `!nvg.gPassLive`: GRAPHICS LOW or a failed composer — and explicitly clear `renderer.domElement.style.filter = ''` and `glFilter = ''` whenever `nvg.gPassLive` is true so switching LOW → AUTO/HIGH never leaves a stale CSS filter.
4. **Third-person policy:**
   - **COCKPIT and NOSE:** full strength (`uStrength = 1`).
   - **CHASE:** a reduced version (`uStrength = 0.35`), giving desaturation and a soft edge vignette but no closing tunnel. The player needs to see the jet to fly it.
   - **G-LOC in chase:** `uBlackout` is capped at 0.85, and the HUD shows `[ G-LOC ]`. Losing control has to be legible even from outside.
   - **Bypassed entirely** (`perfusion` forced to 1): photo mode, MENU, DEBRIEF, missile cam and the trailer director.
5. **`hud.js` `drawGLoc`** (`:2880-2913`): when `A.gPassLive()`, skip the gradients and draw only the banner and the big-G text. This removes the per-frame `CanvasGradient` allocation. The HUD dimming and jitter (`:2461-2467`) keep working via the `gStrain` alias.
6. **Acceptance:**
   - Cockpit stills at `&perf=0.6`, `0.3`, `0.2` and `1.3` show greyout, tunnel, blackout and redout respectively.
   - The tunnel is circular at 16:9, which proves the aspect correction.
   - The chase still at `perf=0.4` shows the jet clearly.
   - In NVG and in GRAPHICS LOW the effect is still visible (via the fallback).
   - There is no double darkening: the CSS filter is empty whenever the composer runs.

### Phase 5 — Audio and airframe feedback
In `src/audio.js`, all changes stay inside `update()` `:2231-2299`, plus init at `:230-253`:
1. **Inputs:** add `p.g = gsys.audioMix()` to the `audio.update` object at `index.html:5080`. Keep the old fields during migration.
2. **Buffet rumble:**
   - Add a pre-allocated `N.gRumble` chain at init: shared white or brown noise → lowpass (55→160 Hz with `buffet`, Q 0.8) → gain → `cockpitLP`.
   - Level is `0.22·buffet·(cockpit ? 1 : 0.4)`, with `set()` ramps only.
   - The existing 140-360 Hz AoA buffet bus (`:525-535`) and the `buffet` sample loop stay; scale the sample loop by `max(oldBuffK, buffet)`.
3. **AGSM & exertion breathing:**
   - **Fix dead `N.breathGain`:** ramp `N.breathGain.gain` (`gloc_breathing_heartbeat.mp3`) alongside the procedural `N.breathG` envelope so real heavy breathing is actually audible (previously initialized to `0` and never ramped).
   - Trigger the breathing cycle on `agsm > 0.5 || gloc || sustainedExertion` (including sustained high-rate rolls / negative-G inverted phases so 5 consecutive rolls produce audible pilot exertion).
   - Set the period to `lerp(3.0, 2.0, 1 − stamina)`, so a tired pilot breathes faster.
   - Scale the grunt level by `max(agsm, exertion)·(0.6 + 0.4·(1 − stamina))`.
   - Replace the per-cycle `createOscillator` in `breathCycle` (`:1265`) with a persistent oscillator whose gain is gated.
4. **Heartbeat:**
   - Gate on `gZ > 5 || perfusion < 0.85`, replacing `gStrain > 0.25` at `:2270`.
   - BPM is `95 + 45·(1 − stamina) + 35·(1 - smoothstep(0.3, 0.85, perfusion))`, capped at 175.
   - `beatPhase` keeps feeding `uPulse`.
5. **Over-G:**
   - While `isOverG`, play a pre-allocated two-tone warble (square, 1100/850 Hz alternating at 4 Hz) on the headset bus, which skips the tunnel lowpass so it stays audible.
   - The Betty `OVER_G` callout is already triggered via VWS (Phase 1).
6. **G-LOC:** the existing tunnel lowpass (200 Hz), BGM duck and tinnitus are now driven by `perfusion` instead of `gStrain`: `S = 1 - smoothstep(0.25, 0.75, P)`.
7. **Acceptance:**
   - `audio.dbg` (logged via the warp line) shows `rumble`, `breath`, `heart` and `warble` responding to the scripted `gforce=` runs.
   - No new AudioNodes are created per frame (check `ctx` node counts before and after a 30 s warp, if exposed).

### Phase 6 — Airframe flex (optional, behind `?debug&flex` first)
1. **Pylon droop (cheap, per node):**
   - In `surfaces.js`, collect visible `Pylon_*` nodes and store each node's base `position.y`.
   - Each frame, set `o.position.y = base − FLEX·(gZ − 1)·(|base.x| / 6.5)²`, with `FLEX = 0.004` m/G at the tip station, clamped to ±0.04 m.
   - Disable the droop for hidden (launched) stores. The flown clones copy the world transform at launch, so they inherit the drooped pose; that is acceptable.
2. **Wingtip flex (vertex shader):**
   - Use `onBeforeCompile` on the exterior airframe material(s) only, matched by material, never by the cockpit names `cock*`, `seats`, `poly_27`.
   - Add uniform `uFlex`. In `begin_vertex`: `float fs = smoothstep(2.2, 6.6, abs(position.x)); transformed.y += uFlex * (fs * fs) * step(-0.6, position.y) * step(position.y, 0.9);` (avoid `pow(..., 2.0)` per D3D11 NaN rule). The y-band reuses `AC.tipY` so the fins are excluded.
   - Peak about 0.10 m at 9 G, a visual exaggeration of a small real deflection.
   - **Must clone the material before `livery.js` binds materials and `cockpitClip` is attached** if the bandit fleet shares it (`combatSys.init(model, ..., fleetModel)`); otherwise every bandit flexes with the player's G or livery/clipping breaks.
   - Update the nav-light tip anchor (`index.html:5907`) the same way, or accept a gap of a few centimetres.
3. **Acceptance:**
   - `&flex&pose=75,0&mouse=0,0.8&highg&warp=4` in chase shows a visible but subtle tip rise and pylon sag.
   - No new shader compile hitch after the first frame: pre-warm through the existing `gpuWarm`.

### Phase 7 — HUD and telemetry polish
- G readout (`hud.js:1458`):
  - Add a small caret at `maxStructuralG` on the G tape.
  - Flash `OVER G` on `isOverG`.
  - Show `overGPeak` in the debrief.
- **No stamina or perfusion numbers on the HUD.** A real pilot has no such gauge (and the rule is "no placeholder numbers"). The feedback is visual and aural.
- `tele.tick` (`index.html:6641`) can record `overGCount` for the debrief.
- `PLAN.md`:
  - Document the G system under its pillar.
  - Add the new flags to "Debug URL flags" (`PLAN.md:321`).

---

## 4. Debug URL hooks and headless verification scenarios

### 4.1 Hooks
Existing hooks to keep: `gforce=G:s`, `nogloc`, `highg`, `psm`, `pose`, `mouse`, `ab`, `warp`, `cockpit`, `nose`, `nvg`, `aircraft=F22A`, `wpn=bomb`.

New hooks, parsed with the others near `const Q = new URLSearchParams(...)` and gated by `DEBUG`:

| Flag | Effect |
|---|---|
| `gsys` | Log `[ANGELS_ZERO] gsys {gX,gY,gZ,gFelt*,maxG,overG,stam,perf,tol,agsm,phase,pilotK,head:[x,y,z],look}` every 0.5 sim-s. The `*` field is Phase 0–1 only. |
| `perf=P` | Pin the perfusion value (shader stills). Physiology still ticks but its output is overridden. |
| `stamina=S` | Starting stamina. |
| `agsm=auto\|off\|hold` | Force AGSM behaviour: off means no strain; hold means always straining. |
| `gstep=G:s:t0` | Like `gforce`, but starts at `t0`, for onset-rate tests. |
| `flex` | Enable Phase 6 flex. |
| `__az.gsys` | Live `gsys.debug()` snapshot. |

### 4.2 Scenarios
Each scenario uses the Edge headless command from `CLAUDE.md`. Use `--virtual-time-budget` of at least warp + 10 s, keep only the `source: http://127.0.0.1` CONSOLE lines, and expect zero JS or WebGL errors.

| # | URL suffix (after `index.html?nointro&debug`) | Expect |
|---|---|---|
| S1 level | `&warp=3&gsys` | `gZ` 0.95–1.05, `|gX|`,`|gY|` < 0.05, phase NORMAL, P = 1.00 |
| S2 bank | `&pose=60,0&warp=4&gsys` | `gZ` ≈ 2.0 ± 0.15 once settled |
| S3 real pull | `&pose=75,0&mouse=0,0.8&ab&highg&warp=8&gsys` | `gZ` 8–9, `gFelt` within ±0.4 (Phase 0), agsm → 1 after 0.6 s |
| S4 sustained 9 G | `&gforce=9:20&warp=20&gsys` | Greyout at about 4–6 s, tunnel at 7–9 s, `gloc enter` at 10–14 s, `gloc wake` 6–8 s later |
| S5 exhausted | `&gforce=8:15&stamina=0.2&warp=12&gsys` | G-LOC in under 6 s |
| S6 no AGSM | `&gforce=7:15&agsm=off&warp=12&gsys` | Tolerance ≈ 5.2, greyout early |
| S7 heavy | `&wpn=bomb&pose=75,0&mouse=0,1&highg&warp=6&gsys` | `maxG` ≈ 7.0, `gZ` ≤ 7.2, no over-G |
| S8 over-G | `&gforce=10.5:2&warp=4&gsys` | `overG:true` within 0.2 s, one `OVER_G` VWS line |
| S9 negative | `&gforce=-2.5:6&warp=8&gsys` | P > 1.1, phase REDOUT |
| S10 onset | `&gstep=8:6:1&warp=8&gsys` vs `&gforce=8:6` | The rapid step loses P faster (onset penalty) |
| S11 stills | `&cockpit&perf=0.6` / `0.3` / `0.2` / `1.3` (screenshots) | Greyout, tunnel, blackout, redout. Tunnel is circular. |
| S12 chase still | `&perf=0.4` | Reduced effect, jet clearly visible |
| S13 NVG | `&nvg&cockpit&perf=0.4` | Tunnel over the green phosphor |
| S14 LOW gfx | Set GRAPHICS LOW (via `setGfxMode('LOW')` in `__az` or its URL flag, if one exists) `&cockpit&perf=0.4` | Fallback CSS + HUD tunnel visible, single layer |
| S15 F-22 | `&aircraft=F22A&cockpit&gforce=8:10&warp=10&gsys` | Head offset stays inside `headBox`, no clipping through the canopy |
| S16 discontinuity | `&at=airbase&warp=3&gsys`, plus a carrier-cat mission start and respawn after eject | No `gZ` spike > 12 in the log around the teleport |
| S17 determinism | `&cockpit&gforce=8:5&warp=3`, run twice | Byte-identical screenshots (deterministic buffet) |
| S18 perf | `&warp=30` with `__az.perf` sampled | 60 FPS locked (the existing checklist); `usedJSHeapSize` shows no new sawtooth vs baseline |

---

## 5. Performance and GC budget

| Item | Budget | How |
|---|---|---|
| `gsys.tick` | < 0.02 ms, **0 allocations** | Module-scope scratch: `_vPrev`, `_a`, `_aF`, `_tmp` (`Vector3`); `_qInv` (`Quaternion`). The `ctx` object is pre-allocated by `flight.js`. Scalars only, no closures created per tick. |
| `gsys.updateHead` | < 0.01 ms, 0 alloc | Scalar oscillators; writes into the pre-allocated `state.gHead`. At most 2 sub-steps. |
| Post pass | 1 full-screen pass, about 0.2–0.4 ms at 1080p on an iGPU, **only while active** | Reuses the existing `gPass` slot: no new render target in the normal path; the NVG path reuses `gRT`. One texture fetch and about 25 ALU ops. Disabled whenever P is within 0.86–1.08. |
| Removed costs | — | <ul><li>The CSS `filter` on the WebGL canvas, which forces an extra compositor pass whenever it is set.</li><li>Two `createRadialGradient` calls per frame in `drawGLoc`.</li><li>`Object.keys(...).forEach` per frame in `nvg.setG`.</li><li>`breathCycle` creating an oscillator per cycle.</li></ul> |
| Uniform upload | 7 floats/frame | Assign `.value` scalars directly. |
| Audio | 0 node creation per frame | Pre-allocate the rumble and warble chains at init; drive them with `set()` ramps only. The warble is gated by gain, not by start/stop. |
| HUD | No new per-frame strings unless the value changed | Cache the G-caret string; reuse the existing `labelText`. |
| Flex (Ph. 6) | One uniform, one extra vertex ALU line | The single shader variant is compiled during `gpuWarm`. |

**Allocation probe** (debug only): wrap `gsys.tick` 1000× in a micro-loop under `?debug&gprobe`, and compare `performance.memory.usedJSHeapSize` before and after. Expect a delta of 0 ± noise.

---

## 6. Risks and open questions

### Risks
1. **Velocity discontinuities make false G spikes.** Call `gsys.resetVelocity()` in all of these places:
   - Respawn reset: `index.html:1625`
   - Debug start hooks: `pose`, `alt`, `spd`, `at`, `place`
   - The carrier-final hook: `:6651`
   - Catapult `HOLD`/`LAUNCH`, which returns before the physics tick (`flight.js:15`), on entry and exit
   - The autoland synthetic `gLoad` (`:2299`)
   - Ground-roll state assignment (`:4099`)
   - Ejection and rescue respawn
   - Free-flight rebase, which shifts position but not velocity, so it is safe

   The spike guard (Phase 0) is the backstop.
2. **AoA-coupling divergence** (`flight.js:416-424`). Δv/dt includes the velocity rotation, which the force-based `gFelt` misses. G readings rise in hard pulls and are noticeably higher in PSM, which can over-G more easily.
   - **Mitigation:** dual-log in Phase 0, then decide whether to tune the tolerance constants or exclude the PSM coupling term from `gZ`.
3. **No fixed timestep.** The sim runs on a variable `sdt` (cap 50 ms, scaled in slow-mo). Δv/dt is still physically consistent, but it is noisier at low FPS. The 0.06 s low-pass and the head sub-stepping cover this. A fixed-step accumulator is out of scope.
4. **Gameplay difficulty shift.** The current model tolerates more: strain starts above 5 G at a slow rate. The new model could feel punishing.
   - Tune against S4 and S6.
   - Expose scaling through `difficulty.js`.
   - Keep `?nogloc`.
   - Consider making G-LOC impossible on the easiest difficulty, with greyout only.
5. **Back-compat thresholds.** These consumers key off `gStrain` numbers: `hud.js:2462`, `:2905`; `cockpit3d.js:1139-1140`; `audio.js:2233-2298`; `index.html:5081`. The alias mapping preserves their meaning, but each should be migrated to `perfusion` before the alias is removed. The alias can remain indefinitely.
6. **Double head motion.** The cockpit modules and `updateHeadG` both move the eye today. Phase 3 must remove both old paths in the same commit, for **both** cockpits (F-15 and F-22), or the motion stacks.
7. **Concurrent edits.** `index.html` is 444 KB and another agent may be editing it. Keep the edits surgical, re-grep the anchors and avoid reformatting. The `flight.js:5` destructure line is a merge-conflict hotspot.
8. **Shared materials (flex).** The bandit fleet is cloned from the F-15 GLB and may share materials, so clone them before using `onBeforeCompile`. Shadow depth won't flex; that is acceptable at ≤ 10 cm.
9. **The logdepthbuf rule.** It does not apply to the full-screen post pass. Document this in the shader so a future agent doesn't add the chunks to a quad.
10. **Telemetry and replay.** `tele.tick` and replay sharing may serialise `gLoad`. Values will shift slightly with the new measurement, which is acceptable, but note it in the patch notes.

### Open questions (decisions for the user)
1. **AGSM:** confirm "automatic with onset delay plus Shift pre-strain", or do you want a dedicated strain key? The only free keys are awkward on WASD layouts.
2. **Over-G consequences:** should over-G only warn (proposed default), or also accumulate structural damage (for example, past 1.5× overG it sets `combat.hydraulic` or wing-damage drag)?
3. **G-LOC in chase view:** is a 0.85 blackout cap with a banner acceptable, or should chase show a full blackout for parity?
4. **Difficulty:** should Easy disable G-LOC entirely?
5. **F-22A limits:** should they match the F-15C (9 G clean / 7 G heavy), or use a separate table? It carries stores internally, so `heavyK` should perhaps weight fuel only.
6. **Flex:** ship Phase 6 at all, or keep it debug-only until it has been visually approved?
7. **HUD:** is the structural-limit caret on the G readout wanted, or should the HUD stay unchanged?

---

## Appendix — Phase-to-file matrix
| Phase | gforce.js | gforceShader.js | index.html | flight.js | nvg.js | cockpit3d/f22 | freelook.js | hud.js | audio.js | surfaces.js |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | new | | hook + resets + log | call tick | | | | | | |
| 1 | limits | | AIRCRAFT, VWS, alias | FCS gMax, drop gFelt | | OVER G light | | | | |
| 2 | physiology | | drop constants | replace :441-482 | | | | | | |
| 3 | head, buffet | | drop updateHeadG | | | head terms | lookScale | | | |
| 4 | post() | new | setG wiring, CSS fallback | | shader swap, setG | | | drawGLoc fallback | | |
| 5 | audioMix() | | audio fields | | | | | | G mix | |
| 6 | | | material clone | | | | | | | pylon droop |
| 7 | | | tele | | | | | G caret | | |
