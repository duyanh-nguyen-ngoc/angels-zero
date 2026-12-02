# ANGELS ZERO — Core Systems Roadmap

Browser F-15C combat flight game (Three.js r160, ES modules, procedural Web
Audio), deployed from `angel-zero/` to https://angels-zero.pages.dev/.
Earlier step-by-step build notes live in the git history (`git log -- PLAN.md`).
Completed build logs are archived in [docs/CHANGELOG-DETAIL.md](docs/CHANGELOG-DETAIL.md).

Status legend: `[x]` implemented and verified · `[ ]` open — gaps listed.

**Verification / CI:** `node angel-zero/scripts/smoke_test.mjs` runs a self-contained headless Chromium smoke suite (18 scenarios: menu, missions, camera cycle, wingman BTT, ace BFM, warp telemetry, pit stop, debrief, pilot code and replay link). `.github/workflows/smoke.yml` runs it on every push/PR to `main` (20 min timeout) and the Cloudflare Pages deploy job has `needs: smoke`, so a red smoke test never deploys. `?nowarm` is a debug-only hook that skips software-GL shader warm-up. Three.js r160 is self-hosted in `angel-zero/vendor/three/`. Boot instrumentation: `setLoadProgress(pct, stage, detail)` drives the tactical HUD; `window.__az.bootMs` must be under 15 s, secondary downloads (heavy terrain packs, SFX, F-22A cockpit GLB) must start only after the primary airframe finishes, and a 60-frame p95 frame-time sample is printed for build-to-build comparison. `audio.preload(base, onProgress)` batches SFX in small groups with the active airframe's core bank first.

**Monolith split (complete):** `index.html` and `combat.js` were decomposed into `src/ocean.js` (Gerstner/GGX ocean + followOcean), `src/wingmen.js` (BTT wingman flight), `src/flight.js` (6-DOF physics via accessor-backed env so all scalars stay live), `src/drones.js` (pooled MVT-style drone swarm) and `src/ace_bfm.js` (shared flyBTT + ace BFM state machine). Each is a `create*(THREE, env)` factory with module-scope scratch and zero per-frame allocations; all debug hooks and telemetry read the same references.

**Alternate input:** `src/input_ext.js` adds standard-mapping Gamepad API polling (radial deadzone 0.12, cubic response, triggers/ab/buttons/right-stick free look, haptics) and an auto-detected mobile `#touchHUD` virtual stick + throttle + action buttons. Both feed a single reused state object; mouse/keyboard remains identical when no gamepad or touch input is present. `az_gp_invert` persists the pitch setting; `?touch=1` forces the touch HUD for testing.

**Free Flight anywhere:** `src/freeflight.js` adds `geocodePlace()` (Nominatim with 5 s timeout and 1 req/s limit, plus direct `lat,lon`), `az_ff_custom` persistence, and OSM `aeroway` runway/taxiway mesh extraction from the existing MVT tiles (4,000-tri/tile cap, pooled per tile). The Standby search row accepts city names, ICAO codes or coordinates, and the required OSM/Esri/AWS attribution badge appears only while Free Flight is active.

**Guided training:** `src/training.js` implements a zero-allocation six-step qualification state machine (afterburner, 4G bank, camera cycle, missile lock/kill, flare defence, cannon pass) with benign non-shooting target drones from `combatSys.spawnTrainingDrone()`, an HUD objective card, beginner safety guards, and `?trainingstep=N` debug jump. Selectable as `TRAINING` from Standby.

**Step 4 — runway recovery (complete):** ILS/localizer + PAPI approach, forgiving touchdown envelope, nosewheel steering and wheel brakes on the ground, and a 4 s mid-sortie `state.pit` rearm/repair/refuel loop (`updateGround` / `updatePitStop`, HUD progress bar, `?pitstoptest=1` deterministic debug setup). Liftoff resets `state.pit.done` so the pilot can recover again later.

**Pilot portability:** `src/profile_sync.js` exports a compact `AZP1:` pilot code (or JSON file) of all persistence keys and restores them with a non-destructive merge (max stats, best rank, union of liveries). Optional Cloud Sync uses an anonymous `AZ-XXXX-XXXX` ID via `functions/api/profile.js` (KV `AZ_PROFILES`); offline/local runs fall back silently. The Controls & Audio modal exposes copy/import/export/sync controls; `__az.profileSync` is available in debug builds.

