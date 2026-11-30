# -*- coding: utf-8 -*-
"""Meshy 에서 받은 묶음(assets/meshy_src/*.zip, *.glb)을 풀어 게임에 등록한다.

    python -I tools/import_meshy.py            전부
    python -I tools/import_meshy.py chair bed  일부만

  Meshy 가 붙인 모델 이름 → 게임 키 대응은 아래 NAMES 에 적는다.
  원본 GLB 는 assets/meshy_src/glb/<키>.glb 로 풀어 두고, tools/import_glb.py 로 변환·등록한다.
"""
import io
import os
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'meshy_src')
OUT = os.path.join(SRC, 'glb')
NAMES = {
    'Cozy_Blue_Chair': 'chair', 'Cozy_Wooden_Bed': 'bed', 'Wooden_Stool_with_Drawer': 'desk', 'Sage_Comfort_Sofa': 'sofa',
    'Wooden_Cloud_Stool': 'table', 'Sprout_Cabinet': 'wardrobe', 'Cozy_Blue_Dresser': 'dresser', 'Rounded_Wooden_Bookshelf': 'shelf',
    'Cozy_Wooden_Nightstand': 'nightstand',
    'Carrot_Mascot': 'carrot', 'Turnip_Sprout': 'turnip', 'Golden_Potato': 'potato', 'Green_Bloom': 'cabbage', 'Clay_Tomato': 'tomato',
    'Strawberry_Delight': 'strawberry', 'Glossy_Purple_Grapes': 'grape', 'Tiny_Garden_Tray': 'plot_wood', 'Garden_Harvest': 'plot_stone',
    'Glossy_Red_Apple': 'apple', 'Golden_Pear': 'pear', 'Sunlit_Tangerine': 'orange',
    'Cozy_Corner_Room': 'interior',
    'Sunlit_Cottage': 'house',
}
# 집 모델(Sunlit Cottage)에 맞춰 잰 치수: 가로폭 7.2 일 때의 집 좌표(x·z 는 모델 가운데가 0, y 는 바닥이 0, 앞 = +z).
# 모델을 다시 뽑으면 tools/glb_view.html 로 방향을 보고 이 값을 다시 재야 한다. js/props.js 와 js/world.js 가 읽는다.
HOUSE_FIT = {
    'width': 7.2, 'yaw': 0, 'y': -0.04,                    # y: 바닥 틈이 보이지 않게 살짝 묻는다
    'doorX': -1.78, 'front': 2.2,                          # 문 가운데 x, 문이 달린 벽의 z
    'box': [-0.08, -0.45, 3.33, 2.83],                     # 벽 충돌 상자: 가운데 x, z, 반너비, 반깊이
    'posts': [[-3.11, 2.72, 0.4], [-0.69, 2.79, 0.42]],    # 현관 기둥: x, z, 반지름
    'step': [-1.89, 2.85, 1.07, 0.67, 0.15],               # 현관 발판: 가운데 x, z, 반너비, 반깊이, 윗면 높이 (모델 윗면 0.14~0.16)
    # 밤 불빛을 덧댈 창 유리: 유리 면의 가운데, 바깥을 보는 방향, 유리 너비·높이.
    # 유리는 나무 틀·창살보다 0.06~0.1 들어가 있어서, 불빛 판을 유리 바로 앞(out)에 한 장(gap 0)으로 두면 틀과 창살이 알아서 가린다.
    'windows': [
        {'c': [1.345, 1.131, 2.085], 'n': [-0.005, -0.04, 0.999], 'w': 1.24, 'h': 0.65, 'gap': 0, 'out': 0.025},
        {'c': [-3.038, 1.218, 0.576], 'n': [-0.998, 0.05, -0.041], 'w': 1.40, 'h': 0.78, 'gap': 0, 'out': 0.025},
        {'c': [-2.811, 2.595, -0.16], 'n': [-0.991, 0.13, 0.018], 'w': 0.68, 'h': 0.58, 'gap': 0, 'out': 0.032},
    ],
    # 모델의 틈 메우기: 현관 지붕 끝과 본 지붕이 만나는 처마에 작은 틈이 있어 위에서 보면 벽이 세모꼴로 비친다.
    # 지붕 기울기(n)에 맞춘 작은 판(가운데 c, 너비 w, 높이 h)에 지붕 무늬(텍스처의 uv 주변)를 입혀 덮는다.
    'patches': [
        {'c': [0.30, 2.33, 2.20], 'n': [0.04, 0.82, 0.57], 'w': 0.62, 'h': 0.72, 'uv': [0.537, 0.731]},
    ],
}


