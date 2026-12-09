// ANGELS ZERO — deterministic GPU/CPU disposal helpers.
//
// disposeObject3D(root, opts): walk an Object3D subtree and dispose every
// geometry, material and texture it owns. Shared materials (e.g. clutter's
// road/lake mats reused across maps) are protected with { materials: false },
// which leaves materials untouched but still frees per-map geometries.
// CanvasTexture backing canvases are zeroed (width = height = 0) after
// dispose so Chrome drops the bitmap immediately instead of lingering.
// Disposal runs only on scene/map switches — never per frame.

function zeroCanvas(img) {
  // HTMLCanvasElement only (ImageBitmap / typed-array images have no getContext).
  if (img && typeof img.getContext === 'function') {
    try { img.width = 0; img.height = 0; } catch (e) { /* detached canvas: ignore */ }
  }
}

export function disposeTexture(tex) {
  if (!tex || !tex.isTexture) return;
  tex.dispose();
  zeroCanvas(tex.image);
}

// Dispose every texture referenced by a material (or material array), then
// the material(s) themselves. Uniform textures on ShaderMaterials are
// covered too.
export function disposeMaterialTextures(mat) {
  if (!mat) return;
  const mats = Array.isArray(mat) ? mat : [mat];
  for (const m of mats) {
    if (!m) continue;
    for (const k in m) {
      const v = m[k];
      if (v && v.isTexture) disposeTexture(v);
    }
    if (m.uniforms) {
      for (const k in m.uniforms) {
        const u = m.uniforms[k];
        if (u && u.value && u.value.isTexture) disposeTexture(u.value);
      }
    }
    if (m.dispose) m.dispose();
  }
}

export function disposeObject3D(root, opts) {
  if (!root) return;
  if (root.isBufferGeometry) { root.dispose(); return; }
  if (!root.traverse) return;
  const killMats = !opts || opts.materials !== false;
  root.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    // materials:false => shared materials (and their textures) stay alive;
    // only the per-object geometries above are freed.
    if (killMats && o.material) disposeMaterialTextures(o.material);
    if (o.isRenderTarget) o.dispose();
  });
}

export default { disposeObject3D, disposeMaterialTextures, disposeTexture };
