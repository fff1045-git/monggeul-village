# -*- coding: utf-8 -*-
"""몽글마을 주인공 리깅
  assets/player.glb (Meshy 정적 메시, 얼룩 제거본)  →  assets/player_rigged.glb + assets/player_rigged.js

  1) 팔·다리·머리·새싹에 뼈대를 만들고 스킨 가중치를 계산한다.
  2) 리메시 과정에서 몸통에 붙어 버린 손, 서로 붙은 신발을 잘라 내고 구멍을 메운다.
  3) 눈 위치(깜빡임용)를 텍스처에서 찾아 extras 에 기록한다.
  4) 더블클릭(file://) 실행에서도 읽을 수 있도록 base64 를 담은 .js 를 함께 만든다.

  사용:  python tools/rig_player.py [--debug <폴더>]
"""
import sys, json, struct, io, os, base64
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'player.glb')
OUT = os.path.join(ROOT, 'assets', 'player_rigged.glb')
OUT_JS = os.path.join(ROOT, 'assets', 'player_rigged.js')
DEBUG = sys.argv[sys.argv.index('--debug') + 1] if '--debug' in sys.argv else None


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ GLB 읽기
data = open(SRC, 'rb').read()
jl = struct.unpack_from('<I', data, 12)[0]
J = json.loads(data[20:20 + jl].decode('utf8'))
B0 = 20 + jl + 8


def bview(i):
    bv = J['bufferViews'][i]
    o = B0 + bv.get('byteOffset', 0)
    return data[o:o + bv['byteLength']]


def acc(i):
    a = J['accessors'][i]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    arr = np.frombuffer(bview(a['bufferView']), dtype=dt, count=a['count'] * n, offset=a.get('byteOffset', 0))
    return arr.reshape(-1, n) if n > 1 else arr


