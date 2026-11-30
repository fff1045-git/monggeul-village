# -*- coding: utf-8 -*-
"""assets/manifest.js 관리: 게임이 어떤 3D 에셋(GLB)을 쓸 수 있는지 적어 둔다."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, 'assets', 'manifest.js')
NL = chr(10)


def read():
    if not os.path.exists(PATH):
        return {'player': None, 'house': None, 'interior': None, 'furniture': {}, 'embedded': []}
    s = open(PATH, encoding='utf-8').read()
    return json.loads(s[s.index('{'):s.rindex('}') + 1])


def update(embed=None, furniture=None, **keys):
    m = read()
    m.update(keys)
    if furniture:
        m.setdefault('furniture', {}).update(furniture)
    if embed and embed not in m.setdefault('embedded', []):
        m['embedded'].append(embed)
    with open(PATH, 'w', encoding='utf-8') as f:
        f.write('/* 자동 생성: 준비된 3D 에셋 목록 (tools/*.py 가 갱신) */' + NL)
        f.write('window.G_MANIFEST = ' + json.dumps(m, ensure_ascii=False, indent=2) + ';' + NL)
    return m
