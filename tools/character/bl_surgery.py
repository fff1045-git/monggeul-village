"""Mesh surgery for the sprout character: free the arms (and boots) that Meshy's remesh fused
to the body. The fused arm surfaces are removed, the body is closed again with patches, and
clean new arms / fists are added as separate pieces that reuse painted areas of the atlas.

separate_limbs(obj, base_rgb) works on a welded, all-triangle mesh and returns a dict.
Vertex attribute 'ktag': 0 original, 1 new left arm, 2 new right arm, 3 patch.
"""
import bpy
import bmesh
import math
import numpy as np
from mathutils import Matrix, Vector

import bl_common as C


def fit_sphere(P):
    A = np.hstack([2 * P, np.ones((len(P), 1))])
    b = (P ** 2).sum(axis=1)
    sol, *_ = np.linalg.lstsq(A, b, rcond=None)
    c = sol[:3]
    return c, math.sqrt(sol[3] + (c ** 2).sum())


def largest_square(mask):
    """Largest axis-aligned square of True cells. Returns (row0, col0, size)."""
    h, w = mask.shape
    prev = np.zeros(w, dtype=np.int32)
    best = (0, 0, 0)
    for i in range(h):
        row = mask[i]
        cur = np.zeros(w, dtype=np.int32)
        left = 0
        diag = 0
        pl = prev.tolist()
        rl = row.tolist()
        out = [0] * w
        for j in range(w):
            if rl[j]:
                v = min(pl[j], left, diag) + 1
            else:
                v = 0
            out[j] = v
            diag = pl[j]
            left = v
            if v > best[2]:
                best = (i - v + 1, j - v + 1, v)
        prev = np.array(out, dtype=np.int32)
    return best


def erode(mask, n):
    m = mask.copy()
    for _ in range(n):
        e = m.copy()
        e[1:, :] &= m[:-1, :]
        e[:-1, :] &= m[1:, :]
        e[:, 1:] &= m[:, :-1]
        e[:, :-1] &= m[:, 1:]
        m = e
    return m


def colour_squares(obj, base_rgb, log=print, fists=None):
    """Find clean square patches of the atlas for skin / shirt / shorts / boots (and the
    original fists, so the new fists keep their own painted colour).
    Returns {name: (u0, v0, size)} in UV units (v up, Blender convention)."""
    S = 1024
    rgb = base_rgb
    while rgb.shape[0] > S:
        rgb = C.downscale2(rgb)
    pos_map, tri_map, _ = C.rasterize_uv(obj, S)
    cov = tri_map >= 0
    X, Y, Z = pos_map[..., 0], pos_map[..., 1], pos_map[..., 2]
    H, Sa, V = C.rgb_to_hsv_np(rgb)
    Hd = H * 360
    masks = {
        'skin': cov & (Z > 1.02) & (Z < 1.5) & (Y > 0.02) & (Sa > 0.22) & (Sa < 0.52) & (V > 0.80) & (Hd > 12) & (Hd < 42),
        'shirt': cov & (Z > 0.50) & (Z < 0.86) & (Hd > 60) & (Hd < 190) & (Sa > 0.14),
        'shorts': cov & (Z > 0.29) & (Z < 0.56) & (Hd > 12) & (Hd < 45) & (Sa > 0.55) & (V > 0.58),
        'boots': cov & (Z > 0.03) & (Z < 0.19) & (Sa < 0.44) & (V > 0.80),
    }
    if fists:
        fm = np.zeros(cov.shape, dtype=bool)
        for (c, r) in fists:
            d = np.sqrt((X - c[0]) ** 2 + (Y - c[1]) ** 2 + (Z - c[2]) ** 2)
            fm |= cov & (d < r * 1.03) & (np.abs(X) > abs(c[0]) - 0.02)
        masks['fist'] = fm & (V > 0.70) & (Sa < 0.60)
    out = {}
    for name, m in masks.items():
        r0, c0, size = largest_square(erode(m, 3))
        out[name] = ((c0 + 1.5) / S, (r0 + 1.5) / S, (size - 3) / S)
        log('  atlas square %-6s size %3d px of %d at (%d,%d), mean rgb %s' % (
            name, size, S, c0, r0, np.round(rgb[r0:r0 + size, c0:c0 + size].reshape(-1, 3).mean(axis=0), 3).tolist()))
    return out


