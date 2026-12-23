// @ts-check
// ANGELS ZERO — in-game patch notes. Newest first; every release prepends an
// entry here and bumps the patch version (see CLAUDE.md → Pre-push checklist).
// The UI reads PATCH_NOTES[0].version for the briefing + button version chips.

export const PATCH_NOTES = [
  { version: 'v1.5.20', title: 'TWO-LAYER VOLUMETRIC CLOUDS, CREPUSCULAR SHAFTS, DEEP-NAVY OCEAN & CARRIER JBDS/ELEVATOR', bullets: [
    'Upgraded the 3D raymarched cloudscape to a two-layer vertical structure (lower broken stratus deck beneath tall Worley-eroded cumulus towers) with crisp Mie silver-lining rims, deep blue-slate multi-scattered cores, and horizon aerial perspective (src/cloud_volume.js).',
    'Calibrated DAYLIGHT, CLOUD_SEA, and GOLDEN_HOUR presets for disciplined warm-top / cool-shadow separation and enabled feathered sun-gated crepuscular light shafts in daytime and overcast skies (src/atmosphere.js, src/stormfx.js).',
    'Deepened open-ocean trough albedo to rich navy with sharpened Schlick Fresnel sky reflections and an unclipped broken golden sun glitter path across wave crests (src/ocean.js).',
    'Upgraded the allied carrier model (3.48 MB GLB) with 4 animated telescoping hydraulic Jet Blast Deflectors aligned to the bow/waist catapult tracks and a recessed lit hangar-bay deck-edge aircraft elevator (assets/models/uss_enterprise.glb, src/carrier_deck.js, src/combat.js).'
  ] },
  { version: 'v1.5.19', title: 'RIGGED F-22A EXTERIOR: REAL GEAR, FLUSH WEAPONS BAYS & 2D TVC PADDLES', bullets: [
    'Shipped the upgraded exterior F-22A Raptor model (43,386 tris, 1.57 MB GLB) with real rigged tricycle landing gear, wheels, and gear doors replacing procedural stand-ins (assets/angels_zero_f22.glb, src/gear.js).',
    'Bound real hinged internal weapons-bay doors (Bay_Main_L/R, Bay_Side_L/R) with recessed off-white bay cavity and articulated upper/lower F119 2D thrust-vectoring nozzle paddles (src/surfaces.js).',
    'Synced staged 0.30 s missile store-separation spawns directly to F-22A ventral and side cheek bay coordinates (baySpawnOffset in src/missile_launch.js, src/combat.js) with 0.95 s bay-door hold clearance.',
    'Lowered src/combat.js zero-slack MAX_LINES ratchet to 5,452 lines and verified 279/279 unit tests passing.'
  ] },
  { version: 'v1.5.18', title: 'REALISTIC F-22A COCKPIT, DARK-FIELD MFDS, LEX VAPOR, G-LOC STRAIN & STAGED MISSILE LAUNCH', bullets: [
    'Shipped the realistic mid-poly F-22A cockpit (29,470 tris, 4 static draw calls, blank outer vertical walls, riveted aluminum knee walls, faceted matte-black hood, white-capped OSBs, compact HOTAS) with dark-field tactical MFD displays and damped daylight interior reflections (assets/f22_cockpit.glb, src/cockpit_f22.js).',
    'Extracted attached dual-wing over-wing LEX vortex condensation ribbons into a zero-allocation, logdepthbuf-safe module driven by AoA, G-load, speed, and humidity, saving 2 draw calls when active (src/lex_vapor.js, src/vfx.js).',
    'Tightened progressive high-G physiology (greyout -> radial tunnel vision -> blackout) with synced hearing-tunnel low-pass sweep, G-suit bladder hiss, and AGSM breathing/strain audio (src/gforce.js, src/audio.js).',
    'Added staged 0.30 s missile store-separation drop before solid-rocket motor ignition across both ventral eject and wingtip/side-bay launches, with all-attitude local body-down separation, ignition flash envelope, smoke burst, and delayed roar (src/missile_launch.js, src/combat.js).'
  ] },
  { version: 'v1.5.17', title: 'F-22A RAM SHEEN, HUD OPTICS ZOOM, CHASE ROLL-LAG & REAR-ASPECT AUDIO', bullets: [
    'Calibrated F-22A exterior Have-Glass-V RAM metallic charcoal PBR finish across Body and Tail materials without altering canopy glass, stores, or F-15C liveries (src/f22_ram_material.js).',
    'Added smooth F-22A cockpit HUD optics zoom (I / = toggle, 74 -> 50 deg with +4 deg HUD centering), adaptive day/night emerald combiner glass (src/cockpit_optics.js, src/cockpit_f22.js), and clean combiner clipping with zero overlapping labels (src/hud.js).',
    'Decoupled 3rd-person chase-camera axial roll lag (0.32s half-life) and gated partial horizon stabilization (0.55) from tight pitch/yaw tracking via swing-twist decomposition (src/chase_cam.js).',
    'Added rear-aspect 3rd-person chase engine audio directivity (1800 -> 10500 Hz exhaust low-pass, >= 8 dB high-shelf contrast, and forward intake whine balance in src/audio_directivity.js, src/audio.js).'
  ] },
  { version: 'v1.5.16', title: 'MODULAR COMBAT ARCHITECTURE, COLLISION HARDENING & CALIBRATED OCEAN SPEED', bullets: [
    'Decomposed core combat and UI subsystems into focused typed modules (src/combat_scoring.js, src/combat_rwr.js, src/combat_guns.js, src/combat_missiles.js, src/combat_sam_aaa.js, src/combat_bandits.js, src/combat_countermeasures.js, src/gfx_quality.js, src/photo_mode.js) with 100% @ts-check coverage (89/89 runtime modules) and 243 unit & 10,000-tick deterministic simulation tests.',
    'Hardened terrain and water collision detection and continuous sweep checks across all theatres (src/collision.js, src/world.js, src/flight.js).',
    'Calibrated ocean swell translation, Stokes drift rates, and storm time-warp parity across vertex, fragment, and CPU sampling in src/ocean.js.'
  ] },
  { version: 'v1.5.15', title: 'CREST-TRIGGERED BALLISTIC BOW SPRAY, ADVECTED KELVIN WAKE & TRAVELING SEA', bullets: [
    'Replaced the static idling bow-spray billboard with a rising-crest-gated 80-instance GPU ballistic spray and mist pool (src/ocean_bow_spray.js) that erupts on wave impacts, arcs under gravity, drifts aft past the flight deck, and clears cleanly during troughs.',
    'Upgraded src/ocean.js with ship-speed-advected cellular Kelvin wakes, coherent wind-aligned traveling waves, soft two-layer ocean foam (submerged bubble veil plus feathered breaking-crest tips), and natural storm Fresnel sky reflections.',
    'Extended scripts/ocean_visual_eval.mjs with a 6-frame temporal motion strip (0.0s-2.5s) to verify wave translation, wake advection, and transient bow-slam lifecycles.'
  ] },
  { version: 'v1.5.14', title: 'SMOOTH F-22A COCKPIT, WEIGHTED NORMALS, CYCLES PBR & PMREM IBL', bullets: [
    'Rebuilt the F-22A 3D cockpit with smooth 3-segment bevels, Blender WeightedNormal split normals, a closed curved outer coaming hull, tapered glare-shield cowl with top hatch/rivets, machined HUD arch/lens, contoured ACES II seat with curved ejection loop and O2 bottle, 1:1 square UFDs, and sculpted HOTAS (scripts/build_f22_cockpit.py).',
    'Baked 2048px AO and 1024px Roughness/Normal PBR maps in Cycles (3.66 MB GLB) and wired PMREMGenerator environment reflections, Fresnel HUD combiner glass, and night green backlighting in src/cockpit_f22.js.',
    'Added a 4-angle headless WebGL2 cockpit visual evaluation harness (scripts/cockpit_visual_eval.mjs) covering 3/4 oblique, pilot-eye HUD, close-up panel, and night readability.'
  ] },
  { version: 'v1.5.13', title: 'DYNAMIC 3D OCEAN, WEATHER SWELLS, CARRIER BOW-SLAM & JET WAKE', bullets: [
    'Upgraded open-ocean rendering with an 80-component JONSWAP spectral cascade, weather-adaptive calm-to-thunderstorm 3D wave height/palette/choppiness, crest-gated lacy whitecaps with wind-streaked spindrift, and GGX specular ridges (src/ocean.js).',
    'Added low-altitude jet-wash 3D V-trough & dual-rail wake interaction, a Y-axis billowing 3D carrier bow-slam spray plume in storm seas, and ?debug live Ocean tuning sliders (src/ocean.js, src/debug_tuning.js).',
    'Fixed duplicate overlapping allied carriers in Naval Battle by exporting shared carrier bounding scratch state (src/combat_naval.js, src/combat.js) and added the 4-angle ocean visual evaluation harness (scripts/ocean_visual_eval.mjs).'
  ] },
  { version: 'v1.5.12', title: 'NATURAL VOLUMETRIC CUMULUS FIELD & ?DEBUG TUNING OVERLAY', bullets: [
    'Replaced the two-tier layered cloud envelope with a unified multi-scale 3D cumulus field driven by per-dome height modulation, core-gated 3-scale Worley sculpting, 3-step binary-search surface bisection, empty-space skipping with a 48-step floor, smooth bilinear jitter, 2-tap valley AO, and raised cloud decks (5,800-8,200 ft standard, 4,500-6,800 ft cloud sea) synced with CPU canopy-rain sampling (src/cloud_volume.js, src/vfx.js).',
    'Added a collapsible ?debug-only live cloud & atmosphere tuning overlay (src/debug_tuning.js, Backquote toggle) with real-time uniform sliders, color pickers, Copy Config, and Reset.'
  ] },
  { version: 'v1.5.11', title: 'MULTI-SCALE 3D CAULIFLOWER CUMULUS, CIRRUS & VISUAL EVAL', bullets: [
    'Upgraded 3D volumetric clouds to a 2D world-space weather map (22 km) driving grounded vertical cumulus towers and a rolling cloud-sea base (smax blended) with 3-scale isotropic 3D Worley cauliflower sculpting, asymmetric lobe displacement, smooth non-clipped 64^3 Worley volume data, and high-altitude wispy cirrus streaks (src/cloud_volume.js, src/vfx.js).',
    'Upgraded cloud lighting and raymarching to a 6-tap sun march (35-1900 m) with Beer-Powder relief, cool sky-blue shadow fill, up to 80 raymarch steps, and CPU canopy-rain parity (72/72 unit tests, 9/9 editor checks passing).',
    'Added the 4-angle Playwright cloud visual-evaluation harness (scripts/cloud_visual_eval.mjs) for deterministic before/after contact-sheet verification.'
  ] },
  { version: 'v1.5.10', title: 'DYNAMIC 3D CUMULUS TOWERS & ABOVE-DECK CLOUD SEA', bullets: [
    'Fixed above-deck cloud visibility by dynamically scaling the volumetric deck sphere to 160 m in syncCamera() whenever the camera is at or above the cloud base (behind the jet, ahead of ocean/terrain) and softening the above-deck grazing fade (src/vfx.js, src/cloud_volume.js).',
    'Upgraded volumetric clouds to a two-tier cumulus architecture (3,200-13,700 ft standard, 2,200-9,700 ft cloud sea) with sculpted billowing bases, emergent towering turrets, slate-indigo shaded flanks, and slow upward thermal convection synced between GPU and CPU canopy-rain sampling.',
    'Permanently retired the legacy 2D billboard smoke puffs (clouds.visible = false) so the 3D Data3DTexture volumetric cloud deck owns the sky cleanly.'
  ] },
  { version: 'v1.5.9', title: 'CRISP 3D CUMULUS CLOUDS (SWIRL & LIGHTING FIX)', bullets: [
    'Eliminated the liquid swirling distortion in src/cloud_volume.js by reducing 3D domain-warp multipliers from 1.7/1.15 to natural cumulus values (0.08/0.05) and removing sinusoidal advect() wobble.',
    'Scaled sun-march optical depth tau (*= 0.0065) into the physical [0..7] range so 3-order multiple scattering renders bright sunlit creamy cumulus tops with soft cool undersides (72/72 unit tests passing).'
  ] },
  { version: 'v1.5.8', title: 'RESTORED NATIVE 3D SKY & VOLUMETRIC CLOUDS', bullets: [
    'Removed the vendored cloud-lab offscreen-canvas sky bridge (-3.5 MB from dist) and restored ANGELS ZERO\'s native 3D atmosphere sky dome and Data3DTexture volumetric clouds (src/vfx.js, src/atmosphere.js).'
  ] },
  { version: 'v1.5.7', title: 'CLOUD-LAB 360-DEG SKY SYNC & CRISP EROSION', bullets: [
    'Fixed cloud_lab_bridge.js to initialize full mod.scene(...) defaults (preserving density, erosion, scattering, rays, exposure, and wind), switched weather presets to cloud-lab\'s 360-deg infinite MIRRORED_REPEAT sea/stratocumulus formations, and enabled quality=1 multi-scale boundary erosion.',
    'Fixed right-handed Three.js to left-handed cloud-lab X-mirroring for camera yaw, roll, and sun bearing so turning, banking, and sun shafts match 1:1 across every manoeuvre (77/77 unit tests passing).'
  ] },
  { version: 'v1.5.6', title: 'CLOUD-LAB VOLUMETRIC ENGINE & RETIRED 2D BILLBOARD PUFFS', bullets: [
    'Vendored the lovisdotio/cloud-lab WebGL 2 volumetric cloud engine verbatim (angel-zero/vendor/cloud-lab/) and bridged it via src/cloud_lab_bridge.js on a half-resolution offscreen canvas synced to live camera pose, sun bearing/elevation, and weather/time-of-day presets with zero per-frame allocations.',
    'Permanently retired the legacy 2D white-outlined billboard cloud sprites (clouds.visible = false) in src/vfx.js, with automatic fallback to the 3D Data3DTexture volumetric deck on software WebGL and full unit test coverage (77/77 passing).'
  ] },
  { version: 'v1.5.5', title: 'ALPINE GLACIAL TERRAIN, DYNAMIC CLOUD SHADOWS & SKYLINE POLISH', bullets: [
    'Upgraded all combat map clipmap terrains with glacial snow couloirs flowing down high-altitude gullies, ice-blue shadowed snow crevices, dark moraine streaks, sharper granite cliff & valley conifer contrast, and dynamic moving cloud shadows sweeping across mountains and valleys (src/world.js, 100% fragment-side with exact CPU/GPU height parity).',
    'Polished SKYLINE_DUEL architecture with crisp rooftop parapet trim, darker slate roofs, stronger street-level contact AO (0.52 -> 1.04), and 2-part vertex-colored brown-trunk + multi-lobe green-crown instanced trees within 19 draw calls (src/city_building_kit.js, src/city_landmarks.js).'
  ] },
  { version: 'v1.5.4', title: '3D VOLUMETRIC CLOUDS, 3-CASCADE OCEAN & 3D FREE FLIGHT', bullets: [
    'Upgraded volumetric clouds to a true 64x64x64 tileable Perlin-Worley 3D volume (THREE.Data3DTexture, zero extra downloads) with chained domain-warped billows, altitude wind shear, surface-only erosion, 3-lobe Henyey-Greenstein phase, and 3-order multiple-scattering lighting (src/cloud_volume.js, src/vfx.js).',
    'Upgraded ocean rendering across all theatres with a 3-cascade wave spectrum (320 m macro swells + gravity/capillary dispersion), wind-aligned Langmuir foam streaks visible out to 5.5 km, enhanced translucent backlit crest SSS, and calibrated per-theatre water presets (src/ocean_spectrum.js, src/ocean.js, src/world.js).',
    'Upgraded FREE_FLIGHT with Mapterhorn Terrarium DEM (AWS fallback), 81x81 inner terrain tiles with -30 m crack-free edge skirts, warm-stone/dark-roof building polish, and full 3D OpenFreeMap roads, elevated bridges, glossy water, and instanced trees with 12 km culling (src/freeflight_layers.js, src/freeflight.js).'
  ] },
  { version: 'v1.5.3', title: '24x24 KM DYNAMIC METROPOLIS // RIVER, PORT & 36 KM HORIZON', bullets: [
    'Expanded SKYLINE_DUEL to a 24x24 km dynamic coastal metropolis (HARBOR_HALF_EXTENT = 12000) with a curving animated river channel through downtown, 4 fly-under bridges (2 bay causeways + 2 river spans), and smooth 2D noise + waterfront/riverfront ridge skyline density eliminating circular cluster drop-offs (src/harbor_city_gen.js, src/city_collider.js GRID = 128).',
    'Replaced the dark checkerboard deck with a realistic aerial urban-fabric ground texture, rebuilt the stadium inland as an open-top seating bowl + recessed green turf pitch, added harbor gantry cranes, expanded instanced dark-green tree canopies, and extended a fog-blended mainland ground apron + silhouette horizon skirt out to 36 km (src/city_renderer.js, src/city_landmarks.js).',
    'Added zero-allocation animated drifting battle-smoke UV scrolling and gently pulsing rooftop aviation beacons in updateLighting within <= 28 draw calls (src/city_renderer.js, src/theatres/manhattan.js).'
  ] },
  { version: 'v1.5.2', title: 'ENDLESS 18KM COASTAL METROPOLIS // SKYLINE DUEL', bullets: [
    'Expanded SKYLINE_DUEL from a 10x10 km island to an 18x18 km continuous coastal mainland + eastern barrier islands + navigable bay with 6,231 organically randomized buildings across 4 high-rise canyon clusters, 2 wide 130 m breakout avenues, and dense low-rise sprawl (src/harbor_city_gen.js, src/missions.js).',
    'Added src/city_building_kit.js with FREE_FLIGHT-style clean extruded footprints (rectangles, L-shapes, T-shapes, U-courtyards, notched blocks, stepped setbacks), 6-column coastal facade atlas, per-building tint/UV phase randomization, and vertical street AO within <= 26 draw calls.',
    'Added src/city_landmarks.js (curved elevated coastal highway loop, sweeping bay causeway bridges, waterfront circular stadium, instanced dark-green tree clusters, 9-20 km horizon city skirt fading into mist, and rising battle-smoke columns) and scaled src/city_collider.js spatial hash to 96x96 with fly-under highway/bridge clearance.'
  ] },
  { version: 'v1.5.1', title: 'FLIGHT PHYSICS AUDIT: 6 LOGIC BUGS FIXED', bullets: [
    'Replaced frozen by-value simTime, flightMode, kbActive, iceCloudUntil, and AC bindings in createFlightPhysics with live getters so ejected jets stop running flight checks, building-scrape cooldowns & telemetry timestamps advance properly, and airframe swaps update live physics specs (index.html, src/flight.js).',
    'Made flat-spin pitchRate damping dt-independent (Math.exp(-8 * dt)), fixed inverted Cruise-Hold bank direction, projected gammaDot gravity onto the body lift axis (_up.y), switched carrier traps to relative deck speed + live pitch, and fixed ARCADE AoA coupling prediction + hammerhead pivot clamping (src/flight.js).',
    'Added 6 deterministic regression unit tests in tests/unit/flight.test.mjs (56/56 unit tests passing).'
  ] },
  { version: 'v1.5.0', title: 'HARBOR BAY METROPOLIS // 10x10 KM SKYLINE DUEL', bullets: [
    'Replaced the Manhattan OSM binary pack (~1 MB retired) with a deterministic 10x10 km Harbor Bay Metropolis (src/harbor_city_gen.js): Central Downtown Island, Central Park, East/West coastal districts, and intersecting 120 m main boulevard canyons.',
    'Built sculpted 3D seawall islands & piers over the real animated ocean, 6 multi-part skyscraper archetypes (<= 22 draw calls), 550 m Twin Supertall Skybridge Towers (220 m fly-under skybridge), Twin Cable-Stayed Suspension Bridges (85 m clearance), and dynamic Day/Golden/Night emissiveMap window lighting (src/city_renderer.js).',
    'Added yMin elevated-span floor support to src/city_collider.js so jets weave cleanly underneath the 220 m skybridge and 85 m bridges while maintaining full tower/deck collisions.'
  ] },
  { version: 'v1.4.1', title: 'MANHATTAN SATELLITE COASTLINE & REFLECTIVE GLASS SKYLINE', bullets: [
    'Replaced the flat grey ground grid with stitched 2048x2048 real ESRI satellite imagery (assets/cities/manhattan_ground.webp) alpha-masked along Hudson/East River water polygons so the animated ocean meets Manhattan\'s real shoreline.',
    'Re-baked assets/cities/manhattan_osm.bin to 9,092 dense real-OSM Manhattan towers (174 KB) with zero empty downtown gaps.',
    'Upgraded src/city_renderer.js to a 1024x1024 4-style architectural facade atlas + roughnessMap (reflective blue glass, silver steel, sunlit limestone, bronze/granite), stepped tower setbacks, rooftop penthouses, and spires within <= 20 draw calls.'
  ] },
  { version: 'v1.4.0', title: 'MANHATTAN OSM SKYLINE DUEL', bullets: [
    'Added new Ace Duel mission SKYLINE_DUEL over a pre-baked 118 KB real-OSM Lower & Midtown Manhattan 8x8 km binary city pack (assets/cities/manhattan_osm.bin).',
    'Rendered the Manhattan skyline in <= 18 draw calls using 4x4 merged skyscraper chunks, procedural 512x512 glass/concrete window atlas, instanced red rooftop beacons, and Hudson/East River ground with clean theatre unmount disposal (src/city_renderer.js, src/theatres/manhattan.js).',
    'Added zero-allocation 64x64 spatial-hash building collisions (fatal head-on impact vs. shallow wing-scrape deflection), radar/seeker LOS occlusion, missile building impact raycasts (src/city_collider.js), and 3-ray Ace skyscraper weaving (src/urban_ai.js).',
    'Expanded the fast node:test unit suite to 45 tests including boundary and NaN-invariant coverage for flight.js and world.js.'
  ] },
  { version: 'v1.3.2', title: 'LAZY PATCH NOTES, 70% SMALLER F-15C LOD1, MODULAR UI/NAVAL & HYGIENE RATCHET', bullets: [
    'Split src/patchnotes.js (-96.7 KB) into an on-demand lazy chunk loaded only when opening Patch Notes, keeping a tiny src/version.js boot constant with automated sync checks.',
    'Re-baked AI LOD1 airframes with 0.04 simplify-error and 256 px WebP textures: f15c_lod1.glb dropped from 1.14 MB to 0.34 MB (-70%) and f22a_lod1.glb from 0.27 MB to 0.11 MB (-59%).',
    'Extracted typed ui_debrief_replay.js (416 lines) and combat_naval.js (488 lines), trimming 706 lines out of index.html and src/combat.js.',
    'Upgraded hygiene_check.mjs to enforce all 4 logdepthbuf chunks on 3D ShaderMaterials (catching & fixing deckMat in vfx.js), lock a zero-slack God-file line ratchet, and enforce opt-in // @ts-check.'
  ] },
  { version: 'v1.3.1', title: 'VOLUMETRIC CLOUDS, FIBROUS CIRRUS & CLOUD-EXIT RAINBOW', bullets: [
    'Upgraded volumetric cumulus cliffs with 2-octave multi-scattering, cool slate-indigo undersides, stronger silver linings, taller CLOUD_SEA turrets, and deeper 3D fly-through mist (src/vfx.js).',
    'Added anisotropic high-altitude fibrous cirrus streaks, cool overcast cloud-core white-out, and a physically positioned 42-degree cloud-breakout rainbow arc (src/atmosphere.js).',
    'Added typed src/cloud_moisture.js coupling cloud-exit moisture to sunlit canopy raindrop bursts (src/canopyglass.js) and froze hostiles during async startSortie() theatre loads (index.html).'
  ] },
  { version: 'v1.3.0', title: 'REPO CLEANUP, GITFLOW, LINTER, TYPECHECK & UNIT TESTS', bullets: [
    'Removed duplicate smoke_vendor/ (-60.7k lines) and drifted markdown docs (-1.7k lines); consolidated AI rules into concise AGENTS.md / CLAUDE.md / PLAN.md and hardened .gitignore.',
    'Added locked package-lock.json, ESLint (fixing 2 real ReferenceError bugs in flight.js and combat.js), JSDoc tsc --noEmit type-checking on state contracts, and UTF-8 / HUD hygiene checks.',
    'Added fast node:test unit suite (12 tests in ~0.3 s covering terrain decoding, G-force, state contracts, replay codec, swept proximity, and input shaping) plus CI checks gating smoke tests.',
    'Extracted typed missile_guidance.js and input_math.js modules with zero per-frame allocations and adopted Gitflow branching (develop + release/v1.3.0 -> main).'
  ] },
  { version: 'v1.2.68', title: 'MODULAR THEATRES, SCOPED AUDIO & MEMORY GUARD', bullets: [
    'Theatres are now lifecycle modules (src/theatres/): switching maps mounts the incoming theatre and unmounts the outgoing one, disposing its prop geometries instead of merely hiding them — GPU memory returns toward baseline instead of accumulating every visited theatre.',
    'The allied carrier and staged task-force pools park their GPU buffers on sorties that cannot show them (land-based or non-staged missions) and re-upload automatically when a carrier mission launches.',
    'Sortie-scoped audio: decoded radio clips are released when returning to Standby or changing airframe, so PCM RAM does not grow across a session.',
    'CI now guards memory: the smoke suite settles GPU texture/geometry counts, tours AIR_SUPERIORITY -> NAVAL_BATTLE -> CANYON_RUN -> back to Standby, and fails if either drifts more than 10% over its baseline.'
  ] },
  { version: 'v1.2.67', title: 'SCALABLE AIRCRAFT PIPELINE & ZERO-ALLOC COMBAT', bullets: [
    'Aircraft data now lives in assets/aircraft/catalog.json (hero/LOD1 GLBs, cockpit family, sound pack, aero), merged over embedded defaults at boot; unknown or removed saved airframes still land safely on the F-22A.',
    'AI fleet is keyed by aircraft type (Map<aircraftId, …>): distant bandits render on a baked LOD1 mesh — one merged geometry and one material, a single draw call per type — while near or wing-severed bandits keep the full severable hero parts. LOD1 bakes come from scripts/prep_aircraft_lod.py (meshopt-compressed; tris cut roughly in half, meshoptimizer attribute locks floor the F-15 near 19k).',
    'Combat hot paths are allocation-free: pooled flares and chaff (no push/splice churn), scratch-vector missile/bomb launches, and scratch FX vectors for rams, wing severs and engine fires.',
    'Cockpits gained a real dispose() (full rig GPU release incl. zeroed canvas bitmaps); the standby airframe switch disposes the rig before reloading, and the cockpit itself now hot-swaps in-session without a tab reload.'
  ] },
  { version: 'v1.2.66', title: 'GPU AUTO-TUNE, LAZY NVG TARGETS & CODE-SPLITTING', bullets: [
    'Frame-1 hardware auto-tuning: the GPU class (software GL, weak mobile, desktop) now sets the initial pixel-ratio cap, cloud raymarch steps, post-processing, reflection scale and anisotropy before the first frame; a saved GRAPHICS preference still wins.',
    'Cloud deck raymarch steps are now a bounded uniform driven by tier and the AUTO ladder (32/18/12/8), and AUTO level 4 drops the composer chain entirely with a 10 Hz cockpit-canvas cadence.',
    'NVG half-float render targets allocate lazily on first activation instead of at boot; daytime sky-ray and composer targets are untouched.',
    'Production bundle is now code-split (esbuild): Free Flight, Training and both cockpit builders load as on-demand chunks, trimming the initial parse for terrain sorties. Texture-quality tuning now runs inside the GLB / terrain / carrier load callbacks instead of on a timer.'
  ] },
  { version: 'v1.2.65', title: 'MISSION-MATCHED BOOT & LRU=1 TERRAIN EVICTION', bullets: [
    'Boot now loads only the pack your first sortie needs: strait and gorge boots skip the archipelago download entirely, and FREE_FLIGHT boots run on a lightweight analytic stub until a terrain mission starts.',
    'Terrain packs are LRU=1: switching theatres disposes the previous pack\'s GPU textures, decoded heightfields and clutter tables, then streams the new one on demand — Chrome RAM stays flat across map switches instead of accumulating every theatre.',
    'New deterministic disposal helpers (src/mem.js) free geometries, materials and textures and zero CanvasTexture bitmaps for immediate release.'
  ] },
  { version: 'v1.2.64', title: 'F-22A 2D PLASMA EXHAUST & VIOLET SHEAR PLUME', bullets: [
    'Upgraded the F-22A Raptor exhaust plume shader to a flatter 2D TVC rectangular cross-section with a luminous coral-peach inner core, softer Mach diamond pulses, and a feathered violet-magenta outer shear sheath.',
    'Seated the Raptor plume deeper inside the 2D nozzle throat with coral-tinted exhaust lighting and boosted close-edge heat shimmer (F-15C plume unchanged).'
  ] },
  { version: 'v1.2.63', title: 'PC CONTROL REVAMP: FLIGHT FEEL, PSM & POINTER AIM', bullets: [
    'New ARCADE flight feel (default) with full-authority controls, softened Mach stiffening, stronger pitch/roll stop-damping and a high-G carve boost; SIM keeps the classic model. Cycle it from Standby or Controls & Audio.',
    'PSM is now a deliberate two-step: hold Brake + Throttle with a centred stick for 0.65 s to arm (airframe pop cue), then pull to enter. Releasing Brake while holding Shift and the pull latches a Kulbit with reduced altitude sink; releasing the pull snaps the nose back and lights the burners.',
    'New optional AIM mouse mode steers by bank-to-turn pointer control, and a faint mouse-stick ring shows the live pointer position; WASD, menus, ground ops and autoland always override it.',
    'The PSM chase camera now stays horizon-upright, eases back/down for the Kulbit and blends its up vector smoothly on exit, with a horizontal gimbal-lock guard at +/-90 degrees pitch.'
  ] },
  { version: 'v1.2.62', title: 'ROSTER CLEANUP: EAGLE & RAPTOR', bullets: [
    'Removed the EF-2 Viper third airframe preset; the playable roster is back to the F-15C Eagle and F-22A Raptor only.',
    'Players whose saved aircraft was the removed airframe now load straight into the F-22A Raptor instead of a broken airframe.'
  ] },
  { version: 'v1.2.61', title: 'FLIGHT SMOOTHING, CARRIER DECK & COCKPIT FLOOR FIXES', bullets: [
    'Fixed the chase-camera back-and-forth jitter from the 120 Hz physics interpolation: the render pose now blends across exactly one physics step, refreshes every frame, resets cleanly on teleports, and drives the jet, cockpit rig and every camera from the same pose.',
    'Removed the pixelated grey JBD heat-shimmer wall behind the jet on the carrier deck — catapult steam and nozzle haze already carry the effect.',
    'Sealed the F-22A cockpit footwell with an opaque matte floor pan, console skirts and forward/aft bulkheads, so no exterior airframe or ocean shows through below the displays.'
  ] },
  { version: 'v1.2.60', title: '120 HZ FIXED PHYSICS, 3D REPLAY THEATER & THEATER WAR', bullets: [
    'Engine precision: shared state/combat now live in src/state.js, and flight physics runs on a deterministic 120 Hz fixed-step accumulator (max 4 substeps) with interpolated rendering — identical handling at 60, 120 and 240 Hz.',
    'Debrief gains a 3D Cinematic Replay Theater: every sortie is recorded at 10 Hz into preallocated typed-array keyframes (~15 min cap, zero GC) and can be re-flown from the debrief with play/pause, 0.5x/1x/2x speeds, timeline scrub and CHASE / COCKPIT / TOWER / ORBIT cameras.',
    'Theater War progression: sorties bank campaign credits (az_campaign, carried by pilot-code sync) that unlock SEAD and PRECISION loadouts and the EF-2 Viper paint, while a surviving Ace returns between missions with rising escalation.',
    'Loadout credits gate the Standby selector, and the campaign balance, unlocks and Ace state are reported on every debrief.'
  ] },
  { version: 'v1.2.59', title: 'AAA SHADER SPECTACLE, MACH DIAMONDS & SKIDMARKS', bullets: [
    'Cloud decks and cumulus rims catch stronger sun-angle silver lining, and warm crepuscular sun shafts now break through at dawn, golden hour and sunbreak while storm shafts stay cool silver.',
    'Afterburner plumes carry crisper, denser Mach shock-diamonds scaled by burner and Mach, and a heat-shimmer haze dances behind the raised jet blast deflector during catapult HOLD and LAUNCH.',
    'Touchdowns stamp persistent tire skidmarks — a 48-instance ring buffer on the runway and the carrier deck, with rolling marks while tracking and burnt soot pre-laid along both bow catapults.',
    'Wet decks shine harder in rain, dusk and night, the canopy picks up a dynamic sun rim glint as you bank, and slipstream rain beads race faster clean off the glass at supersonic speed.'
  ] },
  { version: 'v1.2.58', title: 'JHMCS VISOR, CLICKABLE COCKPIT & CUSTOM LOADOUTS', bullets: [
    'True off-boresight JHMCS: in first person the helmet visor now cues with speed/altitude/heading and a 60° QAAM/AIM-9X lock ring during ALT free-look or automatic head-look past 6°, so bandits can be locked well off the nose.',
    'The cockpit is clickable: left-click an MFD screen to cycle pages, the gear handle to toggle gear, the canopy lever, battery and master-arm zones — one preallocated raycaster, with tactile switch clicks.',
    'Pre-sortie loadouts in Standby: INTERCEPT, SEAD / ANTI-SHIP or PRECISION STRIKE trade extra stores against real airframe mass, drag and a 7.0–9.0 G structural limit.',
    'A third airframe joins the flightline: the EF-2 Viper, a thrust-vectoring canard strike-interceptor with procedural foreplanes, TV trim wedges, higher-alpha authority and its own squadron palette.'
  ] },
  { version: 'v1.2.57', title: 'LIVING BATTLEFIELD & WINGMAN COMMAND', bullets: [
    'Hold G, D-Left, or the WING touch button to open a 4-quadrant radial wingman wheel — COVER ME, ATTACK TARGET, CLEAR SKIES, REJOIN — and release to dispatch; a quick tap still cycles orders.',
    'The theater lives: distant CAP tracers and naval SAM smoke arcs work the sky over the fleet, and wrecks that splash down leave spreading burning oil slicks.',
    'Ships throw wider bow-spray foam in heavy seas and rain on top of their Kelvin V-wakes.',
    'On long sorties a weather front can roll in mid-mission over about 45 seconds, and storm carrier approaches now push a real crosswind drift at low altitude.'
  ] },
  { version: 'v1.2.56', title: 'VISCERAL COMBAT & DOPPLER SOUNDSTAGE', bullets: [
    'M61 fire now ejects tumbling brass casings from the starboard gun bay, and gun hits throw bright ricochet sparks (white water-geyser spray when strafing the sea).',
    'Flybys carry a radial-velocity Doppler sweep, Mach crossings crack with a twin-peak N-wave, a priority SHOOT cue fires when a lock settles in range, and radar missiles warn with a fast pitbull warble inside 1.8 km.',
    'The transonic Prandtl-Glauert vapor cone is smoother and wider, and LERX strake condensation intensifies above 5.5 G in thick air below 12,000 ft.',
    'Player kills can trigger a brief slow-motion kill-cam orbit around the wreck (chase view), and the chase camera gains a subtle speed/afterburner FOV kick.'
  ] },
  { version: 'v1.2.55', title: 'CODE HEALTH & FRAME-STABILITY TUNING', bullets: [
    'Eliminated per-frame allocations in bomb CCIP/CCRP solutions, bomb weathervaning, debris rotation, and missile seeker wander by reusing preallocated scratch objects.',
    'Added the missing logarithmic-depth chunks to the env-bake, heat-shimmer, mirage, Mach-cone, canopy-distortion and blast-shockwave shaders so depth stays correct on the HDR composer path.',
    'Cached the HUD mist and canopy moisture-film gradients, pooled canopy mist streaks, and fixed a Terrarium pixel-readback performance flag in Free Flight.',
    'Carrier openings now reset the hangar elevator, taxi progress, catapult steam and jet blast deflector cleanly on every sortie restart.'
  ] },
  { version: 'v1.2.54', title: 'GLASS COCKPIT, CONTOUR MAP HUD & CARRIER HANGAR LAUNCH', bullets: [
    'Upgraded F-22A cockpit MFDs with cyan HSI compass rose, blue/orange ADI, top-down status planform, dual circular F119 engine gauges, glareshield annunciator pills, and lower attitude wireframe.',
    'Added first-person curved canopy HUD arcs (fuel, AoA/Mach/G, climb/throttle dial, airbrake, wing/flap schematic) and upgraded the bottom-left radar into a cyan coastline/contour tactical map tablet with forward FOV cone.',
    'Added a carrier hangar-bay opening with hazard-striped deck-edge elevator, pulsing red perimeter warning lights, cyan holographic taxi chevrons, nosewheel landing-light pool, coordinated JBD raise, and SHIFT/Enter skip.',
    'Added nosewheel and main-wheel tire/shuttle smoke trailing off all three gear contacts plus denser lingering volumetric white catapult-slot steam.'
  ] },
  { version: 'v1.2.53', title: 'CLEAN AIRFRAME BATTLE DAMAGE', bullets: [
    'Removed the circular exterior scorch decal quads while keeping localized damage smoke, wing fuel-vapor wisps, slipstream sparks, and first-person cockpit electrical sparks.'
  ] },
  { version: 'v1.2.52', title: 'SLENDER ENGINE-DAMAGE SMOKE RIBBON', bullets: [
    'Reduced damaged-engine exhaust smoke spawn rate, puff expansion, velocity carry, and opacity so engine fires/seizures trail a crisp ribbon instead of obscuring the chase camera.',
    'Fixed s0/s1 particle size keys in damagefx.js localized wing/fuselage smoke emitters.'
  ] },
  { version: 'v1.2.51', title: 'CINEMATIC DOGFIGHT VISUALS & MINIMAL CHASE HUD', bullets: [
    'Tuned CLOUD_SEA and DAYLIGHT fill/ambient balance for high-contrast aircraft silhouettes against sunlit clouds.',
    'Thickened persistent dusty-white missile smoke plumes and sharpened thin high-G wingtip vortices.',
    'Added elastic chase-camera roll/G drift and an O-key Minimal/Cinematic Chase HUD toggle (world-space lock boxes, hit stamps, and RTB markers only).'
  ] },
  { version: 'v1.2.50', title: 'HIT STOP, TIME SLICING & SWEPT MISSILE COLLISION', bullets: [
    'Added a 42-48 ms micro Hit Stop freeze on heavy player hits, wing severs, close gun kills, and ace kills while keeping explosions, sparks, and HUD live.',
    'Added 4-bucket cloud sampling and 3-bucket threat-picture time slicing for distant bandits (> 3-5 km) while keeping close/ace/designated targets at full 60 Hz.',
    'Added swept relative-velocity proximity checks in missile flight so supersonic head-on shots never tunnel past their fuse radius.'
  ] },
  { version: 'v1.2.49', title: 'COMBAT INPUT BUFFERING', bullets: [
    'Added a zero-allocation 140 ms input buffer for missile/SPW pickle, flares, chaff, and ECM so inputs pressed just before a cooldown or recharge completes fire on the exact ready frame.'
  ] },
  { version: 'v1.2.48', title: 'CARRIER RTB DIRECTION MARKER', bullets: [
    'Added a dedicated cyan CARRIER RTB direction marker (on-screen diamond + off-screen edge chevron with distance and bearing, plus a compass heading-strip caret) after clearing any carrier mission.'
  ] },
  { version: 'v1.2.47', title: 'SYSTEMATIC BUG-HUNT FIXES', bullets: [
    'Removed invalid frustumCulled property from PointsMaterial in damagefx.js (eliminating Three.js console warning) and hoisted smoke options to eliminate per-frame heap allocations.',
    'Moved carrier hook-up crew onto the port catapult catwalk clear of Bow Cat 1/2 wings and gated the Fresnel meatball to astern approach trajectories.',
    'Mounted living carrier deck immediately on combatSys.init(), restored F-22A MFD brightness when exiting cockpit mid-glitch, and made combat damage-zone snapshots immutable.'
  ] },
  { version: 'v1.2.46', title: 'LIVING CARRIER DECK & NAVAL POLISH', bullets: [
    'Added articulated flight-deck crew with color-coded jerseys, animated catapult shooter launch pose, hook-up crew clearance, and stern LSO.',
    'Added a working Fresnel Lens Optical Landing System (IFLOLS "Meatball") with live 3.5-deg glideslope tracking and flashing red wave-off lamps.',
    'Replaced placeholder deck boxes with 4 wing-folded procedural naval fighters, tow tractors with rotating amber beacons, crash crane, and catapult ICC status light.'
  ] },
  { version: 'v1.2.45', title: 'ARCHITECTURE CLEANUP WAVE 1', bullets: [
    'Extracted index.html inline stylesheet into styles.css, shareable replay/leaderboard/cloud-sync UI into src/ui_social.js, and Tactical Voice Box + Reactive Radio watcher into src/ui_radio.js (zero gameplay changes).'
  ] },
  { version: 'v1.2.44', title: 'DIRECTOR MAP EDITOR & ACCESS GATE', bullets: [
    'Added a paused Three.js orthographic top-down Director Map Editor (/editor) derived directly from authoritative maps, missions, gorge sites, and geography modules.',
    'Includes outliner search, kind layers with counts, atomic snap drag-and-drop, bounded undo/redo, enemy AI aggro/leash/patrol overlays, isolated local draft recovery, and validated proposal export/import.',
    'Added fail-closed Cloudflare Pages middleware (/editor/*) enforcing exact IP allowlisting, constant-time passphrase verification, and IP-bound HMAC-SHA256 HttpOnly Strict cookies.'
  ] },
  { version: 'v1.2.43', title: 'DYNAMIC BATTLE DAMAGE & COCKPIT DISTRESS', bullets: [
    'Added localized airframe damage zones with exterior scorch/burn decals, trailing oil smoke, wing fuel-vapor wisps, and slipstream sparks in external views (flight physics unchanged).',
    'Added peripheral canopy oil/soot streaks, F-15C/F-22A MFD power dips, scanline glitches, and zone-damage planform readouts, plus first-person cockpit electrical sparks.',
    'Added layered hull-impact crunch, high-G wounded-airframe stress creaks, and high-altitude canopy depressurization audio.'
  ] },
  { version: 'v1.2.42', title: 'CARRIER AUTOLAND SEA & TERRAIN AVOIDANCE', bullets: [
    'Added forward-looking sea/wave and terrain clearance checks across PATTERN, GLIDE, and FLARE approaches with pull-up G boost and a hard post-integration safety floor so autoland never flies through water or hills.',
    'Pattern entry now picks the clearer side around high island terrain and clamps all pattern waypoints above local terrain and wave height.'
  ] },
  { version: 'v1.2.41', title: 'THREE.JS PERFORMANCE & ZERO-ALLOCATION PASS', bullets: [
    'Fixed a 60 Hz cloud-sorting bug in syncCamera() and culled inactive cloud puffs from sort/upload/instancing, cutting cloud buffer uploads by ~12x and draw instances by ~40%.',
    'Distance-culled ship wave sampling beyond 3.5 km, trimmed ocean buoyancy inversion to the 4 dominant Gerstner waves, scaled planar reflections under adaptive AUTO graphics, and eliminated per-frame audio/VFX/canopy object allocations.'
  ] },
  { version: 'v1.2.40', title: 'ULTRA-REALISTIC WATER REFINEMENTS', bullets: [
    'Upgraded the ocean mesh to 96x128 radial rings with per-wave vertex footprint fading to eliminate mid-range wave aliasing, and added 4-step Gerstner horizontal inversion to waveHeight() for exact crest buoyancy and sea-skimming.',
    'Added 360-deg atmospheric & solar Mie sky reflections, physical Schlick water Fresnel (F0 = 0.02), and tighter lacy Jacobian storm-crest foam.'
  ] },
  { version: 'v1.2.39', title: 'REFINED 3D SKY RAYS & MOONLIT SHAFTS', bullets: [
    'Added smooth overscan edge fade and a focused sun-cone energy mask to the occlusion-aware crepuscular sky-ray pass so shafts never pop during rolls or wash out the horizon.',
    'Eliminated foreground ray spill on the cockpit and airframe (< 450 m), added subtle moonlit sky rays in STORM OPS, and aligned 3D storm shafts with the raised cloud deck.'
  ] },
  { version: 'v1.2.38', title: 'HIGHER CLOUD DECK & CUMULUS ALTITUDES', bullets: [
    'Raised cumulus banks (4,800-11,500 ft), Cloud Sea decks (5,800-8,500 ft), and the upper cloud deck (12,500-17,000 ft) well clear of islands and the sea surface, with rain ceiling adjusted to match.'
  ] },
  { version: 'v1.2.37', title: 'DYNAMIC MENU SHUFFLING & AVIONICS SFX', bullets: [
    'Added autoplay-safe tactical avionics sound effects when shuffling across Standby/Pause menu rows (dynamic pitch & rapid-scroll ratchet), cycling values, and confirming or dismissing panels.',
    'Added a smooth sliding highlight rail, directional value-flip animations, 110 ms key-hold repeat shuffling, and a subtle hangar camera nudge when changing mission, loadout, livery, or weather.'
  ] },
  { version: 'v1.2.36', title: 'F-22A INTERNAL WEAPONS BAYS & 2D THRUST VECTORING', bullets: [
    'F-22A Raptor now snaps open its ventral or side internal weapons bay doors (0.20 s pneumatic sequence with bay audio, cockpit BAY OPEN // RCS warning, and a brief radar-signature spike) before launching missiles or bombs, while keeping the full 9.0 G internal-stores limit.',
    'F-22A 2D exhaust nozzles now deflect +/-20 deg in pitch with matching plume vectoring, and thrust-vectoring authority keeps the Raptor responsive at low airspeed and in post-stall nose-pointing maneuvers.'
  ] },
  { version: 'v1.2.35', title: 'DYNAMIC 3D SEA & INTERACTIVE CLOUDS', bullets: [
    'Upgraded the ocean to a camera-centered radial 3D Gerstner mesh with coastal shoaling, Beaufort sea-state swells, wave-relative sea-skimming, expanding bomb/missile water ripples, and ship heave, pitch, and roll.',
    'Cumulus banks now drift with altitude wind shear and wrap continuously across the theatre while slowly billowing and keeping ocean shadows synchronized.',
    'Flying through clouds now carves temporary wake tunnels through both 3D cumulus banks and the upper cloud deck, sweeps 3D vapor sheets past the canopy, triggers breakout wingtip vortices, and adds convective turbulence.'
  ] },
  { version: 'v1.2.34', title: 'EXHAUST HEAT-HAZE DISTORTION FIX', bullets: [
    'Toned down jet exhaust heat-shimmer distortion to a subtle high-frequency air shimmer instead of warping the tail and terrain behind the aircraft.',
    'Added a horizontal tailplane occluder and tightened the exhaust distortion cone so the nozzles and elevators stay crisp from chase camera angles.'
  ] },
  { version: 'v1.2.33', title: 'SECURITY, SAFER DEPLOY & FASTER COLD BOOT', bullets: [
    'Leaderboard rows are now built with safe DOM nodes, scores validate rank/date, and the public APIs use a strict origin allowlist, per-IP rate limits and protected profile writes.',
    'Production headers add X-Content-Type-Options, Referrer-Policy, X-Frame-Options, Permissions-Policy and a game-safe Content-Security-Policy.',
    'Deploy now ships a clean, bundled dist folder: internal docs/scripts and raw source models stay off the live site, the terrain pack tags are content-hashed, and cold boot needs only 22 requests.'
  ] },
  { version: 'v1.2.32', title: 'DYNAMIC COCKPIT TURN & ROLL HEAD LOOK', bullets: [
    'Pilots now automatically glance toward the turn direction on roll-in and look up through the upper canopy during banked pulls, barrel rolls, and inverted maneuvers — no Alt hold required.',
    'Head tracking smoothly centers when firing guns, lining up a boresight target, using manual Free Look / Padlock, or can be toggled via [ AUTO LOOK: ON / OFF ].'
  ] },
  { version: 'v1.2.31', title: 'FORGIVING ARCADE G-FORCE TUNING', bullets: [
    'Fixed phantom AoA-coupling G spikes by reading exact aerodynamic acceleration directly from the flight model.',
    'Retuned G tolerance (~9.6 G fresh), stamina drain, and recovery so consecutive rolls and hard dogfight turns stay responsive without abrupt blackouts.'
  ] },
  { version: 'v1.2.30', title: 'REALISTIC PILOT G-FORCE SYSTEM', bullets: [
    'Load factor is now measured from actual airframe acceleration, with structural limits scaled by external bomb stores; a clean jet keeps the full 9 G envelope.',
    'Pilot stamina, G-suit, anti-G straining and perfusion-based greyout, tunnel, redout and G-LOC replace the old single strain counter, with difficulty-scaled reaction times.',
    'Head motion is a damped spring driven by the new system in both cockpits, with deterministic buffet, reduced free look under load, and a single post-process G effect instead of stacked CSS/HUD veils.',
    'Cockpit G audio now includes real breathing, buffet rumble and an over-G warble; the HUD shows a structural-limit caret and OVER G flash.'
  ] },
  { version: 'v1.2.29', title: 'F-22A COCKPIT DISPLAY ORIENTATION FIX', bullets: [
    'Fixed inverted vertical UV mapping on the F-22A cockpit MFD and UFD screens so all six displays render right-side up.'
  ] },
  { version: 'v1.2.28', title: 'F-22A GLASS COCKPIT DISPLAY FIX', bullets: [
    'Fixed blank/solid-color F-22A MFD and UFD cockpit screens by normalizing Meshopt-quantized display quad UVs back to full [0, 1] coordinates.'
  ] },
  { version: 'v1.2.27', title: 'AIRCRAFT SWITCH & CACHED RELOAD FIX', bullets: [
    'Fixed a cached-reload freeze at 0% when switching between F-22A and F-15C: removed bare-specifier Three.js addon modulepreload links that could race the import map from disk cache.'
  ] },
  { version: 'v1.2.26', title: 'INSTANT REPEAT VISITS, EARLY PREFETCH & F-22A COMPRESSION', bullets: [
    'Cloudflare Pages now deploys only after the 18-scenario smoke suite passes; CPU-only CI gets a longer NAVAL_BATTLE budget, a 15 s boot-time gate, a cold-boot download-order check and a p95 frame-time readout.',
    'Leaderboard submissions are checked for plausible time/score/kill caps and valid replay tokens, with double-submit dedupe. Cloud profile writes now require a per-browser 128-bit secret so a guessed sync ID cannot overwrite another pilot.',
    'Touch-only and low-memory devices start in LOW graphics with tighter texture anisotropy; UTF-8 mojibake is fixed in the roadmap/wet-deck sources and now fails CI automatically.',
    'Long-term immutable caching (_headers) paired with automatic content-hash ?v= stamping eliminates repeat-visit revalidation and guarantees every module loads once.',
    'Early <head> prefetch + modulepreload hints start downloading the selected jet and archipelago terrain immediately alongside JS parsing, while terrain decoding runs off-thread in a Web Worker.',
    'Self-hosted WOFF2 fonts, minified Three.js r160, and Meshopt + WebP compression on the F-22A airframe (2.43 MB -> 0.74 MB) and glass cockpit (3.76 MB -> 0.85 MB) cut cold-boot payload further.'
  ] },
  { version: 'v1.2.25', title: 'FASTER COLD BOOT', bullets: [
    'The airframe model now downloads alone: the 62 sound clips, the F-22A cockpit model and the two extra terrain packs (about 10 MB combined) start only after the jet is ready, instead of fighting it for bandwidth.',
    'Sounds and the cockpit keep streaming during the briefing screen, so everything is in place by the time you launch.'
  ] },
  { version: 'v1.2.24', title: 'COCKPIT COMBAT AUDIO & RIVAL BFM OVERHAUL', bullets: [
    'Sealed canopy audio now opens up under afterburner, high G and buffet (1.15-2.4 kHz) with stronger slipstream, engine presence and cannon crack, so first-person dogfights feel immediate without losing the muffled cockpit character.',
    'Near-missing rounds now snap past the canopy with a short supersonic whip, rate-limited so a 50-round/s burst never turns into an audio pile-up.',
    'CRIMSON-1 flies a full tactical BFM repertoire: head-on offset merges, rolling scissors gun defense, high and low yo-yos, lag-roll displacement and real post-stall pitch reversals.',
    'Close rival merge passes now raise a Doppler whoosh and flyby pulse, and rival difficulty scales turn rate, reaction time and gun dispersion.'
  ] },
  { version: 'v1.2.23', title: 'FAST STARTUP, SELF-HOSTED ENGINE & GPU FALLBACK', bullets: [
    'Startup payload cut by roughly 70%: 87 cockpit/warning samples re-encoded from WAV to 44.1 kHz MP3 (14.64 MB to 2.49 MB) and the F-15C airframe rebuilt with Meshopt geometry compression plus 1K WebP textures (11.10 MB to 2.82 MB), preserving every nozzle, hinge and weapon-store node.',
    'Three.js r160 and the exact addons the game uses now ship inside the game folder instead of a CDN, so cold boots never wait on an external host.',
    'Software rasterisers (SwiftShader / llvmpipe / Mesa offscreen) default to LOW graphics, skip shader warm-up and bypass the HDR composer; an explicit HIGH setting still overrides.',
    'WebGL creation failure now shows a clear WEBGL UNAVAILABLE panel with the hardware-acceleration hint instead of hanging on the loading bar.',
    'On the other aircraft the bandit fleet GLB streams in after the cockpit is ready, so menu and sortie startup are no longer blocked by it.'
  ] },
  { version: 'v1.2.22', title: 'BLACK-SCREEN FLICKER FIX', bullets: [
    'Fixed full-screen black HDR bloom flickers on Windows GPUs by eliminating negative-base GLSL pow(x, 2.0) NaNs across the canopy glass, Mach cone, ocean jet-wash, blast, and wake shaders.'
  ] },
  { version: 'v1.2.21', title: 'PHOTO MODE CLOUD DEPTH FIX', bullets: [
    'Fixed distant clouds rendering in front of the jet when orbiting in Photo Mode (Shift+C) by keeping volumetric cloud depth, sun lighting, and ocean camera uniforms synced every frame.'
  ] },
  { version: 'v1.2.20', title: 'L-KEY AUTOLAND SAFETY TOGGLE', bullets: [
    'Added a persistent [ L AUTOLAND: ON / OFF ] toggle in Controls & Audio / Pause menu: turning it OFF makes L strictly toggle landing gear so you never accidentally engage autoland (Shift+L still triggers manual autoland if desired).'
  ] },
  { version: 'v1.2.19', title: 'COLD-START EXHAUST & DECK STEAM FIX', bullets: [
    'Cold & dark jets on the carrier deck no longer emit idle exhaust plumes, nozzle glow, heat shimmer, or deck steam until you spool up the engines.'
  ] },
  { version: 'v1.2.18', title: 'STORM OPS FREEZE FIX, SAM TARGETING & LIGHTING PRESERVATION', bullets: [
    'Fixed a WebGL shader/fog freeze when entering STORM OPS or heavy rain curtains.',
    'Fixed Canyon Run SAM batteries lofting off-bore and losing lock on launch: SAMs now boost cleanly toward you with wider seeker tracking.',
    'Destroying the mission objective and entering RTB no longer forces Golden Hour lighting, preserving your selected time of day.'
  ] },
  { version: 'v1.2.17', title: 'PHOTOREALISTIC CANOPY RAIN, DROPLET REFRACTION & STORM RAIN CURTAINS', bullets: [
    'Overhauled 3D cockpit canopy rain with dense multi-scale beading and organic meandering gravity rivulets on the carrier deck that smoothly clear the center sightline into fast-whipping slipstream streaks above 140 kt.',
    'Added real screen-space droplet refraction through the distortion pass so carrier deck lights, island floodlights, sky and clouds bend through water beads on the canopy, plus lightning-flash glints.',
    'Upgraded exterior storm rain with a denser, lightning-lit rain volume (2,800 varied streaks), 6 drifting volumetric downpour curtains under the storm deck, and richer STORM OPS rainfall.'
  ] },
  { version: 'v1.2.16', title: 'CARRIER COLD-START, DIEGETIC COCKPIT HUD, MUFFLED CABIN AUDIO & MACH 1 VAPOR', bullets: [
    'Carrier-launch sorties now begin cold & dark inside the cockpit with dark MFDs and open canopy: step through Battery & Avionics (I / 1), Canopy Seal (I / 2), and Engine Spool (I / 3) before catapult launch, or press Enter anytime for Quick Start.',
    'First-person cockpit now defaults to a clean Diegetic Minimal HUD (press O to toggle Full HUD), hiding floating radar and arcade overlays so you fly off the collimated HUD glass, physical 3D MFDs and brief single-line objective prompts.',
    'Overhauled sealed-cockpit audio for calm-to-chaos contrast: deep 480 Hz cabin muffling in cruise, darker sub-bass Vulcan cannon and missile rail-kick thumps, plus heavy hull-impact concussion thuds and temporary hearing-muffle dips on hits and close blasts.',
    'Replaced the hard-edged Mach 1 nose cone with a feathered, sun-lit mid-fuselage Prandtl-Glauert vapor cloud, expanding Mach 1.00 shock disc, altitude/humidity scaling and over-wing vapor surge, and cleaned up low-altitude water wake/spray artifacts.'
  ] },
  { version: 'v1.2.15', title: 'PHOTO CAPTURE MODE, CRUISE HOLD & ZERO-DRIFT FREE CAM', bullets: [
    'Press Shift+C in flight for instant freeze-frame Photo Mode: hides the HUD, lets you orbit 360°, zoom with the mouse wheel, adjust FOV with Q/E, and capture clean PNG screenshots with P or Enter.',
    'Press U to engage Cruise Hold autopilot: levels wings and holds your current heading, altitude and cruise speed hands-free while looking around.',
    'Free Cam (Alt / middle-click) now locks the cursor at its original spot and restores your exact pre-look stick aim on release with zero drift.'
  ] },
  { version: 'v1.2.14', title: 'WATER REFLECTIONS, DIAMOND SPARKLE & JET-WASH PICKUP VFX', bullets: [
    'Your jet, glowing afterburners and nearby aircraft now reflect directly on the ocean and canyon river underneath you.',
    'Added multi-scale twinkling diamond sun sparkles dancing across sunlit wave crests.',
    'Skimming below 180 ft over sea or river now kicks up a 3-layer jet-wash: churning V-wake foam and ripples on the water surface, twin curling wingtip-vortex spray curtains, and sunlit water droplets.'
  ] },
  { version: 'v1.2.13', title: 'CANYON RUN OVERHAUL — CARRIER LAUNCH, GLACIAL GORGE & BREACH AMBUSH', bullets: [
    'CANYON RUN now launches by catapult from the carrier task force 5.5 km south of the fjord mouth and recovers back aboard ship.',
    'The gorge is carved as an organic glacial canyon with varying width, asymmetric river-bend banks, cliff ledges, undulating riverbed and a wider 1.2 km target valley.',
    'Target fortress destruction is intuitive with both MSL (2-hit lock-on from 3.5+ km) and tap-to-drop guided bombs under a 1,500 ft radar ceiling.',
    'Leaving the canyon or climbing above the ceiling before destroying the fortress triggers a brutal SAM barrage and scrambles 2 pursuing interceptor bandits.'
  ] },
  { version: 'v1.2.12', title: 'TERRAIN V3.1 — DEM-ALIGNED AIRFIELD, ORGANIC COASTS & REAL-WORLD LANDMARKS', bullets: [
    'Each theatre is re-framed on its real fjord landscape so the airbase sits on a natural coastal lowland with open-water approaches, and Port City now lines a real bay with a quay shelf and seawall.',
    'No more square ground: the airfield blends into the coast with a crisp rock revetment and noise-broken grading, and terrain colours no longer show rectangular patches.',
    'Bridges now span real water narrows land to land, while ships, oil rigs and the wind farm sit in open water and lighthouses and radar stations crown actual headlands and summits on every map.',
    'Port City, the airbase and nearby villages are connected by draped roads with traffic and streetlights, and floating leftovers from the old islands are gone.'
  ] },
  { version: 'v1.2.11', title: 'GRAPHICS SELECTOR, ADAPTIVE QUALITY, SHARPER TEXTURES & TOPOGRAPHIC MAPS', bullets: [
    'New [ GRAPHICS: AUTO / HIGH / LOW ] button in Controls & Audio. AUTO watches your frame rate and smoothly trades resolution, sky-ray samples and water reflections to hold it, then steps back up when there is headroom.',
    'Runway markings, carrier deck lines, terrain detail and airframe decals stay crisp at grazing angles (capped 8x anisotropic filtering), with colour and data textures handled correctly.',
    'The radar and debrief maps now show raised-relief hillshading with fine 50 m and bold 250 m elevation contours, drawn once per theatre so they cost nothing in flight.'
  ] },
  { version: 'v1.2.10', title: 'ULTRA-REALISTIC OCEAN, MIRROR REFLECTIONS & CREPUSCULAR SKY RAYS', bullets: [
    'The sea is rebuilt around an 8-wave deep-water swell shaded per pixel: crisp wave faces up close that melt smoothly into the horizon with no shimmer, a turquoise glow through sunlit crests and a sparkling HDR sun path.',
    'Breaking crests now throw lacy, cellular whitecap foam, and the carrier and escorts leave real Kelvin wakes: 19° diverging wave arms, a churned white stern wash and a calm slick behind them.',
    'Coastlines, islands, ships and the carrier island are mirrored in the water, rippling with the waves.',
    'Low sun now casts true crepuscular rays that stream through gaps in clouds and around mountain ridges, while the cockpit, terrain and ships keep full contrast.'
  ] },
  { version: 'v1.2.9', title: 'TERRAIN V3 — REAL-WORLD NORDIC & ALPINE DEM LANDFORMS', bullets: [
    'Replaced procedural oval islands and straight mainland walls with true 1.0x real-world Earth elevation stitched offline from open AWS Terrarium DEM tiles: Lofoten Islands & Vestfjorden (Archipelago), Lysefjord & Aurlandsfjord (Gorge), and Alaska Kenai Fjords (Strait).',
    'Added a 160 x 160 km real-world outer DEM horizon ring (horizon16.bin) so surrounding Norway and Alaska mountain ranges continue seamlessly to the 131 km clipmap horizon.',
    'Added heightmap raymarched mountain self-shadows so spires and fjord walls cast long shadows across valleys and water, plus dual-ridged close-range rock relief.'
  ] },
  { version: 'v1.2.8', title: 'CONTROLLER FIX & GAMEPAD KEYBIND CHEAT-SHEET', bullets: [
    'Fixed desktop Xbox / PlayStation / Pro controller flight controls: A/Cross now fires guns cleanly, RT/LT triggers drive throttle, afterburner, airbrake and LT+RT post-stall (PSM), LB/RB control rudder yaw (LB+RB = barrel roll) and D-Pad maps NVG, Gear, Wingmen and ECM.',
    'Added full controller menu, pause and debrief navigation (D-Pad/Stick + A confirm / B back).',
    'Added auto-detected Xbox & PlayStation controller keybind cheat-sheets to both the in-flight F1 / Hold-View overlay and the Controls & Audio panel.'
  ] },
  { version: 'v1.2.7', title: 'MOBILE TOUCH CONTROLS OVERHAUL', bullets: [
    'Replaced the small fixed mobile pad with a floating left-half virtual stick using a smooth precision curve, stick-release damping and optional tilt gyro steering.',
    'Added a live-fill vertical throttle slider with AB/BRK zones, quick-hold AB & BRK combat buttons, and ◄ YAW / YAW ► rudder buttons.',
    'Added a bottom-right combat thumb-arc (GUN, MSL, LOCK, WPN, FLR, AB, BRK), top utility rail (CAM, NVG, SYS ▾, PAUSE), collapsible [SYS ▾] drawer (GEAR, ECM, WING, ROLL, PSM, GYRO, INV) and empty-sky drag free-look.'
  ] },
  { version: 'v1.2.6', title: 'DISTANT RANGES WITH REAL RELIEF', bullets: [
    'The far mountain ranges beyond the 40 km battle area now rise in ridged spurs and valleys instead of one smooth snowfield, so high-altitude and clear-sky views read as real mountains all the way to the horizon.',
    'Crash, missile and CCIP heights still match the rendered ground exactly out there.'
  ] },
  { version: 'v1.2.5', title: 'AERODYNAMIC VAPOR, WIND & THERMAL VFX', bullets: [
    'Replaced dotty over-wing vapor sprites with conformal 3D wing/LERX condensation shells and spiral LEX vortex tubes with scrolling turbulence and sun shading.',
    'Added depth-occluded exhaust heat shimmer (tail/wings never warp behind plumes), buoyant-to-supersonic plume drift, nozzle thermal heat-soak glow and hot-runway asphalt mirage.',
    'Added < 45 m AGL directional jet-blast dust/mist/spray kick-up, ambient ridge & ocean wind spindrift, speedbrake/post-stall dorsal wake and multi-ring Prandtl-Glauert Mach shock condensation.'
  ] },
  { version: 'v1.2.4', title: 'LIVING WORLD — STREAMED FORESTS, VILLAGES, TRAFFIC & HERO LANDMARKS', bullets: [
    'Up to 30,000 conifers and broadleaf trees now grow where the baked terrain says forest, streamed in around you out to 8 km, with boulder scree on rocky slopes.',
    'Villages sit in the flat farm valleys, linked by roads with live traffic; at dusk and night their windows, headlights and taillights glow.',
    'New landmarks: an oil refinery near Port City, early-warning radomes on the high summits, SAM batteries on the hills, and a hydroelectric arch dam and reservoir in the Gorge (all solid to fly into).',
    'Every prop is anchored to the exact rendered ground, so nothing floats or sinks, and gentle coastal plains now have narrow beaches instead of wide sand.'
  ] },
  { version: 'v1.2.3', title: 'TERRAIN V2 — BAKED EROSION WORLDS & 131 KM GPU CLIPMAP', bullets: [
    'Every theatre is now a hand-authored 40 x 40 km world, pre-baked offline with hydraulic and thermal erosion at 2048 x 2048: carved gullies, scree fans, braided drainage and razor ridgelines.',
    'A northern and eastern snow-capped alpine mainland (peaks to ~1,700 m) frames the Archipelago, the Gorge rises into a granite massif, and the Strait walls tower 1,100–1,550 m.',
    'A seamless 8-level GPU clipmap draws terrain out to 131 km with no popping or tile seams, and crash, missile, bomb and CCIP heights match the rendered ground to the centimetre.',
    'Runway 18/36, both approach funnels, the canyon trench and gates, and the Strait channel are kept exactly as before.'
  ] },
  { version: 'v1.2.2', title: 'CINEMATIC VFX OVERHAUL & YOUTUBE MUSIC FIX', bullets: [
    'Added a half-res screen-space distortion pass for animated jet nozzle heat shimmer, Mach shockwave collars and expanding blast pressure waves.',
    'Upgraded afterburner Mach diamonds to warm plasma cores, upgraded explosion & missile smoke to a 4x4 normal-lit thickness atlas, and added pooled dynamic flash lights illuminating the jet, cockpit and ground on detonations and flares.',
    'Added IMAX lens cues (edge-weighted radial speed blur keeping the HUD reticle crisp, horizontal anamorphic sun/flare streaks, crepuscular sun shafts, subtle 35mm film grain) and transonic/explosion camera shake, with a [ CINEMATIC: ON ] toggle in Controls & Audio.',
    'Replaced dead YouTube Music presets with verified working playlists and fixed clipboard pasting and early-load queuing.'
  ] },
  { version: 'v1.2.1', title: 'FLYOUT VISUAL REBUILD — CLEAN VOLUMETRIC CLOUDS, SLEEK OCEAN & CRISP TERRAIN', bullets: [
    'Clouds are clean and silky: the grainy stipple and hatching in the volumetric deck are gone, cloud bellies are brighter and airier, low cumulus is softer, and the Cloud Sea now leaves most of the sky open blue.',
    'The ocean reads as deep, sleek sapphire water: no more white-and-navy blotches, gentler swell, softer cloud shadows, a realistic horizon reflection and a crisp glittering sun lane.',
    'Terrain gets a new seamless rock-and-grain detail texture, so cliffs show sharp fractures, and runways, beaches and hills have fine surface texture with organic shorelines instead of smooth plastic.',
    'Cloud Sea now flies under a blazing low sun ahead and to the left with a cobalt-to-cyan sky, Daylight has raking light on the mountains, and looking into the sun gives a soft creamy glare.'
  ] },
  { version: 'v1.2.0', title: 'FLYOUT-GRADE ATMOSPHERE, CLOUD BLOOM & SOLAR GLARE', bullets: [
    'Rebuilt daylight, dawn, golden-hour and cloud-sea lighting with ~5:1 sun-to-shadow mountain contrast, stratospheric zenith darkening above 15,000 ft, smooth camera auto-exposure and outdoor sky-ground airframe reflections.',
    'Replaced flat distance fog on terrain, forests and ocean with directional two-tone Mie aerial perspective and height-exponential valley mist pooling in canyons and coves.',
    'Deepened hydraulic erosion gully striations and synchronized wrap-free cloud shadows across mountains and ocean specular glitter.',
    'Added sun-through-cloud HDR silver linings on both the upper volumetric deck and 3D cumulus banks, all-cloud solar occlusion, and a display-space photographic solar glare veil with filmic split-tone grading.'
  ] },
  { version: 'v1.1.90', title: 'CONTINUOUS M1 CANNON FIRE FIX', bullets: [
    'Fixed desktop M1 / F continuous Vulcan cannon fire being cleared every frame when the mobile touch HUD was hidden.'
  ] },
  { version: 'v1.1.89', title: 'ALPINE PEAKS, MULTI-BIOME TERRAIN & TURQUOISE SHOALS', bullets: [
    'Combat-theatre mountains across the Archipelago and Naval Strait now rise into sharper jagged spires, incised tributary valleys, indented coastal coves and deeper hydraulic/thermal erosion channels.',
    'Upgraded multi-biome terrain shading pairs lush emerald valleys with warm arid golden-ochre highlands, crisp slope-gated granite and basalt cliffs, stronger ridge/cavity ambient occlusion, sharper triplanar rock relief and snowcaps that cling to high flat ledges.',
    'Coastlines now blend into golden-sand beaches and luminous turquoise-emerald shallows with Beer-Lambert depth tinting, visible sunlit seabed shelves and organic shoreline surf foam.',
    'Every protected landmark — Archipelago AFB runway and approaches, Port City, strait bridges, carrier sea lanes and the CANYON_RUN trench and gates — remains strictly preserved.'
  ] },
  { version: 'v1.1.88', title: 'ERODED TERRAIN & SHARPER ROCK', bullets: [
    'Mountains across the Archipelago and the Naval Strait fjords are now carved by simulated rain and rockfall: real gullies, sharper ridgelines, scree fans and alluvial deposits below the peaks.',
    'Cliffs, ridges and canyon walls catch the sun with fine rock detail, rock shows through on steep ground, and snow now clings to the flatter ledges of the high peaks instead of the sheer faces.',
    'CANYON_RUN walls show layered sandstone and basalt strata with scree at their base; gullies and valleys get deeper shadows, and riverbeds, wet sand and snow have a subtle sheen.',
    'The runway, approach paths, Port City, the bridges and the canyon route are untouched, so landing, flying the canyon and every crash check behave exactly as before.'
  ] },
  { version: 'v1.1.87', title: 'MOBILE CONTROL RELEASE FIX', bullets: [
    'Touch action buttons now release correctly when you lift your finger, even if the browser moves the pointer off the button or cancels the gesture. Guns, missiles and the virtual stick no longer stay stuck down.'
  ] },
  { version: 'v1.1.86', title: 'MODULAR ENGINE REFACTOR — OCEAN, WINGMEN, FLIGHT, DRONES & ACE BFM', bullets: [
    'The two largest source files were split into focused single-responsibility ES modules with factory-wired dependencies. Flight physics, wingman BTT, the animated ocean, the drone swarm and the ace BFM state machine are now independent modules with the same zero-allocation behaviour.',
    'No gameplay changes: every debug hook, telemetry field and HUD readout still reports the same values.'
  ] },
  { version: 'v1.1.85', title: 'GAMEPAD API & MOBILE TOUCH CONTROLS', bullets: [
    'Standard Xbox / PlayStation / Switch Pro controllers now fly the jet: dual-stick pitch and roll with a smooth response curve, trigger throttle and afterburner, shoulder yaw, and face buttons for guns, missiles, lock, weapons, flares, camera and pause.',
    'Touch devices get an on-screen virtual stick, throttle slider and action cluster. Mouse and keyboard behaviour is unchanged when no controller or touch input is active.'
  ] },
  { version: 'v1.1.84', title: 'FREE FLIGHT ANY-CITY SEARCH, OSM RUNWAYS & ATTRIBUTION', bullets: [
    'Search any city, airport code or raw lat,lon from the Free Flight Standby row and fly there instantly, with the required OpenStreetMap, Esri and AWS Terrarium attribution shown while in Free Flight.',
    'OpenFreeMap vector tiles now render real airport runways and taxiways alongside buildings.'
  ] },
  { version: 'v1.1.83', title: 'GUIDED TRAINING SORTIE', bullets: [
    'A new TRAINING mission in Standby walks new pilots through afterburner, banking, the three-way camera cycle, missile lock and kill, flare defence and a cannon pass in a safe, step-by-step live flight.',
    'Each step is announced by Overlord with an on-screen objective card; completing all six qualifies you for combat sorties.'
  ] },
  { version: 'v1.1.82', title: 'RUNWAY LANDING, TAXI & MID-SORTIE REARM/REPAIR', bullets: [
    'Complete the Archipelago AFB recovery loop: fly the ILS 3-degree glideslope, touch down, brake and taxi into the rearm apron, then get a full 4-second rearm, repair and refuel without ending the sortie.',
    'The pit-stop now smoothly restores airframe and fuel during servicing, announces over the radio, and leaves you cleared for a fresh takeoff.'
  ] },
  { version: 'v1.1.81', title: 'PILOT PROFILE CLOUD SYNC & SAVE EXPORT/IMPORT', bullets: [
    'Your rank, kills, unlocked liveries and loadout preferences can now be copied as a compact AZP1 pilot code or exported as a JSON file — no account needed.',
    'Optional Cloud Sync links that record to an anonymous AZ-XXXX-XXXX Pilot Sync ID, with automatic non-destructive merging so progress is never lost when moving between browsers or devices.'
  ] },
  { version: 'v1.1.80', title: 'SHAREABLE DEBRIEF REPLAYS & GLOBAL LEADERBOARD', bullets: [
    'Copy a compact replay link from the debrief screen and let friends watch your exact flight trace, kills, rank, aircraft and score — no account or backend required.',
    'Submit your score to the global mission leaderboard, or fall back to a clean local personal board when the API is unavailable. Watch any leaderboard entry\'s trace directly from the board.'
  ] },
  { version: 'v1.1.77', title: 'BOOT PROGRESS HUD & ASSET LOADING OPTIMIZATION', bullets: [
    'A tactical boot HUD now shows live percentage, downloaded MB and the current stage (AIRFRAME / COCKPIT / CARRIER / SFX / SHADERS) instead of a bare LOADING F-15... label, with the correct aircraft name for the F-22A Raptor.',
    'Sound effects now preload in small batches with the active airframe\'s engine, weapon and RWR clips first, so the GLB downloads keep their HTTP connections. Boot time is measured and exposed as __az.bootMs.'
  ] },
  { version: 'v1.1.76', title: 'STORM REALISM PASS 2 // WET DECK & COCKPIT GLOW', bullets: [
    'OVERLORD\'s flight deck now gets wet in naval ops and storms: a damp sheen that catches the moon, with amber deck-edge lights, new orange island beacons and your afterburner glow smearing across it during the catapult hold and the RTB approach.',
    'Fixed the carrier\'s deck-edge lights, which were floating over the sea beside the ship; they now run along both edges of the flight deck.',
    'F-15C cockpit instruments, displays, the UFC and the caution panel are brighter and crisper, with a soft glow against a dark storm cockpit, and the HUD glass reads as a lit optic.'
  ] },
  { version: 'v1.1.75', title: 'STORM OPS // STORM REALISM PASS 1', bullets: [
    'New STORM OPS conditions: a dark, moody storm deck under a cool silver moon that rim-lights the jets, a near-black sea with a narrow moonlit glint, light rain, lightning and heavy chop.',
    'Moonlight now breaks through the storm in soft god-ray shafts falling to the sea.',
    'STORM OPS rolls in automatically for NAVAL BATTLE phase 3, and you can pick it any time from STANDBY → Weather / Time.',
    'Bloom is now reserved for real light sources (afterburners, explosions, deck and nav lights, tracers, cockpit displays), so bright skies and cloud tops no longer wash out; exposure was retuned to match.'
  ] },
  { version: 'v1.1.74', title: 'HEADLESS CI SMOKE TESTS', bullets: [
    'A zero-dependency Playwright smoke suite now boots the real game in headless Chromium and checks menu boot, every mission, the F-22A camera cycle, wingman physics, ace BFM, warp telemetry and the debrief screen before each deploy.',
    'Every push and pull request to main runs the suite as a GitHub Action, catching JS exceptions, failed asset requests, WebGL errors and NaN flight state automatically.'
  ] },
  { version: 'v1.1.73', title: 'YOUTUBE MUSIC PLAYER', bullets: [
    'The bundled scenario soundtrack is gone. Music now streams from a YouTube / YouTube Music playlist you pick, so the game ships ~10 MB smaller and the score is always yours to choose.',
    'Paste any playlist or video URL into the new [▾] playlist panel, or use the quick presets and RESET DEFAULT. Your choice is remembered between sessions.',
    'Music controls moved to the top-right bar: ‹ / ▶ / › for tracks, SHUF for shuffle, K for play/pause, and , / . for previous / next. Radio calls duck the music automatically, and embed-blocked videos are skipped.'
  ] },
  { version: 'v1.1.72', title: 'BROWSER SHORTCUT LOCK & AUTO-FULLSCREEN', bullets: [
    'Launching or resuming a sortie now automatically engages DOM Fullscreen + full navigator.keyboard.lock() so Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+R, Alt+Left/Right, and Tab no longer trigger browser shortcuts while flying.',
    'Added capture-phase shortcut blocking, F11 DOM-fullscreen shortcut-lock intercept, and a [ KEY LOCK: LOCKED / OFF ] toggle in Standby.'
  ] },
  { version: 'v1.1.71', title: 'DREAMY ATMOSPHERE, BLOOM & HOLOGRAPHIC HUD', bullets: [
    'Tuned HDR UnrealBloomPass for wide velvety halation on sunlit cloud crowns and solar glare, and added a filmic split-tone grade + soft lens vignette pass.',
    'Refined the volumetric cloud sea with 24-step silky raymarching, lower cloud-sea threshold for a continuous horizon-to-horizon cloud ocean, backlit sun-glow scattering, and softer cirrus + luminous horizon haze.',
    'Added GPU-composited phosphor bloom to the HUD canvas and translucent holographic glass boxes on the Nose Camera readout.'
  ] },
  { version: 'v1.1.70', title: 'VOLUMETRIC CUMULUS CLOUDS & CIRRUS SKY', bullets: [
    'Upgraded the volumetric cloud deck with a 20-step Beer-Powder light marcher, two-tier cumulus congestus turrets rising up to 7,500 ft, and crisper sunlit tops vs deep slate-blue shadowed bellies.',
    'Added procedural 3D cauliflower lobe normals and crevice ambient occlusion to the 3D cumulus puff atlas and shader, plus towering congestus turret banks.',
    'Added high-altitude wispy cirrus streaks and deeper cobalt-azure sky gradients to the sky dome, and switched Free Flight default lighting to DAYLIGHT // CLOUD SEA.'
  ] },
  { version: 'v1.1.69', title: 'HUD-ONLY NOSE CAMERA', bullets: [
    'Redesigned the Nose Camera HUD as a dedicated HUD-only nose view: cyan-mint vertical bracket rails with inward end caps, fine scrolling speed and altitude tick marks, boxed SPEED and ALT readouts, an inner-left vertical throttle/AB bar, and a top-left [A/B] indicator.',
    'Added the centered dotted compass heading strip with cardinal markers and downward caret, plus a gull-wing boresight symbol and conformal pitch ladder.'
  ] },
  { version: 'v1.1.68', title: 'NOSE CAMERA (HUD-ONLY VIEW)', bullets: [
    'Added a dedicated HUD-only Nose Camera view: press Space to cycle Chase -> Cockpit -> Nose -> Chase (or boot directly with ?debug&nose).',
    'Renders an unobstructed forward nose-mounted camera with centered pitch ladder, heading strip, and vertical speed/altitude tapes.'
  ] },
  { version: 'v1.1.67', title: 'WORLD & THEATRE MAP OVERHAUL', bullets: [
    'Archipelago & Airbase overhaul: higher-resolution terrain mesh, alpine summit snow, Main Island river & island highway network with live traffic lights, glowing volcano caldera magma & rising steam plume, USAF/ICAO runway markings with PAPI lights & static aircraft, Port City skyline, container terminal, merchant shipping, canyon stone arch, and ridge observatory.',
    'Dedicated Naval Strait & Canyon Run theatres: Naval Battle now takes place inside a deep-water volcanic fjord strait with flanking cliffs, sea stacks, cape lighthouses, and coastal radar stations; Canyon Run adds a fortified Crater Citadel, high-span steel canyon bridges, braided riverbed streams, and clean canyon rock strata.',
    'Upgraded Ocean, Radar & Free Flight cities: backlit wave-crest subsurface scattering, turquoise coral lagoons, dynamic per-theatre ocean depth & HUD/debrief topography maps, PBR skyscraper facades with lit golden-hour windows, specular bay/lake water, and new 3D landmarks including the Golden Gate Bridge, Empire State Building, Salesforce Tower, Tokyo Tower, and Rogers Centre.'
  ] },
  { version: 'v1.1.66', title: 'F-22A DISPLAY ORIENTATION FIX', bullets: [
    'Fixed the F-22A cockpit displays drawing upside-down; all six screens now read the right way up.'
  ] },
  { version: 'v1.1.65', title: 'F-22A COCKPIT REBUILT IN BLENDER', bullets: [
    'The F-22A cockpit is now a modelled 3D pit built in Blender to match the real jet: faceted glare shield with hood wings, ICP keypad, two UFDs, the 8x8 in centre display flanked by two side displays, and a fourth display on the centre pedestal.',
    'Every display now has its real ring of push-buttons, and the side consoles carry knobs, toggles, guarded switches and the yellow-and-black striped gear handle.',
    'Baked ambient-occlusion shading gives the panels real depth, and the canopy sills now have diamond-plate tread with canopy latches.',
    'The side-stick, twin throttles and gear handle are re-sculpted and still move with your inputs; the live displays and HUD combiner are unchanged.'
  ] },
  { version: 'v1.1.64', title: 'F-22A RAPTOR 5TH-GEN PERFORMANCE & STEALTH', bullets: [
    'Wired F-22A F119 dry/AB thrust (1.35x dry supercruise, 1.18x AB) and 0.90x aerodynamic drag directly into airborne flight physics.',
    'Added 2D thrust-vectoring agility (+22% pitch authority, +15% roll rate, +5 deg higher AoA CAS margin), reduced RCS stealth (-38% bandit lock range & slower enemy lock-on), and +35% faster APG-77 AESA target lock.'
  ] },
  { version: 'v1.1.63', title: 'F-22A RAPTOR ALL-GLASS 3D COCKPIT', bullets: [
    'Built a dedicated sculpted F-22A Raptor all-glass cockpit (src/cockpit_f22.js): frameless gold-tinted bubble canopy with no front bow, swept beveled trapezoidal shroud, and curved wide-angle HUD combiner.',
    'Added the 6-screen glass avionics suite: top ICP keypad with left ICAW/CNI and right synthetic backup ADI UFDs, large 8x8" center Tactical Situation Display, left APG-77 AESA radar, right ALR-94 defense/EW scope, and tilted lower F-22A stores & twin F119 engine display.',
    'Added an animated right-hand side-stick with ribbed boot and castle hats alongside animated left-hand twin throttles.'
  ] },
  { version: 'v1.1.62', title: 'F-22A MISSILE ALERT VWS FIX', bullets: [
    'Fixed the F-22A missile alert voice warning (CHAFF_FLARE) so it plays the F-22 "Chaff, Flare!" warning instead of "Pull Up!".'
  ] },
  { version: 'v1.1.61', title: 'F-22A RAPTOR ENGINE & AERODYNAMIC VFX', bullets: [
    'Shaped the F-22A F119 afterburner plumes to match its 2D rectangular thrust-vectoring nozzles with live pitch-deflecting exhaust vectors, tighter shock diamonds, hotter core tint, and lower dry-MIL IR glow.',
    'Re-aligned over-wing condensation vapor, chine/LERX ribbons, contrail emitters, and the Prandtl-Glauert Mach cone to the Raptor\'s low-set diamond wing and nose geometry.'
  ] },
  { version: 'v1.1.60', title: 'F-22A RAPTOR F119 SOUNDPACK', bullets: [
    'Added a dedicated 29-file FlightGear F-22A Raptor sound bank (assets/sfx/f22/) that loads automatically whenever the F-22A is selected.',
    'Includes F119 turbine whine, exhaust, intake rush, afterburner/reheat, efflux, APU start/run/stop, canopy close, flaps, gear/tyre cues, M61A2 cannon, AIM-120 launch/impact, RWR contact/spike/launch tones, and Betty over-G/fuel/pull-up/stall alerts.'
  ] },
  { version: 'v1.1.59', title: 'F-22A RAPTOR', bullets: [
    'New aircraft: the F-22A Raptor. Pick it from the AIRCRAFT row in the hangar; WARDEN-2 and WARDEN-3 fly Raptors with you.',
    'The Raptor supercruises (about Mach 1.1 on military power, no afterburner), has its own articulated flaperons, ailerons, all-moving tails, canted rudders and twin nozzles, procedural landing gear sized to the airframe, and carries four internal AIM-9s.',
    'Carrier catapult, autoland, cockpit view and every mission work in either jet; enemy bandits keep their own airframe.',
    'F-22 model: "F22 Raptor FREE" by NLM-Group (CC BY 4.0), credited in assets/CREDITS.md.'
  ] },
  { version: 'v1.1.58', title: 'FREE FLIGHT — CLEAN MISSION SWITCHING & COCKPIT UNARMED POLISH', bullets: [
    'Fixed switching from Free Flight back to combat missions in the same session so cannon ammo, missiles, special weapons, flares, chaff, selected weapon, weather, and time-of-day restore cleanly.',
    'Silenced the Standby launch combat callout ("CLEARED HOT — SPLASH THE BANDITS") and AWACS launch radio when launching Free Flight, and gated wingman/target-designate keys (G / C) while in Free Flight.',
    'Updated the 3D cockpit STORES MFD to read UNARMED instead of GUN ONLY, updated the Standby roster badge to UNARMED, and tightened the Free Flight F1 controls overlay.'
  ] },
  { version: 'v1.1.57', title: 'FREE FLIGHT — HIGH ABOVE THE CLOUDS, SCENIC & UNARMED', bullets: [
    'Raised Free Flight cruise altitudes way above the cloud sea (18,000–22,300 ft) with Golden Hour lighting, an endless 3,500–5,800 ft cumulus cloud sea below, expanded 60 km horizon visibility, and high-altitude twin contrails.',
    'Added a wider, silky-smooth cinematic chase camera, calm cruise speed, and ambient hangar soundtrack for a relaxed, scenic flight feel.',
    'Completely disarmed Free Flight (no cannon, no missiles, no bombs, no flares/chaff/ECM, clean unarmed pylons) and stripped combat HUD clutter (no gun reticle, tactical radar, or weapon/stores panel).'
  ] },
  { version: 'v1.1.56', title: 'FREE FLIGHT POLISH — CLEAR SKY, ZERO OVERLAYS & AUDIO FIX', bullets: [
    'Cleared Canyon Run SITE markers, BRIDGE STRAIT sector badge, and RWR tracks during Free Flight.',
    'Disabled the ocean shader plane and cloud-sea whiteout in Free Flight, raised camera near plane to eliminate skyline Z-fighting, and anchored building bases into sloped terrain.',
    'Gated the 900 Hz departure/spin warning tone strictly to actual stall/spin departures and smoothed F100 turbine whine gain in normal flight.'
  ] },
  { version: 'v1.1.55', title: 'FREE FLIGHT — REAL-WORLD 3D CITIES & TERRAIN', bullets: [
    'Added FREE FLIGHT mission with infinite streaming zoom-13 AWS Terrarium elevation, ESRI World Imagery satellite ground tiles, and 3D extruded OpenFreeMap OSM buildings.',
    'Added 5 scenic location presets (Toronto, Tokyo, San Francisco, New York, Swiss Alps) with parametric 3D landmarks (CN Tower, Tokyo Skytree, One WTC, Transamerica Pyramid) and automatic origin rebasing.'
  ] },
  { version: 'v1.1.54', title: 'REALISTIC F-15C G-LOC & PUSH-PULL PHYSIOLOGY', bullets: [
    'Tuned pilot G physiology to the NASA/USAF F-15C ATAGS + AGSM Stoll curve (matching FlightGear blackout.nas): 5.0 G strain onset, ~10 s to G-LOC at 9 G, and realistic 6 s incapacitation / 7-15 s recovery.',
    'Added the physiological push-pull effect: negative-G pushes prior to a positive-G pull temporarily lower G-LOC onset down toward 3.5 G, while negative-G redout builds from -2 G to -4 G.'
  ] },
  { version: 'v1.1.53', title: 'COMPLETE 58-FILE F-15C AUDIO SUITE', bullets: [
    'Compiled and integrated all 58 FlightGear F-15C sound files into src/audio.js (61 total SFX samples): added aft efflux, intake rush, slipstream wind, ground rattle, JFS/GPU ground power, and canopy close.',
    'Added full 3-stage OWS overload tones (85/92/96%), 900 Hz departure/spin tones, chopped/continuous stall warnings, gear-AoA, Betty low-fuel, flaps transit, tyre sideslip, and 1-12 o\'clock incoming missile callouts.',
    'Wired real AIM-9 explosion, aircraft explosion, fuselage strike, and flare-out samples into combat events with procedural fallback.'
  ] },
  { version: 'v1.1.52', title: 'F-15C SOUND BANK & COCKPIT WARNING AUDIO', bullets: [
    'Compiled and integrated 19 FlightGear F-15C sound assets into src/audio.js, layering real F100 compressor whine, jet exhaust, internal/external afterburner, airbrake, and stall buffet over the procedural engine.',
    'Added real F-15C cockpit warning audio: Bitching Betty VMS alerts (Over-G, Bingo Fuel, Warning), progressive 900 Hz OWS overload tones, High-AoA warning, and Master Caution tone.',
    'Wired real M61A1 Vulcan loop, AIM-9 missile launch, flare salvo, landing gear transit/door lock, and touchdown tyre squeal samples with seamless procedural fallback.'
  ] },
  { version: 'v1.1.51', title: 'TEXT-ONLY RADIO', bullets: [
    'All radio chatter is now text only: AWACS, OVERLORD, WARDEN and CRIMSON lines appear on the cockpit radio display with no voice audio.',
    'Cockpit warnings (PULL UP, OVER G, BINGO FUEL ...) are now a chime plus the HUD warning text, with no spoken voice.',
    'Radio voice clips are no longer downloaded, so sorties load lighter.'
  ] },
  { version: 'v1.1.50', title: 'REACTIVE TACTICAL RADIO', bullets: [
    'AWACS, the carrier OVERLORD, WARDEN-2/3 and CRIMSON-1 now react in real time on the cockpit radio display: fresh, never-repeating text callouts built from live telemetry (bearing, altitude, speed, hull, bandit and ship counts).',
    'Calls cover catapult shots, gear up, wave-skimming, locks, Fox two, gun hits, splashes, sunk ships, incoming missiles, canyon SAM breaches, low hull, empty flares, fleet waves, the bunker kill, the CRIMSON merge and taunts, and every carrier approach milestone.',
    'Urgent threat calls now cut in over routine chatter, and the wave-off, scramble, turnaround and ESM calls that never appeared before now show on the radio display.',
    'Fixed the cockpit glare and launch puff firing when wingmen or base defences launched missiles.'
  ] },
  { version: 'v1.1.49', title: 'MISSION ISOLATION & SMOOTHER FRAMES', bullets: [
    'Fixed NAVAL BATTLE first launches where the stage-1 destroyers could be invisible but still targetable, and stopped the old enemy carrier group from appearing in NAVAL BATTLE and CANYON RUN.',
    'AIR SUPERIORITY now has the same enemy task force whether you launch fresh, replay or switch missions, and ACE DUEL no longer counts missiles or bombs you cannot fire.',
    'Removed per-frame garbage from the HUD, radar lock, flares, particles and cockpit combiner (up to ~145 objects per frame before), for steadier frame times in long sorties.',
    'Hardened radar lock math against a zero-range target and silenced the missing favicon console error.'
  ] },
  { version: 'v1.1.48', title: 'GROUND SITE MEMORY LEAK FIX', bullets: [
    'Fixed a memory leak where every replay or mission switch rebuilt the island SAM and AAA sites without freeing the old ones, so long sessions no longer slowly grow GPU memory.',
    'Retired ground sites now release their meshes and materials, which also applies to the timed ground-target respawn mid-sortie.'
  ] },
  { version: 'v1.1.47', title: 'REPLAY WAVE RESET & DEBRIEF RADIO FIXES', bullets: [
    'Fixed non-staged sorties (AIR SUPERIORITY and FURBALL) after replay or debrief return so BANDIT 01-06 and strike targets respawn cleanly at phase 1 instead of skipping straight to CRIMSON-1.',
    'Cut active flight radio transmissions immediately on sortie end so lines no longer bleed into the debrief, and pumped the radio queue in debrief so ON_MISSION_CLEAR plays cleanly on victory.'
  ] },
  { version: 'v1.1.46', title: 'DUEL COMPLETION, RUNWAY ROTATION & WAVE-OFF CLIMB', bullets: [
    'Fixed ACE DUEL mission completion so downing CRIMSON-1 advances cleanly to carrier RTB and debrief.',
    'Enabled W/S and arrow-key pitch rotation during runway takeoff rolls without engaging wheel brakes, and added a ROTATE prompt past 145 kt.',
    'Fixed carrier autoland wave-off go-arounds to hold full afterburner, retract gear without re-dropping, and fly a controlled climb until pilot override.',
    'Auto-pauses active sorties when switching away from the tab and tapers jet thrust between 14 km and 20 km for a realistic service ceiling.'
  ] },
  { version: 'v1.1.45', title: 'PLAYTEST STABILITY, AUDIO & WINGMAN FIXES', bullets: [
    'Fixed ACE DUEL mission isolation so only CRIMSON-1 spawns with no fleet ships or extra waves, and fixed the G wingman order key cycle so FOCUS returns cleanly to FORM on the third press.',
    'Silenced cold menus and debrief audio completely by gating the transonic rumble modulator and keeping pause/debrief BGM running smoothly without crossfade errors.',
    'Smoothed catapult release climbs so wingmen no longer jump vertically leaving the deck, tuned G onset (3.2 G) with saturated mouse pitch pull and CAS AoA tracking, and constrained autoland wave-off ambushes to the 600-1,200 m glideslope window.',
    'Restored ?alt/?spd runway overrides, eliminated a per-frame cockpit vector allocation and 7 missing radio 404s, enabled Escape to return to briefing from debrief, and un-gated debug test hooks from warp.'
  ] },
  { version: 'v1.1.44', title: 'REAL WINGMAN FLIGHT & ACE BFM', bullets: [
    'WARDEN-2 and WARDEN-3 now fly as real bank-to-turn jets instead of rubber-banding onto formation slots. They visibly bank into turns, break out of formation on COVER / FOCUS orders, pursue with lead and rejoin at realistic jet speeds.',
    'CRIMSON and SOL aces read the fight: high yo-yo energy attacks, rear-hemisphere scissors and cobra overshoot traps, plus missile-aware flares, chaff and beam notches. Two-ace flights bracket and swap drag / bag roles.',
    'A shared allocation-free bank-to-turn integrator now drives the wingmen, with terrain clearance and seamless catapult / limp-home handoffs.'
  ] },
  { version: 'v1.1.43', title: 'MID-SORTIE CARRIER AUTOLAND', bullets: [
    'The USS ENTERPRISE is recoverable any time you are flying near the boat, not only on RTB. Fly within 3.5 km astern and the [L] ENGAGE AUTOLAND prompt appears with the glideslope cues.',
    'A mid-sortie trap no longer ends the sortie or rewrites your objective: you rearm, repair, refuel on deck and cycle straight back onto the catapult. RTB traps still complete the mission as before.',
    'The HUD prompt now reads the same engagement check as the L key, so the pill and the key can never disagree.'
  ] },
  { version: 'v1.1.42', title: 'COCKPIT AUDIO & G-FEEL FIXES', bullets: [
    'Mach 0.96-1.03 now gives a subtle tactile rumble instead of violent camera thrashing, and the afterburner sizzle is a continuous smooth bed with no clacking at full power.',
    'Menus, pause and debrief are silent: every continuous flight voice is muted at its gain and only ramps back when you return to the flight. The 700 Hz choir, stuck lock tones and tinnitus no longer follow you into the briefing.',
    'AGSM breathing, the G-suit hiss and recovery gasps are audible again with separate rhythm and level gains, and a hard loop now builds real greyout and breathing at 4-6 G without an instant blackout.'
  ] },
  { version: 'v1.1.41', title: 'F100 ENGINE OVERHAUL', bullets: [
    'Both F100s now spool with real inertia: roughly 1.8 s up and 2.4 s down, with the right engine detuned and lagging slightly so the pair beats naturally. The compressor whine is a six-oscillator, six-band harmonic choir instead of a single flat tone.',
    'Exhaust is waveshaped and torn by an audio-rate combustion flutter, with a resonant duct formant and deep 36-85 Hz sub-bass thrust. Afterburner adds sparse crackle and a harder sub punch on light-off.',
    'Cockpit and chase now have distinct engine mixes - muffled aft roar, body-conducted bass and close intake whine up front; open roaring tailpipes and wide stereo outside. A dedicated compressor and fixed trims keep the bus peak-safe so BGM, radio, RWR and guns stay crisp.'
  ] },
  { version: 'v1.1.40', title: 'CRIPPLED BANDITS & SOLID DECKS', bullets: [
    'Bandits below half health now trail dark oil smoke and throw intermittent hot-orange sparks from the tail. The ribbons and sparks come from fixed pools, so kills and mission resets clean up without leaking geometry or textures.',
    'Touchdowns have weight again: sink rate drives a two-beat tyre chirp, a metal ring on carrier decks, an oleo camera dip and a nose-wheel slap as the nose comes down. The gear struts visibly compress.',
    'Sitting on the catapult now clanks the shuttle into place and kneels the nose strut under tension; the jet springs up as the shuttle releases. Verified CARRIER_OK with no deck clipping.'
  ] },
  { version: 'v1.1.39', title: 'BURNER THUMP & SUPERSONIC QUIET', bullets: [
    'Pushing the throttle into afterburner now lands a sub-bass ignition thump with a manifold whoosh and a short forward camera kick, once per engagement. The nozzles flare as the burner lights, and the catapult keeps its own launch audio.',
    'Gun bursts stutter a warm glare across the canopy bow and glare shield in the cockpit, and missile shots add a white rail flash plus a spiralling launch-motor smoke puff. All of it is emissive or pooled; light count and draw calls stay constant.',
    'Mach 0.96-1.03 brings a transonic airframe buffet and 9 Hz rumble; past Mach 1.05 the cockpit wind quietens by 35 % while engine and music stay put. Hold 20-24 deg AoA and the jet develops a subtle bounded wing rock that an opposing roll input damps out.'
  ] },
  { version: 'v1.1.38', title: 'BATTLE DAMAGE & BITCHING BETTY', bullets: [
    'Heavy hits now crack the canopy, glitch the HUD combiner and make damaged hydraulics whine when you haul the stick. Cracks clear at the pit stop or a new sortie.',
    'A prioritized voice warning system calls PULL UP, ENGINE FIRE, CHAFF/FLARE, OVER G, ALTITUDE and BINGO FUEL with per-alert cooldowns, on its own audio bus so it never waits behind AWACS radio.',
    'Voice lines use supplied recordings when present, then Web Speech (optional), then a dual-tone chime with no speech assets required.'
  ] },
  { version: 'v1.1.37', title: 'DLZ, TTI & JHMCS', bullets: [
    'A live dynamic launch zone bar now sits beside the altitude tape, with Rmax / Rne / Rmin marks, a range caret and closing velocity; fired missiles report a counting TTI that flips to PITBULL inside 1.5 s.',
    'In the cockpit, holding Free Look brings up a JHMCS helmet sight with airspeed, altitude, heading, boresight reference and target diamonds. QAAM seekers can acquire targets up to 65 degrees off the nose inside the helmet circle.',
    'Both the DLZ and TTI feed the cockpit MFD repaint signature, so the extra symbology costs no draw calls at rest.'
  ] },
  { version: 'v1.1.36', title: 'G-LOC PHYSIOLOGY', bullets: [
    'G-strain now builds faster from 4.8 G with a hold-then-drain recovery, gradually heavy controls, and a true 1.8 s blackout that unloads the jet and wakes you with blurred vision before control returns.',
    'AGSM breathing, a 4.5 G suit-inflation hiss, a pounding heartbeat, high-G tinnitus and a recovery gasp share a dedicated body-sound bus; the world and music muffles as you grey out.',
    'A final fullscreen pass drives desaturation, a heartbeat-pulsing tunnel, blackout and a grey bloom-back recovery in both normal and night-vision views.'
  ] },
  { version: 'v1.1.35', title: 'ZERO-FREEZE COMBAT LIGHTS', bullets: [
    'Eliminated the multi-second freeze when taking missile hits, igniting an engine, or ejecting: nozzle plume lights and gun muzzle light now stay anchored in the scene so hiding a dead engine or aircraft never changes Three.js point-light shader counts.',
    'Verified 0 mid-flight shader recompiles across engine fire, crash ejection, cockpit cannon fire, and sortie respawn.'
  ] },
  { version: 'v1.1.34', title: 'ARCADE COMBAT FEEL', bullets: [
    'Hold T to padlock the designated bandit: the camera smoothly swings onto the target in chase or cockpit view and springs back on release. Y cycles the square radar between 4/10/25 km ranges.',
    'Hits and kills now stamp HIT / DESTROYED in the world, and a green SHOOT cue lights up when you pull into a rear or head-on firing aspect. Mission escalations hit with a short music dip, radar pulse and [ MISSION UPDATE ] banner.',
    'Punching through a cloud deck flashes the canopy and kicks up mist, and high-altitude contrails now ease in above 12,000 ft using the existing pooled ribbons.'
  ] },
  { version: 'v1.1.33', title: 'ESM UMBRELLA & AIRFRAME ICING', bullets: [
    'Fly into the carrier or AWACS ESM umbrella for faster lock-on, quicker missile reloading and sharper turns on shots launched inside the Zone. A cyan radar ring and ESM ACTIVE badge show the coverage.',
    'Thick cloud now ices the airframe: controls get sluggish, drag rises and a white-blue frost creeps in from the canopy edges. Break into clear air or light the afterburner to melt it off before the ICING caution takes over.',
    'Cloud cover still breaks inbound missile seekers, but a heavily iced jet can no longer rely on it for free.'
  ] },
  { version: 'v1.1.32', title: 'CLEAN FLIGHT INPUTS', bullets: [
    'Multi-key flight combos no longer trigger browser shortcuts in flight: Ctrl, Alt, and Shift chords (including Ctrl+F/S/R/G/J/L/P, Slash, F3/F5, Alt release, and Ctrl+Wheel page zoom) are now intercepted cleanly while keeping F12 free.',
    'Weapon and combat keys now resolve by physical key code when Shift, Ctrl, or Alt are held, so switching weapons with Shift+1/2/3 under afterburner works reliably.',
    'Launching or resuming a sortie now clears stray button focus, and entering fullscreen (F11) engages browser Keyboard Lock on supported browsers.'
  ] },
  { version: 'v1.1.31', title: 'HOT SCRAMBLE & CRIMSON INTRUSION', bullets: [
    'Carrier launches can now go hot: bandits sweep overhead while you sit on the catapult, the ship\'s CIWS chatters and splashes dot the wake. Clear the bow and they turn on you for real.',
    'Bring the jet home on one engine and a manual trap or runway landing earns BROKEN WING +2000, a WARDEN-3 callout and a permanent badge in your service record.',
    'Push a high combo (or force it in testing) and CRIMSON-1 cuts in mid-mission: the music tears out for a moment, the 08_crimson_duel track takes over, and RTB stays locked until he is down.'
  ] },
  { version: 'v1.1.30', title: 'FLIGHT ROLES & TRENCH SHORTCUT', bullets: [
    'WARDEN-2 and WARDEN-3 now carry persistent CAP / STRIKE roles from the STANDBY menu. STRIKE wings hunt ships and radar masts first, switch to canyon SAM sites when nothing afloat remains, and still break off for a six-second self-defence intercept.',
    'A narrow rock arch cuts across the first S-bend of CANYON_RUN. Fly the centreline under the span to skip the gates and bank TRENCH SHORTCUT +1200; clip the piers and you will find the normal crash path. WARDEN-2 has opinions either way.',
    'A faint ◁ SHORTCUT marker shows the ravine mouth until you have used it.'
  ] },
  { version: 'v1.1.29', title: 'AGILE DRONE SWARM', bullets: [
    'Instanced UAV swarms now ride in on mid/late AIR SUPERIORITY waves, NAVAL stage 2/3 and periodic FURBALLs. Compact radar diamonds and a SWARM n/8 bracket keep them distinct from full fighters.',
    'Agile drones orbit and peel off in pursuit, return fire in short cannon bursts, and fall to a single Vulcan round or 4AAM missile. Clear the whole swarm for a SWARM CLEARED +1000 bonus.',
    'A dedicated drone hum rises as the nearest UAV closes in; RWR and the mission map stay clean because swarms are a separate pooled archetype.'
  ] },
  { version: 'v1.1.28', title: 'WAVE-OFF & TOWER BUZZ', bullets: [
    'Carrier recoveries can now spring a wave-off ambush: a clean go-around with full burner, a priority bandit call, and a Last Stand score until the bow is clear and you are cleared to land again.',
    'Buzz the carrier island or the AFB tower supersonically — or thunder past a bandit — for a shockwave jolt, a sonic crack, bonus points and a radio call.',
    'Autoland always releases its carrier hold on an abort, so the jet cannot stick to the deck or leave the ship frozen.'
  ] },
  { version: 'v1.1.27', title: 'LINKED WEAK POINTS', bullets: [
    'CG cruisers and the flagship now have a destructible RADAR / AA mast. Knock it out to silence their flak and SAMs, claim an AA DISABLED reward and cancel the flagship salvo.',
    'Canyon rim batteries can be destroyed individually. A dead sector stops local barrages while neighbouring batteries fire reduced volleys; searchlights over dead sites go dark.',
    'The flagship now paints the sky with a three-second charge beam before launching a spread of six VLS missiles. Break hard to defeat them.'
  ] },
  { version: 'v1.1.26', title: 'SUN BLIND & MISSILE INTERCEPTS', bullets: [
    'Put the sun behind an inbound IR missile and hold your nose on it: after half a second the seeker loses the lock and breaks, worth +350. Radar missiles are unaffected.',
    'Your 20 mm Vulcan can now shoot an incoming missile out of the air for +800, with a mid-air detonation, a slow-motion beat and a clear warning reset.',
    'Flares, chaff, cloud cover, radar notching and ECM all still work as before.'
  ] },
  { version: 'v1.1.25', title: 'WARDEN FLIGHT ORDERS', bullets: [
    'Press G to cycle your wingmen through FORM, COVER and FOCUS. COVER hunts the bandit locking you from behind; FOCUS sends both WARDENs after your designated target.',
    'A badly damaged WARDEN-2 can now limp home on smoke with bandits on her tail. Clear the pursuers to earn WINGMAN SAVED +1500, or lose the wingman if she goes down first.',
    'The wing order badge and a limping roster entry keep you informed, and new debug hooks make both states reproducible.'
  ] },
  { version: 'v1.1.24', title: 'RELIABLE SCORE', bullets: [
    'The soundtrack now unlocks on the first click without a refresh: a pending scenario survives the manifest fetch and a retrying gesture listener keeps trying until a deck really reports playing.',
    'Every mission and state transition force-resolves its exact track — catapult hold, each mission score, golden-hour RTB and the debrief — and the Now Playing widget repaints from the real playing event.',
    'A one-time key audit checks all 12 scenario keys against the manifest, resolver and missions, with a clear fallback for unknown keys.'
  ] },
  { version: 'v1.1.23', title: 'LIVING BATTLEFIELDS', bullets: [
    'All four theatres now breathe: wind-drifted cloud decks and densest-deck mist, phase-reactive skies (STORM in NAVAL phase 3, SUNBREAK for the duel) and golden-hour RTB.',
    'The sea rolls with a storm swell and every warship leaves a widening wake; AA fire blooms into pooled flak puffs and sinking ships keep burning with persistent smoke columns.',
    'CANYON RUN sweeps rim searchlights and drifts gorge mist; AIR SUPERIORITY spins its radar dishes, blinks tower beacons and runs distant racetrack traffic with tracer fire.'
  ] },
  { version: 'v1.1.22', title: 'HEAVY SAM BARRAGE', bullets: [
    'Breaching the canyon radar ceiling now calls a 1.5 s warning followed by rolling 4–6 SAM salvos from both rims every 1.8 s.',
    'Destroying the crater bunker triggers a 6–8 missile climb-out wall with smoke trails, motor glow and RWR alerts.',
    'Dive back below the rim to break their lock, or beat the missiles with flares and high-G; the 8 s spawn grace is unchanged.'
  ] },
  { version: 'v1.1.21', title: 'CRIMSON GUNS-ONLY DUEL FIX', bullets: [
    'CRIMSON-1 now actively hunts with lead-point cannon fire: 50 rps bursts with visible tracers that can damage the player.',
    'A wider 18 degree firing cone inside 1,200 m and a burst state machine that keeps firing through defensive breaks.',
    'Guns-only now blocks missiles only; the rival ace never launches a missile and the HUD duel assert reports shot and hit counts.'
  ] },
  { version: 'v1.1.20', title: 'SEA-SKIM ROOSTER TAIL', bullets: [
    'Low passes over open water now throw a dense white-grey rooster-tail spray and a widening foam wake behind the jet, scaling with speed and proximity to the surface.',
    'Wingmen and enemy aircraft skim the water with you, with a filtered spray rush, low rumble and subtle airframe micro-rumble in the cockpit.',
    'The effect is suppressed over land, above 40 m and throughout carrier operations, so deck launches stay clean.'
  ] },
  { version: 'v1.1.19', title: 'CARRIER AUTOLAND · 25 KM TRENCH · RIVAL DUEL', bullets: [
    'NAVAL BATTLE and ACE DUEL: every AFB runway, approach and island light is gone from the open ocean, and carrier AUTOLAND (press L or fly the final gate) now flies the glideslope, catches the wire, stops at 0 kt and goes to the debrief.',
    'CANYON RUN: no more auto-steering. You start at the canyon mouth before gate 1 with full WASD/mouse control, in a 25 km sweeping S-curve trench with 15 gates leading to the crater fortress.',
    'ACE DUEL: no ships, and CRIMSON-1 is now a skilled rival pilot with normal fighter HP and no boss bar. It breaks hard, loops and tracks you with its guns. Missiles are blocked at the fire handler for both sides.'
  ] },
  { version: 'v1.1.18', title: 'OPEN-OCEAN OPS + TRENCH RUN FIX', bullets: [
    'NAVAL BATTLE and ACE DUEL now launch over open ocean with no AFB, islands, trees or ILS clutter until recovery.',
    'NAVAL BATTLE restores WARDEN-2/3 as active wingmen across three escalating fleet stages; ACE DUEL stays a strict guns-only 1v1.',
    'CANYON RUN starts airborne centred in the trench with a grace period, a 3-second radar-lock countdown and corrected SAM ceiling banners.'
  ] },
  { version: 'v1.1.17', title: 'NAVAL ESCALATION · TRENCH RUN · GUNS-ONLY DUEL', bullets: [
    'NAVAL BATTLE now escalates across three pooled fleet stages, from destroyer contact to a flagship battle group, with shipborne SAMs and deck AAA.',
    'CANYON_RUN is a winding low-altitude trench with a lethal radar ceiling, sequential gates, a fortified valley bunker and a dramatic climb-out escape.',
    'ACE_DUEL is a true 1v1 against CRIMSON-1 with guns only — no missiles, no SPW, no wingmen and no enemy missile fire.'
  ] },
  { version: 'v1.1.16', title: 'CARRIER DECK SPAWN FIX', bullets: [
    'USS Enterprise now mounts under one persistent root before launch, with verified 360 m scale, a deck set 19 m above the water and per-track ray heights.',
    'Player and both wingmen snap to the real deck on mount and re-snap if the hull drifts, so CATAPULT_HOLD starts on the physical bow instead of over open ocean.',
    'All launch paths share one async entry and a single visibility writer; a debug CARRIER_OK line proves the carrier is mounted, visible and under the jet.'
  ] },
  { version: 'v1.1.15', title: 'COMMS OVERHAUL', bullets: [
    'Radio voices now run through a military headset DSP chain with per-character band shaping, soft clipping, compression, procedural PTT clicks and a live static bed.',
    'A priority queue keeps transmissions from overlapping, enforces a 0.35 s inter-line gap and cooldowns, and lets critical calls cut in ahead of combat chatter.',
    'The top-left Voice Box shows faction colour, callsign and a live waveform with synced subtitles, returning to STANDBY when the line ends.'
  ] },
  { version: 'v1.1.14', title: 'PERFORMANCE & STABILITY PASS', bullets: [
    'Cut cockpit procedural crinkle VRAM ~16x (512 px atlas) and removed 175 per-frame HUD shadowBlur passes for smoother laptop/high-DPI frame times.',
    'Trimmed volumetric cloud-deck raymarcher & NVG shader taps, dropped NVG MSAA target overhead, and collapsed 42 wing-vapor sprites into one GPU Points draw call.',
    'Eliminated per-frame Vector3/Matrix4 heap churn across fleet rendering, missiles, Vulcan fire, gun sight, and ejection while fixing Alt-Tab stuck triggers and Q/E parachute steering.'
  ] },
  { version: 'v1.1.13', title: 'CARRIER DECK FIX + MUSIC PLAYER', bullets: [
    'The bow catapult now waits for USS Enterprise to load, anchors the jet and both wingmen to its real deck ray height, and keeps the carrier mounted and visible in every carrier sortie.',
    'Scenario music now shuffles through every track and auto-advances with a crossfade at the end of each clip instead of repeating the first one.',
    'A top-right Now Playing widget shows the active title with clickable skip, selector and AUTO controls; , . and / do the same from the keyboard.'
  ] },
  { version: 'v1.1.12', title: 'CATAPULT LAUNCH OPENING', bullets: [
    'Carrier missions now open locked on the bow catapult at 0 kt with the jet blast deflector raised, rolling deck steam and the Overlord arming call.',
    'Hold full afterburner to slingshot from 0 to 175 kt off the bow with camera rattle and a steam eruption, then climb out with Warden-2 and Warden-3.',
    'The soundtrack holds the catapult cue through the stroke and crossfades to the mission score the instant the wheels leave the deck.'
  ] },
  { version: 'v1.1.11', title: 'MISSION SELECT + DUAL RTB + MISSION BGM', bullets: [
    'Five selectable missions with dedicated maps, spawns, targets and pooled actor resets on switch.',
    'BASE missions autobrake to a stop on AFB Runway; CARRIER missions offer an [L] cinematic autoland onto USS Enterprise.',
    'Scenario music now follows the mission registry and dynamic combat state, keeping canyon/naval/ace tracks clear of night and storm overrides.'
  ] },
  { version: 'v1.1.10', title: 'STREAMING SOUNDTRACK', bullets: [
    'Twelve normalized scenario pairs stream from cached Ogg Vorbis decks with a 1.5 s equal-power crossfade and alternating tracks on replays.',
    'Music ducks 5 dB under radio calls, follows combat intensity, and keeps the original synth score on browsers without Ogg Vorbis.'
  ] },
  { version: 'v1.1.9', title: 'WASD FLIGHT CONTROLS', bullets: [
    'W/S pitch and A/D roll on the keyboard, ramped and smoothly blended back to mouse aim on release.',
    'Throttle moves to Shift/Ctrl, arrow keys or the mouse wheel; Q/E take over rudder and Shift at full throttle lights the afterburner.',
    'Barrel roll is now V and eject is P. All key legends and release guards updated.'
  ] },
  { version: 'v1.1.8', title: 'FORGIVING RECOVERY', bullets: [
    'Forgiving runway and carrier touchdowns, automatic gear deployment and a gentle ILS heading/bank assist on final.',
    'Return Line resupply at the southern map edge, with a 25 s cooldown and a HUD rearm banner.',
    'Chaff SFX and radar/IR launch callouts; radar trackers beyond 2.5 km now break on chaff.'
  ] },
  { version: 'v1.1.7', title: 'SOUNDTRACK ROLLBACK', bullets: [
    'The sampled orchestra from v1.1.6 is withdrawn while a new score is produced.',
    'The original adaptive synth soundtrack is back: patrol, furball and ace layers, with the K toggle and music-volume slider unchanged.'
  ] },
  { version: 'v1.1.5', title: 'MEMORY OPTIMIZATION', bullets: [
    'Carrier GLB recompressed with meshopt + WebP at 1.9 MB: 56% less GPU texture memory, deck markings stay crisp.',
    'Renderer DPR and shadow maps stay capped, and sortie restarts reuse every texture, geometry and render target.',
    'Added a debug memory trace across three consecutive restarts.'
  ] },
  { version: 'v1.1.4', title: 'CVN CARRIER DECK', bullets: [
    'Allied carrier is now a detailed CVN model at 360 m, with a measured deck height and re-anchored catapult, wires and approach gates.',
    'Cleaner deck collision: only the island is solid, so centreline and angled-deck approaches pass cleanly and wires catch smoothly.',
    'Carrier textures compressed for a fast, lightweight deploy.'
  ] },
  { version: 'v1.1.3', title: 'CRT RADIO PORTRAITS', bullets: [
    'Live pilot portraits on radio calls: Wardens and AWACS in green phosphor, Crimson aces in a red threat frame.',
    'Scanlines, flicker and a sweep-in entrance give every transmission a proper CRT feel.',
    'Text-only fallback keeps captions readable if a portrait fails to load.'
  ] },
  { version: 'v1.1.2', title: 'POST-STALL MANEUVERING', bullets: [
    'Decoupled AoA and post-stall aero: Cobra, Kulbit and Hammerhead with full over-the-top control authority.',
    'Flat spins with rudder/opposite-roll entry and neutral-stick recovery; apex pivot keeps slow vertical noses flying.',
    'Maneuver callouts and style awards, denser high-AoA vapor, buffet camera shake and CRIMSON post-stall reversals.'
  ] },
  { version: 'v1.1.1', title: 'BORDERLESS STANDBY HANGAR', bullets: [
    'Ace-Combat-style STANDBY menu floats over the full-viewport 3D F-15: launch, mode, difficulty, SPW, livery, weather, controls and patch notes.',
    'FLIGHT roster, MISSION BENCHMARK bars and PC key hints frame the jet; arrow keys or mouse drive every row.',
    'Controls & Audio modal gathers the keybind matrix, master volume and a persisted music-volume slider.'
  ] },
  { version: 'v1.1.0', title: 'FULL RADIO VOICE CAST', bullets: [
    '45 radio-filtered lines across AWACS, Warden-2, Warden-3 and Crimson-1, cached on demand with clean CRT-text fallback.',
    'Priority dispatcher interrupts banter for critical calls, spaces tactical lines and drives tinted CRT portraits + subtitles.',
    'Squelch clicks and combat/music ducking make every transmission read clearly; trailer-hero lines are capture-ready.'
  ] },
  { version: 'v1.0.9', title: 'FOUR-PHASE MISSION + TACTICAL HUD', bullets: [
    'Missions now flow through four objectives: sweep, strike, ace intercept and carrier recovery.',
    'An objective card and off-screen chevron keep the next target in view, with a contextual prompt pill for threats and recovery.',
    'Press F1 for a compact in-flight keybind cheat-sheet.',
    'Carrier approach gates appear when damaged, winchester or on final approach. FURBALL remains endless.'
  ] },
  { version: 'v1.0.8', title: 'COCKPIT MFD SUB-PAGES', bullets: [
    'Cycle the VSD radar through TACTICAL RADAR, STORES & DMG and RWR THREAT SCOPE with the [ and ] keys.',
    'The tactical page plots wingmen, bandits, aces and strike bunkers heading-up over a 10 NM sweep.',
    'Stores shows the airframe wireframe, engine health, damage, ammunition and countermeasures on the same CRT.',
    'A page-click chirp and a brief HUD tag confirm each switch.'
  ] },
  { version: 'v1.0.7', title: 'FURBALL INSTANT-ACTION MODE', bullets: [
    'Switch to FURBALL in the briefing for an airborne 6,000 ft hot start above the cloud sea — no runway, no mission phases.',
    'Bandits recycle endlessly from the existing pool, with a CRIMSON ace pair arriving every five kills.',
    'Press TAB twice (or use the pause menu) to end the sortie and open the debrief.',
    'FURBALL debriefs rank on kills per minute and show kill rate and ace pairs downed.'
  ] },
  { version: 'v1.0.6', title: 'TACTICAL TRACE DEBRIEF & COMPOSITE RANK', bullets: [
    'Every sortie records a fixed-size flight trace and combat events, then replays them as an animated tactical map in the debrief.',
    'Kill, ace, strike, carrier-trap and near-miss icons pop along the trace with island, bridge and canyon landmarks underneath.',
    'Rank now combines clear time, damage taken, gun / missile accuracy and objectives into an S/A/B/C breakdown; failed sorties cap at B.',
    'R or the replay button restarts the trace animation without restarting the sortie.'
  ] },
  { version: 'v1.0.5', title: 'PATCH NOTES MODAL FIX', bullets: [
    'Patch Notes history backfilled and rebuilt as a structured, newest-first release log.',
    'Panel scroll and close behaviour fixed; the modal no longer traps input or focus.',
    'Latest build tag now shown on the briefing screen and the PATCH NOTES button.'
  ] },
  { version: 'v1.0.4', title: 'MISSION GUIDANCE OVERHAUL', bullets: [
    'Clearer objectives and next-step callouts through every mission phase.',
    'AWACS prompts now point at live targets instead of stale designations.',
    'Ground-map and strike objectives share one consistent guidance language.'
  ] },
  { version: 'v1.0.3', title: 'COCKPIT MFD', bullets: [
    'Live multifunction displays for radar, stores and engine status in first person.',
    'Gauge repaint is scheduled across frames to keep the cockpit at 60 FPS.',
    'MFD symbology follows the same emerald / crimson palette as the HUD.'
  ] },
  { version: 'v1.0.2', title: 'FURBALL MODE', bullets: [
    'Dense multi-ship merges with staggered bandit launches and defensive breaks.',
    'Adaptive soundtrack and radio chatter rise with the close-range fight.',
    'Scoring rewards guns kills and sustained close engagements.'
  ] },
  { version: 'v1.0.1', title: 'TACTICAL DEBRIEF REPLAY', bullets: [
    'Post-sortie debrief with rank, score, kills and mission flags.',
    'REPLAY restarts the same loadout instantly; EQUIP & FLY AGAIN re-arms in place.',
    'New livery unlocks are called out on the debrief with their swatches.'
  ] },
  { version: 'v1.0.0', title: 'HIGH-ALTITUDE CONTRAILS & CANOPY WEATHER', bullets: [
    'Twin engine contrails above 12,500 ft for the lead, wingmen and aces.',
    'Cloud passes streak the canopy glass, then clear in about 2.5 seconds.',
    'Cockpit mist patter rises with cloud density and airspeed.'
  ] },
  { version: 'v0.9.9', title: 'LOADOUT & SQUADRON HANGAR', bullets: [
    'Choose a special weapon: 4AAM, UGB with CCIP, or high-off-boresight QAAM.',
    'Four squadron liveries — GHOST, ARCTIC, GRIMDARK and ACE_GOLD — paint the lead and both wingmen.',
    'Loadout and livery persist between sessions; keys 1/2/3 select MSL and your special weapon.'
  ] },
  { version: 'v0.9.8', title: 'CANYON STRIKE CAMPAIGN', bullets: [
    'Four hidden jammer bunkers on the canyon floor and Bridge Strait pier footings.',
    'Above 500 ft inside a jammer sector, locks decay and the RWR fills with false paints.',
    'Amber ground diamonds mark the jammers; each kill triggers a slow-mo pulse.'
  ] },
  { version: 'v0.9.7', title: 'MISSILE CAM & SLOW-MO', bullets: [
    'Hold M or right mouse to fly alongside your most recent missile; release snaps straight back.',
    'An inbound missile within 380 m aborts the camera with a fresh-press requirement.',
    'Ace and close gun kills trigger a short slow-mo with a bass-drop cue.'
  ] },
  { version: 'v0.9.6', title: 'ALLIED CARRIER OPERATIONS', bullets: [
    'CVN-ALLY "OVERLORD" steams south of the airbase with a working arrestor deck.',
    'Trap the wires gear-down below 175 kt, then turnaround and steam catapult back into the air.',
    'Carrier banners, cable screech and deck-crew callouts guide the evolution.'
  ] },
  { version: 'v0.9.5', title: 'CRIMSON ACE ENCOUNTER', bullets: [
    'A two-ship CRIMSON ace flight joins the fight in the later phase.',
    'Crimson HUD diamonds, warning banner and a dedicated radio call mark their arrival.',
    'Ace kills pay a bonus and carry their own slow-mo pulse.'
  ] },
  { version: 'v0.9.4', title: 'WARDEN WINGMEN', bullets: [
    'WARDEN-2 and WARDEN-3 fly echelon, engage on G, and share your livery.',
    'Cyan HUD diamonds and CRT radio portraits make the flight easy to track.',
    'Wingmen call out contacts and confirm your kills over the radio.'
  ] },
  { version: 'v0.9.3', title: 'CHAFF & RADAR NOTCHING', bullets: [
    'Z dispenses chaff clouds that break radar locks and decoy incoming missiles.',
    'Notching a radar across your beam now drops its track.',
    'Z chaff, J ECM, L gear and G wing orders each have a dedicated key.'
  ] },
  { version: 'v0.9.2', title: 'MISSILE FLYBY FEEDBACK', bullets: [
    'Close missile passes add a camera rattle, pressure pulse and whoosh.',
    'A NEAR MISS callout rewards a successful evade.',
    'Flyby intensity scales with closeness and closing speed.'
  ] },
  { version: 'v0.9.1', title: 'RENDER PERFORMANCE PASS', bullets: [
    'Locked 60 FPS with a capped pixel ratio, tighter bloom and fewer shadow passes.',
    'Live frame-time readout for quick performance checks.',
    'Shaders are pre-compiled so view and NVG toggles no longer hitch.'
  ] },
  { version: 'v0.9.0', title: 'MACH 1 SHOCK CONE', bullets: [
    'A transonic vapor cone forms as you cross Mach 1.',
    'Sonic-boom audio and a short buffet shake sell the pressure wave.',
    'Mach readout and cone opacity track the aircraft in real time.'
  ] }
];

export function renderPatchNotes(container) {
  if (!container) return;
  container.replaceChildren();
  for (const entry of PATCH_NOTES) {
    const h = document.createElement('h3');
    h.textContent = `${entry.version} — ${entry.title}`;
    const ul = document.createElement('ul');
    for (const line of entry.bullets) {
      const li = document.createElement('li');
      li.textContent = line;
      ul.appendChild(li);
    }
    container.appendChild(h);
    container.appendChild(ul);
  }
}
