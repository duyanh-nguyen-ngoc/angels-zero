# ANGELS ZERO — builds the F-22A Raptor 3D cockpit GLB in Blender.
#
#   blender -b -P scripts/build_f22_cockpit.py [-- --preview out.png] [-- --nobake]
#
# Output: assets/f22_cockpit.glb + assets/f22_cockpit_report.json
#
# Frame contract (exported with export_yup=False, so Blender coords == rig coords):
#   origin = pilot eye, -Z forward, +Y up, +X right, metres. src/cockpit_f22.js
#   parents the scene under its rig (rig = eye position + jet quaternion).
# Nodes the runtime binds by name:
#   Cockpit_Static        all fixed geometry, one mesh, materials "<name>_ao"
#                         whose baseColorTexture is the baked AO atlas and whose
#                         extras.ckp_rgb holds the sRGB tint to multiply in.
#   Screen_<ID>           unit-UV quads for the live canvas displays
#                         (PMFD, SMFD_L, SMFD_R, SMFD_C, UFD_L, UFD_R).
#   Stick_Gimbal          side-stick pivot (identity rotation; rotate x = pitch, z = roll)
#   Throttle_L/R          throttle pivots (identity rotation; rotate x)
#   Gear_Handle           gear lever pivot (identity rotation; lever along +Z, rotate x)
#   HUD_Anchor            combiner base point (glass/outline stay procedural in JS)
# Layout follows the real F-22A front panel: ICP + 2 square UFDs on the upper tier,
# 8x8 in PMFD flanked by two 6.25 in SMFDs, a fourth SMFD on the raised centre pedestal,
# perforated canopy rails + diamond-plate sills, side-stick right and twin throttles left.

import bpy
import bmesh
import json
import math
import os
import random
import sys
import time
from mathutils import Vector, Matrix

T0 = time.time()
def log(*a):
    print('[%6.1fs]' % (time.time() - T0), *a, flush=True)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "f22_cockpit.glb")
REPORT = os.path.join(ROOT, "assets", "f22_cockpit_report.json")
ARGV = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
PREVIEW = ARGV[ARGV.index('--preview') + 1] if '--preview' in ARGV else None
NOBAKE = '--nobake' in ARGV
PBR_BAKE = '--pbr-bake' in ARGV
AO_RES = 2048
PBR_RES = 1024
AO_SAMPLES = 96 if PBR_BAKE else 128
AO_DIST = 0.22
D2R = math.pi / 180

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COL = scene.collection

# ------------------------------------------------------------------ materials
PALETTE = {
    # name            sRGB       rough  metal
    'ckp_shroud':    ('#2c3138', 0.68, 0.14),
    'ckp_panel':     ('#242930', 0.62, 0.22),
    'ckp_tubwall':   ('#7f8790', 0.44, 0.52),
    'ckp_rail':      ('#707880', 0.46, 0.44),
    'ckp_bezel':     ('#15181c', 0.42, 0.55),
    'ckp_osb':       ('#2b3038', 0.46, 0.16),
    'ckp_key':       ('#262b31', 0.50, 0.12),
    'ckp_sill':      ('#343a42', 0.46, 0.38),
    'ckp_metal':     ('#9ba2aa', 0.30, 0.88),
    'ckp_seat':      ('#282c2a', 0.90, 0.00),
    'ckp_yellow':    ('#dfb020', 0.46, 0.08),
    'ckp_red':       ('#b82d27', 0.44, 0.08),
    'ckp_o2':        ('#269c48', 0.36, 0.15),
    'ckp_lens':      ('#0a1822', 0.06, 0.35),
    'ckp_black':     ('#0c0d0f', 0.62, 0.08),
    'ckp_white':     ('#dfe3e7', 0.52, 0.05),
    'ckp_floor':     ('#1b1e22', 0.88, 0.05),
    'ckp_hudframe':  ('#1a1d22', 0.44, 0.45),
    'ckp_lcd':       ('#081710', 0.20, 0.05),
    'ckp_gearknob':  ('#e8ecf0', 0.36, 0.08),
    'ckp_green_emit':('#1c7a42', 0.40, 0.00),
}

def hex_lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]

MAT = {}
def make_mat(name, hexc, rough, metal, emit=None):
    m = bpy.data.materials.new(name)
    if not m.use_nodes:
        m.use_nodes = True
    m.use_backface_culling = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*hex_lin(hexc), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*hex_lin(emit), 1)
        b.inputs['Emission Strength'].default_value = 1.0
    m['ckp_rgb'] = hexc
    m.diffuse_color = (*hex_lin(hexc), 1)
    return m

for k, (h, r, mt) in PALETTE.items():
    em = '#22c55e' if k == 'ckp_green_emit' else None
    MAT[k] = make_mat(k, h, r, mt, emit=em)
for sid in ('PMFD', 'SMFD_L', 'SMFD_R', 'SMFD_C', 'UFD_L', 'UFD_R'):
    MAT['scr_' + sid] = make_mat('scr_' + sid, '#051322', 0.2, 0.0, emit='#0a2a4a')

# ------------------------------------------------------------------ frames
def Rx(deg): return Matrix.Rotation(deg * D2R, 4, 'X')
def Ry(deg): return Matrix.Rotation(deg * D2R, 4, 'Y')
def Rz(deg): return Matrix.Rotation(deg * D2R, 4, 'Z')
def T(x, y, z): return Matrix.Translation((x, y, z))
I4 = Matrix.Identity(4)

PANEL_TILT = 26                                  # face normal elevation (deg)
PANEL_O = Vector((0.0, -0.355, -0.612))          # PMFD centre plane origin
PANEL = T(*PANEL_O) @ Rx(-PANEL_TILT)            # local X right, Y up the face, Z toward pilot
def pf(u, v, w=0.0): return PANEL @ Vector((u, v, w))

PED = T(0.0, -0.585, -0.490) @ Rx(-46)           # raised tilted centre pedestal face
HUD_ANCHOR = Vector((0.0, -0.118, -0.785))
HUD_TILT = 20                                      # combiner leans aft (top toward pilot)

# ------------------------------------------------------------------ bmesh shapes
def bm_box(w, h, d):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= w; v.co.y *= h; v.co.z *= d
    return bm

def bm_cyl(r1, r2, h, segs=16, axis='Y'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h)
    if axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    elif axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    for f in bm.faces:
        f.smooth = len(f.verts) == 4
    return bm

