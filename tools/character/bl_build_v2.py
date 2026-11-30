"""Build the rigged, customisable character kit (v2) from the fixed v1 model.

usage: blender -b --factory-startup --python bl_build_v2.py -- <player_v1.glb> <base_fixed_4096.png> <out_dir> <out.glb> <out_data.js> [reuse_face_dir] [slide_iters] [slide_rings]

주인공 키트를 다시 굽는 명령 (프로젝트 폴더에서, Blender 4.4):
  blender -b --factory-startup --python tools/character/bl_build_v2.py -- assets/player.glb tools/character/input/base_fixed_4096.png <임시 폴더> assets/player_kit.glb assets/player_data.js tools/character/input 40 2
  · input/base_fixed_4096.png : 바지 얼룩을 고친 원본 텍스처 (bl_fix.py 결과)
  · input/face_default.png, meta.json : 기본 표정 데칼과 눈·눈썹·입 자리 (그대로 다시 쓴다)
  · 얼굴은 눈썹·눈·입 자국 없이 매끈하게 다듬어지고, 표정은 js/player_kit.js 가 그 위에 그린다

Produces
  * skinned GLB: Sproutling (body), Face (decal shell), HairCap (shell) + Rig
  * face_default.png  (decal with the original brows / eyes / mouth)
  * masks.png         (R shirt, G shorts, B boots)
  * meta.json and a data .js that embeds everything for file:// use
"""
import bpy
import bmesh
import sys
import os
import math
import json
import base64
import time
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bl_common as C

argv = sys.argv[sys.argv.index('--') + 1:]
glb_in, base_png, out_dir, glb_out, data_js = argv[0], argv[1], argv[2], argv[3], argv[4]
# optional: directory of an earlier build whose default-face decal + feature layout are kept as they are
REUSE_FACE = argv[5] if len(argv) > 5 else None
SLIDE_ITERS = int(argv[6]) if len(argv) > 6 else 40
SLIDE_RINGS = int(argv[7]) if len(argv) > 7 else 2
os.makedirs(out_dir, exist_ok=True)
T0 = time.time()

WORK = 4096
OUT_BASE = 2048
DECAL = 1024
MASK_OUT = 1024
FCX = -0.026                      # face centre line (the painted face is slightly off-centre)
FX0, FX1 = FCX - 0.33, FCX + 0.33  # face decal rectangle (model x)
FZ0, FZ1 = 0.87, 1.53              # (model up axis)
HC = np.array([0.0, 0.04, 1.22])   # head centre (Blender coords)


def sstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# =============================================================== import + weld
C.reset_scene()
meshes, new = C.import_glb(glb_in)
obj = meshes[0]
scene = bpy.context.scene
mat = obj.data.materials[0]
node, img = C.base_color_image(mat)
mat.node_tree.nodes.active = node
bm = bmesh.new()
bm.from_mesh(obj.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(obj.data)
bm.free()
obj.data.update()
me = obj.data
print('WELDED verts', len(me.vertices), 'polys', len(me.polygons))

# ---- Meshy's remesh fused the arms / fists (and the two boots) to the body: cut them
# free, close the body, and add clean separate arms so they can move freely
src = bpy.data.images.load(base_png, check_existing=False)
rgba = C.image_to_np(src).copy()
bpy.data.images.remove(src)
assert rgba.shape[0] == WORK, rgba.shape
import bl_surgery as SG
SURG = SG.separate_limbs(obj, rgba[..., :3])
me = obj.data
nv = len(me.vertices)
KTAG = SURG['tags']
N_KEEP = SURG['n_keep']
FIST_L = [float(v) for v in SURG['sides']['L']['c']]
FIST_R = [float(v) for v in SURG['sides']['R']['c']]
SH_L = [float(v) for v in SURG['sides']['L']['S']]
SH_R = [float(v) for v in SURG['sides']['R']['S']]
FIST_RAD = float(SURG['sides']['L']['r'])

# ---- the painted brows / eyes / mouth are also modelled as bumps and slits: relax them
# radially so the face is a clean surface that any expression can be drawn on
co0 = np.empty(nv * 3, dtype=np.float64)
me.vertices.foreach_get('co', co0)
co0 = co0.reshape(-1, 3)
ev0 = np.empty(len(me.edges) * 2, dtype=np.int32)
me.edges.foreach_get('vertices', ev0)
ev0 = ev0.reshape(-1, 2)
deg0 = np.bincount(ev0.ravel(), minlength=nv).astype(np.float64)
FEAT_BOXES = [(-0.268, -0.068, 1.230, 1.323), (0.045, 0.265, 1.224, 1.303), (-0.149, -0.123, 1.115, 1.195),
              (0.071, 0.099, 1.109, 1.189), (-0.048, -0.010, 0.995, 1.009)]
selv = np.zeros(nv, dtype=bool)
RELAX_PAD = 0.055
for (bx0, bx1, bz0, bz1) in FEAT_BOXES:
    selv |= ((co0[:, 0] > bx0 - RELAX_PAD) & (co0[:, 0] < bx1 + RELAX_PAD) & (co0[:, 2] > bz0 - RELAX_PAD) &
             (co0[:, 2] < bz1 + RELAX_PAD) & (co0[:, 1] < -0.10))
# the nose is a real modelled wedge that stays: keep it (and a small rim around it) fixed
NOSE_BOX = (-0.105, 0.012, 1.040, 1.140)
nose_v = (co0[:, 0] > NOSE_BOX[0]) & (co0[:, 0] < NOSE_BOX[1]) & (co0[:, 2] > NOSE_BOX[2]) & (co0[:, 2] < NOSE_BOX[3]) & (co0[:, 1] < -0.12)
selv &= ~nose_v
# smooth the distance from the head centre (not the positions): the brow bumps melt away
# while the head keeps its natural roundness (position smoothing would flatten the forehead)
rvec = co0 - HC
rlen = np.maximum(np.linalg.norm(rvec, axis=1), 1e-9)
rad = rvec / rlen[:, None]
rr = rlen.copy()
for _ in range(400):
    acc = np.zeros(nv)
    np.add.at(acc, ev0[:, 0], rr[ev0[:, 1]])
    np.add.at(acc, ev0[:, 1], rr[ev0[:, 0]])
    mean_nb = acc / np.maximum(deg0, 1)
    rr[selv] += 0.6 * (mean_nb - rr)[selv]
p = HC + rad * rr[:, None]
# the bevel walls of the old bumps are now paper-thin slivers (rim vertices sit on top of each
# other), which shade as thin outlines: slide the vertices apart along the surface so the
# triangles even out, while the smoothed radius keeps the surface itself where it is
# (diagnostic: is everything in the relaxed zone one connected surface?)
par = np.arange(nv)


def _find(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


for a_, b_ in ev0:
    ra, rb = _find(int(a_)), _find(int(b_))
    if ra != rb:
        par[rb] = ra
comp = np.array([_find(i) for i in range(nv)])
cs_, cn_ = np.unique(comp[selv], return_counts=True)
print('FACE relax zone components:', [(int(c), int(n), int((comp == c).sum())) for c, n in zip(cs_, cn_)])


def tri_quality(pp):
    me.calc_loop_triangles()
    tv_ = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', tv_)
    tv_ = tv_.reshape(-1, 3)
    tsel_ = selv[tv_].any(axis=1)
    a_, b_, c_ = pp[tv_[tsel_, 0]], pp[tv_[tsel_, 1]], pp[tv_[tsel_, 2]]
    ar = 0.5 * np.linalg.norm(np.cross(b_ - a_, c_ - a_), axis=1)
    el_ = np.maximum.reduce([np.linalg.norm(b_ - a_, axis=1), np.linalg.norm(c_ - b_, axis=1), np.linalg.norm(a_ - c_, axis=1)])
    q = ar / np.maximum(el_ * el_, 1e-12) / 0.433          # 1 = equilateral, 0 = sliver
    return int(tsel_.sum()), int((q < 0.05).sum()), float(np.median(q))


print('FACE relax zone triangles (n, slivers, median quality) before sliding: %s' % (tri_quality(p),))
# slide only the vertices of the squashed triangles and their near neighbours, so the painted
# texture elsewhere on the face is not dragged along
me.calc_loop_triangles()
_tv = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
me.loop_triangles.foreach_get('vertices', _tv)
_tv = _tv.reshape(-1, 3)
_a, _b, _c = p[_tv[:, 0]], p[_tv[:, 1]], p[_tv[:, 2]]
_ar = 0.5 * np.linalg.norm(np.cross(_b - _a, _c - _a), axis=1)
_el = np.maximum.reduce([np.linalg.norm(_b - _a, axis=1), np.linalg.norm(_c - _b, axis=1), np.linalg.norm(_a - _c, axis=1)])
_q = _ar / np.maximum(_el * _el, 1e-12) / 0.433
_bad = (_q < 0.06) & selv[_tv].any(axis=1)
ssel = np.zeros(nv, dtype=bool)
ssel[_tv[_bad].ravel()] = True
for _ in range(SLIDE_RINGS):
    g_ = ssel.copy()
    g_[ev0[ssel[ev0[:, 1]], 0]] = True
    g_[ev0[ssel[ev0[:, 0]], 1]] = True
    ssel = g_
ssel &= selv
print('FACE slide: squashed triangles %d, vertices allowed to slide %d of %d' % (int(_bad.sum()), int(ssel.sum()), int(selv.sum())))
for it_ in range(SLIDE_ITERS):
    if it_ and it_ % 10 == 0:
        print('   slide iter %d: %s' % (it_, tri_quality(p)))
    acc3 = np.zeros_like(p)
    np.add.at(acc3, ev0[:, 0], p[ev0[:, 1]])
    np.add.at(acc3, ev0[:, 1], p[ev0[:, 0]])
    d3 = acc3 / np.maximum(deg0, 1)[:, None] - p
    rv = p - HC
    rl = np.maximum(np.linalg.norm(rv, axis=1), 1e-9)
    rd = rv / rl[:, None]
    d3 -= (d3 * rd).sum(axis=1)[:, None] * rd               # along the surface only
    p[ssel] += 0.5 * d3[ssel]
    # keep the radius field smooth while the vertices slide
    rv = p - HC
    rl = np.maximum(np.linalg.norm(rv, axis=1), 1e-9)
    rd = rv / rl[:, None]
    accr = np.zeros(nv)
    np.add.at(accr, ev0[:, 0], rl[ev0[:, 1]])
    np.add.at(accr, ev0[:, 1], rl[ev0[:, 0]])
    rl2 = rl.copy()
    rl2[selv] += 0.6 * (accr / np.maximum(deg0, 1) - rl)[selv]
    p[selv] = (HC + rd * rl2[:, None])[selv]
print('FACE relax zone triangles (n, slivers, median quality) after sliding:  %s' % (tri_quality(p),))
# whatever is still squashed gets flattened for good: put the apex of each remaining sliver exactly
# onto its longest edge.  A zero-area triangle draws nothing and its neighbours close the surface,
# so no speck or pin-hole is left where a bevel wall used to be.


def _flatten_slivers(pp, thr):
    n_fix = 0
    a_, b_, c_ = pp[_tv[:, 0]], pp[_tv[:, 1]], pp[_tv[:, 2]]
    L = np.stack([np.linalg.norm(b_ - c_, axis=1), np.linalg.norm(c_ - a_, axis=1), np.linalg.norm(a_ - b_, axis=1)], axis=1)
    ar = 0.5 * np.linalg.norm(np.cross(b_ - a_, c_ - a_), axis=1)
    q = ar / np.maximum(L.max(axis=1) ** 2, 1e-12) / 0.433
    nrm = np.cross(b_ - a_, c_ - a_)
    cen = (a_ + b_ + c_) / 3.0 - HC
    flipped = (nrm * cen).sum(axis=1) < 0
    bad = ((q < thr) | flipped) & selv[_tv].any(axis=1)
    for t in np.nonzero(bad)[0]:
        k = int(np.argmax(L[t]))
        apex = int(_tv[t][k])
        u_, v_ = int(_tv[t][(k + 1) % 3]), int(_tv[t][(k + 2) % 3])
        if not selv[apex]:
            continue
        d_ = pp[v_] - pp[u_]
        tt = float(np.clip(np.dot(pp[apex] - pp[u_], d_) / max(float(np.dot(d_, d_)), 1e-18), 0.02, 0.98))
        pp[apex] = pp[u_] + tt * d_
        n_fix += 1
    return int(bad.sum()), int(flipped[selv[_tv].any(axis=1)].sum()), n_fix


for _pass in range(4):
    print('FACE sliver flatten pass %d (bad, flipped, moved): %s' % (_pass, _flatten_slivers(p, 0.05)))
moved = np.linalg.norm(p - co0, axis=1)
print('FACE relax: verts %d, max move %.4f, mean move %.4f' % (int(selv.sum()), moved.max(), moved[selv].mean()))
me.vertices.foreach_set('co', p.astype(np.float32).ravel())
if 'custom_normal' in me.attributes:
    me.attributes.remove(me.attributes['custom_normal'])
me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
me.update()

# ---- shading normals for the relaxed zone: a handful of squashed triangles is left, and their
# arbitrary normals would show as specks, so build the normals from the well-shaped triangles
# only and smooth them a little (the zone is a gently curved surface now)
me.calc_loop_triangles()
_tv2 = np.empty(len(me.loop_triangles) * 3, dtype=np.int32)
me.loop_triangles.foreach_get('vertices', _tv2)
_tv2 = _tv2.reshape(-1, 3)
_pa, _pb, _pc = p[_tv2[:, 0]], p[_tv2[:, 1]], p[_tv2[:, 2]]
_fn = np.cross(_pb - _pa, _pc - _pa)                       # length = 2 x area
_emax = np.maximum.reduce([np.linalg.norm(_pb - _pa, axis=1), np.linalg.norm(_pc - _pb, axis=1), np.linalg.norm(_pa - _pc, axis=1)])
_q2 = 0.5 * np.linalg.norm(_fn, axis=1) / np.maximum(_emax * _emax, 1e-12) / 0.433
_fn[_q2 < 0.10] = 0.0
_vn = np.zeros((nv, 3))
for _k in range(3):
    np.add.at(_vn, _tv2[:, _k], _fn)
BASE_VN = np.array([tuple(v.normal) for v in me.vertices], dtype=np.float64)
_len = np.linalg.norm(_vn, axis=1)
_ok = _len > 1e-12
_vn[_ok] /= _len[_ok][:, None]
_vn[~_ok] = BASE_VN[~_ok]
_vn[~selv] = BASE_VN[~selv]
for _ in range(8):
    _acc = np.zeros((nv, 3))
    np.add.at(_acc, ev0[:, 0], _vn[ev0[:, 1]])
    np.add.at(_acc, ev0[:, 1], _vn[ev0[:, 0]])
    _nn = _acc / np.maximum(np.linalg.norm(_acc, axis=1), 1e-12)[:, None]
    _mix = 0.5 * _vn + 0.5 * _nn
    _mix /= np.maximum(np.linalg.norm(_mix, axis=1), 1e-12)[:, None]
    _vn[selv] = _mix[selv]
VN_ALL = BASE_VN.copy()
VN_ALL[selv] = _vn[selv]
_dev = np.degrees(np.arccos(np.clip((VN_ALL[selv] * BASE_VN[selv]).sum(axis=1), -1, 1)))
print('FACE normals: zone verts %d, changed by more than 10 deg: %d, max %.1f deg' % (int(selv.sum()), int((_dev > 10).sum()), float(_dev.max())))
me.normals_split_custom_set_from_vertices([tuple(float(c) for c in v_) for v_ in VN_ALL])
me.update()

# =============================================================== armature + weights
BONES = [
    ('Hips', None, (0.0, 0.01, 0.30), (0.0, 0.01, 0.55)),
    ('Chest', 'Hips', (0.0, 0.01, 0.55), (0.0, 0.02, 0.84)),
    ('Head', 'Chest', (0.0, 0.03, 0.86), (0.0, 0.03, 1.55)),
    ('Sprout', 'Head', (0.04, -0.045, 1.575), (0.24, -0.03, 1.72)),
    ('ArmL', 'Chest', tuple(SH_L), tuple(FIST_L)),
    ('ArmR', 'Chest', tuple(SH_R), tuple(FIST_R)),
    ('LegL', 'Hips', (0.125, 0.03, 0.30), (0.125, 0.02, 0.04)),
    ('LegR', 'Hips', (-0.13, 0.03, 0.30), (-0.13, 0.02, 0.04)),
]
HELPERS = [
    ('HandL', 'ArmL', tuple(FIST_L)),
    ('HandR', 'ArmR', tuple(FIST_R)),
    ('HatTop', 'Head', (0.0, 0.03, 1.565)),
    ('FaceFront', 'Head', (FCX, -0.290, 1.16)),
    ('HeadCenter', 'Head', tuple(HC.tolist())),
]
names = [b[0] for b in BONES]
I = {n: i for i, n in enumerate(names)}
arm_data = bpy.data.armatures.new('Rig')
arm = bpy.data.objects.new('Rig', arm_data)
scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for name, parent, head, tail in BONES:
    eb = arm_data.edit_bones.new(name)
    eb.head = head
    eb.tail = tail
    if parent:
        eb.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
arm.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

gi = {g.index: I[g.name] for g in obj.vertex_groups if g.name in I}
W = np.zeros((nv, len(names)), dtype=np.float64)
for v in me.vertices:
    for ge in v.groups:
        if ge.group in gi:
            W[v.index, gi[ge.group]] = ge.weight
co = np.array([tuple(v.co) for v in me.vertices])
vnorm = VN_ALL.copy()          # (robust normals in the relaxed face zone, see above)
x, y, z = co[:, 0], co[:, 1], co[:, 2]
print('AUTO-WEIGHT verts without weights:', int((W.sum(axis=1) < 1e-6).sum()))


def blend_to(bone, s):
    global W
    W = W * (1.0 - s)[:, None]
    W[:, I[bone]] += s


none = W.sum(axis=1) < 1e-6
W[none & (z >= 0.86), I['Head']] = 1.0
W[none & (z < 0.86) & (z >= 0.55), I['Chest']] = 1.0
W[none & (z < 0.55), I['Hips']] = 1.0

ev = np.empty(len(me.edges) * 2, dtype=np.int32)
me.edges.foreach_get('vertices', ev)
ev = ev.reshape(-1, 2)
deg = np.bincount(ev.ravel(), minlength=nv).astype(np.float64)


def smooth_scalar(w, iters, lam=0.5):
    for _ in range(iters):
        acc = np.zeros(nv)
        np.add.at(acc, ev[:, 0], w[ev[:, 1]])
        np.add.at(acc, ev[:, 1], w[ev[:, 0]])
        w = (1 - lam) * w + lam * acc / np.maximum(deg, 1)
    return w


# the body never follows the arm bones (the arms are separate rigid pieces now)
W[:, I['ArmL']] = 0.0
W[:, I['ArmR']] = 0.0
lost = W.sum(axis=1) < 1e-6
W[lost & (z >= 0.55), I['Chest']] = 1.0
W[lost & (z < 0.55), I['Hips']] = 1.0

blend_to('Head', sstep(0.845, 0.905, z))
stem = (x > -0.02) & (x < 0.11) & (y > -0.10) & (y < 0.01)
blend_to('Sprout', np.where(z > 1.595, 1.0, np.where(stem, sstep(1.570, 1.598, z), 0.0)))
s_leg = 1.0 - sstep(0.245, 0.268, z)
W = W * (1.0 - s_leg)[:, None]
W[:, I['LegL']] += s_leg * (x >= 0)
W[:, I['LegR']] += s_leg * (x < 0)
upper = sstep(0.27, 0.31, z)
for leg in ('LegL', 'LegR'):
    moved = W[:, I[leg]] * upper
    W[:, I[leg]] -= moved
    W[:, I['Hips']] += moved
tot = W.sum(axis=1)
W[tot < 1e-6, I['Hips']] = 1.0
# new arms + fists: rigid on their own bone
for side_bone, code in (('ArmL', 1), ('ArmR', 2)):
    is_arm = KTAG == code
    W[is_arm] = 0.0
    W[is_arm, I[side_bone]] = 1.0
W /= W.sum(axis=1)[:, None]
# keep at most 4 influences
order = np.argsort(-W, axis=1)
for r in range(4, W.shape[1]):
    W[np.arange(nv), order[:, r]] = 0.0
W /= W.sum(axis=1)[:, None]
for i, n in enumerate(names):
    print('  %-7s verts>0.5: %5d   verts>0.01: %5d' % (n, int((W[:, i] > 0.5).sum()), int((W[:, i] > 0.01).sum())))

for g in list(obj.vertex_groups):
    if g.name in I:
        g.remove(list(range(nv)))
for i, n in enumerate(names):
    g = obj.vertex_groups[n]
    for vi in np.nonzero(W[:, i] > 1e-4)[0].tolist():
        g.add([vi], float(W[vi, i]), 'REPLACE')

# =============================================================== texture space
img.scale(WORK, WORK)
col = rgba[..., :3].copy()
orig_col = col.copy()

t0 = time.time()
# only the original surface owns texels; patches and new arms merely borrow painted areas
pos_map, tri_map, tri_poly = C.rasterize_uv(obj, WORK, max_poly=N_KEEP)
covered = tri_map >= 0
print('RASTER %d in %.1fs' % (WORK, time.time() - t0))
me.calc_loop_triangles()
nt = len(me.loop_triangles)
tri_verts = np.empty(nt * 3, dtype=np.int32)
me.loop_triangles.foreach_get('vertices', tri_verts)
tri_verts = tri_verts.reshape(nt, 3)
tri_loops = np.empty(nt * 3, dtype=np.int32)
me.loop_triangles.foreach_get('loops', tri_loops)
tri_loops = tri_loops.reshape(nt, 3)
tri_n = np.empty(nt * 3, dtype=np.float32)
me.loop_triangles.foreach_get('normal', tri_n)
tri_n = tri_n.reshape(nt, 3)
tri_w = W[tri_verts].mean(axis=1)
uv = np.empty(len(me.loops) * 2, dtype=np.float32)
me.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)

Tm = np.where(covered, tri_map, 0)
X, Y, Z = pos_map[..., 0], pos_map[..., 1], pos_map[..., 2]
NY = np.where(covered, tri_n[Tm, 1], 1.0)
t_arm = (tri_w[:, I['ArmL']] + tri_w[:, I['ArmR']]) > 0.5
t_leg = (tri_w[:, I['LegL']] + tri_w[:, I['LegR']]) > 0.5
t_head = (tri_w[:, I['Head']] + tri_w[:, I['Sprout']]) > 0.5


def refill_gutter(col, covered, mod, gut=28, tile=512):
    """Re-dilate colours into the uncovered gutter next to modified texels."""
    size = col.shape[0]
    padt = gut + 4
    n_ref = 0
    for ty in range(0, size, tile):
        for tx in range(0, size, tile):
            y0, y1 = max(ty - padt, 0), min(ty + tile + padt, size)
            x0, x1 = max(tx - padt, 0), min(tx + tile + padt, size)
            if not mod[y0:y1, x0:x1].any():
                continue
            near = mod[y0:y1, x0:x1].copy()
            for _ in range(gut):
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
            hh, ww = sub_cov.shape
            for _ in range(gut + 2):
                if not todo.any():
                    break
                acc = np.zeros_like(sub_col)
                cnt = np.zeros((hh, ww))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dy == 0 and dx == 0:
                            continue
                        sy = slice(max(0, -dy), hh - max(0, dy))
                        ty_ = slice(max(0, dy), hh - max(0, -dy))
                        sx = slice(max(0, -dx), ww - max(0, dx))
                        tx_ = slice(max(0, dx), ww - max(0, -dx))
                        f = filled[sy, sx]
                        acc[ty_, tx_] += sub_col[sy, sx] * f[..., None]
                        cnt[ty_, tx_] += f
                newly = todo & (cnt > 0)
                sub_col[newly] = acc[newly] / cnt[newly][:, None]
                filled |= newly
                todo &= ~newly
            cy0, cy1 = ty - y0, ty - y0 + min(tile, size - ty)
            cx0, cx1 = tx - x0, tx - x0 + min(tile, size - tx)
            wr = (near & ~sub_cov)[cy0:cy1, cx0:cx1]
            view = col[ty:ty + (cy1 - cy0), tx:tx + (cx1 - cx0)]
            view[wr] = sub_col[cy0:cy1, cx0:cx1][wr].astype(np.float32)
            n_ref += int(wr.sum())
    return n_ref


# =============================================================== face features
zone = covered & (Z > 0.90) & (Z < 1.50) & (np.abs(X - FCX) < 0.41) & (NY < 0.15) & (Y < 0.08)
# every texel of the relaxed face zone takes part, whichever way its (possibly squashed) triangle faces
zone |= covered & selv[tri_verts].any(axis=1)[Tm]
yy, xx = np.nonzero(zone)
P = pos_map[yy, xx].astype(np.float64)
Cb = col[yy, xx].astype(np.float64)
Hh, Ss, Vv = C.rgb_to_hsv_np(Cb)
core = (Vv < 0.50) & (P[:, 2] > 0.95) & (P[:, 2] < 1.42) & (np.abs(P[:, 0] - FCX) < 0.31) & (P[:, 1] < -0.10)
print('FACE zone texels', len(yy), 'feature core texels', int(core.sum()))

# proximity grids
vs1 = 0.006
org1, dims1 = C.vox_setup(P, vs1)
shape1 = tuple(int(d) for d in dims1)
fi1 = C.vox_flat(P, org1, vs1, dims1)
ncell1 = int(np.prod(dims1))
occ = (np.bincount(fi1[core], minlength=ncell1) > 0).reshape(shape1).astype(np.float32)
near_a = occ.copy()
for _ in range(2):
    near_a = (C.box3(near_a) > 0).astype(np.float32)
near_b = near_a.copy()
for _ in range(4):
    near_b = (C.box3(near_b) > 0).astype(np.float32)
excl = near_a.ravel()[fi1] > 0
region = near_b.ravel()[fi1] > 0
clean = (~excl) & (Vv > 0.72)
base, den = C.field_fill(P[clean], Cb[clean], P, 0.012, min_iter=4, must_cover=P[region])
Vbase = base.max(axis=1)
ratio = Vv / np.maximum(Vbase, 1e-6)
m_dark = sstep(0.0, 1.0, np.clip((0.93 - ratio) / 0.18, 0, 1))
Fc = np.bincount(fi1[core], minlength=ncell1).astype(np.float64).reshape(shape1)
Fa = np.bincount(fi1, minlength=ncell1).astype(np.float64).reshape(shape1)
for _ in range(3):
    Fc = C.box3(Fc) / 27.0
    Fa = C.box3(Fa) / 27.0
frac = C.trilinear(Fc, P, org1, vs1, dims1) / np.maximum(C.trilinear(Fa, P, org1, vs1, dims1), 1e-9)
m_dist = sstep(0.015, 0.18, frac)
m_erase = np.where(region & (den > 1e-7), np.maximum(m_dark, m_dist), 0.0)
# decal alpha = how much darker than the clean skin the texel is (tight, crisp)
alpha = np.where(region, sstep(0.0, 1.0, np.clip((0.90 - ratio) / 0.28, 0, 1)), 0.0)
alpha = np.where(core, np.maximum(alpha, 0.92), alpha)
Fcol = np.where((alpha > 0.15)[:, None], (Cb - (1.0 - alpha)[:, None] * base) / np.maximum(alpha, 0.15)[:, None], Cb)
Fcol = np.clip(Fcol, 0.0, 1.0)
feat = np.zeros((WORK, WORK, 4), dtype=np.float32)
feat[yy, xx, :3] = Fcol.astype(np.float32)
feat[yy, xx, 3] = alpha.astype(np.float32)
# ---- second, wider pass for the skin itself: the first pass left thin outlines, lighter patches
# and stray marks where the brows / eyes / mouth used to be, which showed as soon as another
# expression was drawn.  Treat everything clearly darker than the surrounding clean skin as ink,
# then repaint a generous margin around it from skin that lies well away from any ink.
px_, pz_, py_ = P[:, 0], P[:, 2], P[:, 1]
nose_t = (px_ > NOSE_BOX[0]) & (px_ < NOSE_BOX[1]) & (pz_ > NOSE_BOX[2]) & (pz_ < NOSE_BOX[3])
front_t = (np.abs(px_ - FCX) < 0.335) & (pz_ > 0.97) & (pz_ < 1.495) & ~nose_t
ink = core | (region & (ratio < 0.90) & front_t & (py_ < -0.06)) | ((ratio < 0.80) & front_t & (den > 1e-7))
# the dark purple smudge painted where the right ear meets the head
smudge = ((px_ > 0.20) & (px_ < 0.385) & (pz_ > 1.06) & (pz_ < 1.34) & (Vv < 0.74) & (Ss > 0.14) &
          ((Hh > 0.66) | (Hh < 0.03)))
print('FACE ink texels', int(ink.sum()), '(core %d)' % int(core.sum()), 'ear smudge texels', int(smudge.sum()),
      'mean rgb', np.round(Cb[smudge].mean(axis=0), 3).tolist() if smudge.any() else None)
ink2 = ink | smudge
occ2 = (np.bincount(fi1[ink2], minlength=ncell1) > 0).reshape(shape1).astype(np.float32)
ex2 = occ2.copy()
for _ in range(2):
    ex2 = (C.box3(ex2) > 0).astype(np.float32)            # 1.2 cm around any ink: never a colour source
reg2 = ex2.copy()
for _ in range(5):
    reg2 = (C.box3(reg2) > 0).astype(np.float32)          # where the repaint may reach
excl2 = ex2.ravel()[fi1] > 0
region2 = reg2.ravel()[fi1] > 0
clean2 = (~excl2) & (Vv > 0.72) & ~nose_t
base2, den2 = C.field_fill(P[clean2], Cb[clean2], P, 0.012, min_iter=4, must_cover=P[region2])
soft2 = ex2.copy()
for _ in range(4):
    soft2 = C.box3(soft2) / 27.0                           # feather the 1.2 cm core outwards
m_wide = sstep(0.06, 0.70, C.trilinear(soft2, P, org1, vs1, dims1))
ratio2 = Vv / np.maximum(base2.max(axis=1), 1e-6)
m_dark2 = np.where(region2 & front_t, sstep(0.0, 1.0, np.clip((0.94 - ratio2) / 0.10, 0, 1)), 0.0)
m_erase2 = np.where((den2 > 1e-7) & ~nose_t, np.maximum(m_wide, m_dark2), 0.0)
m_erase2 = np.where(region2, m_erase2, 0.0)
print('FACE repaint: full-strength texels', int((m_erase2 > 0.95).sum()), 'touched', int((m_erase2 > 0.01).sum()))
col[yy, xx] = (Cb + (base2 - Cb) * m_erase2[:, None]).astype(np.float32)
mod = np.zeros(covered.shape, dtype=bool)
mod[yy[m_erase2 > 0.01], xx[m_erase2 > 0.01]] = True
print('FACE erased texels', int((m_erase2 > 0.5).sum()), 'gutter refilled', refill_gutter(col, covered, mod))

# the brows / eyes are also embossed in the normal map (and tinted in roughness): flatten them,
# a little wider still so no bevel ring is left around the repainted skin
nwide = ex2.copy()
for _ in range(2):
    nwide = (C.box3(nwide) > 0).astype(np.float32)        # 2.4 cm around any ink
for _ in range(4):
    nwide = C.box3(nwide) / 27.0
m_norm = np.where(~nose_t, sstep(0.06, 0.70, C.trilinear(nwide, P, org1, vs1, dims1)), 0.0)
M_er = np.zeros((WORK, WORK), dtype=np.float32)
M_er[yy, xx] = np.maximum(m_erase2, m_norm).astype(np.float32)
grow = M_er.copy()
for _ in range(10):
    g2 = grow.copy()
    g2[1:, :] = np.maximum(g2[1:, :], grow[:-1, :])
    g2[:-1, :] = np.maximum(g2[:-1, :], grow[1:, :])
    g2[:, 1:] = np.maximum(g2[:, 1:], grow[:, :-1])
    g2[:, :-1] = np.maximum(g2[:, :-1], grow[:, 1:])
    grow = np.where(covered, M_er, g2)
clean_map = np.zeros((WORK, WORK), dtype=bool)
clean_map[yy[clean], xx[clean]] = True
for n_ in C.all_image_nodes(mat):
    if n_.image.name == img.name:
        continue
    im2 = n_.image
    s2 = im2.size[0]
    Mi = grow
    cm = clean_map.astype(np.float32)
    while Mi.shape[0] > s2:
        Mi = C.downscale2(Mi[..., None])[..., 0]
        cm = C.downscale2(cm[..., None])[..., 0]
    arr = C.image_to_np(im2)
    nm_ = im2.name.lower()
    if 'normal' in nm_:
        ref = arr[cm > 0.99][:, :3]
        print('NORMAL map %d: clean-skin mean %s | feature-area mean before %s' % (
            s2, np.round(ref.mean(axis=0), 3).tolist(), np.round(arr[Mi > 0.9][:, :3].mean(axis=0), 3).tolist()))
        flat = np.array([0.5, 0.5, 1.0], dtype=np.float32)
        arr[..., :3] = arr[..., :3] * (1 - Mi[..., None]) + flat * Mi[..., None]
    else:
        ref = arr[cm > 0.99][:, :3]
        med = np.median(ref, axis=0)
        print('ROUGH/METAL map %d: clean-skin median %s | feature-area mean before %s' % (
            s2, np.round(med, 3).tolist(), np.round(arr[Mi > 0.9][:, :3].mean(axis=0), 3).tolist()))
        arr[..., :3] = arr[..., :3] * (1 - Mi[..., None]) + med.astype(np.float32) * Mi[..., None]
    C.np_to_image(arr, im2)

# feature layout (for drawing other expressions in the same places)
feats = {}
fx, fz = P[:, 0], P[:, 2]


def describe(mask, name):
    px, pz = fx[mask], fz[mask]
    c = Cb[mask].mean(axis=0)
    pts2 = np.stack([px - px.mean(), pz - pz.mean()], axis=1)
    cov2 = np.cov(pts2.T)
    evals, evecs = np.linalg.eigh(cov2)
    major = evecs[:, 1]
    ang = math.degrees(math.atan2(major[1], major[0]))
    if ang > 90:
        ang -= 180
    if ang < -90:
        ang += 180
    feats[name] = {
        'cx': float(px.mean()), 'cz': float(pz.mean()),
        'x0': float(px.min()), 'x1': float(px.max()), 'z0': float(pz.min()), 'z1': float(pz.max()),
        'len': float(4 * math.sqrt(max(evals[1], 0))), 'thick': float(4 * math.sqrt(max(evals[0], 0))),
        'angle': float(ang), 'rgb': [float(v) for v in c], 'n': int(mask.sum()),
    }
    print('  feature %-6s centre(%+.3f, %.3f) len %.3f thick %.3f angle %+.1f rgb %s n=%d' % (
        name, px.mean(), pz.mean(), feats[name]['len'], feats[name]['thick'], ang, np.round(c, 2).tolist(), int(mask.sum())))


describe(core & (fz > 1.20) & (fx < FCX), 'browA')     # viewer's left
describe(core & (fz > 1.20) & (fx >= FCX), 'browB')    # viewer's right
describe(core & (fz > 1.08) & (fz <= 1.20) & (fx < FCX), 'eyeA')
describe(core & (fz > 1.08) & (fz <= 1.20) & (fx >= FCX), 'eyeB')
describe(core & (fz <= 1.05), 'mouth')
skin_face = [float(v) for v in np.median(Cb[clean], axis=0)]

# decal texture: rasterise the face triangles in the planar (x, z) projection
tsel = t_head & (tri_n[:, 1] < -0.10)
tv = co[tri_verts]
inside = (tv[:, :, 0] > FX0 + 0.004) & (tv[:, :, 0] < FX1 - 0.004) & (tv[:, :, 2] > FZ0 + 0.004) & (tv[:, :, 2] < FZ1 - 0.004) & (tv[:, :, 1] < 0.06)
tsel &= inside.all(axis=1)
face_tris = np.nonzero(tsel)[0]
print('FACE decal triangles', len(face_tris))
tri_px = np.stack([(tv[face_tris][:, :, 0] - FX0) / (FX1 - FX0) * DECAL,
                   (tv[face_tris][:, :, 2] - FZ0) / (FZ1 - FZ0) * DECAL], axis=2)
tri_at = uv[tri_loops[face_tris]] * WORK
amap, tmap = C.rasterize_tris(tri_px, tri_at, DECAL)


def bilinear(arr, pxy):
    """arr (H,W,c) row0 = v0; pxy (...,2) in pixel units (texel centres at +0.5)."""
    gx = np.clip(pxy[..., 0] - 0.5, 0, arr.shape[1] - 1.001)
    gy = np.clip(pxy[..., 1] - 0.5, 0, arr.shape[0] - 1.001)
    x0 = np.floor(gx).astype(np.int64)
    y0 = np.floor(gy).astype(np.int64)
    fx_ = (gx - x0)[..., None]
    fy_ = (gy - y0)[..., None]
    return (arr[y0, x0] * (1 - fx_) * (1 - fy_) + arr[y0, x0 + 1] * fx_ * (1 - fy_) +
            arr[y0 + 1, x0] * (1 - fx_) * fy_ + arr[y0 + 1, x0 + 1] * fx_ * fy_)


decal = bilinear(feat, amap)
decal[tmap < 0] = 0.0
# colour under transparent pixels = average feature colour (avoids dark/black fringes when filtered)
a = decal[..., 3]
if (a > 0.5).any():
    mean_feat = decal[a > 0.5][:, :3].mean(axis=0)
    weak = a < 0.05
    decal[weak, 0], decal[weak, 1], decal[weak, 2] = mean_feat
C.save_np_png(decal.astype(np.float32), os.path.join(out_dir, 'face_default.png'), 'face_default')
PREV_FEATURES = None
if REUSE_FACE:
    import shutil
    shutil.copyfile(os.path.join(REUSE_FACE, 'face_default.png'), os.path.join(out_dir, 'face_default.png'))
    with open(os.path.join(REUSE_FACE, 'meta.json'), encoding='utf-8') as fh_:
        PREV_FEATURES = json.load(fh_)['features']
    print('FACE decal + feature layout reused from', REUSE_FACE)
preview = decal.copy()
skin_bg = np.array(skin_face)
preview[..., :3] = decal[..., :3] * a[..., None] + skin_bg * (1 - a[..., None])
preview[..., 3] = 1.0
C.save_np_png(preview.astype(np.float32), os.path.join(out_dir, 'face_default_preview.png'), 'face_prev')
print('DECAL alpha>0.5 pixels', int((a > 0.5).sum()))
# debug: the cleaned skin colour and the normal map as seen from the front (same projection as the decal)
dbg = bilinear(np.concatenate([col, np.ones_like(col[..., :1])], axis=2), amap)
dbg[tmap < 0] = 0.0
C.save_np_png(dbg.astype(np.float32), os.path.join(out_dir, 'dbg_skin.png'), 'dbg_skin')
for n_ in C.all_image_nodes(mat):
    if n_.image.name != img.name and 'normal' in n_.image.name.lower():
        na = C.image_to_np(n_.image)
        nd = bilinear(na, amap * (na.shape[0] / float(WORK)))
        nd[tmap < 0] = 0.0
        nd[..., 3] = (tmap >= 0)
        # exaggerate the deviation from flat so faint relief is visible
        nd[..., :3] = np.clip(0.5 + (nd[..., :3] - np.array([0.5, 0.5, 1.0])) * 6.0, 0, 1)
        C.save_np_png(nd.astype(np.float32), os.path.join(out_dir, 'dbg_normal.png'), 'dbg_normal')

# =============================================================== masks
Hc, Sc, Vc = C.rgb_to_hsv_np(col)
Hcd = Hc * 360.0
# arms are soft-weighted over parts of the shirt / shorts, so decide by colour there
tb_body = covered & ~t_leg[Tm] & ~t_head[Tm]
arm_t = t_arm[Tm]
shirt = tb_body & (Z > 0.44) & (Z < 0.905) & (Hcd > 50) & (Hcd < 200) & (Sc > 0.10)
arm_skin = arm_t & (Sc < 0.58) & (Sc > 0.28) & (Hcd < 42)
shorts = tb_body & (Z > 0.255) & (Z < 0.66) & ~shirt & ~((Vc > 0.78) & (Sc < 0.52)) & ~arm_skin
boots = covered & t_leg[Tm] & ((Z < 0.205) | ((Z < 0.24) & (Sc < 0.44)))
sprout = covered & (tri_w[Tm, I['Sprout']] > 0.5)
masks = np.zeros((WORK, WORK, 4), dtype=np.float32)
masks[..., 0] = shirt
masks[..., 1] = shorts
masks[..., 2] = boots
masks[..., 3] = 1.0
# push each mask a little into the gutter so mip/bilinear filtering stays clean at chart borders
for ch, mk in ((0, shirt), (1, shorts), (2, boots)):
    grown = mk.copy()
    for _ in range(6):
        g2 = grown.copy()
        g2[1:, :] |= grown[:-1, :]
        g2[:-1, :] |= grown[1:, :]
        g2[:, 1:] |= grown[:, :-1]
        g2[:, :-1] |= grown[:, 1:]
        grown = g2 & (~covered | mk)
        grown |= mk
    masks[..., ch] = grown
mk_small = masks
while mk_small.shape[0] > MASK_OUT:
    mk_small = C.downscale2(mk_small)
C.save_np_png(mk_small.astype(np.float32), os.path.join(out_dir, 'masks.png'), 'masks')
regions = {}
for nm, mk in (('shirt', shirt), ('shorts', shorts), ('boots', boots), ('sprout', sprout)):
    lin = C.srgb_to_linear(col[mk].astype(np.float64))
    regions[nm] = {'meanLinear': [float(v) for v in lin.mean(axis=0)], 'meanSrgb': [float(v) for v in col[mk].mean(axis=0)],
                   'texels': int(mk.sum())}
    print('  region %-6s texels %7d mean sRGB %s' % (nm, int(mk.sum()), np.round(col[mk].mean(axis=0), 3).tolist()))
skin_lin = C.srgb_to_linear(np.array(skin_face))
regions['skin'] = {'meanLinear': [float(v) for v in skin_lin], 'meanSrgb': skin_face}

rgba[..., :3] = col
C.np_to_image(rgba, img)

# =============================================================== extra shells
polys = np.empty(len(me.polygons) * 3, dtype=np.int32)
me.polygons.foreach_get('vertices', polys)
polys = polys.reshape(-1, 3)
p_head = (W[polys][:, :, I['Head']].mean(axis=1) > 0.5)
pn = np.empty(len(me.polygons) * 3, dtype=np.float32)
me.polygons.foreach_get('normal', pn)
pn = pn.reshape(-1, 3)


def make_shell(name, poly_sel, offset, uv_fn):
    sel = np.nonzero(poly_sel)[0]
    used = np.unique(polys[sel])
    remap = -np.ones(nv, dtype=np.int64)
    remap[used] = np.arange(len(used))
    verts = (co[used] + vnorm[used] * offset)
    faces = remap[polys[sel]]
    m2 = bpy.data.meshes.new(name)
    m2.from_pydata(verts.tolist(), [], faces.tolist())
    m2.update()
    uvl = m2.uv_layers.new(name='UVMap')
    lv = np.empty(len(m2.loops), dtype=np.int32)
    m2.loops.foreach_get('vertex_index', lv)
    luv = uv_fn(co[used][lv], lv.reshape(-1, 3))
    uvl.data.foreach_set('uv', luv.astype(np.float32).ravel())
    m2.polygons.foreach_set('use_smooth', [True] * len(m2.polygons))
    o2 = bpy.data.objects.new(name, m2)
    scene.collection.objects.link(o2)
    mt = bpy.data.materials.new(name)
    mt.use_nodes = True
    m2.materials.append(mt)
    g = o2.vertex_groups.new(name='Head')
    g.add(list(range(len(used))), 1.0, 'REPLACE')
    mod_ = o2.modifiers.new('Armature', 'ARMATURE')
    mod_.object = arm
    o2.parent = arm
    print('SHELL', name, 'verts', len(used), 'tris', len(sel))
    return o2, mt


def face_uv(p, tri_idx):
    return np.stack([(p[:, 0] - FX0) / (FX1 - FX0), (p[:, 2] - FZ0) / (FZ1 - FZ0)], axis=1)


pv = co[polys]
f_in = ((pv[:, :, 0] > FX0 + 0.004) & (pv[:, :, 0] < FX1 - 0.004) & (pv[:, :, 2] > FZ0 + 0.004) &
        (pv[:, :, 2] < FZ1 - 0.004) & (pv[:, :, 1] < 0.06)).all(axis=1)
face_obj, face_mat = make_shell('Face', p_head & f_in & (pn[:, 1] < -0.10), 0.004, face_uv)

d = co - HC
dl = np.linalg.norm(d, axis=1)
el = np.arcsin(np.clip(d[:, 2] / np.maximum(dl, 1e-9), -1, 1))
az = np.arctan2(d[:, 0], -d[:, 1])          # 0 = front, +pi/2 = model +x, +-pi = back


def hair_uv(p, tri_idx):
    dd = p - HC
    ll = np.linalg.norm(dd, axis=1)
    e = np.arcsin(np.clip(dd[:, 2] / np.maximum(ll, 1e-9), -1, 1))
    a_ = np.arctan2(dd[:, 0], -dd[:, 1]).reshape(-1, 3)
    # unwrap triangles that cross the back seam
    span = a_.max(axis=1) - a_.min(axis=1)
    cross = span > math.pi
    a_[cross] = np.where(a_[cross] < 0, a_[cross] + 2 * math.pi, a_[cross])
    return np.stack([a_.ravel() / (2 * math.pi) + 0.5, e / math.pi + 0.5], axis=1)


pe = el[polys]
pa = az[polys]
not_sprout = (W[polys][:, :, I['Sprout']].max(axis=1) < 0.05)
front_face = ((pe < 0.22) & (np.abs(pa) < 0.95)).all(axis=1)
hair_sel = p_head & not_sprout & (pe > -1.25).all(axis=1) & ~front_face
hair_obj, hair_mat = make_shell('HairCap', hair_sel, 0.003, hair_uv)

# =============================================================== bones to model axes + helpers
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
ebs = arm_data.edit_bones
for name, parent, head, tail in BONES:
    eb = ebs[name]
    eb.use_connect = False
    h = Vector(head)
    eb.head = h
    eb.tail = h + Vector((0, 0, 0.12))
    eb.align_roll(Vector((0, -1, 0)))
for name, parent, head in HELPERS:
    eb = ebs.new(name)
    eb.head = head
    eb.tail = Vector(head) + Vector((0, 0, 0.06))
    eb.parent = ebs[parent]
    eb.use_deform = False
    eb.align_roll(Vector((0, -1, 0)))
bpy.ops.object.mode_set(mode='OBJECT')

# =============================================================== preview renders
nt_ = face_mat.node_tree
bsdf = [n for n in nt_.nodes if n.type == 'BSDF_PRINCIPLED'][0]
dimg = bpy.data.images.load(os.path.join(out_dir, 'face_default.png'), check_existing=False)
tex = nt_.nodes.new('ShaderNodeTexImage')
tex.image = dimg
nt_.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
nt_.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
bsdf.inputs['Roughness'].default_value = 1.0
try:
    face_mat.surface_render_method = 'BLENDED'
except Exception:
    face_mat.blend_method = 'BLEND'
hbsdf = [n for n in hair_mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'][0]
hbsdf.inputs['Base Color'].default_value = (0.20, 0.11, 0.06, 1.0)
hbsdf.inputs['Roughness'].default_value = 0.9

scene.render.engine = 'BLENDER_EEVEE_NEXT'
scene.eevee.taa_render_samples = 16
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x = 520
scene.render.resolution_y = 520
scene.render.image_settings.file_format = 'PNG'
if scene.world is None:
    scene.world = bpy.data.worlds.new('W')
scene.world.use_nodes = True
bgn = scene.world.node_tree.nodes.get('Background')
bgn.inputs[0].default_value = (0.55, 0.60, 0.68, 1.0)
bgn.inputs[1].default_value = 1.0
sun_d = bpy.data.lights.new('Sun', 'SUN')
sun_d.energy = 3.0
sun = bpy.data.objects.new('Sun', sun_d)
scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(52), math.radians(8), math.radians(-38))
centre = (0.0, 0.03, 0.9)


def pose(rot):
    for pb in arm.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    for nm, e in rot.items():
        arm.pose.bones[nm].rotation_euler = e
    bpy.context.view_layer.update()


def shots(tag, views):
    out = []
    for i, (c, azv, sc, elv) in enumerate(views):
        p = os.path.join(out_dir, 'v2_%s_%d.png' % (tag, i))
        C.render_view(scene, p, c, azv, sc, elev_deg=elv)
        out.append(p)
    return out


sheet = []
face_views = [((FCX, 0, 1.2), 0, 0.95, 0), ((FCX, 0, 1.2), 35, 0.95, 5)]
body_views = [(centre, 0, 2.05, 8), (centre, 140, 2.05, 8)]
face_obj.hide_render = True
hair_obj.hide_render = True
sheet += shots('noface', face_views)
face_obj.hide_render = False
sheet += shots('decal', face_views)
hair_obj.hide_render = False
sheet += shots('haircap', face_views[:1] + [((FCX, 0, 1.2), 150, 0.95, 10)])
hair_obj.hide_render = True
pose({'ArmL': (0.75, 0, 0), 'ArmR': (-0.75, 0, 0), 'LegL': (-0.55, 0, 0), 'LegR': (0.55, 0, 0), 'Chest': (0.05, 0, 0.05),
      'Head': (0.0, 0, -0.05)})
sheet += shots('walk', [(centre, 30, 2.05, 8), (centre, 300, 2.05, 8)])
pose({'ArmL': (-0.35, 0, 1.15), 'ArmR': (-0.35, 0, -1.15), 'Head': (-0.15, 0, 0), 'Sprout': (0, 0, 0.4)})
sheet += shots('cheer', [(centre, 0, 2.05, 8), (centre, 40, 2.05, 8)])
pose({'Chest': (0.45, 0, 0), 'Head': (0.2, 0, 0), 'ArmL': (-1.1, 0, 0), 'ArmR': (-1.1, 0, 0)})
sheet += shots('bow', [(centre, 60, 2.05, 8), (centre, 300, 2.05, 8)])
pose({})
C.contact_sheet(sheet, 6, os.path.join(out_dir, 'v2_sheet.png'))

# =============================================================== export
img.scale(OUT_BASE, OUT_BASE)
# shells ship with plain materials; the game supplies their real materials
nt_.links.clear()
nt_.nodes.remove(tex)
face_obj.hide_render = False
hair_obj.hide_render = False
obj.name = 'Sproutling'
bpy.ops.object.select_all(action='DESELECT')
for o in (obj, face_obj, hair_obj, arm):
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(filepath=glb_out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=92,
          export_image_quality=92, export_texcoords=True, export_normals=True, export_tangents=False,
          export_materials='EXPORT', export_yup=True, export_apply=False, export_animations=False,
          export_skins=True, export_morph=False, use_selection=True, export_cameras=False,
          export_lights=False, export_extras=False, export_def_bones=False, export_all_influences=False)
kw = {k: v for k, v in kw.items() if k in props}
os.makedirs(os.path.dirname(glb_out), exist_ok=True)
bpy.ops.export_scene.gltf(**kw)
print('EXPORTED', glb_out, '%.2f MB' % (os.path.getsize(glb_out) / 1048576.0))


def b2g(p):
    """Blender (x, y, z) -> glTF/three (x, z, -y)."""
    return [float(p[0]), float(p[2]), float(-p[1])]


def feat_uv(f):
    """Feature box in decal space with the origin at the TOP-LEFT (canvas convention)."""
    u = lambda xv: (xv - FX0) / (FX1 - FX0)
    v = lambda zv: 1.0 - (zv - FZ0) / (FZ1 - FZ0)
    return {'cx': u(f['cx']), 'cy': v(f['cz']), 'x0': u(f['x0']), 'x1': u(f['x1']), 'y0': v(f['z1']), 'y1': v(f['z0']),
            'len': f['len'] / (FX1 - FX0), 'thick': f['thick'] / (FZ1 - FZ0), 'angle': -f['angle'],
            'rgb': [int(round(c * 255)) for c in f['rgb']]}


meta = {
    'version': 3,
    'height': float(co[:, 2].max()),
    'front': '+Z',
    'bones': {b[0]: b2g(b[2]) for b in BONES},
    'helpers': {h[0]: b2g(h[2]) for h in HELPERS},
    'faceRect': {'x0': FX0, 'x1': FX1, 'y0': FZ0, 'y1': FZ1},
    'features': PREV_FEATURES or {k: feat_uv(v) for k, v in feats.items()},
    'skinSrgb': [int(round(c * 255)) for c in skin_face],
    'regions': regions,
    'head': {'center': b2g(HC), 'radius': [0.385, 0.36, 0.34]},
    'hairUv': 'u = az/(2pi)+0.5 (az 0 = front, + toward model +X), v = el/pi+0.5',
}
with open(os.path.join(out_dir, 'meta.json'), 'w', encoding='utf-8') as fh:
    json.dump(meta, fh, indent=1)


def b64(path):
    with open(path, 'rb') as fh:
        return base64.b64encode(fh.read()).decode('ascii')


js = ('/* Auto-generated: embedded character assets so the game also runs from file:// */\n'
      '(function(){\n  var A = (window.G_ASSET_DATA = window.G_ASSET_DATA || {});\n'
      '  A.player = {\n    meta: ' + json.dumps(meta) + ',\n'
      '    faceDefault: "data:image/png;base64,' + b64(os.path.join(out_dir, 'face_default.png')) + '",\n'
      '    masks: "data:image/png;base64,' + b64(os.path.join(out_dir, 'masks.png')) + '",\n'
      '    glb: "' + b64(glb_out) + '"\n  };\n})();\n')
with open(data_js, 'w', encoding='utf-8') as fh:
    fh.write(js)
print('DATA_JS', data_js, '%.2f MB' % (os.path.getsize(data_js) / 1048576.0))
print('TOTAL seconds %.1f' % (time.time() - T0))
print('DONE')
