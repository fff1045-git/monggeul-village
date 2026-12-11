# -*- coding: utf-8 -*-
"""Meshy 등에서 받은 GLB 를 게임용으로 바꿔 등록한다.

  python tools/import_glb.py <원본.glb> <키> [--tris 40000] [--tex 1024] [--full] [--one-sided]

  키:  house | interior
       bed desk chair sofa table wardrobe dresser shelf nightstand      (가구)
       carrot turnip potato cabbage tomato strawberry grape plot_wood plot_stone   (채소·텃밭)
       apple pear orange                                                 (나무 열매)
       bard boat                                                         (바닷가 손님 이벤트: 음유시인 · 배, js/beach.js)

  하는 일
   1) 기본색 텍스처만 남기고 크기를 줄여 JPEG 로 다시 담는다 (노멀·러프니스 맵은 게임에서 쓰지 않는다)
   2) 삼각형이 너무 많으면 격자 군집화로 줄인다 (UV 유지)
   3) assets/<이름>.glb 와 file:// 실행용 assets/<이름>.js 를 쓰고 assets/manifest.js 에 등록한다
   4) 텃밭(plot_*)은 모델에 붙어 있는 작물 조각을 떼어 내 빈 텃밭으로 만들고, 작물이 있던 자리(심는 칸)와
      흙 높이를 manifest 의 plotFit 에 적는다. --full 을 주면 떼지 않은 원본을 <이름>_full 로 따로 등록한다(아이콘용).
"""
import sys, os, io, json, struct, base64
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import manifest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FURN = ['bed', 'desk', 'chair', 'sofa', 'table', 'wardrobe', 'dresser', 'shelf', 'nightstand']
CROPS = ['carrot', 'turnip', 'potato', 'cabbage', 'tomato', 'strawberry', 'grape', 'plot_wood', 'plot_stone', 'apple', 'pear', 'orange']
EVENT = ['bard', 'boat']        # 바닷가 손님 이벤트 — manifest 에 bard · boat 키로 등록한다 (G.assets.glb('bard'))
# 이웃집 · 텐트 안 (js/interior.js) — 방 · 텐트 껍데기와 소품. manifest 에 같은 키로 등록한다 (G.assets.glb('in_teatable'))
INTERIOR = ['in_ruru_room', 'in_bori_tent', 'in_plantstand', 'in_teatable', 'in_armchair', 'in_sleepbag', 'in_crate', 'in_lantern', 'in_backpack', 'in_stove', 'in_moka_mill', 'in_millstone', 'in_flour', 'in_breadtable', 'in_mushbasket']
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    data = open(path, 'rb').read()
    jl = struct.unpack_from('<I', data, 12)[0]
    j = json.loads(data[20:20 + jl].decode('utf8'))
    return j, data, 20 + jl + 8


def accessor(j, data, b0, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    dt, n = CT[a['componentType']], NC[a['type']]
    off = b0 + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0)
    if stride and stride != np.dtype(dt).itemsize * n:
        raw = np.frombuffer(data, dtype=np.uint8, count=stride * a['count'], offset=off).reshape(a['count'], stride)
        arr = raw[:, :np.dtype(dt).itemsize * n].copy().view(dt).reshape(a['count'], n)
    else:
        arr = np.frombuffer(data, dtype=dt, count=a['count'] * n, offset=off).reshape(a['count'], n)
    if a.get('normalized'):
        arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr


def decimate(P, N, UV, I, target):
    """격자 군집화: 같은 칸의 정점은 한 위치로 모으고, UV 가 멀리 떨어진 것끼리는 따로 둔다."""
    lo, hi = P.min(0), P.max(0)
    size = float((hi - lo).max())
    best = None
    lo_c, hi_c = 8, 512
    for _ in range(9):
        cells = (lo_c + hi_c) // 2
        cs = size / cells
        key = np.floor((P - lo) / cs).astype(np.int64)
        cid = key[:, 0] * 1048576 + key[:, 1] * 1024 + key[:, 2]
        _, cidx = np.unique(cid, return_inverse=True)
        cidx = cidx.ravel()
        t = cidx[I]
        ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
        n = int(ok.sum())
        best = (cells, cidx, ok)
        if n > target:
            hi_c = cells
        else:
            lo_c = cells
        if hi_c - lo_c <= 2:
            break
    cells, cidx, ok = best
    nc = cidx.max() + 1
    cpos = np.zeros((nc, 3)); cnt = np.zeros(nc)
    np.add.at(cpos, cidx, P); np.add.at(cnt, cidx, 1)
    cpos /= cnt[:, None]
    uvk = np.floor(UV * 96).astype(np.int64)
    sub = cidx.astype(np.int64) * 16384 + uvk[:, 0] * 128 + uvk[:, 1]
    _, vidx = np.unique(sub, return_inverse=True)
    vidx = vidx.ravel()
    nv = vidx.max() + 1
    P2 = np.zeros((nv, 3)); P2[vidx] = cpos[cidx]
    UV2 = np.zeros((nv, 2)); N2 = np.zeros((nv, 3)); c2 = np.zeros(nv)
    np.add.at(UV2, vidx, UV); np.add.at(N2, vidx, N); np.add.at(c2, vidx, 1)
    UV2 /= c2[:, None]
    N2 /= np.maximum(np.linalg.norm(N2, axis=1), 1e-9)[:, None]
    I2 = vidx[I][ok]
    _, uniq = np.unique(np.sort(I2, axis=1), axis=0, return_index=True)
    I2 = I2[np.sort(uniq)]
    used = np.zeros(nv, dtype=bool); used[I2.ravel()] = True
    remap = -np.ones(nv, dtype=np.int64); remap[used] = np.arange(used.sum())
    return P2[used], N2[used], UV2[used], remap[I2]


def repair_faces(P, N, I):
    """뒤집힌 면 바로잡기. Meshy 모델에는 감긴 방향(앞·뒤)이 저장된 법선과 반대인 삼각형이 섞여 있다(방 모델은 8%).
    그대로 두면 한쪽 면만 그릴 때는 구멍이 나고, 양쪽 면을 그리면 그 삼각형만 빛을 거꾸로 받아 어둡게 칠해진다.
      1) 감긴 방향이 법선과 반대인 삼각형은 순서를 뒤집어 법선 쪽이 앞이 되게 한다.
      2) 같은 자리에 같은 쪽을 보고 완전히 겹친 삼각형은 하나만 남긴다(서로 번갈아 보이지 않게).
    감긴 방향과 법선이 맞으면, 양면으로 그릴 때 어느 쪽에서 보든 빛을 바르게 받는다."""
    I = I.copy()
    a, b, c = P[I[:, 0]], P[I[:, 1]], P[I[:, 2]]
    g = np.cross(b - a, c - a)
    vn = N[I[:, 0]] + N[I[:, 1]] + N[I[:, 2]]
    flip = (g * vn).sum(1) < 0
    I[flip] = I[flip][:, [0, 2, 1]]
    g[flip] *= -1
    # 겹친 삼각형: 세 꼭짓점 자리가 같고(순서 무관) 보는 쪽도 같은 것
    vk = np.round(P / 1e-5).astype(np.int64)
    _, vid = np.unique(vk, axis=0, return_inverse=True)
    vid = vid.ravel()
    t = np.sort(vid[I], axis=1)
    q0, q1, q2 = P[np.take_along_axis(I, np.argsort(vid[I], axis=1), axis=1).T]
    side = (np.einsum('ij,ij->i', g, np.cross(q1 - q0, q2 - q0)) >= 0).astype(np.int64)
    _, first = np.unique(np.c_[t, side], axis=0, return_index=True)
    keep = np.sort(first)
    return I[keep], int(flip.sum()), int(len(I) - len(keep))


def repair_normals(P, N, UV, I, limit=0.25):
    """엉뚱한 법선 바로잡기. 삼각형의 세 꼭짓점 가운데 법선이 그 면과 딴 방향(75도 넘게 어긋남)을 보는 것이 있으면
    (예: 위를 보는 바닥 삼각형의 한 꼭짓점만 아래를 봄 — 그 면만 빛이 어둡게 번져 세모 얼룩이 된다)
    그 꼭짓점을 이 삼각형 몫으로 따로 떼어, 면이 보는 방향을 법선으로 준다."""
    a, b, c = P[I[:, 0]], P[I[:, 1]], P[I[:, 2]]
    g = np.cross(b - a, c - a)
    ln = np.linalg.norm(g, axis=1)
    ok = ln > 1e-14
    g = g / np.maximum(ln, 1e-14)[:, None]
    I = I.copy()
    addP, addN, addUV, n0, fixed = [], [], [], len(P), 0
    for k in range(3):
        bad = ok & ((N[I[:, k]] * g).sum(1) < limit)
        m = int(bad.sum())
        if not m:
            continue
        addP.append(P[I[bad, k]]); addUV.append(UV[I[bad, k]]); addN.append(g[bad])
        I[bad, k] = n0 + fixed + np.arange(m)
        fixed += m
    if fixed:
        P = np.concatenate([P] + addP); N = np.concatenate([N] + addN); UV = np.concatenate([UV] + addUV)
    return P, N, UV, I, fixed


