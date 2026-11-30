"""Fix the Meshy sprout character: remove the stray leaf, paint out the dark blotch on
the shorts, set the pivot at the feet, shrink textures and export a game-ready GLB.

usage: blender -b --factory-startup --python bl_fix.py -- <in.glb> <out_dir> <out.glb>
"""
import bpy
import bmesh
import sys
import os
import time
import json
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bl_common as C

argv = sys.argv[sys.argv.index('--') + 1:]
glb_in, out_dir, glb_out = argv[0], argv[1], argv[2]
os.makedirs(out_dir, exist_ok=True)

WORK = 4096        # working resolution of the base colour map
OUT_BASE = 2048    # exported base colour size
OUT_NORMAL = 2048
OUT_MR = 1024
ZB0, ZB1 = -0.74, -0.34     # height band (Blender Z) that contains the shorts
CORE_V, CORE_S = 0.52, 0.58  # dark-brown blotch core: V below, S above
R_HI, R_LO = 0.93, 0.75      # brightness ratio ramp: >= HI untouched, <= LO fully repainted
VS1, VS2 = 0.01, 0.02        # voxel sizes (model units) for proximity / colour fields
DETAIL_K = 0.6
AZ_CLOSE = (0, 45, 90, 135, 180, 225, 270, 315)

t_start = time.time()
C.reset_scene()
meshes, new = C.import_glb(glb_in)
obj = meshes[0]
mat = obj.data.materials[0]
node, img = C.base_color_image(mat)
mat.node_tree.nodes.active = node
scene = bpy.context.scene

islands, face_island = C.welded_islands(obj)
main = islands[0]
cx = float((main['min'][0] + main['max'][0]) / 2)
cy = float((main['min'][1] + main['max'][1]) / 2)
zmin, zmax = float(main['min'][2]), float(main['max'][2])
height = zmax - zmin
pants_center = (cx, cy, zmin + 0.21 * height)
body_center = (cx, cy, (zmin + zmax) / 2)
full_scale = height * 1.08
print('MAIN bbox', np.round(main['min'], 3).tolist(), np.round(main['max'], 3).tolist())


def render_set(prefix, flat=True, res=640):
    if flat:
        C.setup_flat_render(scene, res)
    else:
        C.setup_lit_render(scene, res)
    paths = []
    for az in AZ_CLOSE:
        p = os.path.join(out_dir, '%s_pants_%03d.png' % (prefix, az))
        C.render_view(scene, p, pants_center, az, 0.75)
        paths.append(p)
    fulls = []
    for az in (0, 315, 180):
        p = os.path.join(out_dir, '%s_full_%03d.png' % (prefix, az))
        C.render_view(scene, p, body_center, az, full_scale)
        fulls.append(p)
    return paths, fulls


# ---------------------------------------------------------------- stray parts
stray = []
for i, isl in enumerate(islands[1:], start=1):
    overlap = np.all(isl['max'] >= main['min'] - 0.02) and np.all(isl['min'] <= main['max'] + 0.02)
    print('  extra island %d faces=%d min=%s max=%s overlapsMain=%s' % (
        i, len(isl['faces']), np.round(isl['min'], 3).tolist(), np.round(isl['max'], 3).tolist(), bool(overlap)))
    if not overlap:
        stray.extend(isl['faces'])

# 'before' renders are taken with the stray leaf hidden from the close-ups' way only if it
# does not overlap; we keep it visible in the full-body 'before' pictures.
before_close, before_full = render_set('before')

if stray:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in stray], context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
print('REMOVED stray faces:', len(stray), '-> verts', len(obj.data.vertices), 'polys', len(obj.data.polygons))

# ---------------------------------------------------------------- texture work
w0, h0 = img.size
if w0 != WORK or h0 != WORK:
    img.scale(WORK, WORK)
rgba = C.image_to_np(img)
col = rgba[..., :3].copy()
orig = col.copy()

t0 = time.time()
pos_map, tri_map, tri_poly = C.rasterize_uv(obj, WORK)
covered = tri_map >= 0
print('RASTER %d in %.1fs covered %.1f%%' % (WORK, time.time() - t0, 100 * covered.mean()))