prim = J['meshes'][0]['primitives'][0]
P = acc(prim['attributes']['POSITION']).astype(np.float64).copy()
N = acc(prim['attributes']['NORMAL']).astype(np.float64).copy()
UV = acc(prim['attributes']['TEXCOORD_0']).astype(np.float64).copy()
I = acc(prim['indices']).astype(np.int64).reshape(-1, 3).copy()
mat = J['materials'][prim['material']]
base_img_index = J['textures'][mat['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
base_img = J['images'][base_img_index]
base_bytes = bytes(bview(base_img['bufferView']))
print('source: verts', len(P), 'tris', len(I), 'bbox', P.min(0).round(3), P.max(0).round(3))

# 위치 기준 용접 id (UV 솔기로 갈라진 정점을 하나로 본다)
_, W = np.unique(np.round(P * 20000).astype(np.int64), axis=0, return_inverse=True)
W = W.ravel()
NW = W.max() + 1
Pw = np.zeros((NW, 3)); Nw = np.zeros((NW, 3)); cnt = np.zeros(NW)
np.add.at(Pw, W, P); np.add.at(Nw, W, N); np.add.at(cnt, W, 1)
Pw /= cnt[:, None]
Nw /= np.maximum(np.linalg.norm(Nw, axis=1), 1e-9)[:, None]

# ------------------------------------------------------------------ 뼈대 (모델 좌표, +Z 정면, +X 캐릭터의 왼쪽)
SH_L = np.array([0.150, 0.850, -0.020]); HAND_L = np.array([0.288, 0.530, -0.030])
SH_R = np.array([-0.160, 0.850, -0.020]); HAND_R = np.array([-0.312, 0.530, -0.030])
BONES = [  # name, parent, position
    ('root', -1, [0.0, 0.0, 0.0]),
    ('hips', 0, [0.0, 0.34, -0.015]),
    ('spine', 1, [0.0, 0.52, -0.015]),
    ('head', 2, [0.0, 0.895, -0.02]),
    ('armL', 2, SH_L.tolist()),
    ('armR', 2, SH_R.tolist()),
    ('legL', 1, [0.105, 0.295, -0.02]),
    ('legR', 1, [-0.125, 0.295, -0.02]),
    ('sprout1', 3, [0.040, 1.555, 0.050]),
    ('sprout2', 8, [0.085, 1.665, 0.035]),
    ('handL', 4, HAND_L.tolist()),
    ('handR', 5, HAND_R.tolist()),
]
BI = {b[0]: i for i, b in enumerate(BONES)}
BPOS = np.array([b[2] for b in BONES], dtype=np.float64)
BPAR = [b[1] for b in BONES]

# ------------------------------------------------------------------ 부위 분류 (용접 정점 기준)
BODY, ARM_L, ARM_R, LEG_L, LEG_R = 0, 1, 2, 3, 4
from PIL import Image
TEX = np.asarray(Image.open(io.BytesIO(base_bytes)).convert('RGB')).astype(np.float64)
TH, TW = TEX.shape[:2]
vcol = TEX[np.clip((UV[:, 1] * TH).astype(int), 0, TH - 1), np.clip((UV[:, 0] * TW).astype(int), 0, TW - 1)]
colw = np.zeros((NW, 3)); np.add.at(colw, W, vcol); colw /= cnt[:, None]
# 살색: 붉은 기가 강하고 파랑이 충분히 밝다 (초록 상의·주황 반바지와 구분)
is_skin = (colw[:, 0] > 168) & (colw[:, 2] > 96) & (colw[:, 0] - colw[:, 1] < 95) & (colw[:, 0] > colw[:, 1] + 12)


def arm_param(S, H):
    d = H - S
    return ((Pw - S) @ d) / (d @ d)


part = np.zeros(NW, dtype=np.int64)
tL = arm_param(SH_L, HAND_L); tR = arm_param(SH_R, HAND_R)
zone = (Pw[:, 1] > 0.405) & (Pw[:, 1] < 0.895)
part[is_skin & zone & (Pw[:, 0] > 0.105)] = ARM_L
part[is_skin & zone & (Pw[:, 0] < -0.105)] = ARM_R
rhL = float(np.median(np.linalg.norm(Pw[(part == ARM_L) & (Pw[:, 1] < 0.6)] - HAND_L, axis=1)))
rhR = float(np.median(np.linalg.norm(Pw[(part == ARM_R) & (Pw[:, 1] < 0.6)] - HAND_R, axis=1)))
print('arm verts L=%d R=%d  hand r L=%.3f R=%.3f' % ((part == ARM_L).sum(), (part == ARM_R).sum(), rhL, rhR))
leg_zone = (Pw[:, 1] < 0.262) & (part == BODY)
part[leg_zone & (Pw[:, 0] > -0.005)] = LEG_L
part[leg_zone & (Pw[:, 0] <= -0.005)] = LEG_R

# 이웃 다수결로 얼룩처럼 잘못 분류된 정점 정리
Iw = W[I]
edges = np.concatenate([Iw[:, [0, 1]], Iw[:, [1, 2]], Iw[:, [2, 0]]])
edges = np.concatenate([edges, edges[:, ::-1]])
order = np.argsort(edges[:, 0], kind='stable')
edges = edges[order]
starts = np.searchsorted(edges[:, 0], np.arange(NW + 1))
for _ in range(3):
    new = part.copy()
    for v in range(NW):
        nb = edges[starts[v]:starts[v + 1], 1]
        if len(nb) < 3:
            continue
        c = np.bincount(part[nb], minlength=5)
        best = int(c.argmax())
        if best != part[v] and c[best] >= 0.7 * len(nb):
            new[v] = best
    part = new
tA = np.where(part == ARM_L, tL, np.where(part == ARM_R, tR, 0.0))

# ------------------------------------------------------------------ 붙은 부분 잘라내기
tp = part[Iw]
keep = np.ones(len(I), dtype=bool)
for k in range(len(I)):
    s = set(tp[k].tolist())
    if len(s) == 1:
        continue
    if LEG_L in s and LEG_R in s:
        keep[k] = False
        continue
    arms = [a for a in (ARM_L, ARM_R) if a in s]
    if arms:
        tt = [tA[Iw[k][c]] for c in range(3) if tp[k][c] in arms]
        if min(tt) > 0.17:
            keep[k] = False
print('cut triangles:', int((~keep).sum()))
I = I[keep]
Iw = W[I]

# 작은 파편 제거
par = np.arange(NW)


def find(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


for a, b, c in Iw:
    ra, rb = find(a), find(b)
    if ra != rb: par[rb] = ra
    ra, rc = find(a), find(c)
    if ra != rc: par[rc] = ra
roots = np.array([find(v) for v in range(NW)])
tri_root = roots[Iw[:, 0]]
rid, rc_ = np.unique(tri_root, return_counts=True)
big = set(rid[rc_ >= 60].tolist())
frag = np.array([r not in big for r in tri_root])
print('components after cut:', [(int(r), int(c)) for r, c in zip(rid, rc_)], ' fragments removed tris:', int(frag.sum()))
I = I[~frag]
Iw = W[I]

# ------------------------------------------------------------------ 구멍 메우기
#  붙어 있던 면을 잘라 내면 팔 쪽·몸 쪽에 U자 모양 가장자리가 남는다.
#  같은 부위에 속한 가장자리(run)를 지퍼처럼 꿰매고, 남은 작은 구멍은 부채꼴로 막는다.
Wv = W.copy()                       # 정점 → 용접 id (새 정점 포함)
add_P, add_N, add_UV, add_W, add_I = [], [], [], [], []


def boundary_loops(I_all, Wv_all):
    Iw_ = Wv_all[I_all]
    ec, eo = {}, {}
    for k in range(len(I_all)):
        for c in range(3):
            a_, b_ = int(Iw_[k][c]), int(Iw_[k][(c + 1) % 3])
            if a_ == b_:
                continue
            key = (a_, b_) if a_ < b_ else (b_, a_)
            ec[key] = ec.get(key, 0) + 1
            eo[(a_, b_)] = (int(I_all[k][c]), int(I_all[k][(c + 1) % 3]))
    bnd_ = {}
    for (a_, b_), (va, vb) in eo.items():
        key = (a_, b_) if a_ < b_ else (b_, a_)
        if ec[key] == 1:
            bnd_.setdefault(a_, []).append((b_, va, vb))
    loops_, used_ = [], set()
    for a0 in list(bnd_.keys()):
        for (b0, va0, vb0) in bnd_[a0]:
            if (a0, b0) in used_:
                continue
            loop = []
            a_, b_, va, vb = a0, b0, va0, vb0
            while (a_, b_) not in used_ and len(loop) < 20000:
                used_.add((a_, b_))
                loop.append((a_, b_, va, vb))
                nxt = [e for e in bnd_.get(b_, []) if (b_, e[0]) not in used_]
                if not nxt:
                    break
                a_, (b_, va, vb) = b_, nxt[0]
            if len(loop) >= 3:
                loops_.append(loop)
    return loops_


def new_tri(pa, pb, pc, uva, uvb, uvc, wa_, wb_, wc_):
    n_ = np.cross(pb - pa, pc - pa)
    nl_ = np.linalg.norm(n_)
    n_ = n_ / nl_ if nl_ > 1e-12 else np.array([0.0, 1.0, 0.0])
    base = len(P) + len(add_P)
    for p_, uv_, w_ in ((pa, uva, wa_), (pb, uvb, wb_), (pc, uvc, wc_)):
        add_P.append(p_); add_N.append(n_); add_UV.append(uv_); add_W.append(w_)
    add_I.append([base, base + 1, base + 2])


# 몸 쪽 메움 면은 솔기 색(살색이 번진 텍셀) 대신 조금 안쪽의 옷 색을 쓴다
is_cloth = (colw[:, 1] >= colw[:, 0] - 4) | ((colw[:, 0] > 140) & (colw[:, 2] < 90) & (colw[:, 0] - colw[:, 1] > 36))
rep = np.zeros(NW, dtype=np.int64)
rep[W] = np.arange(len(W))


def donor_uv(w0):
    seen = {int(w0)}
    frontier = [int(w0)]
    for depth in range(1, 14):
        nxt = []
        for v in frontier:
            for u in edges[starts[v]:starts[v + 1], 1]:
                u = int(u)
                if u in seen or part[u] != BODY:
                    continue
                seen.add(u)
                nxt.append(u)
                if depth >= 3 and is_cloth[u]:
                    return UV[rep[u]]
        frontier = nxt
        if not frontier:
            break
    return UV[rep[w0]]


loops = boundary_loops(I, Wv)
print('boundary loops after cut:', [len(l) for l in loops])
for loop in loops:
    lab = [part[e[0]] if part[e[0]] == part[e[1]] else -1 for e in loop]
    n = len(loop)
    # 시작점을 run 경계로 돌린다
    st = 0
    for k in range(n):
        if lab[k] != lab[k - 1]:
            st = k
            break
    loop = loop[st:] + loop[:st]; lab = lab[st:] + lab[:st]
    k = 0
    while k < n:
        j = k
        while j < n and lab[j] == lab[k]:
            j += 1
        run = loop[k:j]
        if lab[k] >= 0 and len(run) >= 3:
            vs = [run[0][0]] + [e[1] for e in run]          # 용접 id v0..vn
            ov = [(e[2], e[3]) for e in run]                  # 각 변의 원본 정점 (va, vb)
            Lx, Rx = 0, len(vs) - 1
            while Rx - Lx > 1:
                va, vb = ov[Lx]                                # 변 v_L → v_{L+1}
                if lab[k] == BODY:
                    du = donor_uv(vs[Lx]); ua, ub, uc = du, du, du
                else:
                    ua, ub, uc = UV[vb], UV[va], UV[va]
                new_tri(P[vb], P[va], Pw[vs[Rx]], ua, ub, uc, vs[Lx + 1], vs[Lx], vs[Rx])
                Lx += 1
                if Rx - Lx > 1:
                    va, vb = ov[Rx - 1]                        # 변 v_{R-1} → v_R
                    if lab[k] == BODY:
                        du = donor_uv(vs[Rx]); ua, ub, uc = du, du, du
                    else:
                        ua, ub, uc = UV[vb], UV[va], UV[vb]
                    new_tri(P[vb], P[va], Pw[vs[Lx]], ua, ub, uc, vs[Rx], vs[Rx - 1], vs[Lx])
                    Rx -= 1
        k = j
if add_P:
    P = np.vstack([P, np.array(add_P)]); N = np.vstack([N, np.array(add_N)]); UV = np.vstack([UV, np.array(add_UV)])
    Wv = np.concatenate([Wv, np.array(add_W, dtype=np.int64)])
    I = np.vstack([I, np.array(add_I, dtype=np.int64)])
print('zipper triangles:', len(add_I))
# 남은 작은 구멍 → 부채꼴
add_P, add_N, add_UV, add_W, add_I = [], [], [], [], []
rest_loops = boundary_loops(I, Wv)
print('remaining loops:', [len(l) for l in rest_loops])
Pw2 = list(Pw)
part2 = list(part); tA2 = list(tA)
for loop in rest_loops:
    if len(loop) > 60:
        print('   (큰 구멍은 건너뜀)', len(loop))
        continue
    ids = np.array([e[0] for e in loop])
    cen = Pw[ids].mean(0)
    pid = int(np.bincount(part[ids], minlength=5).argmax())
    cw = len(Pw2)
    Pw2.append(cen); part2.append(pid); tA2.append(float(np.mean(tA[ids])))
    for (a_, b_, va, vb) in loop:
        new_tri(P[vb], P[va], cen, UV[vb], UV[va], UV[va], b_, a_, cw)
if add_P:
    P = np.vstack([P, np.array(add_P)]); N = np.vstack([N, np.array(add_N)]); UV = np.vstack([UV, np.array(add_UV)])
    Wv = np.concatenate([Wv, np.array(add_W, dtype=np.int64)])
    I = np.vstack([I, np.array(add_I, dtype=np.int64)])
part = np.array(part2); tA = np.array(tA2)
vpart = part[Wv]
vt = tA[Wv]
print('after cap: verts', len(P), 'tris', len(I), ' open edges left:', sum(len(l) for l in boundary_loops(I, Wv)))

# 쓰지 않는 정점 정리
usedv = np.zeros(len(P), dtype=bool)
usedv[I.ravel()] = True
remap = -np.ones(len(P), dtype=np.int64)
remap[usedv] = np.arange(usedv.sum())
P, N, UV, vpart, vt = P[usedv], N[usedv], UV[usedv], vpart[usedv], vt[usedv]
I = remap[I]

# ------------------------------------------------------------------ 스킨 가중치
nV = len(P)
Wt = np.zeros((nV, len(BONES)))
x, y, z = P[:, 0], P[:, 1], P[:, 2]
w_head = smoothstep(0.868, 0.915, y)
w_spine = (1 - w_head) * smoothstep(0.44, 0.54, y)
w_hips = 1 - w_head - w_spine
Wt[:, BI['head']] = w_head
Wt[:, BI['spine']] = w_spine
Wt[:, BI['hips']] = w_hips
# 다리: 반바지 아래쪽은 다리를 따라간다
for name, lx in (('legL', 0.105), ('legR', -0.125)):
    side = (x > -0.005) if name == 'legL' else (x <= -0.005)
    dh = np.hypot(x - lx, z + 0.02)
    wl = np.where(y < 0.235, 1.0, smoothstep(0.288, 0.235, y) * (1 - smoothstep(0.10, 0.145, dh)))
    wl = np.where(side, wl, 0.0)
    Wt *= (1 - wl)[:, None]
    Wt[:, BI[name]] += wl
# 팔: 어깨에서 부드럽게 이어진다
for name, pid in (('armL', ARM_L), ('armR', ARM_R)):
    wa = np.where(vpart == pid, smoothstep(-0.04, 0.20, vt), 0.0)
    keep_spine = (1 - wa)
    Wt *= keep_spine[:, None]
    Wt[:, BI[name]] += wa
# 새싹: 줄기 → 잎으로 갈수록 끝 뼈를 따른다
sb = BPOS[BI['sprout1']]
near_stem = np.hypot(x - sb[0], z - sb[2]) < 0.07
ws = np.where((y > 1.565) | ((y > 1.54) & near_stem & (np.abs(N[:, 1]) < 0.75)), smoothstep(1.552, 1.60, y), 0.0)
ws2 = ws * np.maximum(smoothstep(1.655, 1.72, y), smoothstep(0.10, 0.17, x))
Wt *= (1 - ws)[:, None]
Wt[:, BI['sprout1']] += ws - ws2
Wt[:, BI['sprout2']] += ws2
Wt /= Wt.sum(1, keepdims=True)
# 상위 4개
order4 = np.argsort(-Wt, axis=1)[:, :4]
w4 = np.take_along_axis(Wt, order4, axis=1)
w4 /= w4.sum(1, keepdims=True)
j4 = np.where(w4 > 0, order4, 0)

# ------------------------------------------------------------------ 눈 위치 찾기 (텍스처의 어두운 점)
extras = {'forward': '+Z', 'height': float(P[:, 1].max()), 'headTop': 1.56}
try:
    from PIL import Image
    tex = np.asarray(Image.open(io.BytesIO(base_bytes)).convert('RGB')).astype(np.float64)
    TH, TW = tex.shape[:2]
    cen3 = P[I].mean(1)
    face = (cen3[:, 2] > 0.2) & (cen3[:, 1] > 1.09) & (cen3[:, 1] < 1.228) & (np.abs(cen3[:, 0] + 0.025) < 0.19) & (np.abs(cen3[:, 0] + 0.025) > 0.06)
    pts, cols = [], []
    bary = [(1 / 3, 1 / 3, 1 / 3), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)]
    for k in np.where(face)[0]:
        for b in bary:
            p = P[I[k]].T @ np.array(b)
            uv = UV[I[k]].T @ np.array(b)
            cols.append(tex[min(TH - 1, int(uv[1] * TH)), min(TW - 1, int(uv[0] * TW))])
            pts.append(p)
    pts = np.array(pts); cols = np.array(cols)
    lum = cols @ np.array([0.3, 0.59, 0.11])
    dark = lum < 60
    eyes = []
    for sgn in (-1, 1):
        m = dark & (np.sign(pts[:, 0] + 0.025) == sgn)
        if m.sum() > 3:
            q = pts[m]
            x0, x1 = np.percentile(q[:, 0], [4, 96]); y0, y1 = np.percentile(q[:, 1], [3, 97])
            eyes.append({'c': [float((x0 + x1) / 2), float((y0 + y1) / 2), float(q[:, 2].max())], 'w': float(x1 - x0), 'h': float(y1 - y0)})
    skin = cols[(lum > 150) & (pts[:, 1] > 1.2)]
    extras['eyes'] = eyes
    if len(skin):
        extras['lid'] = [float(v) / 255 for v in np.median(skin, axis=0)]
    print('eyes:', json.dumps(eyes), 'lid', extras.get('lid'))
except Exception as e:  # 눈 찾기는 선택 사항
    print('eye detection skipped:', e)
extras['hands'] = {'L': HAND_L.tolist(), 'R': HAND_R.tolist(), 'rL': rhL, 'rR': rhR}

# ------------------------------------------------------------------ GLB 쓰기
chunks = []
views = []
accs = []


def add_view(b, target=None):
    off = sum(len(c) for c in chunks)
    pad = (-len(b)) % 4
    chunks.append(b + b'\x00' * pad)
    v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(b)}
    if target: v['target'] = target
    views.append(v)
    return len(views) - 1


def add_acc(arr, ctype, atype, target=None, minmax=False):
    v = add_view(arr.tobytes(), target)
    a = {'bufferView': v, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': atype}
    if minmax:
        a['min'] = [float(q) for q in arr.min(0)]; a['max'] = [float(q) for q in arr.max(0)]
    accs.append(a)
    return len(accs) - 1


a_pos = add_acc(P.astype(np.float32), 5126, 'VEC3', 34962, True)
a_nrm = add_acc(N.astype(np.float32), 5126, 'VEC3', 34962)
a_uv = add_acc(UV.astype(np.float32), 5126, 'VEC2', 34962)
a_j = add_acc(j4.astype(np.uint8), 5121, 'VEC4', 34962)
a_w = add_acc(w4.astype(np.float32), 5126, 'VEC4', 34962)
idx = I.astype(np.uint16 if len(P) < 65536 else np.uint32).ravel()
a_i = add_acc(idx, 5123 if idx.dtype == np.uint16 else 5125, 'SCALAR', 34963)
ibm = np.zeros((len(BONES), 16), dtype=np.float32)
for i in range(len(BONES)):
    m = np.eye(4, dtype=np.float32)
    m[:3, 3] = -BPOS[i]
    ibm[i] = m.T.ravel()  # column-major
a_ibm = add_acc(ibm, 5126, 'MAT4')
v_img = add_view(base_bytes)

nodes = [{'name': 'Sproutling', 'children': [1, 2]}, {'name': 'SproutlingMesh', 'mesh': 0, 'skin': 0}]
JOFF = len(nodes)
for i, (name, parent, pos) in enumerate(BONES):
    t = BPOS[i] - (BPOS[parent] if parent >= 0 else 0)
    nodes.append({'name': name, 'translation': [float(v) for v in t]})
for i, (name, parent, pos) in enumerate(BONES):
    if parent >= 0:
        nodes[JOFF + parent].setdefault('children', []).append(JOFF + i)
nodes[0]['extras'] = extras
gltf = {
    'asset': {'version': '2.0', 'generator': 'monggeul rig_player.py'},
    'scene': 0, 'scenes': [{'name': 'Scene', 'nodes': [0]}],
    'nodes': nodes,
    'meshes': [{'name': 'Sproutling', 'primitives': [{'attributes': {'POSITION': a_pos, 'NORMAL': a_nrm, 'TEXCOORD_0': a_uv, 'JOINTS_0': a_j, 'WEIGHTS_0': a_w}, 'indices': a_i, 'material': 0}]}],
    'skins': [{'joints': [JOFF + i for i in range(len(BONES))], 'inverseBindMatrices': a_ibm, 'skeleton': JOFF}],
    'materials': [{'name': 'Sproutling', 'doubleSided': False, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0.0, 'roughnessFactor': 1.0}}],
    'textures': [{'sampler': 0, 'source': 0}],
    'images': [{'bufferView': v_img, 'mimeType': base_img.get('mimeType', 'image/jpeg'), 'name': 'basecolor'}],
    'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
    'accessors': accs, 'bufferViews': views,
}
binb = b''.join(chunks)
gltf['buffers'] = [{'byteLength': len(binb)}]
jb = json.dumps(gltf, separators=(',', ':')).encode('utf8')
jb += b' ' * ((-len(jb)) % 4)
total = 12 + 8 + len(jb) + 8 + len(binb)
with open(OUT, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, total))
    f.write(struct.pack('<I4s', len(jb), b'JSON')); f.write(jb)
    f.write(struct.pack('<I4s', len(binb), b'BIN\x00')); f.write(binb)