def components(P, I):
    """위치가 같은 정점은 하나로 보고, 이어진 삼각형끼리 묶는다. 삼각형마다 묶음 번호를 돌려준다."""
    key = np.round(P * 20000).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    T = inv.ravel()[I]
    parent = np.arange(T.max() + 1)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for a, b, c in T:
        ra, rb = find(a), find(b)
        if ra != rb: parent[rb] = ra
        ra, rc = find(a), find(c)
        if ra != rc: parent[rc] = ra
    return np.array([find(v) for v in T[:, 0]])


def strip_plants(P, I):
    """텃밭 모델에서 틀·흙·다리만 남기고 작물 조각을 뺀다. (남길 삼각형, 심는 칸 정보)를 돌려준다."""
    roots = components(P, I)
    lo, hi = P.min(0), P.max(0)
    diag = float(np.linalg.norm(hi - lo))
    comps = []
    for r in np.unique(roots):
        sel = roots == r
        pts = P[I[sel].ravel()]
        a, b = pts.min(0), pts.max(0)
        comps.append({'sel': sel, 'size': float(np.linalg.norm(b - a)) / diag, 'min': a, 'max': b, 'n': int(sel.sum())})
    big = [c for c in comps if c['size'] >= 0.5]
    if not big:
        return np.ones(len(I), dtype=bool), None
    soil_top = min(c['max'][1] for c in big)
    margin = 0.09 * (hi[1] - lo[1])
    keep = np.zeros(len(I), dtype=bool)
    plants = []
    for c in comps:
        if c['size'] >= 0.5 or c['max'][1] < soil_top - margin:     # 틀·흙, 그리고 바닥의 다리
            keep |= c['sel']
        else:
            plants.append(c)
    if not plants:
        return keep, None
    # 작물 조각을 가까운 것끼리 묶어 심는 칸으로 삼는다
    rad = 0.13 * max(hi[0] - lo[0], hi[2] - lo[2])
    clusters = []
    for c in sorted(plants, key=lambda q: -q['n']):
        cx, cz = (c['min'][0] + c['max'][0]) / 2, (c['min'][2] + c['max'][2]) / 2
        for k in clusters:
            if np.hypot(k['x'] - cx, k['z'] - cz) < rad:
                w = k['n'] + c['n']
                k['x'] = (k['x'] * k['n'] + cx * c['n']) / w; k['z'] = (k['z'] * k['n'] + cz * c['n']) / w; k['n'] = w
                break
        else:
            clusters.append({'x': cx, 'z': cz, 'n': c['n']})
    merged = True
    while merged:                                   # 묶음끼리 너무 가까우면 한 칸으로 합친다
        merged = False
        for a in range(len(clusters)):
            for b in range(a + 1, len(clusters)):
                ka, kb = clusters[a], clusters[b]
                if np.hypot(ka['x'] - kb['x'], ka['z'] - kb['z']) < rad * 1.2:
                    w = ka['n'] + kb['n']
                    ka['x'] = (ka['x'] * ka['n'] + kb['x'] * kb['n']) / w; ka['z'] = (ka['z'] * ka['n'] + kb['z'] * kb['n']) / w; ka['n'] = w
                    clusters.pop(b); merged = True
                    break
            if merged:
                break
    clusters = [k for k in clusters if k['n'] >= 0.25 * max(q['n'] for q in clusters)]
    kept = P[np.unique(I[keep].ravel())]
    lo2, hi2 = kept.min(0), kept.max(0)
    ext = float((hi2 - lo2).max())
    cx0, cz0 = (lo2[0] + hi2[0]) / 2, (lo2[2] + hi2[2]) / 2
    slots, ys = [], []
    for k in sorted(clusters, key=lambda q: (round(q['z'] / rad), q['x'])):
        near = kept[np.hypot(kept[:, 0] - k['x'], kept[:, 2] - k['z']) < rad * 0.55]
        ys.append(float(near[:, 1].max()) if len(near) else soil_top)
        slots.append([round((k['x'] - cx0) / ext, 4), round((k['z'] - cz0) / ext, 4)])
    fit = {'w': round(float(hi2[0] - lo2[0]) / ext, 4), 'd': round(float(hi2[2] - lo2[2]) / ext, 4),
           'y': round((float(np.median(ys)) - float(lo2[1])) / ext, 4), 'slots': slots}
    return keep, fit