def key_of(filename):
    base = os.path.basename(filename)
    if not base.lower().endswith('.glb') or not base.startswith('Meshy_AI_'):
        return None
    stem = base[len('Meshy_AI_'):]
    for name, key in NAMES.items():
        if stem.startswith(name + '_'):
            return key
    return None


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    only = set(sys.argv[1:])
    os.makedirs(OUT, exist_ok=True)
    found = {}
    # 받은 파일은 assets/meshy_src 바로 아래나 한 단계 아래 폴더(예: house/)에 둔다. glb/ 는 풀어 둔 결과라 보지 않는다
    files = []
    for f in sorted(os.listdir(SRC)):
        p = os.path.join(SRC, f)
        if os.path.isdir(p) and f != 'glb':
            files += [(g, os.path.join(p, g)) for g in sorted(os.listdir(p))]
        elif os.path.isfile(p):
            files.append((f, p))
    for f, p in files:
        if f.lower().endswith('.zip'):
            with zipfile.ZipFile(p) as z:
                for n in z.namelist():
                    k = key_of(n)
                    if k:                                  # 압축 안의 경로는 쓰지 않고, 우리가 정한 이름으로만 푼다
                        with open(os.path.join(OUT, k + '.glb'), 'wb') as o:
                            o.write(z.read(n))
                        found[k] = n.split('/')[-1]
        elif f.lower().endswith('.glb'):
            k = key_of(f)
            if k and k not in found:
                with open(p, 'rb') as i, open(os.path.join(OUT, k + '.glb'), 'wb') as o:
                    o.write(i.read())
                found[k] = f
    missing = [k for k in NAMES.values() if k not in found]
    print('풀어 둔 모델 %d개%s' % (len(found), (' / 없음: ' + ', '.join(missing)) if missing else ''))
    bad = 0
    for k in NAMES.values():
        if k not in found or (only and k not in only):
            continue
        r = subprocess.run([sys.executable, '-I', os.path.join(ROOT, 'tools', 'import_glb.py'), os.path.join(OUT, k + '.glb'), k],
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        out = r.stdout.decode('utf-8', 'replace').strip().splitlines()
        for line in (out[-2:] if (len(out) > 1 and out[-1].startswith('    ')) else out[-1:]):
            print('  ' + line)
        if not out:
            print('  (출력 없음)')
        bad += r.returncode != 0
        if k == 'house' and r.returncode == 0:             # 집은 잰 치수도 함께 적는다
            sys.path.insert(0, os.path.join(ROOT, 'tools'))
            import manifest
            manifest.update(houseFit=HOUSE_FIT)
            print('  houseFit 기록: 문 x %.2f, 창 %d곳' % (HOUSE_FIT['doorX'], len(HOUSE_FIT['windows'])))
        if k in ('plot_wood', 'plot_stone'):               # 아이콘·가게 진열용으로 작물이 달린 원본도 등록
            r2 = subprocess.run([sys.executable, '-I', os.path.join(ROOT, 'tools', 'import_glb.py'), os.path.join(OUT, k + '.glb'), k, '--full'],
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            o2 = r2.stdout.decode('utf-8', 'replace').strip().splitlines()
            print('  ' + (o2[-1] if o2 else '(출력 없음)'))
            bad += r2.returncode != 0
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