def separate_limbs(obj, base_rgb, log=print):
    me = obj.data
    nv = len(me.vertices)
    co = np.array([tuple(v.co) for v in me.vertices])
    x, y, z = co[:, 0], co[:, 1], co[:, 2]

    sides = {}
    for name, sgn in (('L', 1), ('R', -1)):
        outer = (x * sgn > 0.29) & (z > 0.40) & (z < 0.68)
        c, r = fit_sphere(co[outer])
        for _ in range(4):
            d = np.linalg.norm(co - c, axis=1)
            sel = (np.abs(d - r) < 0.02) & (x * sgn > 0.10) & (z > 0.36) & (z < 0.72)
            c, r = fit_sphere(co[sel])
        sides[name] = {'sgn': sgn, 'c': c, 'r': r, 'S': np.array([0.165 * sgn, 0.02, 0.80])}
        log('  fist %s centre %s r=%.3f' % (name, np.round(c, 3).tolist(), r))
    squares = colour_squares(obj, base_rgb, log, fists=[(s['c'], s['r']) for s in sides.values()])

    # --- which vertices belong to the fused arms
    A = np.zeros(nv, dtype=bool)
    for s in sides.values():
        sgn, c, r, S = s['sgn'], s['c'], s['r'], s['S']
        d = np.linalg.norm(co - c, axis=1)
        A |= (d < r * 1.10) & (x * sgn > 0.02)
        top = S + np.array([0, 0, 0.02])
        ab = top - c
        t = np.clip(((co - c) @ ab) / (ab @ ab), 0, 1)
        dist = np.linalg.norm(co - (c + t[:, None] * ab), axis=1)
        A |= (dist < 0.092) & (x * sgn > 0.04) & (z < top[2] + 0.005)

    bm = bmesh.new()
    bm.from_mesh(me)
    tag = bm.verts.layers.int.new('ktag')
    uvl = bm.loops.layers.uv.active
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    dead = [f for f in bm.faces if any(A[v.index] for v in f.verts)]
    # boots fused along the middle near the ground: remove the bridge
    def crosses(f):
        xs = [v.co.x for v in f.verts]
        zs = [v.co.z for v in f.verts]
        if max(zs) > 0.26:
            return False
        return (min(xs) < -0.006 and max(xs) > 0.006) or (max(abs(v) for v in xs) < 0.008)
    bridge = [f for f in bm.faces if crosses(f)]
    log('  removing %d arm faces, %d boot-bridge faces' % (len(dead), len(bridge)))
    bmesh.ops.delete(bm, geom=list(set(dead + bridge)), context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')

    def in_cut_zone(f_or_e):
        return max(v.co.z for v in f_or_e.verts) < 0.90

    # trim ragged teeth and dangling flaps left along the cuts
    for _ in range(6):
        teeth = [f for f in bm.faces if in_cut_zone(f) and sum(1 for e in f.edges if e.is_boundary) >= 2]
        if not teeth:
            break
        bmesh.ops.delete(bm, geom=teeth, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context='VERTS')
    # small islands that were cut free (bits of arm surface) are removed
    bm.faces.ensure_lookup_table()
    seen = set()
    islands = []
    for f in bm.faces:
        if f in seen:
            continue
        stack = [f]
        seen.add(f)
        comp = []
        while stack:
            g = stack.pop()
            comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        islands.append(comp)
    islands.sort(key=len, reverse=True)
    small = [f for comp in islands[1:] for f in comp if len(comp) < 400 and max(v.co.z for v in comp[0].verts) < 0.95]
    if small:
        log('  removing %d faces in %d small leftover islands' % (len(small), sum(1 for c_ in islands[1:] if len(c_) < 400)))
        bmesh.ops.delete(bm, geom=small, context='FACES')
        loose = [v for v in bm.verts if not v.link_faces]
        if loose:
            bmesh.ops.delete(bm, geom=loose, context='VERTS')
    n_keep = len(bm.faces)

    # --- close the body again
    edges = [e for e in bm.edges if e.is_boundary and in_cut_zone(e)]
    res = bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    tri = bmesh.ops.triangulate(bm, faces=res['faces'], quad_method='BEAUTY', ngon_method='BEAUTY')
    patch = tri['faces']
    log('  body closed with %d patch triangles' % len(patch))

    def put_uv(faces, square, fn):
        u0, v0, size = square
        pts = np.array([fn(l.vert.co) for f in faces for l in f.loops])
        if len(pts) == 0:
            return
        lo, hi = pts.min(axis=0), pts.max(axis=0)
        span = np.maximum(hi - lo, 1e-6)
        i = 0
        for f in faces:
            for l in f.loops:
                q = (pts[i] - lo) / span
                l[uvl].uv = (u0 + (0.06 + 0.88 * q[0]) * size, v0 + (0.06 + 0.88 * q[1]) * size)
                i += 1

    def region_of(f):
        cz = sum(v.co.z for v in f.verts) / 3
        if cz < 0.26:
            return 'boots'
        if cz > 0.775:
            return 'skin'
        return 'shirt' if cz >= 0.47 else 'shorts'

    for side_sgn in (1, -1):
        for reg in ('boots', 'shorts', 'shirt', 'skin'):
            fs = [f for f in patch if region_of(f) == reg and (sum(v.co.x for v in f.verts) * side_sgn >= 0)]
            put_uv(fs, squares[reg], lambda p: (p.y, p.z))
    for f in patch:
        f.smooth = True

    # --- new arms and fists (painted with the original fists' own colour when a patch exists)
    u0, v0, size = squares['fist'] if squares.get('fist', (0, 0, 0))[2] * 1024 >= 24 else squares['skin']
    made = {}
    for name, s in sides.items():
        sgn, c, r, S = s['sgn'], Vector(s['c']), s['r'], Vector(s['S'])
        code = 1 if name == 'L' else 2
        before = set(bm.verts)
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=r * 1.02, matrix=Matrix.Translation(c), calc_uvs=False)
        axis = (S - c)
        length = axis.length
        q = Vector((0, 0, 1)).rotation_difference(axis.normalized())
        mid = c + axis * 0.5
        M = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
        bmesh.ops.create_cone(bm, cap_ends=False, cap_tris=False, segments=14, radius1=0.062, radius2=0.052, depth=length, matrix=M, calc_uvs=False)
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=8, radius=0.056, matrix=Matrix.Translation(S), calc_uvs=False)
        newv = [v for v in bm.verts if v not in before]
        faces = set()
        for v in newv:
            v[tag] = code
            for f in v.link_faces:
                faces.add(f)
        tris = bmesh.ops.triangulate(bm, faces=list(faces))['faces']
        ax = axis.normalized()
        for f in tris:
            f.smooth = True
            # unwrap around the arm axis; triangles that straddle the seam are shifted to one side
            ang = []
            hgt = []
            for l in f.loops:
                p = l.vert.co - c
                h_ = p.dot(ax)
                radial = p - ax * h_
                ang.append(math.atan2(radial.z if abs(ax.z) < 0.9 else radial.y, radial.y if abs(ax.z) < 0.9 else radial.x))
                hgt.append(h_)
            if max(ang) - min(ang) > math.pi:
                ang = [a_ + 2 * math.pi if a_ < 0 else a_ for a_ in ang]
            for l, a_, h_ in zip(f.loops, ang, hgt):
                uu = (a_ / (2 * math.pi) + 0.5) % 1.0 if max(ang) <= math.pi else min(a_ / (2 * math.pi) + 0.5, 1.0)
                vv = (h_ + r * 1.1) / (length + r * 1.1 + 0.07)
                l[uvl].uv = (u0 + (0.05 + 0.90 * min(max(uu, 0.0), 1.0)) * size, v0 + (0.05 + 0.90 * min(max(vv, 0.0), 1.0)) * size)
        made[name] = len(newv)
    for f in patch:
        for v in f.verts:
            if v[tag] == 0:
                pass
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    if 'custom_normal' in me.attributes:
        me.attributes.remove(me.attributes['custom_normal'])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    me.update()
    log('  new arm verts L %d R %d; mesh now %d verts %d tris' % (made['L'], made['R'], len(me.vertices), len(me.polygons)))
    tags = np.zeros(len(me.vertices), dtype=np.int32)
    me.attributes['ktag'].data.foreach_get('value', tags)
    return {'sides': sides, 'n_keep': n_keep, 'tags': tags, 'squares': squares}
