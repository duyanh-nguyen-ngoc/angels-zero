// ANGELS ZERO — Archipelago theatre lifecycle (v1.2.68).
//
// Owns the archipelago-only DEM landmark bridges/harbour meshes (lmArch
// bucket). mount() re-attaches them to the shared props group; unmount()
// detaches them and frees their GPU geometries via mem.disposeObject3D
// (materials:false — prop materials are shared across theatres in world.js).
// Collision boxes stay in world.js as plain data (kilobytes; clearing them
// would break rebuild() re-entry). The runway/baseBldg/islands core props are
// shared by every theatre and stay world-owned.

export function createArchipelagoTheatre(THREE, env) {
  const { props, meshes, disposeObject3D } = env;
  let detached = false;                                   // boot state: meshes live in props
  return {
    id: 'archipelago',
    mount() {
      if (!detached) { for (const m of meshes) m.visible = true; return; }
      detached = false;
      for (const m of meshes) { props.add(m); m.visible = true; }
    },
    unmount() {
      if (detached) return;
      detached = true;
      for (const m of meshes) { props.remove(m); disposeObject3D(m, { materials: false }); }
    },
    get mounted() { return !detached; }
  };
}
