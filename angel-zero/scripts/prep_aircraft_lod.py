#!/usr/bin/env python3
"""ANGELS ZERO — bake AI LOD1 aircraft variants (v1.2.66 pipeline, v1.2.67 assets).

For each airframe in assets/aircraft/catalog.json terms (hero GLB -> LOD1 GLB):
  gltf-transform optimize: weld + simplify (ratio/error budget) + flatten/join
  + palette + texture resize to 512 + meshopt compression (+ quantization).
The engine merges the LOD1 result into ONE InstancedMesh per aircraft type at
runtime (src/combat.js buildFleetLod1), so the asset only needs to be light:
target ratio keeps distant bandits cheap; meshoptimizer's attribute-seam locks
floor the F-15 near ~19k tris (hero is 48k) — recorded here honestly rather
than faked. KTX2 texture compression is attempted when a basis encoder is on
PATH (toktx); otherwise WebP at 512 stays (the CDN has no KTX2Loader vendored
yet, so runtime KTX2 decode is gated on catalog.ktx2).

Tool resolution: $GLTFPACK env, then `gltfpack` on PATH, then
`npx @gltf-transform/cli` (npx.cmd on Windows). Exits nonzero if no tool found.
"""
import json
import os
import shutil
import struct
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def find_tool():
    env = os.environ.get('GLTFPACK') or os.environ.get('GLTF_TRANSFORM')
    if env:
        return ['node', env] if env.endswith('.js') else [env]
    if shutil.which('gltfpack'):
        return ['gltfpack']
    npx = shutil.which('npx.cmd') or shutil.which('npx')
    if npx:
        return [npx, '-y', '@gltf-transform/cli']
    return None


def glb_stats(path):
    with open(path, 'rb') as f:
        data = f.read(20)
        magic, _ver, _len = struct.unpack_from('<III', data, 0)
        assert magic == 0x46546C67, 'not a GLB: ' + path
        clen = struct.unpack_from('<I', data, 12)[0]
        f.seek(20)
        doc = json.loads(f.read(clen))
    tris = 0
    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            idx = prim.get('indices')
            acc = doc['accessors'][idx if idx is not None else prim['attributes']['POSITION']]
            tris += acc['count'] // 3
    return tris, len(doc.get('meshes', [])), len(doc.get('materials', [])), os.path.getsize(path)


# id -> (hero glb, lod1 out, simplify ratio). Mirrors assets/aircraft/catalog.json.
PLAN = [
    ('F15C', 'assets/angels_zero_jet.glb', 'assets/aircraft/f15c_lod1.glb', '0.03'),
    ('F22A', 'assets/angels_zero_f22.glb', 'assets/aircraft/f22a_lod1.glb', '0.05'),
]


def main():
    tool = find_tool()
    if not tool:
        print('[LOD1] ERROR: no gltfpack / gltf-transform available '
              '(install: npm i -g @gltf-transform/cli, or set GLTFPACK)', file=sys.stderr)
        return 1
    ktx2 = bool(shutil.which('toktx'))
    for aid, hero, out, ratio in PLAN:
        hero_abs = os.path.join(ROOT, hero)
        out_abs = os.path.join(ROOT, out)
        cmd = tool + ['optimize', hero_abs, out_abs,
                      '--simplify-ratio', ratio, '--simplify-error', '0.01',
                      '--texture-size', '512', '--compress', 'meshopt',
                      '--texture-compress', 'ktx2' if ktx2 else 'webp']
        print('[LOD1]', aid, ' '.join(cmd[1:] if len(cmd) > 1 else cmd))
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print(r.stdout[-1500:])
            print(r.stderr[-1500:], file=sys.stderr)
            print(f'[LOD1] ERROR baking {aid}', file=sys.stderr)
            return 1
        tris, meshes, mats, size = glb_stats(out_abs)
        htris, _, _, hsize = glb_stats(hero_abs)
        print(f'[LOD1] {aid}: {htris} -> {tris} tris | meshes {meshes} materials {mats} | '
              f'{hsize/1048576:.2f} MB -> {size/1048576:.2f} MB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
