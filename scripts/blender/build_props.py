"""
Headless Blender 5.3 builder for Microworlds' unified craft & village prop pack.

Generates:
  1. assets/props/town-props.glb   — 42 palette-matched low-poly diorama props sharing ~20 flat
                                      Principled BSDF materials (zero textures, matte toy-vinyl
                                      roughness 0.92 except small metallic/glass accents, tiny Fire TV
                                      transfer & draw-call footprint).
  2. (optional) contact sheet PNG  — clean studio grid render for visual QA via vision_analyze.

Usage:
  /home/mm/blender/blender-5.3.0-linux-x64/blender -b -P scripts/blender/build_props.py -- \
      --out /home/mm/.cache/mw-work/stage/assets/props/town-props.glb \
      --sheet /home/mm/.cache/mw-work/props-sheet.png

Coordinate convention (glTF Y-up exported from Blender Z-up):
  - Blender +X -> Three.js +X
  - Blender +Y -> Three.js -Z  (so Blender -Y -> Three.js +Z!)
  - Blender +Z -> Three.js +Y

Therefore:
  - Ground-placed props have base sitting on Blender Z = 0, facing Blender -Y (= Three +Z).
  - Held 1-hand tools have grip origin at (0, 0, 0) with tool extending along Blender -Y (= Three +Z)
    matching kit.tool.* conventions so every tool aligns cleanly in KayKit handA/handB!
"""
import argparse
import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
parser = argparse.ArgumentParser()
parser.add_argument("--out", required=True)
parser.add_argument("--sheet", default="")
args = parser.parse_args(argv)

# Fresh empty scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col_root = scene.collection

# ---------------------------------------------------------------------------
# Shared Microworlds Victorian Palette (flat Principled BSDF -> survives glTF!)
# ---------------------------------------------------------------------------
PALETTE = {
    "wood_mid":     (0.32, 0.16, 0.06, 0.92, 0.0),   # warm oak #9a7048 sRGB -> linear
    "wood_dark":    (0.16, 0.08, 0.03, 0.93, 0.0),   # walnut #6f4e30
    "wood_light":   (0.53, 0.32, 0.14, 0.91, 0.0),   # pine #c19a68
    "wicker":       (0.45, 0.25, 0.09, 0.94, 0.0),   # woven willow
    "iron":         (0.14, 0.13, 0.16, 0.45, 0.65),  # forged dark iron
    "steel":        (0.48, 0.50, 0.54, 0.38, 0.72),  # tin / saw blade / scoop
    "brass":        (0.68, 0.46, 0.12, 0.35, 0.78),  # lantern cap / ferrule / oil can
    "copper":       (0.55, 0.20, 0.09, 0.38, 0.72),  # kettle
    "cream":        (0.84, 0.78, 0.66, 0.92, 0.0),   # canvas / paper / porcelain
    "cloth_white":  (0.90, 0.89, 0.85, 0.94, 0.0),   # drop cloth / linen
    "terracotta":   (0.58, 0.11, 0.06, 0.90, 0.0),   # accent red #c8553d
    "paint_accent": (0.64, 0.14, 0.09, 0.55, 0.0),   # wet paint surface (tintable!)
    "navy":         (0.08, 0.14, 0.25, 0.92, 0.0),   # tarp / slate blue
    "green":        (0.10, 0.28, 0.12, 0.91, 0.0),   # foliage / watering can
    "leather":      (0.18, 0.07, 0.03, 0.85, 0.0),   # doctor bag / straps
    "bread":        (0.62, 0.34, 0.10, 0.93, 0.0),   # golden loaf
    "straw":        (0.60, 0.41, 0.12, 0.95, 0.0),   # broom bristles / rope
    "plum":         (0.28, 0.06, 0.18, 0.92, 0.0),   # fortune cloth / puppet curtain
    "fur_tan":      (0.52, 0.28, 0.12, 0.94, 0.0),   # village terrier coat
    "charcoal":     (0.05, 0.05, 0.06, 0.93, 0.0),   # bellows / chimney bristle / snout
    "glow_warm":    (1.00, 0.68, 0.22, 0.40, 0.0),   # emissive lantern core
    "glow_aqua":    (0.35, 0.85, 0.92, 0.20, 0.0),   # crystal orb
}

