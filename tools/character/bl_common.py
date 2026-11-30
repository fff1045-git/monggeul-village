"""Shared helpers for the Blender (headless) model-fix scripts."""
import bpy
import bmesh
import math
import numpy as np
from mathutils import Vector


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path, merge_vertices=True)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    return meshes, new


def base_color_image(mat):
    """Return (image_node, image) feeding Principled Base Color."""
    nt = mat.node_tree
    for n in nt.nodes:
        if n.type == 'BSDF_PRINCIPLED':
            inp = n.inputs.get('Base Color')
            if inp and inp.is_linked:
                node = inp.links[0].from_node
                # walk back through mix/multiply nodes if any
                guard = 0
                while node.type != 'TEX_IMAGE' and guard < 8:
                    linked = [i for i in node.inputs if i.is_linked]
                    if not linked:
                        break
                    node = linked[0].links[0].from_node
                    guard += 1
                if node.type == 'TEX_IMAGE':
                    return node, node.image
    return None, None


def all_image_nodes(mat):
    return [n for n in mat.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]


def image_to_np(img):
    """RGBA float32 array, shape (H, W, 4), row 0 = bottom (Blender convention)."""
    w, h = img.size
    arr = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(arr)
    return arr.reshape(h, w, 4)


def np_to_image(arr, img):
    h, w = arr.shape[:2]
    if tuple(img.size) != (w, h):
        img.scale(w, h)
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    img.update()


def save_np_png(arr, path, name='tmp_save'):
    """Save an (H, W, 3|4) float array (row 0 = bottom) as an sRGB PNG."""
    h, w = arr.shape[:2]
    if arr.shape[2] == 3:
        arr = np.concatenate([arr, np.ones((h, w, 1), dtype=np.float32)], axis=2)
    img = bpy.data.images.new(name, w, h, alpha=True)
    img.colorspace_settings.name = 'sRGB'
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    bpy.data.images.remove(img)


def mesh_islands(obj):
    """Vertex-connected islands. Returns list of dicts (faces, bbox in world space...)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    mw = obj.matrix_world
    seen = np.zeros(len(bm.faces), dtype=bool)
    islands = []
    for f in bm.faces:
        if seen[f.index]:
            continue
        stack = [f]
        seen[f.index] = True
        faces = []
        vset = set()
        area = 0.0
        while stack:
            g = stack.pop()
            faces.append(g.index)
            area += g.calc_area()
            for v in g.verts:
                vset.add(v.index)
                for h in v.link_faces:
                    if not seen[h.index]:
                        seen[h.index] = True
                        stack.append(h)
        pts = np.array([tuple(mw @ bm.verts[i].co) for i in vset], dtype=np.float64)
        islands.append({
            'faces': faces, 'verts': len(vset), 'area': area,
            'min': pts.min(axis=0), 'max': pts.max(axis=0), 'center': pts.mean(axis=0),
        })
    bm.free()
    islands.sort(key=lambda d: -len(d['faces']))
    return islands


def setup_flat_render(scene, res=800, bg=(0.25, 0.26, 0.28)):
    scene.render.engine = 'BLENDER_WORKBENCH'
    sh = scene.display.shading
    sh.light = 'FLAT'
    sh.color_type = 'TEXTURE'
    sh.show_backface_culling = False
    scene.display.render_aa = '8'
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = 'PNG'
    if scene.world is None:
        scene.world = bpy.data.worlds.new('W')
    scene.world.use_nodes = False
    scene.world.color = bg


def setup_lit_render(scene, res=800, bg=(0.25, 0.26, 0.28)):
    setup_flat_render(scene, res, bg)
    sh = scene.display.shading
    sh.light = 'STUDIO'
    sh.color_type = 'TEXTURE'
    sh.show_shadows = False
    sh.show_cavity = False
    sh.show_specular_highlight = False


def ensure_camera(scene):
    cam = scene.camera
    if cam is None:
        cd = bpy.data.cameras.new('Cam')
        cam = bpy.data.objects.new('Cam', cd)
        scene.collection.objects.link(cam)
        scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.clip_start = 0.01
    cam.data.clip_end = 100
    return cam


def render_view(scene, path, center, azim_deg, ortho_scale, elev_deg=0.0, dist=10.0):
    """azim 0 = looking at the model's front (camera on -Y in Blender space)."""
    cam = ensure_camera(scene)
    a = math.radians(azim_deg)
    e = math.radians(elev_deg)
    c = Vector(center)
    offs = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    cam.location = c + offs
    direction = (c - cam.location).normalized()
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    cam.data.ortho_scale = ortho_scale
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def load_png_np(path):
    img = bpy.data.images.load(path, check_existing=False)
    arr = image_to_np(img).copy()
    bpy.data.images.remove(img)
    return arr