**Releases:** `angel-zero/scripts/extract_release_notes.mjs` renders `PATCH_NOTES[0]` as GitHub-flavored Release Markdown (with `--highlights` for milestone notes). To publish: bump `PATCH_NOTES[0].version`, commit/push to `main`, then `git tag -a vX.Y.Z -m "ANGELS ZERO vX.Y.Z" && git push origin vX.Y.Z`. The `GitHub Release` workflow (`.github/workflows/release.yml`) generates notes from the tag's `patchnotes.js` and publishes the release with the live play link. The smoke suite asserts the in-game `#buildChip` matches `PATCH_NOTES[0].version` so tags can never drift from the build.

**Social loop:** `src/replay_share.js` encodes/decodes a compact `?replay=<token>` sortie snapshot (trace + events + score/rank/aircraft) with no backend; `src/leaderboard.js` posts scores to `/api/leaderboard` (Cloudflare Pages Function at `functions/api/leaderboard.js`, KV `AZ_LEADERBOARD`) with a silent local `az_local_board` fallback for `server.py` and CI. The debrief screen exposes `[ SHARE REPLAY ]`, a callsign, `[ SUBMIT SCORE ]` and `[ LEADERBOARD ]`; shared links open the debrief trace in view-only mode with a `[ FLY THIS MISSION ]` CTA.

---

## Pillar 1 — Core Engine & Telemetry (`src/state.js`)
- [ ] **Single source of truth for 6-DOF state, inventory, lock state, fixed timestep.**
  - Implemented today (inline in `index.html`): `state` (position, quaternion,
    velocity, rates, throttle / afterburner, G, AoA, Mach, radalt, highG /
    barrelRoll) and `combat` (gun / missile / UGB / flare counts, reloads,
    `weapon`, `designated` / `lockState` / `lockProgress`, `mslPylons`,
    bandit lock, cloud densities) shared by reference with every module.
  - **Gap:** no `src/state.js` module — state and the `combat` object are
    created in `index.html`.
  - **Gap:** variable timestep clamped at 50 ms per frame (`animate()`), not a
    fixed-step accumulator; physics is rate-based, so it is stable but not
    frame-rate independent at the margins.