def bm_loft(ra, rb, cap_a=True, cap_b=True):
    bm = bmesh.new()
    A = [bm.verts.new(p) for p in ra]
    B = [bm.verts.new(p) for p in rb]
    n = len(A)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((A[i], A[j], B[j], B[i]))
    if cap_a: bm.faces.new(A)
    if cap_b: bm.faces.new(B[::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm

def bm_loft_rings(rings, cap_a=True, cap_b=True):
    bm = bmesh.new()
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    n = len(vr[0])
    for r in range(len(vr) - 1):
        A, B = vr[r], vr[r + 1]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((A[i], A[j], B[j], B[i]))
    if cap_a: bm.faces.new(vr[0])
    if cap_b: bm.faces.new(vr[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = True
    return bm

def bm_prism(pts, depth, w0=0.0):
    return bm_loft([Vector((x, y, w0)) for x, y in pts], [Vector((x, y, w0 - depth)) for x, y in pts])

def bm_quad(pts):
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(p) for p in pts])
    return bm

def bm_screen(w, h):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    vs = [bm.verts.new((x * w * 0.5, y * h * 0.5, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = bm.faces.new(vs)
    for loop, (u, v) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = (u, v)
    return bm

# ------------------------------------------------------------------ objects
STATIC = []
COUNTS = {}
def mk(name, bm, mat, M=I4, parent=None, bevel=0.0, seg=3, subsurf=0, solid=0.0, static=True, smooth=True):
    COUNTS[name] = COUNTS.get(name, 0) + 1
    nm = name if COUNTS[name] == 1 else '%s.%03d' % (name, COUNTS[name])
    me = bpy.data.meshes.new(nm)
    if smooth:
        for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(nm, me)
    COL.objects.link(ob)
    me.materials.append(MAT[mat])
    if parent is not None:
        ob.parent = parent
    ob.matrix_basis = M
    if solid:
        md = ob.modifiers.new('solid', 'SOLIDIFY'); md.thickness = solid; md.offset = -1.0
    if bevel:
        md = ob.modifiers.new('bevel', 'BEVEL'); md.width = bevel; md.segments = seg
        md.limit_method = 'ANGLE'; md.angle_limit = 30 * D2R
    if subsurf:
        md = ob.modifiers.new('sub', 'SUBSURF'); md.levels = subsurf; md.render_levels = subsurf
    if not static and smooth and (bevel or subsurf):
        wn = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
        wn.mode = 'FACE_AREA'; wn.weight = 50; wn.keep_sharp = False
    if static and parent is None:
        STATIC.append(ob)
    return ob

def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    COL.objects.link(e)
    e.empty_display_size = 0.03
    if parent is not None: e.parent = parent
    e.location = loc
    return e

def box(name, size, mat, M, bevel=0.0, **kw):
    if bevel == 0.0:
        bevel = min(0.004, min(size) * 0.3)
    return mk(name, bm_box(*size), mat, M, bevel=bevel, **kw)

rnd = random.Random(2202)

# ================================================================== 1. TRAPEZOIDAL SHROUD & COAMING
OUTLINE = [(-0.340, -0.155), (0.340, -0.155), (0.352, 0.095), (0.258, 0.132),
           (0.205, 0.246), (-0.205, 0.246), (-0.258, 0.132), (-0.352, 0.095)]
mk('Shroud_Face', bm_prism(OUTLINE, 0.032), 'ckp_shroud', PANEL, bevel=0.006)
ring_a = [pf(u, v, -0.032) for u, v in OUTLINE]
ring_b = [pf(u * 0.94, v - 0.03, -0.36) for u, v in OUTLINE]
mk('Shroud_Body', bm_loft(ring_a, ring_b), 'ckp_shroud', I4, bevel=0.01)

# Sculpted trapezoidal glare-shield cowl wrapping cleanly over ICP + UFDs
HOOD = PANEL @ T(0, 0.252, 0) @ Rx(-10)
mk('Hood', bm_loft(
    [Vector((-0.204, 0.014, 0.072)), Vector((0.204, 0.014, 0.072)), Vector((0.212, -0.012, 0.072)), Vector((-0.212, -0.012, 0.072))],
    [Vector((-0.235, 0.002, -0.13)), Vector((0.235, 0.002, -0.13)), Vector((0.250, -0.028, -0.13)), Vector((-0.250, -0.028, -0.13))]),
   'ckp_shroud', HOOD, bevel=0.008)
box('Hood_Lip', (0.396, 0.010, 0.012), 'ckp_black', HOOD @ T(0, -0.008, 0.070), bevel=0.003)
# Recessed top access hatch + flush rivet rows on glare-shield cowl (TurboSquid ref)
box('Hood_Hatch_Frame', (0.158, 0.008, 0.108), 'ckp_rail', HOOD @ T(0, 0.014, -0.025), bevel=0.002, seg=2)
box('Hood_Hatch', (0.142, 0.010, 0.092), 'ckp_shroud', HOOD @ T(0, 0.016, -0.025), bevel=0.002, seg=2)
box('Hood_Hatch_Latch', (0.032, 0.006, 0.018), 'ckp_bezel', HOOD @ T(0, 0.021, 0.008), bevel=0.001, seg=1)
for s in (-1, 1):
    for ri in range(6):
        mk('Hood_Rivet', bm_cyl(0.0038, 0.0038, 0.003, 8, 'Y'), 'ckp_metal',
           HOOD @ T(s * (0.185 + ri * 0.006), 0.015 - ri * 0.002, 0.045 - ri * 0.024), seg=1, smooth=False)

# Canted trapezoidal cheek cowls running down from hood corners to outer SMFD edges
for s in (-1, 1):
    C_TOP = pf(s * 0.205, 0.246, 0.068)
    C_MID = pf(s * 0.266, 0.132, 0.038)
    C_OUT = pf(s * 0.355, 0.095, 0.026)
    C_BOT = pf(s * 0.342, -0.150, 0.016)
    C_B1 = pf(s * 0.215, 0.240, -0.04)
    C_B2 = pf(s * 0.360, 0.092, -0.04)
    C_B3 = pf(s * 0.345, -0.155, -0.04)
    pts_a = [C_TOP, C_MID, C_OUT, C_BOT] if s > 0 else [C_BOT, C_OUT, C_MID, C_TOP]
    pts_b = [C_B1, C_B2, C_B2, C_B3] if s > 0 else [C_B3, C_B2, C_B2, C_B1]
    mk('Shroud_Cheek', bm_loft(pts_a, pts_b), 'ckp_shroud', I4, bevel=0.005)
    # Coaming side cheek running out to canopy sill
    P1, P2 = pf(s * 0.352, 0.095, -0.005), pf(s * 0.340, -0.155, -0.005)
    P3, P4 = Vector((s * 0.425, -0.440, -0.585)), Vector((s * 0.455, -0.195, -0.700))
    quad = [P1, P2, P3, P4] if s > 0 else [P4, P3, P2, P1]
    mk('Cheek', bm_quad(quad), 'ckp_shroud', I4, solid=0.022, bevel=0.004)
    # Triangular forward corner brace / canopy lock bracket on coaming rail (Photo 1)
    mk('Coaming_Bracket', bm_prism([(-0.024, -0.018), (0.024, -0.018), (0.0, 0.032)], 0.028),
       'ckp_metal', T(s * 0.425, -0.205, -0.560) @ Rx(-12) @ Ry(-s * 18), bevel=0.003)

box('Kneewell', (0.86, 0.52, 0.04), 'ckp_floor', T(0, -0.76, -0.68))

# ================================================================== 2. DISPLAYS & ICP
def display(sid, M, sw, sh, bw, bh, n_h, n_v, depth=0.024, screws=True):
    box(sid + '_Bezel', (bw, bh, depth), 'ckp_bezel', M @ T(0, 0, depth / 2), bevel=0.004)
    lip, t = 0.008, 0.006
    for x, y, w, h in ((0, (sh + lip) / 2, sw + 2 * lip, lip), (0, -(sh + lip) / 2, sw + 2 * lip, lip),
                       ((sw + lip) / 2, 0, lip, sh), (-(sw + lip) / 2, 0, lip, sh)):
        box(sid + '_Lip', (w, h, t), 'ckp_bezel', M @ T(x, y, depth + t / 2), bevel=0.0015)
    mk('Screen_' + sid, bm_screen(sw, sh), 'scr_' + sid, M @ T(0, 0, depth + 0.0010), static=False)
    my = (sh / 2 + lip + bh / 2) / 2
    mx = (sw / 2 + lip + bw / 2) / 2
    for i in range(n_h):
        x = (i - (n_h - 1) / 2) * (sw * 0.82 / max(1, n_h - 1))
        for sy in (-1, 1):
            box(sid + '_OSB', (0.013, 0.010, 0.006), 'ckp_osb', M @ T(x, sy * my, depth + 0.003), bevel=0.0015, seg=1)
    for i in range(n_v):
        y = (i - (n_v - 1) / 2) * (sh * 0.80 / max(1, n_v - 1))
        for sx in (-1, 1):
            box(sid + '_OSB', (0.010, 0.013, 0.006), 'ckp_osb', M @ T(sx * mx, y, depth + 0.003), bevel=0.0015, seg=1)
    if screws and n_h and n_v:
        for sx in (-1, 1):
            for sy in (-1, 1):
                box(sid + '_Rocker', (0.014, 0.007, 0.006), 'ckp_osb',
                    M @ T(sx * (bw / 2 - 0.016), sy * (bh / 2 - 0.010), depth + 0.003) @ Rz(sx * sy * 45), bevel=0.001, seg=1)
                mk(sid + '_Screw', bm_cyl(0.003, 0.003, 0.004, 8, 'Z'), 'ckp_metal',
                   M @ T(sx * (bw / 2 - 0.007), sy * (bh / 2 - 0.007), depth + 0.002), seg=1, smooth=False)

# Tight 1:1 T-cluster matching Photo 1 & Photo 2
display('PMFD',   PANEL @ T(0.0,   -0.015, 0), 0.184, 0.184, 0.246, 0.246, 5, 5)
display('SMFD_L', PANEL @ T(-0.236, -0.022, 0), 0.152, 0.152, 0.208, 0.208, 5, 5)
display('SMFD_R', PANEL @ T(0.236,  -0.022, 0), 0.152, 0.152, 0.208, 0.208, 5, 5)
# Upper Secondary MFDs: square 1:1 displays with 3 OSBs per side (Photo 1)
display('UFD_L',  PANEL @ T(-0.148, 0.172, 0), 0.076, 0.076, 0.108, 0.108, 3, 3)
display('UFD_R',  PANEL @ T(0.148,  0.172, 0), 0.076, 0.076, 0.108, 0.108, 3, 3)

# ICP (Integrated Control Panel) between UFDs: top buttons, 4x4 left keypad, 5 right LCD bars, 4 thumbwheels
ICP = PANEL @ T(0, 0.172, 0)
box('ICP_Body', (0.168, 0.114, 0.028), 'ckp_bezel', ICP @ T(0, 0, 0.014), bevel=0.004)
for c in range(6):   # top strip of 6 pushbuttons
    box('ICP_TopBtn', (0.016, 0.008, 0.006), 'ckp_osb', ICP @ T(-0.055 + c * 0.022, 0.047, 0.030), bevel=0.001)
for r in range(4):   # 4x4 left keypad with green backlit legend pips
    for c in range(4):
        kx, ky = -0.064 + c * 0.0185, 0.028 - r * 0.0195
        box('ICP_Key', (0.014, 0.015, 0.007), 'ckp_key', ICP @ T(kx, ky, 0.030), bevel=0.0012)
        box('ICP_KeyPip', (0.008, 0.003, 0.001), 'ckp_green_emit', ICP @ T(kx, ky, 0.034), bevel=0.0)
for r in range(5):   # 5 right horizontal recessed scratchpad windows with green backlit bars
    wy = 0.030 - r * 0.0155
    box('ICP_Window', (0.052, 0.011, 0.003), 'ckp_lcd', ICP @ T(0.032, wy, 0.0285), bevel=0.0006)
    box('ICP_WinText', (0.040, 0.0035, 0.001), 'ckp_green_emit', ICP @ T(0.032, wy, 0.0302), bevel=0.0)
for sy in (-1, 1):   # 4 outer thumbwheels
    for sx in (-1, 1):
        mk('ICP_Wheel', bm_cyl(0.0085, 0.0085, 0.009, 14, 'X'), 'ckp_metal', ICP @ T(sx * 0.088, sy * 0.022, 0.016))

# ================================================================== 3. RAISED PEDESTAL + 4th SMFD
mk('Pedestal', bm_prism([(-0.125, -0.165), (0.125, -0.165), (0.125, 0.145), (-0.125, 0.145)], 0.38),
   'ckp_shroud', PED, bevel=0.008)
box('Pedestal_Lower', (0.25, 0.38, 0.28), 'ckp_shroud', T(0, -0.84, -0.54), bevel=0.008)
display('SMFD_C', PED @ T(0, 0.005, 0), 0.146, 0.146, 0.200, 0.200, 5, 5)
# Small white circular disc control below lower-left of SMFD_C (Photo 1)
mk('Ped_Disc', bm_cyl(0.015, 0.015, 0.008, 16, 'Z'), 'ckp_white', PED @ T(-0.072, -0.122, 0.005))
box('Ped_Panel', (0.14, 0.032, 0.006), 'ckp_bezel', PED @ T(0.025, -0.122, 0.003), bevel=0.0015)
for c in range(3):
    mk('Ped_Knob', bm_cyl(0.007, 0.008, 0.012, 12, 'Z'), 'ckp_metal', PED @ T(-0.015 + c * 0.038, -0.122, 0.011))

# ================================================================== 4. SILLS, PERFORATED RAILS, WALLS, CONSOLES
CON_TOP = -0.445
for s in (-1, 1):
    # Matte-black canopy sill + silver latch hooks + white stencil placards
    box('Sill', (0.110, 0.048, 1.12), 'ckp_sill', T(s * 0.478, -0.215, -0.155), bevel=0.008)
    box('Sill_Rail', (0.018, 0.042, 1.12), 'ckp_bezel', T(s * 0.542, -0.180, -0.155), bevel=0.005)
    # Closed solid curved outer fuselage coaming shoulder wrapping sill perimeter (TurboSquid ref)
    hull_rings = []
    for hz in (-0.98, -0.78, -0.52, -0.20, 0.12, 0.44):
        w_in = 0.44 if hz < -0.75 else 0.520
        w_out = 0.54 if hz < -0.75 else 0.640
        y_top = -0.205 if hz < -0.75 else -0.180
        ring = [
            Vector((s * w_in, y_top, hz)),
            Vector((s * (w_out - 0.03), y_top - 0.022, hz)),
            Vector((s * w_out, -0.35, hz)),
            Vector((s * (w_out - 0.02), -0.56, hz)),
            Vector((s * (w_in - 0.02), -0.56, hz)),
        ]
        hull_rings.append(ring if s > 0 else ring[::-1])
    mk('Coaming_Hull', bm_loft_rings(hull_rings), 'ckp_shroud', I4, subsurf=1, smooth=True)
    for z in (-0.54, -0.26, 0.02, 0.28):
        box('Latch', (0.030, 0.022, 0.045), 'ckp_metal', T(s * 0.455, -0.180, z), bevel=0.004)
        box('Latch_Hook', (0.012, 0.016, 0.020), 'ckp_bezel', T(s * 0.440, -0.162, z - 0.014), bevel=0.002)
        mk('Latch_Scallop', bm_cyl(0.022, 0.022, 0.024, 14, 'X'), 'ckp_rail', T(s * 0.520, -0.170, z), bevel=0.003)
    # Light-grey perforated structural side rails with circular lightening holes (Photo 2)
    box('Perf_Rail', (0.028, 0.072, 1.06), 'ckp_rail', T(s * 0.448, -0.195, -0.145) @ Rz(s * 14), bevel=0.004)
    for i in range(13):
        hz = -0.60 + i * 0.075
        mk('Perf_Hole', bm_cyl(0.017, 0.017, 0.031, 14, 'X'), 'ckp_black', T(s * 0.448, -0.195, hz) @ Rz(s * 14))
    # White stencil placard on forward sill
    box('Sill_Placard', (0.022, 0.002, 0.042), 'ckp_white', T(s * 0.460, -0.190, -0.42))

    # Inner wall between sill and console + light-grey metallic inner knee walls (Photo 1)
    box('Wall', (0.022, 0.250, 1.04), 'ckp_panel', T(s * 0.432, -0.325, -0.135) @ Rz(s * 8))
    for z in (-0.60, -0.36, -0.08, 0.20):
        box('Wall_Rib', (0.016, 0.240, 0.022), 'ckp_shroud', T(s * 0.418, -0.325, z) @ Rz(s * 8), bevel=0.003)
    for z0, z1 in ((-0.585, -0.375), (-0.065, 0.185)):
        zc = (z0 + z1) / 2
        WM = T(s * 0.414, -0.318, zc) @ Rz(s * 8) @ Ry(-s * 90)
        box('Wall_Panel', (z1 - z0 - 0.02, 0.150, 0.010), 'ckp_bezel', WM, bevel=0.002)
        for i in range(3):
            kz = (i - 1) * (z1 - z0 - 0.06) / 2
            mk('Wall_Knob', bm_cyl(0.009, 0.010, 0.014, 14, 'Z'), 'ckp_metal', WM @ T(kz * s, 0.030, 0.012))
            box('Wall_Legend', (0.035, 0.003, 0.0012), 'ckp_green_emit', WM @ T(kz * s, -0.002, 0.0055), bevel=0.0)
            mk('Wall_Toggle', bm_cyl(0.0022, 0.0018, 0.016, 8, 'Z'), 'ckp_metal', WM @ T(kz * s, -0.035, 0.012))
    # Console deck + front face + bright satin light-grey metallic inner knee wall
    box('Console_Top', (0.215, 0.030, 0.96), 'ckp_panel', T(s * 0.318, CON_TOP, -0.135), bevel=0.005)
    box('Console_Front', (0.215, 0.42, 0.030), 'ckp_tubwall', T(s * 0.318, -0.650, -0.615))
    box('Console_Side', (0.022, 0.46, 0.96), 'ckp_tubwall', T(s * 0.215, -0.680, -0.135))
    for z in (-0.42, -0.22, -0.02, 0.18):   # structural ribs on light-grey inner knee wall
        box('Knee_Rib', (0.008, 0.36, 0.018), 'ckp_rail', T(s * 0.203, -0.640, z), bevel=0.002)

# Tubular right-hand canopy grab handle (Photo 2)
box('Grab_Handle_Main', (0.015, 0.015, 0.26), 'ckp_rail', T(0.392, -0.215, -0.34), bevel=0.005)
for gz in (-0.46, -0.22):
    box('Grab_Handle_Mount', (0.048, 0.014, 0.016), 'ckp_rail', T(0.415, -0.215, gz), bevel=0.003)

def console_panel(s, z0, z1, kind):
    zc, zl = (z0 + z1) / 2, z1 - z0 - 0.008
    y = CON_TOP + 0.019
    box('Con_Plate', (0.192, 0.008, zl), 'ckp_bezel', T(s * 0.318, y, zc), bevel=0.002)
    for i in range(int(zl / 0.045)):   # green backlit legend strips
        box('Con_Legend', (0.035 + rnd.random() * 0.045, 0.0012, 0.004), 'ckp_green_emit',
            T(s * (0.25 + rnd.random() * 0.11), y + 0.0045, z0 + 0.02 + i * 0.045), bevel=0.0)
    if kind == 'knobs':
        for i in range(max(1, int(zl / 0.055))):
            for c in range(2):
                x = s * (0.268 + c * 0.095)
                z = z0 + 0.035 + i * 0.055
                mk('Con_Knob', bm_cyl(0.010, 0.011, 0.016, 14, 'Y'), 'ckp_metal', T(x, y + 0.012, z))
                mk('Con_KnobCap', bm_cyl(0.0035, 0.0035, 0.004, 8, 'Y'), 'ckp_white', T(x, y + 0.021, z))
    elif kind == 'toggles':
        for i in range(max(1, int(zl / 0.042))):
            for c in range(3):
                x, z = s * (0.262 + c * 0.055), z0 + 0.028 + i * 0.042
                mk('Con_ToggleBase', bm_cyl(0.006, 0.006, 0.006, 10, 'Y'), 'ckp_metal', T(x, y + 0.007, z))
                mk('Con_Toggle', bm_cyl(0.0022, 0.0018, 0.018, 8, 'Y'), 'ckp_metal', T(x, y + 0.017, z) @ Rx(-15))
                if rnd.random() < 0.22:
                    box('Con_Guard', (0.016, 0.022, 0.022), 'ckp_red', T(x, y + 0.015, z), bevel=0.002)
    elif kind == 'mixed':
        for i in range(max(1, int(zl / 0.045))):
            z = z0 + 0.030 + i * 0.045
            mk('Con_Knob', bm_cyl(0.009, 0.010, 0.014, 12, 'Y'), 'ckp_metal', T(s * 0.360, y + 0.011, z))
            mk('Con_Toggle', bm_cyl(0.0022, 0.0018, 0.018, 8, 'Y'), 'ckp_metal', T(s * 0.275, y + 0.015, z) @ Rx(-12))
            box('Con_Btn', (0.016, 0.006, 0.014), 'ckp_osb', T(s * 0.318, y + 0.006, z), bevel=0.0015)

for z0, z1, kind in ((-0.615, -0.475, 'knobs'), (-0.150, 0.040, 'toggles'), (0.040, 0.330, 'mixed')):
    console_panel(-1, z0, z1, kind)
for z0, z1, kind in ((-0.615, -0.470, 'mixed'), (-0.165, 0.040, 'knobs'), (0.040, 0.330, 'toggles')):
    console_panel(1, z0, z1, kind)

# Left: throttle quadrant track + detent guard rail (Photo 1)
box('Throttle_Quadrant', (0.160, 0.040, 0.310), 'ckp_bezel', T(-0.320, CON_TOP + 0.030, -0.315), bevel=0.006)
for x in (-0.350, -0.295):
    box('Throttle_Slot', (0.012, 0.005, 0.25), 'ckp_black', T(x, CON_TOP + 0.051, -0.315), bevel=0.0)
box('Throttle_Guard', (0.020, 0.022, 0.260), 'ckp_panel', T(-0.395, CON_TOP + 0.056, -0.315), bevel=0.004)
for i in range(6):
    box('Throttle_Detent', (0.026, 0.0012, 0.003), 'ckp_green_emit', T(-0.382, CON_TOP + 0.068, -0.42 + i * 0.042), bevel=0.0)

# Right: raised sidestick plinth + single recessed round black knob on forward bulkhead (Photo 1)
box('Stick_Housing', (0.130, 0.048, 0.170), 'ckp_bezel', T(0.330, CON_TOP + 0.036, -0.335), bevel=0.008)
box('Armrest', (0.105, 0.050, 0.285), 'ckp_seat', T(0.330, CON_TOP + 0.050, -0.055), bevel=0.012, seg=3)
box('Bulkhead_R_Pod', (0.130, 0.140, 0.045), 'ckp_bezel', T(0.330, -0.320, -0.575) @ Rx(-12), bevel=0.005)
mk('Bulkhead_R_Knob', bm_cyl(0.018, 0.020, 0.024, 18, 'Z'), 'ckp_black', T(0.330, -0.315, -0.550) @ Rx(-12))

# Left knee gear panel: angled sub-panel with bright yellow-black hazard stripe frame (Photo 1)
GEAR_M = T(-0.378, -0.345, -0.585) @ Ry(16) @ Rx(-10)
box('Gear_Panel', (0.125, 0.130, 0.040), 'ckp_bezel', GEAR_M, bevel=0.004)
for i in range(10):   # vertical hazard stripe rails flanking the slot
    for sx in (-1, 1):
        box('Gear_Stripe', (0.012, 0.0085, 0.004), 'ckp_yellow' if i % 2 == 0 else 'ckp_black',
            GEAR_M @ T(0.022 + sx * 0.020, -0.042 + i * 0.0095, 0.021), bevel=0.0)
for sy in (-1, 1):
    box('Gear_Stripe_Cap', (0.052, 0.009, 0.004), 'ckp_yellow', GEAR_M @ T(0.022, sy * 0.049, 0.021), bevel=0.0)
box('Gear_Slot', (0.020, 0.082, 0.005), 'ckp_black', GEAR_M @ T(0.022, 0, 0.0235), bevel=0.0)
# Stenciled switches & guarded red switch to the left of the gear slot
for r in range(3):
    box('Gear_Switch', (0.016, 0.012, 0.008), 'ckp_osb', GEAR_M @ T(-0.032, 0.028 - r * 0.026, 0.023), bevel=0.0015)
    box('Gear_Legend', (0.022, 0.004, 0.001), 'ckp_white', GEAR_M @ T(-0.032, 0.039 - r * 0.026, 0.021), bevel=0.0)
box('Gear_Lights', (0.018, 0.042, 0.006), 'ckp_lcd', GEAR_M @ T(-0.008, 0.012, 0.022), bevel=0.001)
box('Gear_GreenPip', (0.010, 0.010, 0.002), 'ckp_green_emit', GEAR_M @ T(-0.008, 0.022, 0.025), bevel=0.0)

# ================================================================== 5. CONTOURED ACES II SEAT, EJECTION LOOP, FLOOR, PEDALS
box('Floor', (0.86, 0.04, 1.40), 'ckp_floor', T(0, -1.02, -0.30))
# Contoured ACES II seat pan + thigh bolsters + sculpted backrest + chute pack
seat_pan_rings = [
    [Vector((-0.21, -0.75, 0.26)), Vector((0.21, -0.75, 0.26)), Vector((0.21, -0.66, 0.26)), Vector((-0.21, -0.66, 0.26))],
    [Vector((-0.22, -0.75, 0.06)), Vector((0.22, -0.75, 0.06)), Vector((0.22, -0.63, 0.06)), Vector((-0.22, -0.63, 0.06))],
    [Vector((-0.19, -0.70, -0.16)), Vector((0.19, -0.70, -0.16)), Vector((0.19, -0.59, -0.16)), Vector((-0.19, -0.59, -0.16))],
    [Vector((-0.16, -0.66, -0.38)), Vector((0.16, -0.66, -0.38)), Vector((0.16, -0.57, -0.38)), Vector((-0.16, -0.57, -0.38))],
]
mk('Seat_Pan', bm_loft_rings(seat_pan_rings), 'ckp_seat', I4, subsurf=1, smooth=True)
for s in (-1, 1):
    box('Seat_Bolster', (0.075, 0.095, 0.50), 'ckp_seat', T(s * 0.195, -0.62, -0.05) @ Rz(-s * 12), bevel=0.024, seg=3)
    box('Seat_Harness', (0.042, 0.48, 0.018), 'ckp_rail', T(s * 0.105, -0.32, 0.28) @ Rx(-12), bevel=0.005, seg=2)
    box('Seat_Rail', (0.045, 0.80, 0.065), 'ckp_bezel', T(s * 0.25, -0.46, 0.40) @ Rx(-12), bevel=0.008, seg=3)
box('Seat_Back', (0.40, 0.68, 0.12), 'ckp_seat', T(0, -0.42, 0.36) @ Rx(-12), bevel=0.036, seg=3)
box('Headbox', (0.28, 0.24, 0.15), 'ckp_seat', T(0, 0.08, 0.43) @ Rx(-12), bevel=0.036, seg=3)
mk('Seat_Chute', bm_cyl(0.115, 0.125, 0.24, 16, 'Y'), 'ckp_seat', T(0, 0.14, 0.45) @ Rx(-12), subsurf=1, smooth=True)
# Green emergency O2 cylinder + placard plates on visible right seat flank (TurboSquid ref)
mk('Seat_O2', bm_cyl(0.034, 0.034, 0.22, 16, 'Y'), 'ckp_o2', T(0.255, -0.52, 0.06) @ Rx(-12))
box('Seat_Placard_W', (0.004, 0.045, 0.075), 'ckp_white', T(0.274, -0.40, 0.33) @ Rx(-12), bevel=0.001, seg=1)
box('Seat_Placard_R', (0.004, 0.035, 0.065), 'ckp_red', T(0.274, -0.30, 0.35) @ Rx(-12), bevel=0.001, seg=1)
# Curved yellow-black ejection pull handle loop at front-center of seat pan (TurboSquid ref)
eject_rings = []
for i in range(9):
    ang = math.pi * (i / 8.0)
    cx, cy, cz = 0.055 * math.cos(ang), -0.585 + 0.055 * math.sin(ang), -0.405 + 0.022 * math.sin(ang)
    r = 0.012
    eject_rings.append([Vector((cx + r * math.cos(a), cy + r * math.sin(a), cz)) for a in (j * math.pi / 4 for j in range(8))])
mk('Eject_Loop', bm_loft_rings(eject_rings), 'ckp_yellow', I4, subsurf=1, smooth=True)
box('Eject_Mount', (0.125, 0.030, 0.025), 'ckp_bezel', T(0, -0.615, -0.405), bevel=0.004, seg=2)
for s in (-1, 1):
    box('Pedal', (0.09, 0.16, 0.025), 'ckp_bezel', T(s * 0.13, -0.92, -0.86) @ Rx(-25), bevel=0.006)

# ================================================================== 6. CLOSED-LOOP HUD COMBINER ARCH & PROJECTOR LENS
box('HUD_Body', (0.245, 0.076, 0.200), 'ckp_hudframe', T(0, -0.130, -0.815), bevel=0.014, seg=3)
for s in (-1, 1):
    box('HUD_Cheek', (0.032, 0.092, 0.110), 'ckp_hudframe', T(s * 0.124, -0.094, -0.790) @ Rx(HUD_TILT), bevel=0.006, seg=3)
mk('HUD_Lens_Ring', bm_cyl(0.072, 0.072, 0.012, 28, 'Y'), 'ckp_bezel', T(0, -0.096, -0.815) @ Rx(HUD_TILT))
mk('HUD_Lens', bm_cyl(0.062, 0.062, 0.014, 28, 'Y'), 'ckp_lens', T(0, -0.094, -0.815) @ Rx(HUD_TILT))
HUD_M = T(*HUD_ANCHOR) @ Rx(HUD_TILT)
# Continuous closed rounded arch framing hudGlass (left, top curve, right, sill)
arch_pts_outer = [Vector((-0.128, 0.0, 0.0))]
arch_pts_inner = [Vector((-0.112, 0.0, 0.0))]
for i in range(17):
    t = i / 16.0
    ang = math.pi * (1.0 - t)  # pi (left) -> 0 (right)
    x_o = 0.128 * math.cos(ang)
    y_o = 0.138 + 0.046 * math.sin(ang)
    x_i = 0.112 * math.cos(ang)
    y_i = 0.134 + 0.036 * math.sin(ang)
    arch_pts_outer.append(Vector((x_o, y_o, 0.0)))
    arch_pts_inner.append(Vector((x_i, y_i, 0.0)))
arch_pts_outer.append(Vector((0.128, 0.0, 0.0)))
arch_pts_inner.append(Vector((0.112, 0.0, 0.0)))

for k in range(len(arch_pts_outer) - 1):
    o0, o1 = arch_pts_outer[k], arch_pts_outer[k + 1]
    i0, i1 = arch_pts_inner[k], arch_pts_inner[k + 1]
    f_pts = [o0 + Vector((0, 0, 0.011)), o1 + Vector((0, 0, 0.011)), i1 + Vector((0, 0, 0.011)), i0 + Vector((0, 0, 0.011))]
    b_pts = [o0 - Vector((0, 0, 0.011)), o1 - Vector((0, 0, 0.011)), i1 - Vector((0, 0, 0.011)), i0 - Vector((0, 0, 0.011))]
    mk('HUD_Arch', bm_loft(f_pts, b_pts), 'ckp_hudframe', HUD_M, bevel=0.002)
box('HUD_Sill', (0.268, 0.014, 0.026), 'ckp_hudframe', HUD_M @ T(0, -0.008, 0), bevel=0.003)
hud_anchor = empty('HUD_Anchor', HUD_ANCHOR)

# ================================================================== 7. SCULPTED F-22 HOTAS + GEAR LEVER
stick = empty('Stick_Gimbal', (0.330, CON_TOP + 0.060, -0.345))
# Multi-tier ribbed rubber dust boot
for i, (r1, r2, y, h) in enumerate(((0.042, 0.036, 0.008, 0.014), (0.036, 0.030, 0.020, 0.012),
                                    (0.030, 0.023, 0.032, 0.012), (0.023, 0.016, 0.044, 0.012))):
    mk('Stick_Boot', bm_cyl(r1, r2, h, 20, 'Y'), 'ckp_black', T(0, y, 0), parent=stick, static=False)
mk('Stick_Shaft', bm_cyl(0.012, 0.012, 0.038, 14, 'Y'), 'ckp_bezel', T(0, 0.062, -0.002), parent=stick, static=False)

# Sculpted swept-back ergonomic F-22 grip + palm rest shelf
def ring8(cx, cy, cz, rx, rz):
    return [Vector((cx + rx * math.cos(a), cy, cz + rz * math.sin(a))) for a in (i * math.pi / 4 for i in range(8))]

grip_rings = [
    ring8(0.000, 0.078, -0.002, 0.018, 0.022),
    ring8(-0.002, 0.095, -0.006, 0.030, 0.030),  # lower palm rest shelf flare
    ring8(-0.003, 0.125, -0.012, 0.021, 0.026),
    ring8(-0.004, 0.158, -0.020, 0.022, 0.028),
    ring8(-0.005, 0.184, -0.026, 0.028, 0.034),  # angled top head flare
]
mk('Stick_Grip', bm_loft_rings(grip_rings), 'ckp_black', I4, parent=stick, subsurf=2, smooth=True, static=False)
mk('Stick_Pommel', bm_box(0.048, 0.022, 0.064), 'ckp_bezel', T(-0.005, 0.192, -0.026) @ Rx(-16),
   parent=stick, subsurf=1, smooth=True, static=False)
# 3 bright grey/white castle & trim hats + 1 red pickle button on head plate
for x, y, z, r, mat in ((-0.012, 0.205, -0.016, 0.0080, 'ckp_white'),
                        (0.012, 0.202, -0.020, 0.0075, 'ckp_white'),
                        (0.000, 0.206, -0.038, 0.0070, 'ckp_osb'),
                        (0.000, 0.194, -0.004, 0.0055, 'ckp_red')):
    mk('Stick_Hat', bm_cyl(r, r * 0.85, 0.010, 12, 'Y'), mat, T(x, y, z) @ Rx(-22), parent=stick, static=False)
box('Stick_Trigger', (0.014, 0.026, 0.012), 'ckp_metal', T(-0.003, 0.155, -0.048) @ Rx(16), parent=stick, static=False, bevel=0.002)
box('Stick_Pinky', (0.016, 0.018, 0.008), 'ckp_yellow', T(-0.003, 0.095, 0.022) @ Rx(-15), parent=stick, static=False, bevel=0.002)

# Twin chunky horizontal split-barrel F-22 throttles (Photo 1)
throttles = []
for side, x in (('L', -0.350), ('R', -0.295)):
    p = empty('Throttle_' + side, (x, CON_TOP + 0.052, -0.300))
    box('Throttle_Arm', (0.014, 0.052, 0.026), 'ckp_metal', T(0, 0.026, 0), parent=p, static=False, bevel=0.002)
    mk('Throttle_Grip', bm_cyl(0.026, 0.024, 0.052, 16, 'X'), 'ckp_black',
       T(0.004 if side == 'R' else -0.006, 0.062, -0.008), parent=p, static=False)
    box('Throttle_Head', (0.048, 0.034, 0.068), 'ckp_bezel',
        T(0.004 if side == 'R' else -0.006, 0.066, -0.010), parent=p, bevel=0.008, static=False)
    if side == 'L':
        for i, (bx, by, bz) in enumerate(((-0.026, 0.080, -0.016), (-0.026, 0.074, 0.014), (-0.030, 0.064, -0.036))):
            mk('Throttle_Btn', bm_cyl(0.005, 0.0045, 0.009, 10, 'Y'), 'ckp_white' if i else 'ckp_red',
               T(bx, by, bz), parent=p, static=False)
    throttles.append(p)

gear = empty('Gear_Handle', GEAR_M.to_translation() + (GEAR_M.to_3x3() @ Vector((0.022, 0, 0.024))))
mk('Gear_Shaft', bm_cyl(0.0045, 0.0045, 0.058, 10, 'Z'), 'ckp_metal', T(0, 0, 0.028), parent=gear, static=False)
mk('Gear_Knob', bm_cyl(0.016, 0.016, 0.014, 18, 'X'), 'ckp_gearknob', T(0, 0, 0.060), parent=gear, static=False)

log('built %d static parts' % len(STATIC))

# ================================================================== 8. MERGE STATIC (no bpy.ops.object.join: hangs headless)
def merge_static(obs, name):
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    mats, mat_ix = [], {}
    for ob in obs:
        src = ob.material_slots[0].material
        if src.name not in mat_ix:
            cp = src.copy(); cp.name = src.name + '_ao'
            mat_ix[src.name] = len(mats); mats.append(cp)
        mi = mat_ix[src.name]
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        M = ob.matrix_world.copy()
        vs = [bm.verts.new(M @ v.co) for v in me.vertices]
        for p in me.polygons:
            try:
                f = bm.faces.new([vs[i] for i in p.vertices])
            except ValueError:
                continue
            f.material_index = mi
            f.smooth = p.use_smooth
        ev.to_mesh_clear()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00002)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    for o in obs:
        bpy.data.objects.remove(o, do_unlink=True)
    return ob

static = merge_static(STATIC, 'Cockpit_Static')
wn_s = static.modifiers.new('wn', 'WEIGHTED_NORMAL')
wn_s.mode = 'FACE_AREA'; wn_s.weight = 50; wn_s.keep_sharp = False
log('merged static: %d verts, %d faces, %d materials' % (len(static.data.vertices), len(static.data.polygons), len(static.data.materials)))

# ================================================================== 9. UV + AO BAKE
bpy.context.view_layer.update()
for o in scene.objects:
    o.select_set(False)
bpy.context.view_layer.objects.active = static
static.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=66 * D2R, island_margin=0.0025, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
_uv = static.data.uv_layers.active.data
_wa = _ua = 0.0
for p in static.data.polygons:
    pts = [_uv[li].uv for li in p.loop_indices]
    a = sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts)))
    _wa += p.area; _ua += abs(a) * 0.5
UV_PER_M = math.sqrt(_ua / _wa)
static['uv_per_m'] = round(UV_PER_M, 4)
log('uv unwrapped, %.3f uv/m' % UV_PER_M)

world = bpy.data.worlds.new('World')
scene.world = world
try:
    world.light_settings.distance = AO_DIST
except Exception as e:
    log('ao distance not set', e)

ao_img = bpy.data.images.new('f22_cockpit_ao', AO_RES, AO_RES, alpha=False)
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = AO_SAMPLES
for m in static.data.materials:
    nt = m.node_tree
    n = nt.nodes.new('ShaderNodeTexImage'); n.image = ao_img; n.name = 'AO'
    nt.nodes.active = n
    if PBR_BAKE:
        b = nt.nodes.get('Principled BSDF')
        tc = nt.nodes.new('ShaderNodeTexCoord')
        ns = nt.nodes.new('ShaderNodeTexNoise')
        ns.inputs['Scale'].default_value = 90.0 if 'seat' in m.name else 45.0
        ns.inputs['Detail'].default_value = 6.0
        ns.inputs['Roughness'].default_value = 0.65
        nt.links.new(tc.outputs['Object'], ns.inputs['Vector'])
        bmp = nt.nodes.new('ShaderNodeBump')
        bmp.inputs['Strength'].default_value = 0.08 if 'seat' in m.name else 0.03
        bmp.inputs['Distance'].default_value = 0.002
        nt.links.new(ns.outputs['Fac'], bmp.inputs['Height'])
        nt.links.new(bmp.outputs['Normal'], b.inputs['Normal'])
        rm = nt.nodes.new('ShaderNodeMapRange')
        base_r = b.inputs['Roughness'].default_value
        rm.inputs['To Min'].default_value = max(0.04, base_r - 0.06)
        rm.inputs['To Max'].default_value = min(0.98, base_r + 0.06)
        nt.links.new(ns.outputs['Fac'], rm.inputs['Value'])
        nt.links.new(rm.outputs['Result'], b.inputs['Roughness'])

if NOBAKE:
    ao_img.generated_color = (1, 1, 1, 1)
else:
    bpy.ops.object.bake(type='AO', margin=8, use_clear=True)
    log('ao baked')
ao_path = os.path.join(bpy.app.tempdir or os.path.dirname(OUT), 'f22_cockpit_ao.png')
ao_img.filepath_raw = ao_path
ao_img.file_format = 'PNG'
ao_img.save()

if PBR_BAKE and not NOBAKE:
    rgh_img = bpy.data.images.new('f22_cockpit_rough', PBR_RES, PBR_RES, alpha=False)
    rgh_img.colorspace_settings.name = 'Non-Color'
    nrm_img = bpy.data.images.new('f22_cockpit_norm', PBR_RES, PBR_RES, alpha=False)
    nrm_img.colorspace_settings.name = 'Non-Color'
    for m in static.data.materials:
        nt = m.node_tree
        nr = nt.nodes.new('ShaderNodeTexImage'); nr.image = rgh_img; nr.name = 'RGH'
        nt.nodes.active = nr
    bpy.ops.object.bake(type='ROUGHNESS', margin=4, use_clear=True)
    rgh_path = os.path.join(bpy.app.tempdir or os.path.dirname(OUT), 'f22_cockpit_rough.png')
    rgh_img.filepath_raw = rgh_path; rgh_img.file_format = 'PNG'; rgh_img.save()
    log('roughness baked')
    for m in static.data.materials:
        nt = m.node_tree
        nn = nt.nodes.new('ShaderNodeTexImage'); nn.image = nrm_img; nn.name = 'NRM'
        nt.nodes.active = nn
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', margin=4, use_clear=True)
    nrm_path = os.path.join(bpy.app.tempdir or os.path.dirname(OUT), 'f22_cockpit_norm.png')
    nrm_img.filepath_raw = nrm_path; nrm_img.file_format = 'PNG'; nrm_img.save()
    log('normal baked')

for m in static.data.materials:
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    nt.links.new(nt.nodes['AO'].outputs['Color'], b.inputs['Base Color'])
    if PBR_BAKE and not NOBAKE:
        nt.links.new(nt.nodes['RGH'].outputs['Color'], b.inputs['Roughness'])
        nm_node = nt.nodes.new('ShaderNodeNormalMap')
        nm_node.inputs['Strength'].default_value = 0.65
        nt.links.new(nt.nodes['NRM'].outputs['Color'], nm_node.inputs['Color'])
        nt.links.new(nm_node.outputs['Normal'], b.inputs['Normal'])

# ================================================================== 10. PREVIEW RENDER (optional)
if PREVIEW:
    for m in static.data.materials:
        nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
        mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[7].default_value = (*hex_lin(m['ckp_rgb']), 1)
        nt.links.new(nt.nodes['AO'].outputs['Color'], mix.inputs[6])
        nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    cam_d = bpy.data.cameras.new('cam'); cam_d.sensor_fit = 'VERTICAL'; cam_d.angle = 74 * D2R
    cam_d.clip_start = 0.02
    cam = bpy.data.objects.new('cam', cam_d); COL.objects.link(cam)
    cam.matrix_world = Rx(-15)
    scene.camera = cam
    sun_d = bpy.data.lights.new('sun', 'SUN'); sun_d.energy = 3.0
    sun = bpy.data.objects.new('sun', sun_d); COL.objects.link(sun)
    sun.matrix_world = Ry(-35) @ Rx(-55)
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.55, 0.62, 0.72, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.9
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.cycles.samples = 48
    scene.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
    log('preview ->', PREVIEW)
    for m in static.data.materials:
        nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
        nt.links.new(nt.nodes['AO'].outputs['Color'], b.inputs['Base Color'])
    for o in (cam, sun): bpy.data.objects.remove(o, do_unlink=True)

# ================================================================== 11. EXPORT
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format="GLB", export_yup=False, export_apply=True,
    export_image_format="JPEG", export_jpeg_quality=88, export_cameras=False, export_lights=False,
    export_unused_images=False, export_extras=True, export_animations=False, use_selection=False)
log('exported', OUT, os.path.getsize(OUT))

dg = bpy.context.evaluated_depsgraph_get()
tris = 0
for o in COL.all_objects:
    if o.type == 'MESH':
        me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles); o.evaluated_get(dg).to_mesh_clear()
report = {
    'glb_bytes': os.path.getsize(OUT), 'tris': tris, 'ao_res': AO_RES, 'ao_baked': not NOBAKE,
    'static_materials': [m.name for m in static.data.materials],
    'nodes': {o.name: [round(c, 4) for c in o.matrix_world.to_translation()] for o in COL.all_objects
              if o.type == 'EMPTY' or o.name.startswith('Screen_')},
    'panel_tilt_deg': PANEL_TILT, 'hud_tilt_deg': HUD_TILT, 'uv_per_m': round(UV_PER_M, 4),
}
with open(REPORT, 'w', encoding='utf-8') as fh:
    json.dump(report, fh, indent=2)
log('report', REPORT, 'tris', tris)