UPRIGHT = ['carrot', 'turnip']        # 흙에 꽂힌 모습으로 보이도록 똑바로 세울 것


def stand_up(P, N, UV, tex):
    """길쭉한 모델의 긴 축을 세로(+Y)로 세운다. 초록색(잎)이 많은 쪽이 위로 가게 한다."""
    c = P.mean(0)
    w, v = np.linalg.eigh(np.cov((P - c).T))
    axis = v[:, int(np.argmax(w))]
    if tex is not None:
        im = np.asarray(tex.convert('RGB'), dtype=np.float64)
        h, wd = im.shape[:2]
        px = im[np.clip((UV[:, 1] % 1.0 * h).astype(int), 0, h - 1), np.clip((UV[:, 0] % 1.0 * wd).astype(int), 0, wd - 1)]
        green = px[:, 1] - np.maximum(px[:, 0], px[:, 2])
        t = (P - c) @ axis
        if np.corrcoef(green, t)[0, 1] < 0:
            axis = -axis
    elif axis[1] < 0:
        axis = -axis
    up = np.array([0.0, 1.0, 0.0])
    k = np.cross(axis, up)
    sn, cs = np.linalg.norm(k), float(axis @ up)
    if sn < 1e-6:
        R = np.eye(3) if cs > 0 else np.diag([1.0, -1.0, -1.0])
    else:
        k /= sn
        K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
        R = np.eye(3) + sn * K + (1 - cs) * (K @ K)
    return (P - c) @ R.T + c, N @ R.T, float(np.degrees(np.arctan2(sn, cs)))


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    if len(sys.argv) < 3:
        print(__doc__); sys.exit(1)
    src, key = sys.argv[1], sys.argv[2]
    tris = int(sys.argv[sys.argv.index('--tris') + 1]) if '--tris' in sys.argv else (60000 if key in ('house', 'interior') else 40000 if key in ('in_ruru_room', 'in_bori_tent', 'in_moka_mill') else 20000 if key == 'bard' else 14000)
    tex = int(sys.argv[sys.argv.index('--tex') + 1]) if '--tex' in sys.argv else (2048 if key in ('house', 'interior', 'bard', 'in_ruru_room', 'in_bori_tent', 'in_moka_mill') else 1024)
    full = '--full' in sys.argv and key in ('plot_wood', 'plot_stone')
    one_sided = '--one-sided' in sys.argv
    name = key if key in ('house', 'interior') or key in INTERIOR else ('furn_' + key if key in FURN else 'evt_' + key if key in EVENT else 'veg_' + key)
    if full: name += '_full'
    plot_fit = None
    if key not in ['house', 'interior'] + FURN + CROPS + EVENT + INTERIOR:
        print('알 수 없는 키:', key); sys.exit(1)
    j, data, b0 = read_glb(src)

    chunks, views, accs, meshes_out, mats_out, imgs_out, texs_out = [], [], [], [], [], [], []

    def add_view(b, target=None):
        off = sum(len(c) for c in chunks)
        chunks.append(b + b'\x00' * ((-len(b)) % 4))
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(b)}
        if target: v['target'] = target
        views.append(v); return len(views) - 1

    def add_acc(arr, ctype, atype, target=None, minmax=False):
        a = {'bufferView': add_view(arr.tobytes(), target), 'componentType': ctype, 'count': int(arr.shape[0]), 'type': atype}
        if minmax: a['min'] = [float(q) for q in arr.min(0)]; a['max'] = [float(q) for q in arr.max(0)]
        accs.append(a); return len(accs) - 1

    img_cache = {}

    def image_index(src_img):
        if src_img in img_cache: return img_cache[src_img]
        im = j['images'][src_img]
        bv = j['bufferViews'][im['bufferView']]
        o = b0 + bv.get('byteOffset', 0)
        pil = Image.open(io.BytesIO(data[o:o + bv['byteLength']]))
        alpha = pil.mode in ('RGBA', 'LA') and np.asarray(pil.convert('RGBA'))[:, :, 3].min() < 250
        pil = pil.convert('RGBA' if alpha else 'RGB')
        if max(pil.size) > tex:
            pil = pil.resize((tex, tex), Image.LANCZOS)
        buf = io.BytesIO()
        if alpha: pil.save(buf, 'PNG', optimize=True); mime = 'image/png'
        else: pil.save(buf, 'JPEG', quality=88); mime = 'image/jpeg'
        imgs_out.append({'bufferView': add_view(buf.getvalue()), 'mimeType': mime})
        texs_out.append({'sampler': 0, 'source': len(imgs_out) - 1})
        img_cache[src_img] = len(texs_out) - 1
        return img_cache[src_img]

    mat_cache = {}

    def material_index(mi):
        if mi in mat_cache: return mat_cache[mi]
        m = (j.get('materials') or [{}])[mi] if mi is not None else {}
        pbr = m.get('pbrMetallicRoughness', {})
        # 양면 그리기는 원본 설정을 따른다(Meshy 는 양면). 뒤집힌 면을 바로잡아도 안쪽 면이 아예 없는 곳이 있어서
        # (방 모델의 창 옆 벽) 앞면만 그리면 구멍이 난다. 앞면만 그려도 되는 모델이면 --one-sided
        out = {'name': m.get('name', 'mat'), 'doubleSided': bool(m.get('doubleSided', False)) and not one_sided, 'pbrMetallicRoughness': {'metallicFactor': 0.0, 'roughnessFactor': 1.0}}
        if 'baseColorFactor' in pbr: out['pbrMetallicRoughness']['baseColorFactor'] = pbr['baseColorFactor']
        if 'baseColorTexture' in pbr:
            out['pbrMetallicRoughness']['baseColorTexture'] = {'index': image_index(j['textures'][pbr['baseColorTexture']['index']]['source'])}
        mats_out.append(out)
        mat_cache[mi] = len(mats_out) - 1
        return mat_cache[mi]

    total_in = total_out = 0
    fixed = [0, 0, 0]                   # 바로잡은 뒤집힌 삼각형 수, 지운 겹친 삼각형 수, 바로잡은 엉뚱한 법선(꼭짓점) 수
    prims_all = []
    # 노드 변환을 반영해 모든 메시를 하나의 좌표계로 굽는다
    def node_matrix(n):
        if 'matrix' in n: return np.array(n['matrix'], dtype=np.float64).reshape(4, 4).T
        T = np.eye(4); Rm = np.eye(4); S = np.eye(4)
        if 'translation' in n: T[:3, 3] = n['translation']
        if 'rotation' in n:
            x, y, z, w = n['rotation']
            Rm[:3, :3] = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
        if 'scale' in n: S[0, 0], S[1, 1], S[2, 2] = n['scale']
        return T @ Rm @ S

    def walk(ni, M):
        n = j['nodes'][ni]
        M2 = M @ node_matrix(n)
        if 'mesh' in n:
            for pr in j['meshes'][n['mesh']]['primitives']:
                prims_all.append((pr, M2))
        for c in n.get('children', []): walk(c, M2)

    for root in j['scenes'][j.get('scene', 0)]['nodes']: walk(root, np.eye(4))
    budget = max(1, len(prims_all))
    prims_out = []
    for pr, M in prims_all:
        at = pr['attributes']
        P = accessor(j, data, b0, at['POSITION']).astype(np.float64)
        P = (np.c_[P, np.ones(len(P))] @ M.T)[:, :3]
        N = accessor(j, data, b0, at['NORMAL']).astype(np.float64) if 'NORMAL' in at else np.tile([0.0, 1.0, 0.0], (len(P), 1))
        N = N @ np.linalg.inv(M[:3, :3])
        N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
        UV = accessor(j, data, b0, at['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in at else np.zeros((len(P), 2))
        I = accessor(j, data, b0, pr['indices']).astype(np.int64).reshape(-1, 3) if 'indices' in pr else np.arange(len(P)).reshape(-1, 3)
        total_in += len(I)
        if len(I) > tris // budget * 1.15:
            P, N, UV, I = decimate(P, N, UV, I, tris // budget)
        if key in UPRIGHT:
            tex_img = None
            try:
                mi = pr.get('material')
                ti = j['materials'][mi]['pbrMetallicRoughness']['baseColorTexture']['index']
                bv = j['bufferViews'][j['images'][j['textures'][ti]['source']]['bufferView']]
                o0 = b0 + bv.get('byteOffset', 0)
                tex_img = Image.open(io.BytesIO(data[o0:o0 + bv['byteLength']]))
            except Exception:
                tex_img = None
            P, N, tilt = stand_up(P, N, UV, tex_img)
            print('    기울기 %.1f도를 바로 세움' % tilt)
        if key in ('plot_wood', 'plot_stone') and not full:
            keep, fit = strip_plants(P, I)
            if fit:
                I = I[keep]
                used = np.unique(I.ravel())
                remap = -np.ones(len(P), dtype=np.int64); remap[used] = np.arange(len(used))
                P, N, UV, I = P[used], N[used], UV[used], remap[I]
                plot_fit = fit
        I, n_flip, n_dup = repair_faces(P, N, I)
        P, N, UV, I, n_nrm = repair_normals(P, N, UV, I)
        fixed[0] += n_flip; fixed[1] += n_dup; fixed[2] += n_nrm
        total_out += len(I)
        idx = I.astype(np.uint16 if len(P) < 65536 else np.uint32).ravel()
        prim = {'attributes': {'POSITION': add_acc(P.astype(np.float32), 5126, 'VEC3', 34962, True), 'NORMAL': add_acc(N.astype(np.float32), 5126, 'VEC3', 34962), 'TEXCOORD_0': add_acc(UV.astype(np.float32), 5126, 'VEC2', 34962)},
                'indices': add_acc(idx, 5123 if idx.dtype == np.uint16 else 5125, 'SCALAR', 34963), 'material': material_index(pr.get('material'))}
        prims_out.append(prim)

    gltf = {'asset': {'version': '2.0', 'generator': 'monggeul import_glb.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': name, 'mesh': 0}],
            'meshes': [{'name': name, 'primitives': prims_out}], 'materials': mats_out, 'accessors': accs, 'bufferViews': views, 'samplers': [{'magFilter': 9729, 'minFilter': 9987}]}
    if imgs_out: gltf['images'] = imgs_out; gltf['textures'] = texs_out
    binb = b''.join(chunks)
    gltf['buffers'] = [{'byteLength': len(binb)}]
    jb = json.dumps(gltf, separators=(',', ':')).encode('utf8'); jb += b' ' * ((-len(jb)) % 4)
    out = os.path.join(ROOT, 'assets', name + '.glb')
    with open(out, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(jb) + 8 + len(binb)))
        f.write(struct.pack('<I4s', len(jb), b'JSON')); f.write(jb)
        f.write(struct.pack('<I4s', len(binb), b'BIN\x00')); f.write(binb)
    with open(os.path.join(ROOT, 'assets', name + '.js'), 'w', encoding='utf-8') as f:
        f.write('window.G_EMBED=window.G_EMBED||{};window.G_EMBED["' + name + '"]="' + base64.b64encode(open(out, 'rb').read()).decode('ascii') + '";' + chr(10))
    if key in ('house', 'interior') or key in EVENT or key in INTERIOR: manifest.update(embed=name, **{key: name})
    elif key in FURN: manifest.update(embed=name, furniture={key: name})
    else:
        m = manifest.read(); m.setdefault('crops', {})[key + ('_full' if full else '')] = name
        extra = {}
        if plot_fit:
            pf = m.get('plotFit') or {}
            pf[key] = plot_fit
            extra['plotFit'] = pf
        manifest.update(embed=name, crops=m['crops'], **extra)
    print('%s: 삼각형 %d → %d (뒤집힌 면 %d개 · 엉뚱한 법선 %d개 바로잡음, 겹친 면 %d개 지움), 파일 %.1f MB → assets/%s.glb (+ .js), 매니페스트 등록 완료' % (key, total_in, total_out, fixed[0], fixed[2], fixed[1], os.path.getsize(out) / 1e6, name))
    if plot_fit: print('    심는 칸 %d곳, 흙 높이 %.3f, 크기 %.2f x %.2f (가장 긴 변 = 1)' % (len(plot_fit['slots']), plot_fit['y'], plot_fit['w'], plot_fit['d']))


if __name__ == '__main__':
    main()