## Pillar 2 — 6-DOF Flight Physics & Camera Feel (`src/flight.js`, `src/camera.js`)
- [ ] **Responsive handling, energy, stall, chase camera, cockpit head.**
  - [x] **Rigid-body 6-DOF F-15C** *(build `s27a`)* — attitude and velocity are
    decoupled: live AoA / sideslip, lift perpendicular to the airflow (CLa 3.5,
    CLmax 1.55 at the 24 deg stall), fuselage side force, drag = CD0 + 0.24 CL^2
    + transonic wave rise (M0.92-1.04) + post-stall form drag + speed brake,
    thrust with density / ram, gravity; semi-implicit Euler. Mass 17,600 kg +
    85 kg per AIM-9 + 230 kg per Mk-82 (~20,700 kg full); inertias Ixx 38,900 /
    Iyy 223,800 / Izz 256,900 kg m^2 (+ stores). Rotation from moments: FCS turns
    stick into a load-factor / AoA demand (7.5 G, 9 G in High-G, -2 G push, 26 deg
    limit), control authority scales with dynamic pressure (mushy < 230 kt /
    high up) and stiffens past M1.1; aero rate damping, weathercock yaw,
    dihedral roll, adverse yaw; departure latch past 24 deg below 230 kt (nose
    drop + wing rock until it flies again). Chase camera tracks a nose /
    velocity blend; chase HUD adds the true flight-path marker; G readout is
    the real aerodynamic load factor (max ~9 G instead of 12-30 G). Verified
    headless (see the stall fix below for the current AoA behaviour): 430 kt High-G
    break 8.3 G bleeding 40-46 kt/s, roll winds up in ~0.3 s and settles in
    ~0.3 s, 80 deg climb bleeds ~13 kt/s, AB dive M0.99 -> 1.21, level AB
    creeps through the drag rise to M1.06, stall nose drop + recovery.
  - [x] **Stall / AoA fix (no maneuver bouncing)** *(build `s29b`)* — CAS AoA
    limiter: demand capped at 23 deg (below the 24 deg stall), nose-up authority
    tapered 20 -> 26 deg on a lead-compensated AoA (AoA + 0.22 s of AoA rate), so
    hard turns hold a planted ~22.7 deg carve with no overshoot. True stall only
    at low speed with hysteresis: in below 160 kt (or nose > +65 deg below 190
    kt), out above 180 kt with AoA < 16 deg; while stalled a critically damped
    nose-drop eases the nose onto the velocity vector (no snaps, no sinusoidal
    wing rock). STALL warning debounced in sim time (>= 0.25 s hold, cue above
    23.8 deg below 260 kt / stalled / < 135 kt); high-AoA buffet is camera
    micro-vibration only (<= 0.015 rad). Verified headless at 0.1-0.15 s
    sampling: 350 / 450 kt High-G pulls and 350 / 550 kt roll-and-pull are
    monotone with no warning; 205 kt pull settles at 23.4 deg without passing
    the stall; throttled stall in at 155 kt, smooth nose-drop, out at 184 kt.
  - Barrel roll (Q; the double-tap A/D trigger was removed in s37a), spring-damped chase camera that tightens
    FOV in High-G turns, 1st-person 3D cockpit (`src/cockpit3d.js`) with
    roll-lag / look-into-turn head inertia.
  - [x] **Articulated F-15C surfaces (`src/surfaces.js`):** `Ctrl_Stabilator_L/R`
    (all-moving, pitch + roll differential, +/-24 deg), `Ctrl_Aileron_L/R`
    (+/-20 deg), auto `Ctrl_Flap_L/R` (0 -> 26 deg below ~260 kt / high AoA),
    `Ctrl_Rudder_L/R` (+/-22 deg), dorsal `Ctrl_Speedbrake` (0 -> 46 deg on
    S / overspeed > M1.25, visual only), `Nozzle_L/R` F100 kinematics (1.06x
    idle -> 0.84x MIL -> 1.16x afterburner) with an inner glow ring; spring
    `dt * 12` from the live rate commands (`state.ctl`). Cut in
    `scripts/prep_f15.py`: region-limited bisect + face split, origins on the
    hinge lines, `hinge_axis` / `hinge_kind` glTF extras, dark hinge fairings
    and a speedbrake well so deflected surfaces show no see-through slits;
    GLB 11.6 MB. Verified headless (pitch / roll / yaw / brake / afterburner).
  - [x] **Variable intake ramps + supersonic aileron lockout:** `Intake_Ramp_L/R`
    cut from the upper intake cowls (hinged on their top-aft edge) schedule
    0 deg below M0.7 -> -11 deg by M2.0; across M0.95 -> M1.05 the ailerons fair
    flush and the stabilator roll differential grows +/-9 -> +/-20 deg (100 %
    supersonic roll authority). Verified headless: M1.30 -> ramps -4.9 deg,
    ailerons 0, stabilators +/-9.8; M0.63 -> ailerons +/-9.8, ramps 0.
  - [x] **Over-wing G-vapor + nav lighting:** condensation sheets stream aft over
    the wing roots / strakes above 5.2 G below 12,000 ft (opacity and drift scale
    with G and air density, tinted from the time-of-day cloud colour); steady
    red `#ff2233` / green `#22ff66` wingtips, white 1.2 Hz double-flash strobes
    (wingtips, fin tips, belly), pulsing red dorsal + belly beacons (faint by
    day, full at DAWN / DUSK / NIGHT and through NVG).
  - [x] **Pilot G-LOC physiology** *(build `s26a`)* — `state.gStrain` builds
    above 6.2 G (faster beyond 8 G) and drains below 4.5 G, `negGStrain` under
    < -2.2 G; greyout = desaturated / dimmed 3D view plus a radial tunnel
    vignette closing to 0.92 opacity, heartbeat-synced dimming and
    `[ G-LOC WARNING ]` + chime above 0.72, softened stick above 0.95, crimson
    redout vignette. Audio: recorded buffet / breathing-heartbeat / chime
    (`assets/sfx/`, CC0, see `CREDITS.md`) decoded via `decodeAudioData` with
    procedural fallback, turbine pitch-dip + low-end swell under G / AoA,
    master hearing-tunnel low-pass 12 kHz -> 550 Hz. Verified headless: samples
    decode, strain build / release curve, greyout + warning screenshots.
  - **Gap:** flight model and chase camera live in `index.html`
    (`updatePhysics`, `updateCameraAndVisuals`) — no `flight.js` / `camera.js`.
  - **Gap:** no chase-camera FOV *speed* kick (only the High-G tighten).