with open(OUT_JS, 'w', encoding='utf-8') as f:
    f.write('/* 자동 생성: tools/rig_player.py (file:// 실행용 주인공 모델) */' + chr(10))
    f.write('window.G_EMBED=window.G_EMBED||{};window.G_EMBED["player_rigged"]="' + base64.b64encode(open(OUT, 'rb').read()).decode('ascii') + '";' + chr(10))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import manifest
manifest.update(player='player_rigged', embed='player_rigged')
print('wrote', OUT, total, 'bytes;', OUT_JS, os.path.getsize(OUT_JS), 'bytes')

# ------------------------------------------------------------------ 디버그 렌더 (가중치·포즈 확인)
if DEBUG:
    import cv2
    from PIL import Image
    os.makedirs(DEBUG, exist_ok=True)
    tex = TEX.astype(np.uint8)
    uvc = UV[I].mean(1)
    tcol = tex[np.clip((uvc[:, 1] * TH).astype(int), 0, TH - 1), np.clip((uvc[:, 0] * TW).astype(int), 0, TW - 1)]
    PAL = np.array([[90, 90, 90], [230, 190, 60], [120, 200, 120], [240, 150, 150], [80, 160, 255], [255, 120, 60], [170, 110, 230], [60, 200, 200], [40, 160, 60], [150, 230, 60], [0, 0, 0], [0, 0, 0]])
    wcol_v = (Wt[:, :, None] * PAL[None, :len(BONES), :]).sum(1)
    wcol = wcol_v[I].mean(1)

    def rot(axis, ang):
        c, s = np.cos(ang), np.sin(ang)
        if axis == 'x': return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
        if axis == 'y': return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

    def pose(rots):
        world = [None] * len(BONES)
        for i in range(len(BONES)):
            R = np.eye(3)
            for ax, ang in rots.get(BONES[i][0], []):
                R = R @ rot(ax, ang)
            L = np.eye(4); L[:3, :3] = R
            L[:3, 3] = BPOS[i] - (BPOS[BPAR[i]] if BPAR[i] >= 0 else 0)
            world[i] = L if BPAR[i] < 0 else world[BPAR[i]] @ L
        out = np.zeros_like(P)
        Ph = np.concatenate([P, np.ones((nV, 1))], 1)
        for i in range(len(BONES)):
            wi = Wt[:, i]
            if wi.max() <= 0: continue
            ib = np.eye(4); ib[:3, 3] = -BPOS[i]
            M = world[i] @ ib
            out += wi[:, None] * (Ph @ M.T)[:, :3]
        return out

    def render(Q, cols, view, name, S=720):
        if view == 'front': X, Y, D = Q[:, 0], Q[:, 1], Q[:, 2]
        elif view == 'side': X, Y, D = -Q[:, 2], Q[:, 1], Q[:, 0]
        elif view == 'back': X, Y, D = -Q[:, 0], Q[:, 1], -Q[:, 2]
        else: X, Y, D = Q[:, 0] * 0.8 - Q[:, 2] * 0.6, Q[:, 1], Q[:, 2] * 0.8 + Q[:, 0] * 0.6
        sc = S / 2.1
        px = (X * sc + S / 2); py = (S - 30 - Y * sc)
        img = np.full((S, S, 3), 236, np.uint8)
        od = np.argsort(D[I].mean(1))
        for t in od:
            pts = np.stack([px[I[t]], py[I[t]]], 1).astype(np.int32)
            c = cols[t]
            cv2.fillConvexPoly(img, pts, (int(c[0]), int(c[1]), int(c[2])), lineType=cv2.LINE_AA)
        return img

    rest = P
    walk = pose({'legL': [('x', -0.6)], 'legR': [('x', 0.6)], 'armL': [('x', 0.7)], 'armR': [('x', -0.7)], 'head': [('z', 0.12)], 'sprout1': [('z', -0.35)], 'sprout2': [('z', -0.3)], 'spine': [('x', 0.08)]})
    up = pose({'armL': [('z', 2.3)], 'armR': [('z', -2.3)], 'head': [('x', -0.25)], 'legL': [('z', 0.25)], 'legR': [('z', -0.25)]})
    reach = pose({'armL': [('x', -1.5)], 'armR': [('x', -1.5)], 'spine': [('x', 0.3)], 'head': [('y', 0.5)]})
    sheet = np.concatenate([
        np.concatenate([render(rest, wcol, 'front', ''), render(rest, wcol, 'side', ''), render(rest, wcol, 'back', ''), render(rest, wcol, 'q', '')], 1),
        np.concatenate([render(walk, tcol, 'front', ''), render(walk, tcol, 'side', ''), render(walk, tcol, 'back', ''), render(walk, tcol, 'q', '')], 1),
        np.concatenate([render(up, tcol, 'front', ''), render(up, tcol, 'side', ''), render(reach, tcol, 'side', ''), render(reach, tcol, 'q', '')], 1),
    ], 0)
    Image.fromarray(sheet).save(os.path.join(DEBUG, 'rig_check.jpg'), quality=88)
    side = pose({'armL': [('x', -1.2)], 'armR': [('x', 1.0)]})
    big = np.concatenate([render(side, tcol, 'side', '', 1100)[250:800, 250:850], render(side, tcol, 'q', '', 1100)[250:800, 250:850], render(pose({'armL': [('z', 1.2)], 'armR': [('z', -1.2)]}), tcol, 'front', '', 1100)[250:800, 250:850]], 1)
    Image.fromarray(big).save(os.path.join(DEBUG, 'rig_side.jpg'), quality=90)
    print('debug sheet written')
