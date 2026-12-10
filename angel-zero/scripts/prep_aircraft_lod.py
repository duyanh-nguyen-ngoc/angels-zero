#!/usr/bin/env python3
"""ANGELS ZERO — bake AI LOD1 aircraft variants (v1.2.66 pipeline, v1.2.67 assets).

For each airframe in assets/aircraft/catalog.json terms (hero GLB -> LOD1 GLB):
  gltf-transform optimize: weld + simplify (ratio/error budget) + flatten/join
  + palette + texture resize to 256 + meshopt compression (+ quantization).
The engine merges the LOD1 result into ONE InstancedMesh per aircraft type at
runtime (src/combat.js buildFleetLod1), so the asset only needs to be light:
target ratio keeps distant bandits cheap; meshoptimizer's attribute-seam locks
floor the F-15 near ~19k tris (hero is 48k) — recorded here honestly rather
than faked. Textures are ALWAYS WebP here: KTX2 must never be emitted until
KTX2Loader + the Basis transcoder are vendored (they are not), so the runtime
loader stays on the WebP path (v1.3.2 Wave 2 shrink: error 0.04, 256 px).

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


def strip_textures(path):
    """Drop all material texture refs + images (v1.3.2): the LOD1 fleet mesh
    renders map-less at runtime (combat.js buildFleetLod1 nulls the map), so
    baked textures are dead bytes. Re-packs the BIN with only referenced
    bufferViews. Geometry/accessors/material colours are untouched."""
    with open(path, 'rb') as f:
        data = f.read()
    clen = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + clen])
    bin_off = 20 + clen
    blen = struct.unpack_from('<I', data, bin_off)[0]
    bin_data = data[bin_off + 8:bin_off + 8 + blen]
    for mat in doc.get('materials', []):
        pbr = mat.get('pbrMetallicRoughness')
        if pbr:
            pbr.pop('baseColorTexture', None)
            pbr.pop('metallicRoughnessTexture', None)
        for k in ('normalTexture', 'emissiveTexture', 'occlusionTexture'):
            mat.pop(k, None)
    for k in ('textures', 'images', 'samplers'):
        doc.pop(k, None)
    # Drop uv attributes too (no textures left to sample them).
    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            prim['attributes'].pop('TEXCOORD_0', None)
            # Normals too: combat buildFleetLod1 recomputes them on load when
            # absent (computeVertexNormals); at LOD1 range the saved bytes
            # matter more than baked shading (v1.3.2 shrink to <= 0.45 MB).
            prim['attributes'].pop('NORMAL', None)
    # Prune accessors no primitive references anymore (orphaned uv/texture
    # data), remapping attribute/index references to the compacted list.
    referenced = set()
    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            referenced.update(prim['attributes'].values())
            if 'indices' in prim:
                referenced.add(prim['indices'])
            for tgt in prim.get('targets', []):
                referenced.update(tgt.values())
    acc_remap = {}
    new_accessors = []
    for old_idx, acc in enumerate(doc.get('accessors', [])):
        if old_idx in referenced:
            acc_remap[old_idx] = len(new_accessors)
            new_accessors.append(acc)
    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            for k in prim['attributes']:
                prim['attributes'][k] = acc_remap[prim['attributes'][k]]
            if 'indices' in prim:
                prim['indices'] = acc_remap[prim['indices']]
            for tgt in prim.get('targets', []):
                for k in tgt:
                    tgt[k] = acc_remap[tgt[k]]
    doc['accessors'] = new_accessors
    used = set()
    for acc in doc.get('accessors', []):
        if 'bufferView' in acc:
            used.add(acc['bufferView'])
    for bv in doc.get('bufferViews', []):
        pass
    # Sparse accessors reference bufferViews as well.
    for acc in doc.get('accessors', []):
        for sp in acc.get('sparse', {}).get('values', {}), acc.get('sparse', {}).get('indices', {}):
            if isinstance(sp, dict) and 'bufferView' in sp:
                used.add(sp['bufferView'])
    remap = {}
    out = bytearray()
    new_views = []
    for old_idx, bv in enumerate(doc.get('bufferViews', [])):
        if old_idx not in used:
            continue
        while len(out) % 4:
            out.append(0)
        remap[old_idx] = len(new_views)
        start = bv.get('byteOffset', 0)
        new_views.append({**bv, 'byteOffset': len(out), 'buffer': 0})
        out += bin_data[start:start + bv['byteLength']]
    for acc in doc.get('accessors', []):
        if 'bufferView' in acc:
            acc['bufferView'] = remap[acc['bufferView']]
        sp = acc.get('sparse')
        if sp:
            for part in ('values', 'indices'):
                if part in sp and 'bufferView' in sp[part]:
                    sp[part]['bufferView'] = remap[sp[part]['bufferView']]
    doc['bufferViews'] = new_views
    doc['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    bin_pad = (4 - len(out) % 4) % 4
    out += b'\x00' * bin_pad
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack('<II', len(out), 0x004E4942))
        f.write(bytes(out))


def main():
    tool = find_tool()
    if not tool:
        print('[LOD1] ERROR: no gltfpack / gltf-transform available '
              '(install: npm i -g @gltf-transform/cli, or set GLTFPACK)', file=sys.stderr)
        return 1
    for aid, hero, out, ratio in PLAN:
        hero_abs = os.path.join(ROOT, hero)
        out_abs = os.path.join(ROOT, out)
        cmd = tool + ['optimize', hero_abs, out_abs,
                      '--simplify-ratio', ratio, '--simplify-error', '0.04',
                      '--texture-size', '256', '--compress', 'meshopt',
                      '--texture-compress', 'webp']
        print('[LOD1]', aid, ' '.join(cmd[1:] if len(cmd) > 1 else cmd))
        r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace')
        if r.returncode != 0:
            print(r.stdout[-1500:])
            print(r.stderr[-1500:], file=sys.stderr)
            print(f'[LOD1] ERROR baking {aid}', file=sys.stderr)
            return 1
        strip_textures(out_abs)
        tris, meshes, mats, size = glb_stats(out_abs)
        htris, _, _, hsize = glb_stats(hero_abs)
        print(f'[LOD1] {aid}: {htris} -> {tris} tris | meshes {meshes} materials {mats} | '
              f'{hsize/1048576:.2f} MB -> {size/1048576:.2f} MB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