### G-force system (`src/gforce.js`, `src/gforceShader.js`)
- [x] Measured body-frame load from airframe acceleration (AoA-coupling excluded), structural limit 9 G clean / 7 G with a full bomb load, over-G hysteresis and VWS/cockpit warnings.
- [x] Pilot stamina, G-suit and automatic AGSM (Shift pre-strains), perfusion-based greyout/tunnel/redout/G-LOC/WAKE with ROOKIE / NORMAL / ACE timing.
- [x] Damped head spring in both cockpits with deterministic buffet, G-scaled free look, a single aspect-corrected post pass and pre-allocated G audio (breathing, buffet rumble, over-G warble).

## Pillar 3 - Archipelago World & Dynamic Time-of-Day (`src/world.js`)
- [x] **5-island eroded heightfield** — airbase island + runway peninsula,
  Twin Canyon Ridge gorge, volcanic caldera (3,200 ft), east / west atolls,
  two fly-under suspension bridges (184 ft clearance); triangle-exact height
  grid shared by rendering and all collision / weapon queries; obstacle
  collision for bridges, towers, hangars, turbines. *(`src/world.js`)*
- [x] **Reef ocean** — depth-driven navy → turquoise water, sandbars,
  shoreline surf foam. *(ocean shader in `index.html`)*
- [x] **Cloud decks + lock-breaking** — 112 drifting formations in three decks
  (3.5x): 36 low sea-mist / valley banks (900-2,200 ft, seeded on ridges and
  straits), 56 towering cumulus (2,600-5,800 ft, slate-indigo bellies under
  overcast), 20 high cirrus / stratus streaks (7,500-10,500 ft, stretched thin
  billboards); weather coverage shows 30 % (CLEAR) to 100 % (OVERCAST / STORM);
  every visible formation feeds `cloudDensity()` (two-way seeker / missile
  lock loss, white-out, canopy moisture). *(`src/vfx.js`, `src/canopy.js`,
  `src/combat.js`)*
