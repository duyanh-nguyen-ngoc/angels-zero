// ANGELS ZERO — Strait theatre lifecycle (v1.2.68).
//
// Owns the strait-only props: fjord stronghold meshes (strait bucket) and the
// strait DEM landmarks (lmStrait bucket). mount() re-attaches them to the
// shared props group; unmount() detaches them and frees GPU geometries via
// mem.disposeObject3D (materials:false — prop materials are shared across
// theatres in world.js and must stay alive). Collision boxes/cyls stay in
// world.js as plain data (kilobytes; clearing them would break rebuild()).

export function createStraitTheatre(THREE, env) {
  const { props, meshes, disposeObject3D } = env;
  let detached = false;                                   // boot state: meshes live in props
  return {
    id: 'strait',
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