def contact_sheet(paths, cols, out_path, pad=6, bg=(0.12, 0.12, 0.13)):
    tiles = [load_png_np(p) for p in paths]
    h, w = tiles[0].shape[:2]
    rows = int(math.ceil(len(tiles) / cols))
    H = rows * h + (rows + 1) * pad
    W = cols * w + (cols + 1) * pad
    sheet = np.ones((H, W, 4), dtype=np.float32)
    sheet[..., 0], sheet[..., 1], sheet[..., 2] = bg
    for i, t in enumerate(tiles):
        r = i // cols
        c = i % cols
        # row 0 of the array is the bottom of the image, so place rows top-down
        y0 = H - (r + 1) * (h + pad)
        x0 = pad + c * (w + pad)
        sheet[y0:y0 + h, x0:x0 + w, :] = t
    save_np_png(sheet, out_path, 'sheet')


def welded_islands(obj, dist=1e-5):
    """Islands after welding co-located vertices (UV seams no longer split the surface).
    Returns (islands, face_island) where face_island[i] = island index of original polygon i."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    layer = bm.faces.layers.int.new('orig_index')
    for f in bm.faces:
        f[layer] = f.index
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.faces.index_update()
    bm.verts.index_update()
    mw = obj.matrix_world
    n_orig = len(obj.data.polygons)
    face_island = np.full(n_orig, -1, dtype=np.int32)
    seen = np.zeros(len(bm.faces), dtype=bool)
    islands = []
    for f in bm.faces:
        if seen[f.index]:
            continue
        stack = [f]
        seen[f.index] = True
        faces = []
        vset = set()
        area = 0.0
        while stack:
            g = stack.pop()
            faces.append(g[layer])
            area += g.calc_area()
            for v in g.verts:
                vset.add(v.index)
                for h in v.link_faces:
                    if not seen[h.index]:
                        seen[h.index] = True
                        stack.append(h)
        pts = np.array([tuple(mw @ bm.verts[i].co) for i in vset], dtype=np.float64)
        islands.append({
            'faces': faces, 'verts': len(vset), 'area': area,
            'min': pts.min(axis=0), 'max': pts.max(axis=0), 'center': pts.mean(axis=0),
        })
    bm.free()
    islands.sort(key=lambda d: -len(d['faces']))
    for i, isl in enumerate(islands):
        face_island[np.array(isl['faces'], dtype=np.int64)] = i
    return islands, face_island


def rasterize_uv(obj, size, tol_px=0.75, max_poly=None):
    """Rasterise the mesh into UV space (polygons with index >= max_poly are skipped).
    Returns pos_map (size,size,3 float32, world space), tri_map (size,size int32, -1 = empty),
    tri_poly (loop-triangle -> polygon index). Row 0 = v=0 (matches Blender pixel rows)."""
    me = obj.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    tri_loops = np.empty(nt * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('loops', tri_loops)
    tri_verts = np.empty(nt * 3, dtype=np.int32)
    me.loop_triangles.foreach_get('vertices', tri_verts)
    tri_poly = np.empty(nt, dtype=np.int32)
    me.loop_triangles.foreach_get('polygon_index', tri_poly)
    co = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world, dtype=np.float32)
    co = co @ mw[:3, :3].T + mw[:3, 3]
    uv = np.empty(len(me.loops) * 2, dtype=np.float32)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    tri_uv = (uv[tri_loops].reshape(nt, 3, 2) * size).astype(np.float64)
    tri_pos = co[tri_verts].reshape(nt, 3, 3).astype(np.float32)

    pos_map = np.zeros((size, size, 3), dtype=np.float32)
    tri_map = np.full((size, size), -1, dtype=np.int32)
    for t in range(nt):
        if max_poly is not None and tri_poly[t] >= max_poly:
            continue
        (x0, y0), (x1, y1), (x2, y2) = tri_uv[t]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        minx = max(int(math.floor(min(x0, x1, x2) - 0.5 - tol_px)), 0)
        maxx = min(int(math.ceil(max(x0, x1, x2) - 0.5 + tol_px)), size - 1)
        miny = max(int(math.floor(min(y0, y1, y2) - 0.5 - tol_px)), 0)
        maxy = min(int(math.ceil(max(y0, y1, y2) - 0.5 + tol_px)), size - 1)
        if maxx < minx or maxy < miny:
            continue
        xs = np.arange(minx, maxx + 1, dtype=np.float64) + 0.5
        ys = np.arange(miny, maxy + 1, dtype=np.float64) + 0.5
        X, Y = np.meshgrid(xs, ys)
        w0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / den
        w1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / den
        w2 = 1.0 - w0 - w1
        ad = abs(den)
        l0 = math.hypot(x1 - x2, y1 - y2)   # edge opposite vertex 0
        l1 = math.hypot(x0 - x2, y0 - y2)
        l2 = math.hypot(x0 - x1, y0 - y1)
        inside = (w0 >= -tol_px * l0 / ad) & (w1 >= -tol_px * l1 / ad) & (w2 >= -tol_px * l2 / ad)
        if not inside.any():
            continue
        strict = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        sub_t = tri_map[miny:maxy + 1, minx:maxx + 1]
        # texels strictly inside always win; tolerance texels only fill empty spots
        write = strict | (inside & (sub_t < 0))
        if not write.any():
            continue
        p0, p1, p2 = tri_pos[t]
        sub_pos = (w0[..., None] * p0 + w1[..., None] * p1 + w2[..., None] * p2).astype(np.float32)
        pos_map[miny:maxy + 1, minx:maxx + 1][write] = sub_pos[write]
        sub_t[write] = t
    return pos_map, tri_map, tri_poly


def rasterize_tris(tri_px, tri_attr, size, tol_px=0.75):
    """Generic triangle rasteriser. tri_px (nt,3,2) pixel coords (y up = row index),
    tri_attr (nt,3,k) per-corner attributes. Returns attr_map (size,size,k) and tri_map."""
    nt = tri_px.shape[0]
    k = tri_attr.shape[2]
    amap = np.zeros((size, size, k), dtype=np.float32)
    tmap = np.full((size, size), -1, dtype=np.int32)
    tri_px = tri_px.astype(np.float64)
    for t in range(nt):
        (x0, y0), (x1, y1), (x2, y2) = tri_px[t]
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if abs(den) < 1e-9:
            continue
        minx = max(int(math.floor(min(x0, x1, x2) - 0.5 - tol_px)), 0)
        maxx = min(int(math.ceil(max(x0, x1, x2) - 0.5 + tol_px)), size - 1)
        miny = max(int(math.floor(min(y0, y1, y2) - 0.5 - tol_px)), 0)
        maxy = min(int(math.ceil(max(y0, y1, y2) - 0.5 + tol_px)), size - 1)
        if maxx < minx or maxy < miny:
            continue
        xs = np.arange(minx, maxx + 1, dtype=np.float64) + 0.5
        ys = np.arange(miny, maxy + 1, dtype=np.float64) + 0.5
        X, Y = np.meshgrid(xs, ys)
        w0 = ((y1 - y2) * (X - x2) + (x2 - x1) * (Y - y2)) / den
        w1 = ((y2 - y0) * (X - x2) + (x0 - x2) * (Y - y2)) / den
        w2 = 1.0 - w0 - w1
        ad = abs(den)
        l0 = math.hypot(x1 - x2, y1 - y2)
        l1 = math.hypot(x0 - x2, y0 - y2)
        l2 = math.hypot(x0 - x1, y0 - y1)
        inside = (w0 >= -tol_px * l0 / ad) & (w1 >= -tol_px * l1 / ad) & (w2 >= -tol_px * l2 / ad)
        if not inside.any():
            continue
        strict = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        sub_t = tmap[miny:maxy + 1, minx:maxx + 1]
        write = strict | (inside & (sub_t < 0))
        if not write.any():
            continue
        a0, a1, a2 = tri_attr[t]
        sub = (w0[..., None] * a0 + w1[..., None] * a1 + w2[..., None] * a2).astype(np.float32)
        amap[miny:maxy + 1, minx:maxx + 1][write] = sub[write]
        sub_t[write] = t
    return amap, tmap


def geodesic(nv, edges, lengths, seeds):
    """Dijkstra over the vertex graph. edges (ne,2) int, lengths (ne,), seeds iterable of vertex ids."""
    import heapq
    adj = [[] for _ in range(nv)]
    for (a, b), l in zip(edges.tolist(), lengths.tolist()):
        adj[a].append((b, l))
        adj[b].append((a, l))
    dist = np.full(nv, np.inf)
    heap = []
    for s in seeds:
        dist[s] = 0.0
        heap.append((0.0, int(s)))
    heapq.heapify(heap)
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        for v, l in adj[u]:
            nd = d + l
            if nd < dist[v]:
                dist[v] = nd
                heapq.heappush(heap, (nd, v))
    return dist


def vox_setup(Pts, vs, pad=6):
    org = Pts.min(axis=0) - vs * pad
    dims = (np.ceil((Pts.max(axis=0) - org) / vs).astype(np.int64) + pad + 1)
    return org, dims


def vox_flat(Pts, org, vs, dims):
    ijk = np.floor((Pts - org) / vs).astype(np.int64)
    for a in range(3):
        np.clip(ijk[:, a], 0, dims[a] - 1, out=ijk[:, a])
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


def field_fill(P_samples, values, P_query, vs, min_iter=4, max_iter=18, must_cover=None):
    """Normalised-convolution colour/scalar field: accumulate samples in voxels, blur until
    the query (or must_cover) points are covered, then sample trilinearly.
    values: (n,) or (n,c). Returns (sampled values at P_query, weight at P_query)."""
    allp = np.vstack([P_samples, P_query])
    org, dims = vox_setup(allp, vs)
    shape = tuple(int(d) for d in dims)
    ncell = int(np.prod(dims))
    fi = vox_flat(P_samples, org, vs, dims)
    vals = values if values.ndim == 2 else values[:, None]
    c = vals.shape[1]
    S = np.zeros((ncell, c))
    for ch in range(c):
        S[:, ch] = np.bincount(fi, weights=vals[:, ch], minlength=ncell)
    N = np.bincount(fi, minlength=ncell).astype(np.float64)
    S = S.reshape(shape + (c,))
    N = N.reshape(shape)
    cover = np.unique(vox_flat(P_query if must_cover is None else must_cover, org, vs, dims))
    for it in range(max_iter):
        S = box3(S) / 27.0
        N = box3(N) / 27.0
        if it + 1 >= min_iter and np.all(N.ravel()[cover] > 1e-7):
            break
    num = trilinear(S, P_query, org, vs, dims)
    den = trilinear(N, P_query, org, vs, dims)
    out = num / np.maximum(den, 1e-12)[:, None]
    return (out if values.ndim == 2 else out[:, 0]), den


def srgb_to_linear(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def downscale2(arr):
    """Average 2x2 blocks (H and W must be even)."""
    h, w = arr.shape[:2]
    return arr.reshape(h // 2, 2, w // 2, 2, -1).mean(axis=(1, 3))


def rgb_to_hsv_np(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = np.max(rgb[..., :3], axis=-1)
    mn = np.min(rgb[..., :3], axis=-1)
    d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-8
    rm = m & (mx == r)
    gm = m & (mx == g) & ~rm
    bm_ = m & ~rm & ~gm
    h[rm] = ((g[rm] - b[rm]) / d[rm]) % 6.0
    h[gm] = (b[gm] - r[gm]) / d[gm] + 2.0
    h[bm_] = (r[bm_] - g[bm_]) / d[bm_] + 4.0
    h = h / 6.0
    s = np.where(mx > 1e-8, d / np.maximum(mx, 1e-8), 0.0)
    return h, s, mx