- [x] **Randomized weather** *(build `s25a`, `src/weather.js`)* — `CLEAR` /
  `SCATTERED` / `OVERCAST_RAIN` / `THUNDERSTORM` rolled with the time of day on
  every sortie and restart, `[ CYCLE WEATHER ]` + `WX:` chip on the briefing,
  `[ WX: ... ]` HUD badge in rain. Overcast greys sky / fog / clouds / sea toward
  slate (#4a5568 day, #0d131f night) and dims sun, mie, stars and glitter;
  FogExp2 x2.3-2.9; wind-chopped sea + whitecaps; 1,800-drop aircraft-centred
  rain volume streaked along the drop velocity relative to the jet (tilts with
  airspeed / slip, fades at the canopy); storm gusts +/-0.4 G with roll / pitch
  kicks; sheet lightning lighting clouds, sky and ocean with thunder after the
  sound delay. 1st person: rain splats + airstream rivulets racing over the
  canopy, clearing above ~6,200 ft. Audio: filtered pink-noise rain patter
  (cockpit-muffled) and procedural thunder rolls. Verified headless: CLEAR /
  OVERCAST_RAIN / THUNDERSTORM in chase + cockpit, night storm, rain off above
  the deck, briefing chip / button, zero page console errors.
- [x] **Time of day + NVG** — randomized DAWN / DAYLIGHT / GOLDEN_HOUR / DUSK
  / NIGHT presets (sky, sun / moon, stars, lights, fog, ocean, clouds),
  briefing `[ CYCLE TIME ]`, `N` night vision with per-preset gain.
  *(`src/atmosphere.js`, `src/nvg.js`)*
- Note: time of day, clouds and NVG are separate modules rather than inside
  `world.js`; no functional gap.
- [x] **Terrain v2 — baked erosion worlds + GPU clipmap** *(v1.2.3, build `s10ter2`,
  `scripts/bake_terrain.mjs`, `src/geography.js`, `src/noise.js`, `src/terrainpack.js`,
  `src/clipmap.js`, `src/world.js`)*
  - Offline baker: `node scripts/bake_terrain.mjs [archipelago|gorge|strait|all] [--preview dir]`
    samples the authored geography (shared pure module `geography.js`, same noise as the
    browser) over a 40 km core (2048^2, 19.5 m texels), runs droplet + thermal erosion with
    the runway pad / approach funnels / Port City / bridge spits / gorge trench, crater,
    shortcut and dam / strait sites protected, and writes `assets/terrain/<map>/`
    (`height16.bin` gradient-predicted zigzag Uint16 planes, `splat.bin` AO / sediment /
    flow / landUse planes, `meta.json`). Deterministic. Sizes: archipelago 2.9 MB, gorge
    3.2 MB, strait 4.8 MB (budget 5 MB each); archipelago is awaited at boot, the other two
    are prefetched after boot and awaited by `startSortie` via `world.prepare()`.
  - Geography: northern + eastern mainland alpine range (peaks ~1,716 m, snowline
    950-1,250 m), gorge massif + dam valley around the unchanged trench, strait walls
    1,100-1,550 m; analytic `horizonHeight` ring outside the core (JS + GLSL twins).
    v1.2.6: `horizonDetail` adds ridged sine relief beyond the core (0 at the core edge, so the
    seam and the baker apron are unchanged; GPU probe still <= 2.5 cm out to 45 km).
  - Rendering: 8-level clipmap (M = 128, 8 m -> 1,024 m spacing, 131 km), one shared
    grid, coarse-level triangles under the finer level collapsed, CDLOD morph; 8 draw
    calls, <= 262k triangles. Per-pixel normals (RG8) + splat in the fragment stage;
    landUse gates farmland and paints forest canopy; strata / rock bands anti-aliased by
    `fwidth`.
  - Parity: `heightAt` is the exact CPU twin of the vertex shader (bilinear Uint16 + crag
    +/-2.5 m faded 1.5-2.5 km from the viewer + horizon). `node scripts/terrain_parity.mjs`
    -> 22/22 (texel / bilinear error ~1e-11 m, RWY pad 10.02 m, funnels >= 10 m under
    the 3 deg glide path, gorge floor within 1.5 m of the authored trench, strait
    channel open). Headless GPU probe: 4,096 points, max |GPU - CPU| 2.5 cm on all maps.
- [x] **Terrain v2 living world — streamed clutter + landmarks** *(v1.2.4, build `s10ter3`, `src/clutter.js`,
  `src/world.js`, `index.html`, `scripts/smoke_test.mjs`)*
  - Streamed vegetation from the baked landUse: conifer (<= 18k) + broadleaf (<= 12k) within
    8 km, boulders (<= 6k) within 4 km, refilled nearest-chunk-first (1 km chunks) when the
    camera moves > 160 m; zero per-frame allocation. Only slopes < 0.2 (crag gate 0), so every
    base equals `heightAt` and the GPU surface.
  - Villages in flat farm valleys (houses InstancedMesh + window lights), MST road ribbons with
    traffic (cars + head/tail light Points, night-gated), refinery near Port City, 3 summit
    radomes, 4 SAM sites, gorge arch dam + reservoir at `geography.DAM`; tall landmarks and
    the dam add collision boxes / cylinders per map.
  - Budget: clutter <= 8 draw calls (conifer, broadleaf, boulder, houses, cars, lights, roads,
    landmarks, reservoir on the gorge), clutter build 80-300 ms per map (memoised).
  - Verification: `world.clutter.audit()` 0 floating / 0 buried props on all three theatres
    (tree base error <= 7 mm); smoke `assertMission` now checks the active pack, clipmap
    budget, clutter audit and RWY height per theatre.

- [x] **5-skill visual & performance overhaul** *(v1.2.10 + v1.2.11, builds `s11wat1` / `s11gfx1`)*
  - Ocean (`src/ocean.js`): 8-wave deep-water Gerstner spectrum shaded per pixel from analytic
    derivatives with per-wave footprint fade, CPU float64 phases wrapped relative to the 1 km
    snap origin, baked 512^2 detail tile, clamped reflection vector, subsurface crest glow, HDR
    glitter, Jacobian lacy foam, analytic 19.3 deg Kelvin wakes (`combat.fillWakeShips`), and a
    half-res planar reflection pass (`REFLECT_LAYER` 3: clipmap terrain, `world.props`, carrier +
    ships; not the jet, whose VFX children are camera-bound). Beer-Lambert shallows, cloud
    shadows and Mie haze kept.
  - Sky rays (`src/nvg.js`): half-res sky-energy mask from the composer depth texture (separate
    depth texture on `renderTarget2`: `RenderTarget.clone()` shares the Source), 32/18-sample
    radial march, additive linear-HDR composite before bloom with log-depth foreground
    attenuation; fed by `atmosphere.js` (`setSkyRays`).
  - GRAPHICS AUTO/HIGH/LOW (`angelsZero_gfx`, debug `?gfx=`), DPR cap 1.5 / 1.25 mobile, 60-frame
    ring: >26 ms steps render scale 1 -> 0.85 -> 0.72, rays 32 -> 18, reflections off; <15 ms
    steps back up. `applyTextureQuality()` caps anisotropy at min(8, max) on mipmapped textures
    and forces data maps to NoColorSpace (debug VRAM estimate).
  - Topography (`src/hud.js` `getTopo`): 512^2 heightAt samples, raking hillshade, marching-
    triangles 50 m / 250 m contours + coastline, cached per theatre.

- [x] **Terrain v3.1 — DEM-aligned airfield, organic coastal grading & correlated landmarks** *(v1.2.12, build `s10ter8`)*
  - Framing: `bake_terrain.mjs <map> --find-frame` scores (lat, lon, rot) at z10 (RWY lowland +
    water approaches, Port City N-S shore with deep water west, eastern peaks, land mix /
    strait channel + cliffs). Chosen: archipelago 68.34N 14.175E rot 45, gorge 59.155N 6.16E
    rot -45, strait 59.70N -149.41 rot -20.
  - Grading: tight 10 m AFB core (runway / taxiway / apron / hangars) + domain-warped distance:
    35-65 m rock revetment to -8 m over water, 220-380 m noise-broken feather on land; oblique
    120 m quay shelf (3.5 m) on the detected bay shoreline with a seawall to a -12 m basin;
    jittered land-use thresholds. Shader: noise-broken tarmac tint, warped AFB masks, no town
    flattening; legacy volcano / island stream / highway overlays retired.
  - `detectLandmarks` -> `meta.json.landmarks`: bridges (real narrows), harbour (quay line +
    breakwaters), ships, wind farm, oil rigs, lighthouses, radars, observatory, with ground
    min/max under each footprint and `gorgeProbe` heights (`src/gorgesites.js` order).
  - `world.js` builds every theatre's landmarks into `lmArch` / `lmGorge` / `lmStrait` buckets
    (own collision lists, light map id 3 = archipelago-only), shown only on their map;
    grounded plinths / piers everywhere; NW arch, volcano plume, fixed strait stacks and the
    coastal highway traffic removed. `index.html` fetches the gorge / strait `meta.json` at boot
    (`loadTerrainMeta`), height packs stay lazy.
  - `clutter.js`: road MST seeded with the AFB gate + Port City, waypoint detours, streetlights;
    `keepOut` respects DEM bridges + harbour.
  - Verification: `terrain_parity.mjs` adds the Landmark Correlation Audit (wet / dry / bridge /
    quay) -> ALL PASS; smoke 18/18; screenshots of airfield, harbour, bridge, gorge.

## Pillar 4 - Combat Loop, Ballistics & VFX (`src/combat.js`, `src/vfx.js`, `src/audio.js`)
Two-stage targeting, 4AAM ripple, RWR / ECM, pylon stores, CCIP, gun lead, localized
damage and wing severance, countermeasures, drone swarms, ace BFM, carrier operations
and mission phases are implemented and smoke-verified. Detailed historical build and
verification notes: [CHANGELOG-DETAIL.md](docs/CHANGELOG-DETAIL.md).

## Pillar 5 — Tactical HUD & Briefing UI (`src/hud.js`)
- [x] **3rd person** — `-o-` reticle with velocity parallax, pointed SPEED /
  ALT boxes, no ladders or tapes.
- [x] **1st person** — conformal ladder + tapes clipped to the combiner glass.
- [x] **Sleek chamfered HUD polish** *(build `s23a`)* — tapered F-15 combiner
  (narrowing top, chamfered upper corners) on thin dark anodized posts, green-
  cyan tint at 0.14 opacity with no glowing border; open 1 px pointed readouts
  `[ 455 >` / `< 4256 ]` in both views, `▼ 347` heading without a box, 1 px
  ladders with shorter micro-ticks, open-corner `A/B` / `ARM` tags, rounded
  1 px radar frame, translucent glass-pill `PATCH NOTES` / `CONTROLS` buttons.
- [x] **F-15C cockpit interior replication** *(build `s30a`, `src/cockpit3d.js`)*
  — reference-matched analog panel: light military-grey structure (#8f99a1
  crinkle coat), dark charcoal glare shield and sub-plates, white silkscreen,
  hazard-striped EMERG LG / EMERG JETT / EMERG BK, one static 2048 px painted
  faceplate + real 3D bezels, knobs, toggles, lamps. Live: VSD B-scope radar
  (sweep, blips, designation / lock), round TEWS (RWR bearings), 3D ADI ball
  (rolls + pitches with attitude), HSI (rotating rose, target bearing bug,
  miles), ASI / Mach, AoA, G (with peak), ALT, VVI, clock, twin RPM / TEMP /
  FUEL FLOW / NOZ POS, FUEL QTY, HYD — 16 dials in one atlas at 15 Hz, CRTs at
  30 Hz. UFC / HUD SET with MASTER CAUTION + AI/SAM lamps, A/G-ADI-VI, gear
  NOSE/LEFT/RIGHT + FLAP lamps, L/R ENG FIRE, red gear handle + SELECT JETT.
  Amber 3x13 caution matrix lit by low fuel, over-G / G-strain, gun overheat,
  engine out / fire, hydraulic leak, low altitude, stall. Side consoles
  (painted switch panels + toggles), red IDLE / MIL / MAX throttle track,
  right-wall canopy lever + white ball handle + coiled hose, tan ACES II seat
  with yellow handles. Eye line -15 deg to frame the panel. NVG-compatible
  instrument lighting (dimmed dials / CRTs / lamps, no glass glints).
  Minimal fuel model added to back the gauges (13,455 lb internal; burn
  700 + 4,300 x throttle + 17,000 x AB pph per engine; refills on respawn).
  Verified headless: straight ahead, pull + roll + AB, NVG, dusk, DMG 90 %
  cautions, chase / menu regressions, zero page console errors.
- [x] **Animated 3D HOTAS** *(`src/cockpit3d.js`)* — center stick (ribbed boot,
  charcoal shaft, contoured grip, thumb rest, 4-way trim hat, red pickle,
  two-stage trigger) tilting +/-16 deg pitch / +/-18 deg roll from `state.ctl`,
  trigger squeezes while the Vulcan fires, pickle depresses on every missile /
  bomb release; left quadrant with split `Throttle_L` / `Throttle_R` levers
  sweeping -22 deg idle -> +16 deg MIL -> +28 deg afterburner. Eye line lowered
  to -12 deg so the grips frame below the MFD screens. Verified headless
  (neutral, pull + roll, push + roll, idle, fire, pickle, NVG, chase).
- [x] **Radar** — bottom-left 4 NM square radar with coastline / contour
  overlay, runway + bridge marks, bandit / missile blips.
- [x] **Stores** — bottom-right GUN / MSL / UGB / FLR / DMG list, F-15C
  wireframe with per-pylon AIM-9 reload icons.
- [x] **Menus** — Tactical glass briefing + tactical pause menu (volume,
  restart, camera preview, time-of-day selector, patch notes).

---

## Controls (verified)

| Input | Action |
| --- | --- |
| Mouse | Pitch / roll |
| W / S | Throttle up / down (airbrake) |
| A / D | Rudder yaw (tap = 25 % nudge, hold 0.22 s = full) |
| Q | Barrel roll |
| Shift | Afterburner; High-G turn while pulling (also W+S) |
| LMB / F | M61 Vulcan cannon |
| RMB / M | Fire selected: AIM-9, 4AAM ripple, or drop UGB |
| R · 1 / 2 / 3 | Cycle MSL / 4AAM / UGB · select MSL / UGB / 4AAM |
| (auto) | APG-63 auto-radar designation of the forward bandit(s) |
| C | Lock missile seeker / cycle target when locked |
| Z | ALQ-135 ECM jammer (6 s on, 14 s recharge) |
| X / G | Flares + chaff |
| N | Night vision (NVG) |
| Space | Cockpit / chase view |
| E | Eject |
| H / Esc | Tactical (pause) menu |
| Backspace | Reset aircraft |
| M (in menus) | Mute |

## Baseline verification (2026-11-18, build `s19b`; re-run on `s21a`; Free Flight added in `v1.1.55`, build `s9do`)
Headless Edge (SwiftShader) runs with zero page console errors / warnings:
briefing menu, chase daylight, cockpit dusk, High-G pull, guns + C-lock +
missile, UGB + CCIP impact, flares + bandit shot + cloud cover, night NVG
toggle, ejection, bridge fly-under. User-facing weapon labels unified to
MSL / UGB (briefing, radio call, CCIP reload cue, stores list).

## Debug URL flags (require `?debug`)
`subkillat=s` (cripple nearest AA mast) · `sitekillat=s:i` (destroy rim site i) · `flagsalvoat=s` (force flagship telegraph) · `sunat=s` (hold nose on sun 1 s) · `irmslat=s` (IR missile from 3 km behind) · `mslshootat=s` (head-on missile in gun line) · `wingorderat=s:n` (force wing order 0/1/2) · `limpat=s` (force wounded WARDEN-2) · `ambient=0` (kill all living-world effects) · `hold=s,a,...` (hold keys) · `keyat=s:key,...` (real keydown/keyup) · `carrierfinalat=s` (carrier final at missionT >= s, 450 m behind the stern; works with or without `warp`) · `gforce=G:s` (hold G load for s seconds from missionT >= 0.5 s; works with or without `warp`) · `duelahead=s` (CRIMSON 800 m ahead) · `nointro` · `cockpit` · `freeze` · `warp=s` · `pose=bank,pitch` · `mouse=x,y`
· `ab` · `highg` · `alt=m` · `spd=m/s` · `at=x,y,z,hdg|airbase|canyon|bridgeA|
bridgeB|volcano|wind|harbor` · `overview[=h]` · `tod=NAME&az=deg` ·
`todto=NAME:t` · `rolls=n` · `nvg` / `nvgat=s` · `camat=x,y,z` ·
`bogey=m` · `six=m` · `place=i:az:el:dist,...` · `cat=s` · `catat=s` · `catlaunchat=s` · `killat=s` ·
`mslat=s` · `bshot=soft|full` · `wpn=bomb` · `bomb=n` · `bombat=s` ·
`flare` / `flareat=s` · `breakat=m` · `cloudpos=az:el:dist` · `cloudon=t:i` ·
`gsys` (log measured G / physiology every 0.5 sim-s) · `perf=P` (pin perfusion for G visual stills) · `stamina=S` (starting pilot stamina) · `agsm=auto|off|hold` (strain mode) · `gstep=G:s:t0` (delayed G step for onset tests) · `nogloc` (greyout only) ·
`look=yaw,pitch` (hold free look, degrees) · `lookoff=s` (release at s) ·
`at=final18|rig|stack` (3.6 km RWY 18 final / oil rig run / sea-stack run) ·
`at=fleet` · `phase=1|2|3` · `sinkat=s[,i]` (sink task-force ship i) · `maskshot=s` (aimed bandit shot)
· `wingtest=L|R|C,dist` (passive bandit on the gun line) · `wingtrack=L|R` (keep the nose on its wing while firing) · `dmg=pct` · `ccrp=i,dist,alt[,spd]` (level run-in at surface target i) · `fireon=t` / `fireoff=t` (trigger)
· `wx=CLEAR|SCATTERED|OVERCAST_RAIN|THUNDERSTORM` · `difficulty=ROOKIE|NORMAL|ACE` (forced, not saved) · `diffcycle=n` (n briefing clicks; no `nointro`) · `logat=t,...` · `fireat=t` (RMB) · `ecmat=t` (Z) · `wpn=aam4` · `fire` · `msl` · `eject` · `alert` · `force=cone,vapor,mist`
· `merge=m` (head-on bandit) · `ram=m` (head-on, no break) · `lowpatrol=m` · `ace` (start in PHASE 3: SCARLET 1 + 2 escorts) · `debrief=CLEARED|FAILED[,score]` (end the sortie 3 s after load) · `onrwy[=z]` (stopped on RWY 36, gear down) · `gear` (start gear down)
(wave patrols low over the islands, no engaging) · `bandcam=i,dist` (chase
camera on bandit i).

## Next
0. **Step 4 (final): landing gear + runway ops** — gear / flaps / hook,
   touchdown physics, taxi, takeoff roll, rearm on the runway.
1. Pillar 1: extract `state` / `combat` into `src/state.js`; fixed-step
   simulation accumulator.
2. Pillar 2: extract `updatePhysics` → `src/flight.js` and the chase camera →
   `src/camera.js`; add FOV speed kick and an explicit stall / departure
   recovery model.
