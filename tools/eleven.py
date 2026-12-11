# -*- coding: utf-8 -*-
"""ElevenLabs 로 게임 효과음·음악을 만드는 도구.

    python tools/eleven.py sub                      구독 등급·남은 크레딧 확인
    python tools/eleven.py batch tools/audio_spec.json [--only 이름,이름] [--force]

API 키는 환경 변수 ELEVENLABS_API_KEY 에서만 읽고, 어디에도 출력·저장하지 않는다.
이미 있는 파일은 건너뛰므로(다시 만들려면 --force) 같은 소리에 크레딧을 두 번 쓰지 않는다.
"""
import concurrent.futures as cf
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = 'https://api.elevenlabs.io'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def key():
    k = os.environ.get('ELEVENLABS_API_KEY', '').strip()
    if not k:
        sys.exit('ELEVENLABS_API_KEY 환경 변수가 없습니다.')
    return k


def call(method, path, body=None, timeout=600):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method)
    req.add_header('xi-api-key', key())
    req.add_header('User-Agent', 'game-audio-tool/1.0')
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


def sub():
    st, _, raw = call('GET', '/v1/user/subscription', timeout=60)
    if st != 200:
        print('HTTP', st, raw[:400].decode('utf-8', 'replace'))
        return 1
    d = json.loads(raw)
    keep = ('tier', 'status', 'character_count', 'character_limit', 'next_character_count_reset_unix',
            'can_extend_character_limit', 'allowed_to_extend_character_limit', 'max_character_limit_extension',
            'billing_period', 'currency')
    out = {k: d.get(k) for k in keep if k in d}
    if 'character_count' in d and 'character_limit' in d:
        out['remaining'] = d['character_limit'] - d['character_count']
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


EXT = {'mp3': 'mp3', 'wav': 'wav', 'opu': 'opus', 'pcm': 'pcm'}


def make(item, out_dir, force):
    """한 항목을 만든다. formats 에 적힌 순서대로 시도해 처음 성공한 형식으로 저장한다."""
    name = item['name']
    kind = item['kind']
    formats = item.get('formats') or (['mp3_48000_320'] if kind in ('music', 'song') else ['wav_48000', 'pcm_48000', 'mp3_44100_192'])
    for fmt in formats:
        path = os.path.join(out_dir, name + '.' + EXT[fmt[:3]])
        if os.path.exists(path) and os.path.getsize(path) > 256 and not force:
            return name, 'skip', path, ''
    last = None
    for fmt in formats:
        path = os.path.join(out_dir, name + '.' + EXT[fmt[:3]])
        if kind == 'music':
            body = {'prompt': item['prompt'], 'music_length_ms': int(item['seconds'] * 1000),
                    'model_id': item.get('model', 'music_v2_5'), 'force_instrumental': True}
            url = '/v1/music?output_format=' + fmt
        elif kind == 'song':                      # 노래(가사 있음): 구성 계획(chunks: 가사 · 길이 · 스타일)을 그대로 보낸다
            body = {'composition_plan': item['plan'], 'model_id': item.get('model', 'music_v2')}
            if item.get('seed') is not None:
                body['seed'] = item['seed']
            url = '/v1/music?output_format=' + fmt
        else:
            body = {'text': item['prompt'], 'model_id': item.get('model', 'eleven_text_to_sound_v3'),
                    'prompt_influence': item.get('influence', 0.5), 'loop': bool(item.get('loop'))}
            if item.get('seconds'):
                body['duration_seconds'] = item['seconds']
            url = '/v1/sound-generation?output_format=' + fmt
        for attempt in range(4):
            st, hd, raw = call('POST', url, body)
            if st == 200 and len(raw) > 256:
                tmp = path + '.part'
                with open(tmp, 'wb') as f:
                    f.write(raw)
                os.replace(tmp, path)
                low = {k.lower(): v for k, v in hd.items()}
                info = ' '.join('%s=%s' % (k, low[k]) for k in ('character-cost', 'content-type') if k in low)
                return name, 'ok', path, fmt + ' ' + info
            last = (fmt, st, raw[:300].decode('utf-8', 'replace'))
            if st in (429, 500, 502, 503, 504):      # 동시 실행 한도·일시 오류 → 잠깐 쉬고 다시
                time.sleep(4 + attempt * 6)
                continue
            break                                     # 형식 문제 등 → 다음 형식으로
    return name, 'fail', last, ''


def batch(spec_path, only, force):
    spec = json.load(open(spec_path, encoding='utf-8'))
    out_dir = os.path.join(ROOT, spec.get('out', 'assets/audio_src'))
    os.makedirs(out_dir, exist_ok=True)
    items = [it for it in spec['items'] if not only or it['name'] in only]
    workers = int(spec.get('concurrency', 2))
    bad = 0
    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        for name, status, info, cost in ex.map(lambda it: make(it, out_dir, force), items):
            if status == 'ok':
                print('ok   %-14s %8d bytes  %s' % (name, os.path.getsize(info), cost), flush=True)
            elif status == 'skip':
                print('skip %-14s (이미 있음)' % name, flush=True)
            else:
                bad += 1
                print('FAIL %-14s %s' % (name, info), flush=True)
    return 1 if bad else 0


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    if a[0] == 'sub':
        sys.exit(sub())
    if a[0] == 'batch':
        only = None
        if '--only' in a:
            only = set(a[a.index('--only') + 1].split(','))
        sys.exit(batch(a[1], only, '--force' in a))
    sys.exit(__doc__)