MATS = {}
for k, (r, g, b, rough, metal) in PALETTE.items():
    m = bpy.data.materials.new(name=f"mw_{k}")
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (r, g, b, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if k == "glow_warm":
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.72, 0.28, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 2.4
    elif k == "glow_aqua":
        bsdf.inputs["Emission Color"].default_value = (0.45, 0.92, 1.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.6
    MATS[k] = m


# ---------------------------------------------------------------------------
# Fast BMesh primitive builders -> merge into 1 clean multi-material Mesh per prop
# ---------------------------------------------------------------------------
class PropBuilder:
    def __init__(self, name):
        self.name = name
        self.parts = []  # list of (bmesh_obj, mat_key, smooth)

    def _add_bm(self, bm, mat_key, smooth=False):
        self.parts.append((bm, mat_key, smooth))

    def box(self, sx, sy, sz, pos=(0, 0, 0), rot=(0, 0, 0), mat="wood_mid", bevel=0.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= sx
            v.co.y *= sy
            v.co.z *= sz
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
        m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self._add_bm(bm, mat, smooth=False)

    def cyl(self, r1, r2, h, seg=10, pos=(0, 0, 0), rot=(0, 0, 0), mat="wood_mid", smooth=True, cap=True):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
        m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self._add_bm(bm, mat, smooth=smooth)

    def sphere(self, r, u=10, v=7, scale=(1, 1, 1), pos=(0, 0, 0), rot=(0, 0, 0), mat="cream", smooth=True):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
        for vt in bm.verts:
            vt.co.x *= scale[0]
            vt.co.y *= scale[1]
            vt.co.z *= scale[2]
        m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self._add_bm(bm, mat, smooth=smooth)

    def torus_ring(self, major_r, minor_r, maj_seg=14, min_seg=6, pos=(0, 0, 0), rot=(0, 0, 0), mat="iron", arc=math.tau):
        bm = bmesh.new()
        closed = abs(arc - math.tau) < 1e-3
        steps = maj_seg if closed else maj_seg + 1
        rings = []
        for i in range(steps):
            theta = (i / maj_seg) * arc
            ct, st = math.cos(theta), math.sin(theta)
            ring = []
            for j in range(min_seg):
                phi = (j / min_seg) * math.tau
                cp, sp = math.cos(phi), math.sin(phi)
                rad = major_r + minor_r * cp
                ring.append(bm.verts.new((rad * ct, rad * st, minor_r * sp)))
            rings.append(ring)
        for i in range(steps - (0 if closed else 1)):
            rA = rings[i]
            rB = rings[(i + 1) % steps]
            for j in range(min_seg):
                jn = (j + 1) % min_seg
                bm.faces.new((rA[j], rB[j], rB[jn], rA[jn]))
        m = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
        self._add_bm(bm, mat, smooth=True)

    def finalize(self):
        # Merge all parts into ONE single Mesh with material slots (1 draw call per material slot, minimal objects!)
        mat_order = []
        mat_index = {}
        final_bm = bmesh.new()
        for part_bm, mat_key, smooth in self.parts:
            if mat_key not in mat_index:
                mat_index[mat_key] = len(mat_order)
                mat_order.append(mat_key)
            mi = mat_index[mat_key]
            vmap = [final_bm.verts.new(v.co) for v in part_bm.verts]
            for f in part_bm.faces:
                try:
                    nf = final_bm.faces.new([vmap[v.index] for v in f.verts])
                    nf.material_index = mi
                    nf.smooth = smooth
                except ValueError:
                    pass
            part_bm.free()
        bmesh.ops.recalc_face_normals(final_bm, faces=final_bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        final_bm.to_mesh(mesh)
        final_bm.free()
        for mk in mat_order:
            mesh.materials.append(MATS[mk])
        obj = bpy.data.objects.new(self.name, mesh)
        col_root.objects.link(obj)
        return obj


def build_all():
    objs = []

    # Helper for Blender -Y (= Three +Z)
    RX90 = math.pi / 2

    # 1. paint_can (ground origin, y=0; bail arched overhead, paint pool inside!)
    b = PropBuilder("paint_can")
    b.cyl(0.115, 0.125, 0.24, seg=12, pos=(0, 0, 0.12), mat="steel")
    b.cyl(0.132, 0.132, 0.025, seg=12, pos=(0, 0, 0.232), mat="steel")
    b.cyl(0.118, 0.118, 0.02, seg=12, pos=(0, 0, 0.236), mat="paint_accent")
    # Paint drip on side
    b.box(0.032, 0.015, 0.085, pos=(0.04, -0.122, 0.19), mat="paint_accent", bevel=0.005)
    b.box(0.024, 0.014, 0.05, pos=(-0.03, -0.122, 0.205), mat="paint_accent", bevel=0.004)
    # Wire bail handle
    b.torus_ring(0.125, 0.008, maj_seg=10, min_seg=5, pos=(0, 0, 0.23), rot=(RX90, 0, 0), mat="iron", arc=math.pi)
    objs.append(b.finalize())

    # 2. paint_brush (grip at 0,0,0; bristles point along -Y = Three +Z)
    b = PropBuilder("paint_brush")
    b.cyl(0.016, 0.022, 0.20, seg=8, pos=(0, -0.06, 0), rot=(RX90, 0, 0), mat="wood_mid")
    b.box(0.072, 0.048, 0.028, pos=(0, -0.18, 0), mat="brass", bevel=0.004)
    b.box(0.076, 0.065, 0.024, pos=(0, -0.232, 0), mat="straw", bevel=0.004)
    b.box(0.078, 0.038, 0.026, pos=(0, -0.272, 0), mat="paint_accent", bevel=0.004)
    objs.append(b.finalize())

    # 3. step_ladder (ground origin, A-frame 1.42 m tall, 4 treads, wooden spreaders)
    b = PropBuilder("step_ladder")
    H = 1.42
    ang = 0.18  # clean lean angle so top of both rail pairs tucks tightly under top cap
    half_span = math.sin(ang) * H * 0.5
    for sx in (-0.23, 0.23):
        # Front climbing rails (side facing -Y)
        b.box(0.048, 0.065, H, pos=(sx, -half_span - 0.05, H * 0.49), rot=(ang, 0, 0), mat="wood_mid", bevel=0.006)
        # Rear support legs (side facing +Y)
        b.box(0.044, 0.058, H, pos=(sx, half_span + 0.05, H * 0.49), rot=(-ang, 0, 0), mat="wood_dark", bevel=0.006)
    # Top cap platform spanning both rail tops cleanly
    b.box(0.56, 0.28, 0.045, pos=(0, 0, H - 0.02), mat="wood_light", bevel=0.008)
    # 4 flat climbing steps along front rails
    for i in range(4):
        frac = (i + 0.8) / 4.2
        z = frac * H
        y = -(1.0 - frac) * 0.26 - 0.05
        b.box(0.46, 0.115, 0.034, pos=(0, y, z), mat="wood_light", bevel=0.005)
    # Rear cross braces & side metal spreaders
    b.box(0.46, 0.036, 0.04, pos=(0, 0.20, 0.44), mat="wood_dark")
    b.box(0.46, 0.036, 0.04, pos=(0, 0.12, 0.94), mat="wood_dark")
    for sx in (-0.23, 0.23):
        b.box(0.016, 0.30, 0.020, pos=(sx, 0, 0.72), mat="iron")
    objs.append(b.finalize())

    # 4. extension_ladder (ground origin, leaning 2.35 m wall ladder, top leans toward +Y = Three -Z wall)
    b = PropBuilder("extension_ladder")
    LH = 2.35
    lean = -0.18
    for sx in (-0.22, 0.22):
        b.box(0.055, 0.065, LH, pos=(sx, math.sin(-lean) * LH * 0.5, LH * 0.5 * math.cos(lean)), rot=(lean, 0, 0), mat="wood_mid", bevel=0.008)
    for i in range(7):
        z = 0.28 + i * 0.30
        y = math.sin(-lean) * z
        b.cyl(0.022, 0.022, 0.45, seg=8, pos=(0, y, z * math.cos(lean)), rot=(0, RX90, 0), mat="wood_light")
    objs.append(b.finalize())

    # 5. drop_cloth (ground origin, draped canvas sheet with paint specks)
    b = PropBuilder("drop_cloth")
    b.box(1.30, 0.92, 0.022, pos=(0, 0, 0.012), mat="cloth_white", bevel=0.008)
    b.box(0.45, 0.88, 0.024, pos=(-0.38, 0.02, 0.022), rot=(0, 0.05, 0.06), mat="cream", bevel=0.006)
    b.cyl(0.07, 0.07, 0.006, seg=8, pos=(0.22, -0.15, 0.026), mat="paint_accent")
    b.cyl(0.045, 0.045, 0.006, seg=8, pos=(-0.12, 0.18, 0.026), mat="paint_accent")
    b.cyl(0.035, 0.035, 0.006, seg=8, pos=(0.35, 0.12, 0.026), mat="terracotta")
    objs.append(b.finalize())

    # 6. toolbox (ground origin, open carpenter tote with central dowel & tool tops inside)
    b = PropBuilder("toolbox")
    b.box(0.48, 0.26, 0.18, pos=(0, 0, 0.09), mat="wood_mid", bevel=0.01)
    for sx in (-0.22, 0.22):
        b.box(0.032, 0.24, 0.28, pos=(sx, 0, 0.16), mat="wood_dark", bevel=0.006)
    b.cyl(0.018, 0.018, 0.46, seg=8, pos=(0, 0, 0.29), rot=(0, RX90, 0), mat="wood_light")
    # Visible tool tops peeking out
    b.box(0.05, 0.03, 0.14, pos=(-0.10, 0.04, 0.20), rot=(0.1, 0.2, 0), mat="iron", bevel=0.004)
    b.box(0.035, 0.035, 0.12, pos=(0.08, -0.04, 0.19), rot=(-0.15, -0.1, 0), mat="terracotta", bevel=0.005)
    b.box(0.02, 0.07, 0.14, pos=(0.14, 0.03, 0.21), rot=(0, -0.18, 0.2), mat="steel")
    objs.append(b.finalize())

    # 7. hammer (grip at 0,0,0; shaft extends along -Y = Three +Z)
    b = PropBuilder("hammer")
    b.cyl(0.018, 0.021, 0.36, seg=8, pos=(0, -0.12, 0), rot=(RX90, 0, 0), mat="wood_mid")
    b.box(0.052, 0.058, 0.15, pos=(0, -0.30, 0.02), mat="iron", bevel=0.008)
    b.box(0.044, 0.038, 0.05, pos=(0, -0.30, 0.09), rot=(0.25, 0, 0), mat="iron", bevel=0.006)
    b.cyl(0.026, 0.026, 0.045, seg=8, pos=(0, -0.30, -0.065), mat="steel")
    objs.append(b.finalize())

    # 8. hand_saw (grip at 0,0,0; distinct D-handle + tapered serrated steel blade along -Y = Three +Z)
    b = PropBuilder("hand_saw")
    # Open D-handle frame in wood_dark
    b.box(0.036, 0.042, 0.14, pos=(0, 0.03, 0.01), mat="wood_dark", bevel=0.008)
    b.box(0.036, 0.13, 0.034, pos=(0, -0.02, 0.075), mat="wood_dark", bevel=0.007)
    b.box(0.036, 0.13, 0.034, pos=(0, -0.02, -0.055), mat="wood_dark", bevel=0.007)
    b.box(0.038, 0.055, 0.16, pos=(0, -0.085, 0.01), mat="wood_dark", bevel=0.008)
    # Tapered steel blade with visible chunky tooth serrations along bottom edge
    b.box(0.012, 0.50, 0.135, pos=(0, -0.35, 0.015), mat="steel", bevel=0.002)
    b.box(0.018, 0.50, 0.024, pos=(0, -0.35, 0.082), mat="brass")  # brass spine
    for i in range(7):
        b.box(0.014, 0.038, 0.034, pos=(0, -0.14 - i * 0.068, -0.058), rot=(math.pi / 4, 0, 0), mat="steel")
    objs.append(b.finalize())

    # 9. timber_plank (ground origin, 1.55m milled plank)
    b = PropBuilder("timber_plank")
    b.box(1.55, 0.22, 0.065, pos=(0, 0, 0.034), mat="wood_light", bevel=0.008)
    b.box(1.52, 0.04, 0.070, pos=(0, 0, 0.034), mat="wood_mid")
    objs.append(b.finalize())

    # 10. snow_shovel (grip at 0,0,0; D-grip behind +Y, scoop forward at -Y)
    b = PropBuilder("snow_shovel")
    b.cyl(0.019, 0.020, 0.92, seg=8, pos=(0, -0.24, 0), rot=(RX90, 0, 0), mat="wood_mid")
    # D-grip at top (+Y end)
    b.box(0.11, 0.024, 0.026, pos=(0, 0.24, 0), mat="wood_dark", bevel=0.005)
    for sx in (-0.048, 0.048):
        b.box(0.02, 0.075, 0.024, pos=(sx, 0.21, 0), mat="wood_dark", bevel=0.004)
    # Curved scoop blade at -Y end
    b.box(0.28, 0.29, 0.028, pos=(0, -0.78, -0.015), rot=(0.14, 0, 0), mat="steel", bevel=0.006)
    for sx in (-0.135, 0.135):
        b.box(0.022, 0.28, 0.06, pos=(sx, -0.78, 0.012), rot=(0.14, 0, 0), mat="iron", bevel=0.004)
    b.box(0.29, 0.04, 0.032, pos=(0, -0.92, -0.032), mat="iron")
    objs.append(b.finalize())

    # 11. push_broom (grip at 0,0,0; long handle to -Y, wide straw head)
    b = PropBuilder("push_broom")
    b.cyl(0.018, 0.018, 1.15, seg=8, pos=(0, -0.28, 0), rot=(RX90, 0, 0), mat="wood_mid")
    b.box(0.38, 0.075, 0.065, pos=(0, -0.86, -0.015), rot=(0.2, 0, 0), mat="wood_dark", bevel=0.01)
    b.box(0.40, 0.095, 0.13, pos=(0, -0.91, -0.075), rot=(0.2, 0, 0), mat="straw", bevel=0.012)
    objs.append(b.finalize())

    # 12. garden_rake (grip at 0,0,0; long handle to -Y, iron tine bar)
    b = PropBuilder("garden_rake")
    b.cyl(0.018, 0.018, 1.10, seg=8, pos=(0, -0.28, 0), rot=(RX90, 0, 0), mat="wood_mid")
    b.box(0.38, 0.035, 0.035, pos=(0, -0.84, 0), mat="iron", bevel=0.005)
    for i in range(6):
        b.cyl(0.008, 0.005, 0.10, seg=5, pos=(-0.16 + i * 0.064, -0.85, -0.05), mat="iron")
    objs.append(b.finalize())

    # 13. chimney_brush (grip at 0,0,0; long sweep rod + wide radial cylindrical bristle disc)
    b = PropBuilder("chimney_brush")
    b.cyl(0.018, 0.018, 1.18, seg=8, pos=(0, -0.32, 0), rot=(RX90, 0, 0), mat="wood_mid")
    b.cyl(0.032, 0.032, 0.08, seg=8, pos=(0, -0.92, 0), rot=(RX90, 0, 0), mat="brass")
    b.cyl(0.185, 0.185, 0.11, seg=14, pos=(0, -0.99, 0), rot=(RX90, 0, 0), mat="charcoal")
    # Radial bristle spokes sticking slightly beyond drum for unmistakable brush silhouette
    for k in range(6):
        ang = k * math.pi / 6
        b.box(0.40, 0.075, 0.032, pos=(0, -0.99, 0), rot=(0, ang, 0), mat="charcoal")
    b.cyl(0.045, 0.045, 0.13, seg=8, pos=(0, -0.99, 0), rot=(RX90, 0, 0), mat="brass")
    objs.append(b.finalize())

    # 14. oil_can (grip at 0,0,0; brass cone body + long spout toward -Y)
    b = PropBuilder("oil_can")
    b.cyl(0.075, 0.045, 0.13, seg=10, pos=(0, -0.06, -0.02), mat="brass")
    b.cyl(0.014, 0.005, 0.18, seg=6, pos=(0, -0.15, 0.02), rot=(RX90 - 0.35, 0, 0), mat="brass")
    b.torus_ring(0.042, 0.009, maj_seg=8, min_seg=5, pos=(0, 0.02, -0.01), rot=(0, RX90, 0), mat="iron")
    objs.append(b.finalize())

    # 15. brass_lantern (grip at 0,0,0; hangs slightly below grip along -Z)
    b = PropBuilder("brass_lantern")
    b.torus_ring(0.045, 0.008, maj_seg=8, min_seg=5, pos=(0, -0.06, 0.01), rot=(RX90, 0, 0), mat="brass")
    b.cyl(0.082, 0.045, 0.05, seg=8, pos=(0, -0.06, -0.05), mat="iron")
    b.cyl(0.058, 0.052, 0.13, seg=8, pos=(0, -0.06, -0.14), mat="glow_warm")
    for a in range(4):
        ang = a * math.pi / 2 + 0.4
        b.cyl(0.008, 0.008, 0.14, seg=5, pos=(math.cos(ang) * 0.072, -0.06 + math.sin(ang) * 0.072, -0.14), mat="iron")
    b.cyl(0.078, 0.085, 0.04, seg=8, pos=(0, -0.06, -0.22), mat="iron")
    objs.append(b.finalize())

    # 16. enamel_mug (grip at 0,0,0; mug sits at -Y)
    b = PropBuilder("enamel_mug")
    b.cyl(0.058, 0.055, 0.115, seg=10, pos=(0, -0.06, 0), mat="cream")
    b.cyl(0.060, 0.060, 0.014, seg=10, pos=(0, -0.06, 0.054), mat="navy")
    b.cyl(0.050, 0.050, 0.01, seg=10, pos=(0, -0.06, 0.048), mat="wood_dark")  # cocoa
    b.torus_ring(0.036, 0.009, maj_seg=8, min_seg=5, pos=(0, 0.0, 0), rot=(0, RX90, 0), mat="cream")
    objs.append(b.finalize())

    # 17. clipboard_ledger (grip at 0,0,0; angled board with brass clip cleanly at TOP edge)
    b = PropBuilder("clipboard_ledger")
    b.box(0.24, 0.30, 0.024, pos=(0, -0.14, 0.02), rot=(-0.35, 0, 0), mat="wood_dark", bevel=0.005)
    b.box(0.20, 0.24, 0.012, pos=(0, -0.14, 0.036), rot=(-0.35, 0, 0), mat="cream", bevel=0.002)
    b.box(0.11, 0.042, 0.024, pos=(0, -0.255, 0.078), rot=(-0.35, 0, 0), mat="brass", bevel=0.004)
    objs.append(b.finalize())

    # 18. doctor_bag (grip at 0,0,0; hangs below handle)
    b = PropBuilder("doctor_bag")
    b.box(0.14, 0.34, 0.22, pos=(0, -0.06, -0.16), mat="leather", bevel=0.028)
    b.box(0.04, 0.32, 0.045, pos=(0, -0.06, -0.05), mat="brass", bevel=0.006)
    b.torus_ring(0.055, 0.012, maj_seg=8, min_seg=5, pos=(0, -0.06, -0.03), rot=(RX90, 0, math.pi / 2), mat="leather", arc=math.pi)
    # Small cream badge + red cross on side
    b.box(0.148, 0.11, 0.11, pos=(0, -0.06, -0.16), mat="cream")
    b.box(0.154, 0.03, 0.075, pos=(0, -0.06, -0.16), mat="terracotta")
    b.box(0.154, 0.075, 0.03, pos=(0, -0.06, -0.16), mat="terracotta")
    objs.append(b.finalize())

    # 19. bouquet (grip at 0,0,0; distinct green stems, tied cream wrap, lush flower cluster + leaves)
    b = PropBuilder("bouquet")
    # Stems emerging at bottom
    for sx, sy in [(-0.022, 0), (0.022, 0), (0, -0.022), (0, 0.022)]:
        b.cyl(0.012, 0.012, 0.14, seg=6, pos=(sx, -0.03 + sy, -0.05), mat="green")
    # Ribbon tie + conical paper cuff
    b.cyl(0.042, 0.042, 0.028, seg=10, pos=(0, -0.04, 0.01), mat="terracotta")
    b.cyl(0.036, 0.125, 0.18, seg=10, pos=(0, -0.06, 0.10), rot=(0.28, 0, 0), mat="cream")
    # Leaf collar
    for k in range(6):
        ang = k * math.tau / 6
        b.box(0.075, 0.04, 0.02, pos=(math.cos(ang) * 0.10, -0.09 + math.sin(ang) * 0.10, 0.19), rot=(0.3, 0, ang), mat="green", bevel=0.005)
    # 7 distinct colorful blooms clustered on top
    blooms = [
        (0.0, -0.09, 0.24, 0.052, "terracotta"),
        (-0.07, -0.07, 0.22, 0.048, "plum"),
        (0.07, -0.07, 0.22, 0.048, "terracotta"),
        (-0.04, -0.14, 0.21, 0.046, "cream"),
        (0.05, -0.14, 0.21, 0.046, "plum"),
        (0.0, -0.02, 0.21, 0.045, "cream"),
    ]
    for dx, dy, dz, rad, mk in blooms:
        b.sphere(rad, u=8, v=6, pos=(dx, dy, dz), mat=mk)
    objs.append(b.finalize())

    # 20. chalk_box (grip at 0,0,0)
    b = PropBuilder("chalk_box")
    b.box(0.16, 0.12, 0.065, pos=(0, -0.06, 0), mat="wood_light", bevel=0.006)
    for i in range(3):
        b.cyl(0.012, 0.012, 0.10, seg=6, pos=(-0.035 + i * 0.035, -0.06, 0.035), rot=(RX90, 0, 0.1), mat="cloth_white")
    objs.append(b.finalize())

    # 21. lute (grip at 0,0,0; pear body + neck extending toward -Y/+Z)
    b = PropBuilder("lute")
    b.sphere(0.135, u=10, v=7, scale=(0.95, 1.25, 0.62), pos=(0, -0.14, -0.04), mat="wood_light")
    b.cyl(0.045, 0.045, 0.01, seg=10, pos=(0, -0.14, 0.045), mat="wood_dark")
    b.box(0.042, 0.34, 0.025, pos=(0, -0.34, 0.01), mat="wood_dark", bevel=0.004)
    b.box(0.055, 0.09, 0.028, pos=(0, -0.52, -0.01), rot=(-0.35, 0, 0), mat="wood_mid", bevel=0.005)
    objs.append(b.finalize())

    # 22. rolling_hoop (ground origin, upright rolling hoop in YZ plane)
    b = PropBuilder("rolling_hoop")
    b.torus_ring(0.28, 0.026, maj_seg=18, min_seg=6, pos=(0, 0, 0.29), rot=(0, RX90, 0), mat="wood_mid")
    b.torus_ring(0.255, 0.012, maj_seg=16, min_seg=5, pos=(0, 0, 0.29), rot=(0, RX90, 0), mat="iron")
    objs.append(b.finalize())

    # 23. kite (centered diamond kite with cross-spars & tail)
    b = PropBuilder("kite")
    b.box(0.38, 0.38, 0.018, pos=(0, 0, 0.32), rot=(0, 0, math.pi / 4), mat="terracotta", bevel=0.004)
    b.box(0.22, 0.22, 0.022, pos=(0, 0, 0.32), rot=(0, 0, math.pi / 4), mat="cream")
    b.box(0.022, 0.56, 0.026, pos=(0, 0, 0.32), mat="wood_dark")
    b.box(0.54, 0.022, 0.026, pos=(0, 0, 0.32), mat="wood_dark")
    # Tail ribbon bows
    for i in range(3):
        b.box(0.08, 0.035, 0.014, pos=(0.04 * (i % 2 - 0.5), 0.12 + i * 0.16, 0.14 - i * 0.06), rot=(0.4, 0, 0.2), mat="cream" if i % 2 else "terracotta")
    objs.append(b.finalize())

    # 24. jump_rope (coiled hemp rope physically joined into two turned wooden handles)
    b = PropBuilder("jump_rope")
    b.torus_ring(0.115, 0.019, maj_seg=14, min_seg=6, pos=(0, -0.06, -0.09), rot=(RX90, 0, 0), mat="straw")
    for sx in (-0.065, 0.065):
        # Rope neck entering handle cleanly
        b.cyl(0.016, 0.016, 0.07, seg=6, pos=(sx, -0.06, -0.01), mat="straw")
        # Turned red handle physically connected to the rope neck
        b.cyl(0.020, 0.023, 0.13, seg=8, pos=(sx, -0.06, 0.06), mat="terracotta")
    objs.append(b.finalize())

    # 25. picnic_loaf (grip at 0,0,0; warm golden loaf wrapped in paper band)
    b = PropBuilder("picnic_loaf")
    b.sphere(0.11, u=10, v=6, scale=(1.55, 0.85, 0.72), pos=(0, -0.06, 0.03), mat="bread")
    b.box(0.10, 0.19, 0.15, pos=(0, -0.06, 0.02), mat="cream", bevel=0.01)
    objs.append(b.finalize())

    # 26. mail_sack (grip at 0,0,0; hanging tied canvas postal pouch)
    b = PropBuilder("mail_sack")
    b.sphere(0.17, u=10, v=7, scale=(0.95, 0.78, 1.25), pos=(0, -0.07, -0.18), mat="cream")
    b.cyl(0.08, 0.09, 0.05, seg=8, pos=(0, -0.07, -0.01), mat="leather")
    b.cyl(0.095, 0.11, 0.07, seg=8, pos=(0, -0.07, 0.04), mat="cream")
    b.box(0.12, 0.02, 0.08, pos=(0, -0.20, -0.16), mat="terracotta")
    objs.append(b.finalize())

    # 27. wheelbarrow (ground origin, front wheel at -Y = Three +Z, push handles at +Y)
    b = PropBuilder("wheelbarrow")
    # Flared wooden tray
    b.box(0.58, 0.82, 0.30, pos=(0, -0.05, 0.42), mat="wood_mid", bevel=0.025)
    b.box(0.50, 0.74, 0.24, pos=(0, -0.05, 0.48), mat="wood_dark", bevel=0.012)
    # Twin long push handles extending to +Y
    for sx in (-0.23, 0.23):
        b.box(0.048, 1.48, 0.048, pos=(sx, 0.14, 0.30), rot=(-0.10, 0, 0), mat="wood_dark", bevel=0.008)
        # Rear stand legs
        b.box(0.045, 0.045, 0.28, pos=(sx, 0.30, 0.14), mat="iron", bevel=0.005)
    # Front spoked wheel at -Y
    b.torus_ring(0.21, 0.032, maj_seg=14, min_seg=6, pos=(0, -0.58, 0.22), rot=(0, RX90, 0), mat="wood_dark")
    b.cyl(0.045, 0.045, 0.09, seg=8, pos=(0, -0.58, 0.22), rot=(0, RX90, 0), mat="iron")
    for k in range(3):
        b.box(0.028, 0.38, 0.028, pos=(0, -0.58, 0.22), rot=(k * math.pi / 3, 0, 0), mat="wood_light")
    objs.append(b.finalize())

    # 28. watering_can (ground origin; spout toward -Y)
    b = PropBuilder("watering_can")
    b.cyl(0.125, 0.11, 0.24, seg=12, pos=(0, 0, 0.12), mat="green")
    b.cyl(0.022, 0.014, 0.26, seg=7, pos=(0, -0.17, 0.15), rot=(RX90 - 0.55, 0, 0), mat="green")
    b.cyl(0.048, 0.022, 0.04, seg=8, pos=(0, -0.29, 0.23), rot=(RX90 - 0.55, 0, 0), mat="brass")
    b.torus_ring(0.11, 0.014, maj_seg=10, min_seg=5, pos=(0, 0.04, 0.22), rot=(0, RX90, 0), mat="iron", arc=math.pi * 1.25)
    objs.append(b.finalize())

    # 29. wood_bucket (ground origin; coopered wooden bucket + iron hoops + bail)
    b = PropBuilder("wood_bucket")
    b.cyl(0.12, 0.15, 0.26, seg=12, pos=(0, 0, 0.13), mat="wood_mid")
    b.cyl(0.134, 0.137, 0.024, seg=12, pos=(0, 0, 0.08), mat="iron")
    b.cyl(0.148, 0.152, 0.024, seg=12, pos=(0, 0, 0.21), mat="iron")
    b.cyl(0.132, 0.132, 0.01, seg=10, pos=(0, 0, 0.235), mat="navy")  # water inside
    b.torus_ring(0.145, 0.009, maj_seg=10, min_seg=5, pos=(0, 0, 0.25), rot=(RX90, 0, 0), mat="iron", arc=math.pi)
    objs.append(b.finalize())

    # 30. market_basket (ground origin; woven willow basket with arched handle, bread & apples)
    b = PropBuilder("market_basket")
    b.box(0.38, 0.28, 0.20, pos=(0, 0, 0.10), mat="wicker", bevel=0.035)
    b.box(0.41, 0.31, 0.038, pos=(0, 0, 0.19), mat="wood_light", bevel=0.012)
    b.torus_ring(0.16, 0.016, maj_seg=10, min_seg=5, pos=(0, 0, 0.20), rot=(RX90, 0, 0), mat="wicker", arc=math.pi)
    b.sphere(0.085, u=8, v=6, scale=(1.4, 0.9, 0.8), pos=(-0.06, 0.01, 0.23), mat="bread")
    b.sphere(0.052, u=7, v=5, pos=(0.10, -0.04, 0.22), mat="terracotta")
    b.sphere(0.048, u=7, v=5, pos=(0.08, 0.05, 0.21), mat="green")
    objs.append(b.finalize())

    # 31. wrapped_parcel (ground origin; tied kraft box with red ribbon cross & bow)
    b = PropBuilder("wrapped_parcel")
    b.box(0.34, 0.26, 0.22, pos=(0, 0, 0.11), mat="wood_light", bevel=0.018)
    b.box(0.355, 0.042, 0.232, pos=(0, 0, 0.11), mat="terracotta", bevel=0.004)
    b.box(0.042, 0.275, 0.232, pos=(0, 0, 0.11), mat="terracotta", bevel=0.004)
    b.sphere(0.045, u=7, v=5, scale=(1.4, 0.8, 0.7), pos=(0, 0, 0.23), mat="terracotta")
    objs.append(b.finalize())

    # 32. firewood_bundle (ground origin; 5 split logs strapped with leather)
    b = PropBuilder("firewood_bundle")
    log_pos = [(-0.08, 0.06), (0.0, 0.06), (0.08, 0.06), (-0.045, 0.14), (0.045, 0.14)]
    for i, (ly, lz) in enumerate(log_pos):
        b.cyl(0.048, 0.052, 0.72, seg=7, pos=(0, ly, lz), rot=(0, RX90, 0), mat="wood_dark" if i % 2 else "wood_mid")
    for sx in (-0.18, 0.18):
        b.torus_ring(0.115, 0.016, maj_seg=10, min_seg=5, pos=(sx, 0, 0.10), rot=(0, RX90, 0), mat="leather")
    objs.append(b.finalize())

    # 33. kettle (ground origin; copper tea/tinker kettle)
    b = PropBuilder("kettle")
    b.sphere(0.13, u=10, v=7, scale=(1.0, 1.0, 0.82), pos=(0, 0, 0.105), mat="copper")
    b.cyl(0.055, 0.045, 0.03, seg=10, pos=(0, 0, 0.21), mat="brass")
    b.sphere(0.022, u=6, v=5, pos=(0, 0, 0.235), mat="wood_dark")
    b.cyl(0.024, 0.012, 0.14, seg=7, pos=(0, -0.14, 0.13), rot=(RX90 - 0.5, 0, 0), mat="copper")
    b.torus_ring(0.125, 0.012, maj_seg=10, min_seg=5, pos=(0, 0, 0.19), rot=(RX90, 0, 0), mat="iron", arc=math.pi)
    objs.append(b.finalize())

    # 34. laundry_basket (ground origin; wicker basket overflowing with folded linens)
    b = PropBuilder("laundry_basket")
    b.cyl(0.19, 0.24, 0.24, seg=12, pos=(0, 0, 0.12), mat="wicker")
    b.torus_ring(0.24, 0.022, maj_seg=12, min_seg=5, pos=(0, 0, 0.24), mat="wood_light")
    b.sphere(0.14, u=8, v=6, scale=(1.2, 1.0, 0.65), pos=(-0.05, 0.02, 0.26), mat="cloth_white")
    b.sphere(0.12, u=8, v=6, scale=(1.1, 0.9, 0.6), pos=(0.08, -0.04, 0.27), mat="cream")
    b.sphere(0.10, u=8, v=6, scale=(1.0, 0.9, 0.55), pos=(0.02, 0.07, 0.28), mat="navy")
    objs.append(b.finalize())

    # 35. folded_tarp (ground origin; rolled waxed blue canvas tarp with hemp ties)
    b = PropBuilder("folded_tarp")
    b.cyl(0.11, 0.11, 0.62, seg=10, pos=(0, 0, 0.11), rot=(0, RX90, 0), mat="navy")
    for sx in (-0.18, 0.18):
        b.torus_ring(0.116, 0.015, maj_seg=10, min_seg=5, pos=(sx, 0, 0.11), rot=(0, RX90, 0), mat="straw")
    objs.append(b.finalize())

    # 36. tug_rope (ground origin; chunky braided 3.0m hemp rope with knotted ends + red center handkerchief)
    b = PropBuilder("tug_rope")
    b.cyl(0.055, 0.055, 3.0, seg=10, pos=(0, 0, 0.06), rot=(0, RX90, 0), mat="straw")
    for kx in (-1.1, -0.65, -0.30, 0.30, 0.65, 1.1):
        b.torus_ring(0.058, 0.018, maj_seg=8, min_seg=5, pos=(kx, 0, 0.06), rot=(0, RX90, 0), mat="wood_light")
    b.box(0.14, 0.14, 0.34, pos=(0, 0, 0.18), rot=(0.15, 0.12, 0), mat="terracotta", bevel=0.018)
    for sx in (-1.48, 1.48):
        b.sphere(0.09, u=8, v=6, pos=(sx, 0, 0.07), mat="wood_dark")
    objs.append(b.finalize())

    # 37. camera_tripod (ground origin; Victorian bellows box camera on 3-leg tripod, lens faces -Y)
    b = PropBuilder("camera_tripod")
    for a in (0, math.tau / 3, 2 * math.tau / 3):
        lx, ly = math.cos(a) * 0.22, math.sin(a) * 0.22
        b.cyl(0.018, 0.024, 1.12, seg=6, pos=(lx, ly, 0.54), rot=(math.sin(a) * 0.22, -math.cos(a) * 0.22, 0), mat="wood_dark")
    b.cyl(0.075, 0.085, 0.05, seg=8, pos=(0, 0, 1.07), mat="brass")
    b.box(0.26, 0.32, 0.24, pos=(0, 0.02, 1.22), mat="wood_mid", bevel=0.015)
    b.box(0.22, 0.18, 0.20, pos=(0, -0.14, 1.22), mat="charcoal", bevel=0.01)
    b.cyl(0.068, 0.058, 0.10, seg=10, pos=(0, -0.25, 1.22), rot=(RX90, 0, 0), mat="brass")
    b.box(0.28, 0.26, 0.28, pos=(0, 0.20, 1.16), rot=(0.25, 0, 0), mat="navy", bevel=0.02)  # dark hood cloth
    objs.append(b.finalize())

    # 38. travel_trunk (ground origin; domed Victorian steamer trunk)
    b = PropBuilder("travel_trunk")
    b.box(0.76, 0.48, 0.44, pos=(0, 0, 0.22), mat="leather", bevel=0.025)
    b.cyl(0.24, 0.24, 0.76, seg=10, pos=(0, 0, 0.44), rot=(0, RX90, 0), mat="leather")
    for sx in (-0.24, 0.24):
        b.box(0.055, 0.50, 0.50, pos=(sx, 0, 0.30), mat="wood_light", bevel=0.006)
    b.box(0.10, 0.03, 0.10, pos=(0, -0.245, 0.38), mat="brass", bevel=0.005)
    objs.append(b.finalize())

    # 39. football (ground origin; leather stitched sphere r=0.115)
    b = PropBuilder("football")
    b.sphere(0.115, u=12, v=8, pos=(0, 0, 0.115), mat="wood_light")
    b.torus_ring(0.114, 0.012, maj_seg=14, min_seg=5, pos=(0, 0, 0.115), mat="wood_dark")
    b.torus_ring(0.114, 0.012, maj_seg=14, min_seg=5, pos=(0, 0, 0.115), rot=(RX90, 0, 0), mat="wood_dark")
    objs.append(b.finalize())

    # 40. puppet_booth (ground origin; striped Victorian puppet stage)
    b = PropBuilder("puppet_booth")
    b.box(0.95, 0.55, 0.90, pos=(0, 0, 0.45), mat="wood_mid", bevel=0.02)
    for sx in (-0.42, 0.42):
        b.box(0.10, 0.52, 0.65, pos=(sx, 0, 1.22), mat="terracotta", bevel=0.01)
    b.box(1.02, 0.60, 0.16, pos=(0, 0, 1.60), mat="plum", bevel=0.02)
    b.box(0.92, 0.05, 0.84, pos=(0, -0.26, 0.46), mat="cream")  # front cloth skirt
    for sx in (-0.30, 0.0, 0.30):
        b.box(0.12, 0.06, 0.82, pos=(sx, -0.265, 0.46), mat="terracotta")  # stripes
    # Two little puppet heads peeking inside the proscenium
    b.sphere(0.075, u=7, v=5, pos=(-0.16, -0.10, 1.05), mat="cream")
    b.sphere(0.075, u=7, v=5, pos=(0.16, -0.10, 1.08), mat="terracotta")
    objs.append(b.finalize())

    # 41. crystal_table (ground origin; flat round tabletop with draped plum skirt + brass stand + glowing aqua crystal orb)
    b = PropBuilder("crystal_table")
    # 3 wooden legs + draped cloth skirt under flat table
    b.cyl(0.32, 0.24, 0.68, seg=10, pos=(0, 0, 0.34), mat="plum")
    # Flat wide wooden tabletop overhang
    b.cyl(0.45, 0.45, 0.055, seg=14, pos=(0, 0, 0.71), mat="wood_dark")
    b.cyl(0.41, 0.41, 0.02, seg=14, pos=(0, 0, 0.745), mat="plum")
    # Slender brass goblet cradle + glowing aqua orb on top
    b.cyl(0.075, 0.045, 0.06, seg=8, pos=(0, 0, 0.78), mat="brass")
    b.cyl(0.05, 0.09, 0.04, seg=8, pos=(0, 0, 0.83), mat="brass")
    b.sphere(0.125, u=10, v=8, pos=(0, 0, 0.96), mat="glow_aqua")
    objs.append(b.finalize())

    # 42. dog_prop (ground origin; cute low-poly village terrier facing -Y = Three +Z)
    b = PropBuilder("dog_prop")
    b.box(0.22, 0.44, 0.20, pos=(0, 0, 0.22), mat="fur_tan", bevel=0.05)
    b.sphere(0.115, u=9, v=7, scale=(0.95, 1.1, 0.95), pos=(0, -0.25, 0.34), mat="fur_tan")
    b.box(0.085, 0.11, 0.075, pos=(0, -0.36, 0.31), mat="cream", bevel=0.025)
    b.sphere(0.026, u=6, v=5, pos=(0, -0.42, 0.33), mat="charcoal")
    for sx in (-0.085, 0.085):
        b.box(0.045, 0.07, 0.11, pos=(sx, -0.22, 0.38), rot=(0.2, sx * 2.5, 0), mat="wood_dark", bevel=0.012)
    b.cyl(0.026, 0.018, 0.18, seg=6, pos=(0, 0.24, 0.30), rot=(-0.6, 0, 0), mat="fur_tan")
    for sx in (-0.075, 0.075):
        for sy in (-0.14, 0.14):
            b.cyl(0.028, 0.024, 0.16, seg=6, pos=(sx, sy, 0.08), mat="wood_dark")
    # Red collar
    b.torus_ring(0.09, 0.018, maj_seg=10, min_seg=5, pos=(0, -0.18, 0.29), rot=(RX90 - 0.5, 0, 0), mat="terracotta")
    objs.append(b.finalize())

    return objs


objs = build_all()

# Report vertex/tri stats
total_tris = 0
for o in objs:
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    total_tris += tris
print(f"PROPS_BUILT count={len(objs)} total_tris={total_tris} materials={len(MATS)}")

# Export unified GLB (all objects at origin (0,0,0) with exact calibrated pivots!)
os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=args.out,
    export_format='GLB',
    export_yup=True,
    export_apply=True,
    export_materials='EXPORT',
    export_normals=True,
    export_texcoords=False,
)
sz = os.path.getsize(args.out)
print(f"GLB_WRITTEN path={args.out} bytes={sz} ({sz / 1024:.1f} KB)")

# Optional studio contact sheet render for internal vision_analyze QA
if args.sheet:
    cols = 7
    spacing = 2.0
    for idx, o in enumerate(objs):
        r = idx // cols
        c = idx % cols
        # Compute visual bounds so small tools sit centered and readable in their cell
        bb = [Vector(corner) for corner in o.bound_box]
        min_v = Vector((min(v.x for v in bb), min(v.y for v in bb), min(v.z for v in bb)))
        max_v = Vector((max(v.x for v in bb), max(v.y for v in bb), max(v.z for v in bb)))
        dim = max(max_v.x - min_v.x, max_v.y - min_v.y, max_v.z - min_v.z, 0.05)
        fit = min(1.35 / dim, 2.2)
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        o.scale = (fit, fit, fit)
        o.location = (c * spacing - (cols - 1) * spacing * 0.5 - cx * fit, -r * spacing + 5.0 - cy * fit, -min_v.z * fit)
        o.rotation_euler = (0.0, 0.0, 0.55)

    # Studio backdrop plane
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -0.02))
    plane = bpy.context.active_object
    pmat = bpy.data.materials.new("sheet_bg")
    pmat.use_nodes = True
    pmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.20, 0.22, 0.26, 1.0)
    pmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.95
    plane.data.materials.append(pmat)

    # Ortho top-3/4 studio camera
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 16.5
    cam = bpy.data.objects.new("Cam", cam_data)
    col_root.objects.link(cam)
    cam.location = (0, -14.0, 14.5)
    cam.rotation_euler = (math.radians(46), 0, 0)
    scene.camera = cam

    # Warm key + cool fill lights
    key_d = bpy.data.lights.new("Key", 'SUN')
    key_d.energy = 3.2
    key_d.color = (1.0, 0.94, 0.85)
    key = bpy.data.objects.new("Key", key_d)
    col_root.objects.link(key)
    key.rotation_euler = (math.radians(45), math.radians(15), math.radians(-30))

    world = bpy.data.worlds.new("W")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.22, 0.25, 0.30, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.85
    scene.world = world

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.render.resolution_x = 1680
    scene.render.resolution_y = 1440
    scene.render.filepath = args.sheet
    os.makedirs(os.path.dirname(os.path.abspath(args.sheet)), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print(f"SHEET_RENDERED path={args.sheet}")
