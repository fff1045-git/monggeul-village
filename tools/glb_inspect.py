# GLB 구조 확인 + 텍스처 미리보기 + 정사영 렌더 (작업용)
import sys, json, struct, io, os
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
import cv2

src = sys.argv[1]; out = sys.argv[2]
os.makedirs(out, exist_ok=True)
with open(src, 'rb') as f:
    data = f.read()
jl = struct.unpack_from('<I', data, 12)[0]
j = json.loads(data[20:20 + jl].decode('utf8'))
bin0 = 20 + jl + 8
def view(i):
    bv = j['bufferViews'][i]
    o = bin0 + bv.get('byteOffset', 0)
    return data[o:o + bv['byteLength']]
def acc(i):
    a = j['accessors'][i]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    arr = np.frombuffer(view(a['bufferView']), dtype=dt, count=a['count'] * n, offset=a.get('byteOffset', 0))
    return arr.reshape(-1, n) if n > 1 else arr
prim = j['meshes'][0]['primitives'][0]
P = acc(prim['attributes']['POSITION']).astype(np.float64)
N = acc(prim['attributes']['NORMAL']).astype(np.float64)
UV = acc(prim['attributes']['TEXCOORD_0']).astype(np.float64)
I = acc(prim['indices']).astype(np.int64).reshape(-1, 3)
print('verts', len(P), 'tris', len(I))
print('bbox', P.min(0), P.max(0))
print('uv range', UV.min(0), UV.max(0))
imgs = {}
for k, im in enumerate(j['images']):
    pil = Image.open(io.BytesIO(view(im['bufferView'])))
    print('image', im['name'], pil.size, pil.mode)
    imgs[im['name']] = pil
    pv = pil.convert('RGB'); pv.thumbnail((1024, 1024))
    pv.save(os.path.join(out, 'tex_' + im['name'] + '.jpg'), quality=88)
# 연결 성분 (위치 기준 용접)
key = np.round(P * 2000).astype(np.int64)
_, inv = np.unique(key, axis=0, return_inverse=True)
inv = inv.ravel()
parent = np.arange(inv.max() + 1)
def find(a):
    while parent[a] != a:
        parent[a] = parent[parent[a]]; a = parent[a]
    return a
for t in inv[I]:
    a, b, c = find(t[0]), find(t[1]), find(t[2])
    if a != b: parent[b] = a
    c = find(c); a = find(a)
    if a != c: parent[c] = a
root = np.array([find(a) for a in range(len(parent))])
comp = root[inv]
ids, cnt = np.unique(comp, return_counts=True)
print('components', len(ids))
for cid, c in sorted(zip(ids, cnt), key=lambda x: -x[1])[:12]:
    m = comp == cid
    print('  comp', cid, 'verts', c, 'min', np.round(P[m].min(0), 3), 'max', np.round(P[m].max(0), 3))
np.save(os.path.join(out, 'comp.npy'), comp)
# 정사영 렌더
tex = np.asarray(imgs['texture_0'].convert('RGB').resize((2048, 2048), Image.LANCZOS))
def render(axis_u, axis_v, axis_d, sign_u, name, S=900):
    lo, hi = P.min(0), P.max(0)
    ext = max(hi[axis_u] - lo[axis_u], hi[axis_v] - lo[axis_v]) * 1.06
    cu, cv_ = (hi[axis_u] + lo[axis_u]) / 2, (hi[axis_v] + lo[axis_v]) / 2
    X = ((P[:, axis_u] - cu) * sign_u / ext + 0.5) * S
    Y = (0.5 - (P[:, axis_v] - cv_) / ext) * S
    D = P[:, axis_d] * (1 if sign_u > 0 else -1) * (1 if axis_d == 2 else 1)
    img = np.full((S, S, 3), 235, np.uint8)
    cz = D[I].mean(1)
    order = np.argsort(cz)
    uvc = UV[I].mean(1)
    tx = np.clip((uvc[:, 0] * 2047).astype(int), 0, 2047); ty = np.clip((uvc[:, 1] * 2047).astype(int), 0, 2047)
    cols = tex[ty, tx]
    nrm = N[I].mean(1)
    for t in order:
        pts = np.stack([X[I[t]], Y[I[t]]], 1).astype(np.int32)
        c = cols[t]
        cv2.fillConvexPoly(img, pts, (int(c[0]), int(c[1]), int(c[2])), lineType=cv2.LINE_AA)
    # 눈금
    for g in np.arange(-1.0, 1.01, 0.1):
        xg = int(((g - cu) * sign_u / ext + 0.5) * S); yg = int((0.5 - (g - cv_) / ext) * S)
        if 0 <= xg < S: cv2.line(img, (xg, 0), (xg, S - 1), (120, 160, 255) if abs(g) > 1e-6 else (255, 60, 60), 1); cv2.putText(img, '%.1f' % g, (xg + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (60, 60, 200), 1)
        if 0 <= yg < S: cv2.line(img, (0, yg), (S - 1, yg), (120, 160, 255) if abs(g) > 1e-6 else (255, 60, 60), 1); cv2.putText(img, '%.1f' % g, (2, yg - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (60, 60, 200), 1)
    Image.fromarray(img).save(os.path.join(out, name))
render(0, 1, 2, 1, 'view_front_+z.png')    # +Z 쪽에서 본 모습 (x 오른쪽)
render(0, 1, 2, -1, 'view_back_-z.png')    # -Z 쪽에서
render(2, 1, 0, -1, 'view_side_+x.png')    # +X 쪽에서 (z가 왼쪽)
print('done')