Z = pos_map[..., 2]
band = covered & (Z > ZB0) & (Z < ZB1)
yy, xx = np.nonzero(band)
P = pos_map[yy, xx].astype(np.float64)
Cb = col[yy, xx].astype(np.float64)
Hh, Ss, Vv = C.rgb_to_hsv_np(Cb)
Hd = Hh * 360.0
N = len(yy)
print('BAND texels', N)

shorts_like = (Hd > 6) & (Hd < 50) & (Ss > 0.50)
core0 = shorts_like & (Vv < CORE_V) & (Ss > CORE_S)
print('CORE candidates', int(core0.sum()))


def vox_setup(Pts, vs, pad=6):
    org = Pts.min(axis=0) - vs * pad
    dims = (np.ceil((Pts.max(axis=0) - org) / vs).astype(np.int64) + pad + 1)
    return org, dims


def vox_ijk(Pts, org, vs, dims):
    ijk = np.floor((Pts - org) / vs).astype(np.int64)
    for a in range(3):
        np.clip(ijk[:, a], 0, dims[a] - 1, out=ijk[:, a])
    return ijk


def flat_idx(ijk, dims):
    return (ijk[:, 0] * dims[1] + ijk[:, 1]) * dims[2] + ijk[:, 2]


def box3(a):
    for ax in range(3):
        b = a.copy()
        s_from = [slice(None)] * a.ndim
        s_to = [slice(None)] * a.ndim
        s_from[ax] = slice(0, -1)
        s_to[ax] = slice(1, None)
        b[tuple(s_to)] += a[tuple(s_from)]
        b[tuple(s_from)] += a[tuple(s_to)]
        a = b
    return a


def trilinear(field, Pts, org, vs, dims):
    """Sample a voxel-centred field (nx,ny,nz[,c]) at points."""
    g = (Pts - org) / vs - 0.5
    i0 = np.floor(g).astype(np.int64)
    f = g - i0
    out = 0.0
    for dx in (0, 1):
        ix = np.clip(i0[:, 0] + dx, 0, dims[0] - 1)
        wx = f[:, 0] if dx else 1 - f[:, 0]
        for dy in (0, 1):
            iy = np.clip(i0[:, 1] + dy, 0, dims[1] - 1)
            wy = f[:, 1] if dy else 1 - f[:, 1]
            for dz in (0, 1):
                iz = np.clip(i0[:, 2] + dz, 0, dims[2] - 1)
                wz = f[:, 2] if dz else 1 - f[:, 2]
                wgt = wx * wy * wz
                val = field[ix, iy, iz]
                out = out + (val * wgt[:, None] if val.ndim == 2 else val * wgt)
    return out


# --- proximity grid (fine) : connected components of the blotch core ---------
org1, dims1 = vox_setup(P, VS1)
ijk1 = vox_ijk(P, org1, VS1, dims1)
fi1 = flat_idx(ijk1, dims1)
ncell1 = int(dims1[0] * dims1[1] * dims1[2])
core_cnt = np.bincount(fi1[core0], minlength=ncell1)
occ_cells = np.nonzero(core_cnt)[0]
occ_set = set(occ_cells.tolist())
label = {}
comps = []
d1, d2 = int(dims1[1]), int(dims1[2])
neigh = [(a * d1 + b) * d2 + c for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) if (a, b, c) != (0, 0, 0)]
for cell in occ_cells.tolist():
    if cell in label:
        continue
    cid = len(comps)
    stack = [cell]
    label[cell] = cid
    members = []
    while stack:
        c = stack.pop()
        members.append(c)
        for dn in neigh:
            n2 = c + dn
            if n2 in occ_set and n2 not in label:
                label[n2] = cid
                stack.append(n2)
    comps.append(members)
comp_tex = [int(core_cnt[np.array(m)].sum()) for m in comps]
total_core = int(core0.sum())
order = np.argsort(comp_tex)[::-1]
keep_cells = np.zeros(ncell1, dtype=bool)
print('CORE components:', len(comps))
for rank, ci in enumerate(order[:12]):
    cells = np.array(comps[ci])
    k = cells // (d1 * d2)
    j = (cells // d2) % d1
    l = cells % d2
    cmin = org1 + np.array([k.min(), j.min(), l.min()]) * VS1
    cmax = org1 + (np.array([k.max(), j.max(), l.max()]) + 1) * VS1
    keep = comp_tex[ci] >= max(1500, 0.02 * total_core)
    print('  comp %d texels=%d (%.1f%%) bbox %s .. %s keep=%s' % (
        rank, comp_tex[ci], 100.0 * comp_tex[ci] / max(total_core, 1),
        np.round(cmin, 3).tolist(), np.round(cmax, 3).tolist(), keep))
    if keep:
        keep_cells[cells] = True
core = core0 & keep_cells[fi1]
print('CORE kept texels', int(core.sum()))

occ = keep_cells.reshape(tuple(int(d) for d in dims1)).astype(np.float32)
near2 = occ.copy()
for _ in range(2):
    near2 = (box3(near2) > 0).astype(np.float32)
near3 = near2.copy()
for _ in range(1):
    near3 = (box3(near3) > 0).astype(np.float32)
excl = near2.ravel()[fi1] > 0          # too close to the blotch to be a clean sample
region = near3.ravel()[fi1] > 0        # where repainting is allowed

# --- colour field (coarse) from clean shorts texels ---------------------------
clean = shorts_like & (Vv >= 0.60) & (Vv <= 0.90) & ~excl
print('CLEAN samples', int(clean.sum()), 'REGION texels', int(region.sum()))
org2, dims2 = vox_setup(P, VS2)
ijk2 = vox_ijk(P, org2, VS2, dims2)
fi2 = flat_idx(ijk2, dims2)
shape2 = tuple(int(d) for d in dims2)
ncell2 = int(np.prod(dims2))
S = np.zeros((ncell2, 3))
for c in range(3):
    S[:, c] = np.bincount(fi2[clean], weights=Cb[clean, c], minlength=ncell2)
Nn = np.bincount(fi2[clean], minlength=ncell2).astype(np.float64)
S = S.reshape(shape2 + (3,))
Nn = Nn.reshape(shape2)
region_cells = np.unique(fi2[region])
for it in range(16):
    S = box3(S) / 27.0
    Nn = box3(Nn) / 27.0
    if it >= 5 and np.all(Nn.ravel()[region_cells] > 1e-6):
        break
print('FIELD blur iterations', it + 1, 'min weight in region', float(Nn.ravel()[region_cells].min()))
num = trilinear(S, P, org2, VS2, dims2)
den = trilinear(Nn, P, org2, VS2, dims2)
base = num / np.maximum(den, 1e-9)[:, None]
Vbase = base.max(axis=1)

# --- local mean brightness of the blotch itself (keeps brush texture) ----------
SV = np.bincount(fi2[core], weights=Vv[core], minlength=ncell2).reshape(shape2)
SN = np.bincount(fi2[core], minlength=ncell2).astype(np.float64).reshape(shape2)
for _ in range(3):
    SV = box3(SV) / 27.0
    SN = box3(SN) / 27.0
vloc = trilinear(SV, P, org2, VS2, dims2) / np.maximum(trilinear(SN, P, org2, VS2, dims2), 1e-9)
vloc = np.where(vloc > 1e-3, vloc, Vv)

# --- mask and repaint ----------------------------------------------------------
ratio = Vv / np.maximum(Vbase, 1e-6)
tt = np.clip((R_HI - ratio) / (R_HI - R_LO), 0.0, 1.0)
m_dark = tt * tt * (3 - 2 * tt)

# distance feather: local fraction of blotch texels among nearby surface texels
# (normalised convolution, so the thin-shell geometry does not bias it)
VS3 = 0.008
org3, dims3 = vox_setup(P, VS3)
fi3 = flat_idx(vox_ijk(P, org3, VS3, dims3), dims3)
shape3 = tuple(int(d) for d in dims3)
ncell3 = int(np.prod(dims3))
shorts_any = shorts_like | core
Fc = np.bincount(fi3[core], minlength=ncell3).astype(np.float64).reshape(shape3)
Fa = np.bincount(fi3[shorts_any], minlength=ncell3).astype(np.float64).reshape(shape3)
for _ in range(3):
    Fc = box3(Fc) / 27.0
    Fa = box3(Fa) / 27.0
frac = trilinear(Fc, P, org3, VS3, dims3) / np.maximum(trilinear(Fa, P, org3, VS3, dims3), 1e-9)
tf = np.clip((frac - 0.04) / (0.30 - 0.04), 0.0, 1.0)
m_dist = tf * tf * (3 - 2 * tf)

cand = region & (Ss > 0.40) & (((Hd > 0) & (Hd < 55)) | (Vv < 0.5))
m = np.where(cand & (den > 1e-6), np.maximum(m_dark, m_dist), 0.0)
coreness = np.clip((0.62 - Vv) / 0.12, 0.0, 1.0)
detail = np.clip(1.0 + DETAIL_K * coreness * (Vv / np.maximum(vloc, 1e-6) - 1.0), 0.88, 1.14)

# brush-texture transplant: brightness mottling of the clean, mirrored side of the shorts
VS4 = 0.004
Pm = P.copy()
Pm[:, 0] = 2.0 * cx - Pm[:, 0]
org4, dims4 = vox_setup(np.vstack([P, Pm]), VS4)
shape4 = tuple(int(d) for d in dims4)
ncell4 = int(np.prod(dims4))
fi4 = flat_idx(vox_ijk(P, org4, VS4, dims4), dims4)
Mv = np.bincount(fi4[clean], weights=Vv[clean], minlength=ncell4).reshape(shape4)
Mn = np.bincount(fi4[clean], minlength=ncell4).astype(np.float64).reshape(shape4)
Mv_f, Mn_f = box3(Mv) / 27.0, box3(Mn) / 27.0            # fine  (~1 voxel)
Mv_c, Mn_c = Mv_f.copy(), Mn_f.copy()
for _ in range(5):                                         # coarse (~6 voxels)
    Mv_c = box3(Mv_c) / 27.0
    Mn_c = box3(Mn_c) / 27.0
fine_n = trilinear(Mn_f, Pm, org4, VS4, dims4)
coarse_n = trilinear(Mn_c, Pm, org4, VS4, dims4)
fine_v = trilinear(Mv_f, Pm, org4, VS4, dims4) / np.maximum(fine_n, 1e-9)
coarse_v = trilinear(Mv_c, Pm, org4, VS4, dims4) / np.maximum(coarse_n, 1e-9)
has_mirror = (fine_n > 1e-4) & (coarse_n > 1e-4) & (coarse_v > 1e-3)
mottle = np.where(has_mirror, np.clip(fine_v / np.maximum(coarse_v, 1e-6), 0.90, 1.10), 1.0)
print('MOTTLE available for %.0f%% of repainted texels' % (100.0 * has_mirror[m > 0.5].mean() if (m > 0.5).any() else 0))
detail = np.clip(detail * (1.0 + 0.8 * (mottle - 1.0)), 0.86, 1.14)
target = np.clip(base * detail[:, None], 0.0, 1.0)
fixed = Cb + (target - Cb) * m[:, None]
print('MASK texels m>0.01:', int((m > 0.01).sum()), ' m>0.5:', int((m > 0.5).sum()),
      ' m>0.99:', int((m > 0.99).sum()))
print('mean colour of blotch core before', np.round(Cb[core].mean(axis=0), 3).tolist(),
      'after', np.round(fixed[core].mean(axis=0), 3).tolist())
ring = clean & region
if ring.any():
    print('mean colour of clean shorts next to it', np.round(Cb[ring].mean(axis=0), 3).tolist())

# debug overlay (mask in red) --------------------------------------------------
dbg = col.copy()
ov = Cb * (1 - m[:, None]) + np.array([1.0, 0.0, 0.0]) * m[:, None]
dbg[yy, xx] = ov.astype(np.float32)
rgba_dbg = rgba.copy()
rgba_dbg[..., :3] = dbg
C.np_to_image(rgba_dbg, img)
C.setup_flat_render(scene, 640)
mask_paths = []
for az in (0, 45, 270, 315):
    p = os.path.join(out_dir, 'mask_pants_%03d.png' % az)
    C.render_view(scene, p, pants_center, az, 0.75)
    mask_paths.append(p)
C.contact_sheet(mask_paths, 4, os.path.join(out_dir, 'mask_sheet.png'))
del rgba_dbg, dbg

col[yy, xx] = fixed.astype(np.float32)

# --- refill the gutter next to repainted texels --------------------------------
mod = np.zeros(covered.shape, dtype=bool)
mod[yy[m > 0.01], xx[m > 0.01]] = True
GUT = 28
TILE = 512
PADT = GUT + 4
refilled = 0
for ty in range(0, WORK, TILE):
    for tx in range(0, WORK, TILE):
        y0, y1 = max(ty - PADT, 0), min(ty + TILE + PADT, WORK)
        x0, x1 = max(tx - PADT, 0), min(tx + TILE + PADT, WORK)
        if not mod[y0:y1, x0:x1].any():
            continue
        sub_mod = mod[y0:y1, x0:x1]
        near = sub_mod.copy()
        for _ in range(GUT):
            n2 = near.copy()
            n2[1:, :] |= near[:-1, :]
            n2[:-1, :] |= near[1:, :]
            n2[:, 1:] |= near[:, :-1]
            n2[:, :-1] |= near[:, 1:]
            near = n2
        sub_cov = covered[y0:y1, x0:x1]
        sub_col = col[y0:y1, x0:x1].astype(np.float64)
        filled = sub_cov.copy()
        todo = near & ~sub_cov
        for _ in range(GUT + 2):
            if not todo.any():
                break
            acc = np.zeros_like(sub_col)
            cnt = np.zeros(sub_cov.shape, dtype=np.float64)
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dy == 0 and dx == 0:
                        continue
                    src_y = slice(max(0, -dy), sub_cov.shape[0] - max(0, dy))
                    dst_y = slice(max(0, dy), sub_cov.shape[0] - max(0, -dy))
                    src_x = slice(max(0, -dx), sub_cov.shape[1] - max(0, dx))
                    dst_x = slice(max(0, dx), sub_cov.shape[1] - max(0, -dx))
                    f = filled[src_y, src_x]
                    acc[dst_y, dst_x] += sub_col[src_y, src_x] * f[..., None]
                    cnt[dst_y, dst_x] += f
            newly = todo & (cnt > 0)
            sub_col[newly] = acc[newly] / cnt[newly][:, None]
            filled |= newly
            todo &= ~newly
        # write back only the tile core so tiles do not fight over the padding
        cy0, cy1 = ty - y0, ty - y0 + min(TILE, WORK - ty)
        cx0, cx1 = tx - x0, tx - x0 + min(TILE, WORK - tx)
        wr = (near & ~sub_cov)[cy0:cy1, cx0:cx1]
        tile_view = col[ty:ty + (cy1 - cy0), tx:tx + (cx1 - cx0)]
        tile_view[wr] = sub_col[cy0:cy1, cx0:cx1][wr].astype(np.float32)
        refilled += int(wr.sum())
print('GUTTER texels refilled', refilled)

rgba[..., :3] = col
C.np_to_image(rgba, img)
C.save_np_png(rgba, os.path.join(out_dir, 'base_fixed_%d.png' % WORK), 'base_fixed')
C.save_np_png(C.downscale2(C.downscale2(col)).astype(np.float32), os.path.join(out_dir, 'atlas_fixed_1024.png'))

# metallic/roughness check ------------------------------------------------------
mr_node = None
for n in C.all_image_nodes(mat):
    if n is not node and 'rough' in n.image.name.lower():
        mr_node = n
if mr_node is not None:
    mimg = mr_node.image
    if tuple(mimg.size) != (WORK, WORK):
        mimg.scale(WORK, WORK)
    mr = C.image_to_np(mimg)
    rough = mr[yy, xx, 1].astype(np.float64)
    metal = mr[yy, xx, 2].astype(np.float64)
    print('ROUGHNESS blotch core mean %.3f | clean shorts mean %.3f | METAL core %.3f clean %.3f' % (
        rough[core].mean(), rough[clean].mean(), metal[core].mean(), metal[clean].mean()))
    if abs(rough[core].mean() - rough[clean].mean()) > 0.02 or abs(metal[core].mean() - metal[clean].mean()) > 0.02:
        for ch in (1, 2):
            vals = mr[yy, xx, ch].astype(np.float64)
            Sx = np.bincount(fi2[clean], weights=vals[clean], minlength=ncell2).reshape(shape2)
            Nx = np.bincount(fi2[clean], minlength=ncell2).astype(np.float64).reshape(shape2)
            for _ in range(it + 1):
                Sx = box3(Sx) / 27.0
                Nx = box3(Nx) / 27.0
            bfield = trilinear(Sx, P, org2, VS2, dims2) / np.maximum(trilinear(Nx, P, org2, VS2, dims2), 1e-9)
            mr[yy, xx, ch] = (vals + (bfield - vals) * m).astype(np.float32)
        C.np_to_image(mr, mimg)
        print('ROUGHNESS/METAL repainted with the same mask')
    del mr

# --- after renders (same cameras as before) -----------------------------------
after_close, after_full = render_set('after')
C.contact_sheet(before_close, 4, os.path.join(out_dir, 'before_pants_sheet.png'))
C.contact_sheet(after_close, 4, os.path.join(out_dir, 'after_pants_sheet.png'))
key = [0, 1, 6, 7]
C.contact_sheet([before_close[i] for i in key] + [after_close[i] for i in key], 4,
                os.path.join(out_dir, 'compare_pants.png'))
C.contact_sheet(before_full + after_full, 3, os.path.join(out_dir, 'compare_full.png'))

# --- pivot at the feet, centred -----------------------------------------------
me = obj.data
co = np.empty(len(me.vertices) * 3, dtype=np.float32)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
zmin2 = float(co[:, 2].min())
low = co[co[:, 2] < zmin2 + 0.25 * (float(co[:, 2].max()) - zmin2)]
px = float((low[:, 0].min() + low[:, 0].max()) / 2)
py = float((low[:, 1].min() + low[:, 1].max()) / 2)
shift = (-px, -py, -zmin2)
me.transform(Matrix.Translation(shift))
me.update()
co2 = np.empty(len(me.vertices) * 3, dtype=np.float32)
me.vertices.foreach_get('co', co2)
co2 = co2.reshape(-1, 3)
print('PIVOT shift', np.round(shift, 4).tolist(), 'new bounds', np.round(co2.min(axis=0), 4).tolist(),
      np.round(co2.max(axis=0), 4).tolist())

# --- shrink textures and export ------------------------------------------------
img.scale(OUT_BASE, OUT_BASE)
for n in C.all_image_nodes(mat):
    if n is node:
        continue
    nm = n.image.name.lower()
    target_size = OUT_MR if 'rough' in nm or 'metal' in nm else OUT_NORMAL
    if n.image.size[0] != target_size:
        n.image.scale(target_size, target_size)
obj.name = 'Sproutling'
me.name = 'Sproutling'
mat.name = 'Sproutling'
for o in list(bpy.data.objects):
    o.select_set(o is obj)
bpy.context.view_layer.objects.active = obj
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=glb_out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=92,
          export_image_quality=92, export_texcoords=True, export_normals=True, export_tangents=False,
          export_materials='EXPORT', export_yup=True, export_apply=True, export_animations=False,
          export_skins=False, export_morph=False, use_selection=True, export_cameras=False,
          export_lights=False, export_extras=False)
kw = {k: v for k, v in kw.items() if k in props}
os.makedirs(os.path.dirname(glb_out), exist_ok=True)
bpy.ops.export_scene.gltf(**kw)
print('EXPORTED', glb_out, '%.2f MB' % (os.path.getsize(glb_out) / 1048576.0))
print(json.dumps({'shift': shift, 'height': float(co2[:, 2].max()), 'seconds': round(time.time() - t_start, 1)}))
print('DONE')
