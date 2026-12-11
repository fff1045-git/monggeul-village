# -*- coding: utf-8 -*-
"""몽글마을 — 캐릭터 목소리 (ElevenLabs eleven_v4)

대사 한 줄마다 실제 음성을 만들어 캐릭터별 묶음(assets/voice/<캐릭터>.js)으로 담는다.

    node tools/voice/lines.mjs                 대사 목록 뽑기 → tools/voice/lines.json  (chatter.js · life.js 에서)
    python tools/voice/voice.py gen            없는 줄만 음성 생성 → assets/voice_src/<캐릭터>/<지문>.mp3 + .json
    python tools/voice/voice.py check [--fix]  받아쓰기로 발음 검사 (--fix: 점수가 낮은 줄을 다시 뽑아 가장 나은 것으로)
    python tools/voice/voice.py gamecheck [--fix]  게임 속 소리(높이 · 빠르기 · 동물 마을 효과를 입힌 것)로 받아쓰기 검사
                                               (--fix: 알아듣기 어려운 줄만 새로 녹음해 가장 또렷한 것으로. check --fix 뒤, build 앞에)
    python tools/voice/voice.py build          다듬기(앞뒤 무음 제거 · 음량 통일) → assets/voice/<캐릭터>.js
    python tools/voice/voice.py all            gen · check --fix · build 를 차례로
    python tools/voice/voice.py probe <폴더> 이름=voice_id … [--text "문장"]…   배역 고르기용 시험 생성
    python tools/voice/voice.py report         줄 수 · 길이 · 검사 점수 요약

배역은 tools/voice/cast.json (캐릭터 → voice_id · stability). 대사를 고치면 lines → gen → check → build 를 다시 돌린다
(이미 만든 줄은 건너뛰므로 크레딧을 두 번 쓰지 않는다). 대사에서 빠진 줄의 음성은 build 가 묶음에서 뺀다.
cast.json 의 나머지 값:
    direction   녹음 때 앞에 붙이는 대괄호 연기 지시 (예: "[squeaky cartoon voice]"). 소리로 읽히지 않고 말투만 바꾼다.
                지시를 바꾸면 그 캐릭터의 assets/voice_src/<캐릭터> 폴더를 옮겨 두고 gen 을 다시 돌려야 새로 녹음한다.
    pitch       묶을 때 높이 배수 (음색도 함께 올라간다). 예전 게임 속 높이에 맞춘 값 — 높은 목소리는 YIN 으로 재야 옥타브를 헷갈리지 않는다.
    speed       묶을 때 말 빠르기 배수 (높이와 따로).
    bounce, dip 동물 마을 말투: 음절마다 높이를 ±bounce 반음 튀게 하고, 음절 사이 소리를 dip(0~1) 만큼 살짝 끊는다 (animalese()).
                build 만 다시 하면 되고 크레딧을 쓰지 않는다.
API 키는 환경 변수 ELEVENLABS_API_KEY 에서만 읽고, 어디에도 출력·저장하지 않는다.
"""
import base64
import concurrent.futures as cf
import difflib
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request

import numpy as np

API = 'https://api.elevenlabs.io'
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, 'assets', 'voice_src')
OUT = os.path.join(ROOT, 'assets', 'voice')
LINES_P = os.path.join(HERE, 'lines.json')
CAST_P = os.path.join(HERE, 'cast.json')
MODEL = 'eleven_v4'
MASTER_FMT = 'mp3_44100_192'
SR = 44100                                   # 원본과 같은 표본화 주파수로 다룬다 (다시 표본화하지 않는다)
_lock = threading.Lock()

try:
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass


# ---------------------------------------------------------------- HTTP
def key():
    k = os.environ.get('ELEVENLABS_API_KEY', '').strip()
    if not k:
        sys.exit('ELEVENLABS_API_KEY 환경 변수가 없습니다.')
    return k


def http(method, path, body=None, form=None, timeout=300):
    headers = {'xi-api-key': key(), 'User-Agent': 'game-audio-tool/1.0'}
    data = None
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    elif form is not None:
        bd = '----gv' + hashlib.md5(os.urandom(8)).hexdigest()
        parts = []
        for k, v in form.items():
            if isinstance(v, tuple):
                parts.append(('--%s\r\nContent-Disposition: form-data; name="%s"; filename="%s"\r\nContent-Type: %s\r\n\r\n' % (bd, k, v[0], v[2])).encode('utf-8') + v[1] + b'\r\n')
            else:
                parts.append(('--%s\r\nContent-Disposition: form-data; name="%s"\r\n\r\n%s\r\n' % (bd, k, v)).encode('utf-8'))
        data = b''.join(parts) + ('--%s--\r\n' % bd).encode('utf-8')
        headers['Content-Type'] = 'multipart/form-data; boundary=' + bd
    last = (0, b'')
    for attempt in range(5):
        req = urllib.request.Request(API + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            last = (e.code, e.read())
            if e.code in (429, 500, 502, 503, 504):          # 동시 실행 한도 · 일시 오류 → 잠깐 쉬고 다시
                time.sleep(3 + attempt * 5)
                continue
            return last
        except Exception as e:                                # 연결 끊김 등
            last = (0, str(e).encode('utf-8'))
            time.sleep(3 + attempt * 5)
    return last


# ---------------------------------------------------------------- 글 → 소리 내어 읽을 글
NATIVE = ['영', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉', '열']
SINO_D = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구']


def sino(n):
    if n == 0:
        return '영'
    out = ''
    for unit, name in ((1000, '천'), (100, '백'), (10, '십')):
        d = n // unit
        n %= unit
        if d:
            out += ('' if d == 1 else SINO_D[d]) + name
    return out + SINO_D[n]


def tts_text(t):
    """화면 글은 그대로 두고, 소리를 만들 때만 읽기 좋게 바꾼다 (숫자 · 기호)."""
    t = t.replace('♪', ' ').replace('Space', '스페이스')
    t = re.sub(r'\([A-Za-z0-9]{1,6}\)', '', t)                # 가방(I) 같은 글쇠 표시는 읽지 않는다
    t = re.sub(r'(\d+)\s*(개|마리|송이)', lambda m: (NATIVE[int(m.group(1))] if int(m.group(1)) <= 10 else sino(int(m.group(1)))) + ' ' + m.group(2), t)
    t = re.sub(r'(\d+)\s*코인', lambda m: sino(int(m.group(1))) + ' 코인', t)
    t = re.sub(r'\d+', lambda m: sino(int(m.group(0))), t)
    t = re.sub(r'\s+', ' ', t).strip()
    return t


def fid(speaker, text):
    return hashlib.sha1((speaker + '\n' + text).encode('utf-8')).hexdigest()[:12]


# ---------------------------------------------------------------- ElevenLabs
def tts(voice_id, text, stability=0.5, similarity=0.8, seed=None, model=MODEL, fmt=MASTER_FMT):
    body = {'text': text, 'model_id': model, 'language_code': 'ko', 'voice_settings': {'stability': stability, 'similarity_boost': similarity}}
    if seed is not None:
        body['seed'] = int(seed)
    st, raw = http('POST', '/v1/text-to-speech/%s/with-timestamps?output_format=%s' % (voice_id, fmt), body)
    if st != 200:
        raise RuntimeError('tts HTTP %s %s' % (st, raw[:300].decode('utf-8', 'replace')))
    d = json.loads(raw)
    al = d.get('alignment') or d.get('normalized_alignment') or None
    return base64.b64decode(d['audio_base64']), al


STT_MODEL = ['scribe_v3']


def stt(audio, name='a.mp3', mime='audio/mpeg'):
    for _ in range(3):
        st, raw = http('POST', '/v1/speech-to-text', form={'model_id': STT_MODEL[0], 'language_code': 'ko', 'tag_audio_events': 'false', 'file': (name, audio, mime)})
        if st == 200:
            return json.loads(raw).get('text', '')
        msg = raw[:300].decode('utf-8', 'replace')
        if st in (400, 422) and 'model' in msg.lower() and STT_MODEL[0] != 'scribe_v2':
            STT_MODEL[0] = 'scribe_v2' if STT_MODEL[0] == 'scribe_v3' else 'scribe_v1'
            continue
        raise RuntimeError('stt HTTP %s %s' % (st, msg))
    raise RuntimeError('stt 실패')


# ---------------------------------------------------------------- 소리 재기
def decode(audio, sr=SR):
    """mp3 등 → float32 모노."""
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-f', 'f32le', '-ac', '1', '-ar', str(sr), 'pipe:1'], input=audio, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError('ffmpeg: ' + p.stderr.decode('utf-8', 'replace')[:200])
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


def envelope(x, sr=SR, win=0.02):
    n = max(1, int(sr * win))
    k = len(x) // n
    if k == 0:
        return np.zeros(1)
    return np.sqrt(np.mean(x[:k * n].reshape(k, n) ** 2, axis=1) + 1e-12)


def speech_bounds(x, sr=SR, thr_db=-42.0):
    """말소리가 시작하고 끝나는 자리(초). 가장 큰 구간 기준 thr_db 보다 큰 곳."""
    e = envelope(x, sr, 0.01)
    ref = np.percentile(e, 95) if len(e) > 4 else e.max()
    thr = max(ref * 10 ** (thr_db / 20), 10 ** (-60 / 20))
    idx = np.nonzero(e > thr)[0]
    if len(idx) == 0:
        return 0.0, len(x) / sr
    return idx[0] * 0.01, (idx[-1] + 1) * 0.01


def active_rms_db(x, sr=SR):
    e = envelope(x, sr, 0.02)
    if len(e) == 0:
        return -99.0
    act = e[e > e.max() * 10 ** (-25 / 20)]
    return float(20 * np.log10(np.sqrt(np.mean(act ** 2)) + 1e-9)) if len(act) else -99.0


def f0_median(x, sr=SR):
    """목소리 높이(Hz) 중앙값 — 자기상관."""
    if sr != 16000:
        step = sr // 16000
        x = x[::step]
        sr = sr // step
    n, hop = int(sr * 0.04), int(sr * 0.01)
    lo, hi = int(sr / 500), int(sr / 65)
    e = envelope(x, sr, 0.04)
    gate = (e.max() if len(e) else 0) * 0.15
    f = []
    for i in range(0, len(x) - n, hop):
        fr = x[i:i + n]
        if np.sqrt(np.mean(fr ** 2)) < gate:
            continue
        fr = fr - fr.mean()
        ac = np.correlate(fr, fr, 'full')[n - 1:]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.5:
            f.append(sr / k)
    return float(np.median(f)) if len(f) >= 3 else 0.0


def norm_text(s):
    s = re.sub(r'\[[^\]]*\]|\([^)]*\)', '', s)
    return re.sub(r'[^0-9a-zA-Z가-힣]+', '', s).lower()


# 받아쓰기가 다르게 적지만 소리는 같은 것
SAME = [('스페이스', 'space')]


def score(want, got):
    a, b = norm_text(tts_text(want)), norm_text(tts_text(got))
    for x, y in SAME:
        a, b = a.replace(y, x), b.replace(y, x)
    if not a:
        return 1.0
    return round(difflib.SequenceMatcher(None, a, b).ratio(), 3)


# ---------------------------------------------------------------- probe: 배역 고르기용 시험 생성
def probe(a):
    out = a[0]
    os.makedirs(out, exist_ok=True)
    voices = [x.split('=', 1) for x in a[1:] if '=' in x and not x.startswith('--')]
    texts = [a[i + 1] for i, x in enumerate(a) if x == '--text']
    stab = float(a[a.index('--stability') + 1]) if '--stability' in a else 0.5
    rows = []
    for name, vid in voices:
        for j, t in enumerate(texts):
            try:
                audio, al = tts(vid, tts_text(t), stability=stab)
            except Exception as e:
                print('FAIL %s %s: %s' % (name, t, str(e)[:200]), flush=True)
                continue
            p = os.path.join(out, '%s_%d.mp3' % (name, j))
            open(p, 'wb').write(audio)
            x = decode(audio)
            s0, s1 = speech_bounds(x)
            try:
                got = stt(audio)
            except Exception as e:
                got = '(stt 실패: %s)' % str(e)[:80]
            row = {'voice': name, 'text': t, 'file': p, 'dur': round(len(x) / SR, 2), 'speech': [round(s0, 2), round(s1, 2)], 'rms': round(active_rms_db(x), 1),
                   'peak': round(float(20 * np.log10(np.abs(x).max() + 1e-9)), 1), 'f0': round(f0_median(x)), 'stt': got, 'score': score(t, got),
                   'align': (len(al['characters']) if al else None)}
            if al:
                row['al_chars'] = ''.join(al['characters'])
                row['al_end'] = round(al['character_end_times_seconds'][-1], 2)
                row['al'] = [round(v, 2) for v in al['character_start_times_seconds']]
            rows.append(row)
            print('%-10s f0 %3d Hz | %.2fs (말 %.2f~%.2f) | rms %5.1f peak %5.1f | %.2f | %s  →  %s' % (name, row['f0'], row['dur'], s0, s1, row['rms'], row['peak'], row['score'], t, got), flush=True)
    json.dump(rows, open(os.path.join(out, 'probe.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


# ---------------------------------------------------------------- 목록 · 파일
def load_cast():
    return json.load(open(CAST_P, encoding='utf-8'))


def jobs(only=None):
    """(캐릭터, 배역, 대사) 목록. 주인공 줄(me)은 남·여 두 배역에 모두 들어간다."""
    lines = json.load(open(LINES_P, encoding='utf-8'))
    out = []
    for who, c in load_cast().items():
        if only and who not in only:
            continue
        for t in lines.get(c.get('lines', who), []):
            out.append((who, c, t))
    return out


def paths(who, text):
    d = os.path.join(SRC, who)
    b = os.path.join(d, fid(who, text))
    return d, b + '.mp3', b + '.json'


def read_meta(p):
    try:
        return json.load(open(p, encoding='utf-8'))
    except Exception:
        return None


def write_meta(p, m):
    tmp = p + '.part'
    json.dump(m, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(tmp, p)


def make(who, c, text, attempt=0):
    """한 줄을 만든다 → (소리, 정보). attempt 가 다르면 다른 결과가 나온다.
    cast.json 의 direction(대괄호 연기 지시, 예: "[squeaky cartoon voice]")은 v4 가 읽지 않고 말투에만 반영한다 — 앞에 붙여 보낸다."""
    spoken = tts_text(text)
    direction = (c.get('direction') or '').strip()
    seed = (int(fid(who, text), 16) + attempt * 7919) % 2147483647
    audio, al = tts(c['voice_id'], (direction + ' ' + spoken) if direction else spoken, stability=c.get('stability', 0.5), similarity=c.get('similarity', 0.8), seed=seed)
    meta = {'who': who, 'text': text, 'spoken': spoken, 'direction': direction, 'voice_id': c['voice_id'], 'model': MODEL, 'stability': c.get('stability', 0.5), 'seed': seed, 'attempt': attempt}
    if al:
        meta['al'] = {'c': ''.join(al['characters']), 's': [round(v, 3) for v in al['character_start_times_seconds']], 'e': [round(v, 3) for v in al['character_end_times_seconds']]}
    return audio, meta


def save(who, text, audio, meta):
    d, mp3, js = paths(who, text)
    os.makedirs(d, exist_ok=True)
    tmp = mp3 + '.part'
    open(tmp, 'wb').write(audio)
    os.replace(tmp, mp3)
    write_meta(js, meta)


# ---------------------------------------------------------------- gen
def gen(a):
    only = set(a[a.index('--only') + 1].split(',')) if '--only' in a else None
    workers = int(a[a.index('--workers') + 1]) if '--workers' in a else 4
    todo = [(w, c, t) for w, c, t in jobs(only) if not (os.path.exists(paths(w, t)[1]) and os.path.exists(paths(w, t)[2]))]
    print('만들 줄 %d개 · %d자 (연기 지시 포함)' % (len(todo), sum(len(tts_text(t)) + (len(c.get('direction', '').strip()) + 1 if c.get('direction') else 0) for _, c, t in todo)), flush=True)
    if '--dry' in a or not todo:
        return 0
    done = [0, 0]

    def one(j):
        w, c, t = j
        try:
            audio, meta = make(w, c, t)
            save(w, t, audio, meta)
            ok = True
        except Exception as e:
            ok = False
            print('FAIL %s | %s | %s' % (w, t, str(e)[:200]), flush=True)
        with _lock:
            done[0 if ok else 1] += 1
            if (done[0] + done[1]) % 25 == 0:
                print('  %d / %d' % (done[0] + done[1], len(todo)), flush=True)

    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(one, todo))
    print('만듦 %d · 실패 %d' % (done[0], done[1]), flush=True)
    return 1 if done[1] else 0


# ---------------------------------------------------------------- check
CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ']
V_SAME = {'ㅐ': 'ㅔ', 'ㅒ': 'ㅖ', 'ㅙ': 'ㅞ', 'ㅚ': 'ㅞ'}
FINAL = {}
for _k, _v in (('ㄱㄲㅋㄳㄺ', 'ㄱ'), ('ㄴㄵㄶ', 'ㄴ'), ('ㄷㅅㅆㅈㅊㅌㅎ', 'ㄷ'), ('ㄹㄼㄽㄾㅀ', 'ㄹ'), ('ㅁㄻ', 'ㅁ'), ('ㅂㅍㅄㄿ', 'ㅂ'), ('ㅇ', 'ㅇ')):
    for _c in _k:
        FINAL[_c] = _v
INTERJ = set('하헤히호후흐흠음응아에오우암풉헉앗핫')          # 웃음 · 하품 · 한숨으로 연기되는 글자 (받아쓰기에 안 잡힌다)


def sound(s):
    """한글을 소리 나는 대로 자모로 푼다 (ㅐ=ㅔ, 받침은 대표 소리로, 다음 글자가 ㅇ 으로 시작하면 받침이 넘어간다).
    받아쓰기가 '메기'를 '맥이'로, '낚지'를 '낫지'로 적는 것처럼 소리는 같고 표기만 다른 것을 같게 보려는 것."""
    out = []
    for i, ch in enumerate(s):
        c = ord(ch) - 0xAC00
        if not 0 <= c <= 11171:
            out.append(ch)
            continue
        cho, jung, jong = c // 588, (c % 588) // 28, c % 28
        if CHO[cho] != 'ㅇ':
            out.append(CHO[cho])
        out.append(V_SAME.get(JUNG[jung], JUNG[jung]))
        if jong:
            nx = ord(s[i + 1]) - 0xAC00 if i + 1 < len(s) else -1
            if 0 <= nx <= 11171 and nx // 588 == 11 and JONG[jong] != 'ㅇ':
                out.append(JONG[jong][-1])
            else:
                out.append(FINAL.get(JONG[jong], JONG[jong]))
    return ''.join(out)


def judge(text, got, speech):
    """받아쓴 글과 길이로 판정 → (판정, 점수, 까닭). ok 맞음 · part 일부만 받아쓰임(들어 볼 것) · bad 다시 만들 것"""
    a, b = norm_text(tts_text(text)), norm_text(tts_text(got))
    for x, y in SAME:
        b = b.replace(y, x)
    ratio = round(difflib.SequenceMatcher(None, sound(a), sound(b), autojunk=False).ratio(), 3) if a else 1.0
    blocks = difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
    m = sum(x.size for x in blocks)
    hit = set()
    for x in blocks:
        hit.update(range(x.a, x.a + x.size))
    missing = [ch for i, ch in enumerate(a) if i not in hit]
    prec = m / len(b) if b else 0.0
    rec = m / len(a) if a else 1.0
    n = max(1, len(a))
    if speech > 1.6 + n * 0.5 or speech < min(0.25, 0.05 * n):
        return 'bad', ratio, 'dur'
    if ratio >= 0.86:
        return 'ok', ratio, ''
    if missing and all(ch in INTERJ for ch in missing) and len(b) - m <= 1:
        return 'ok', ratio, 'interj'                          # 빠진 글자가 모두 감탄사
    if len(a) <= 3:
        return ('part' if (b or speech > 0.2) else 'bad'), ratio, 'short'
    if prec >= 0.8 and rec >= 0.5:
        return 'part', ratio, 'partial'
    return 'bad', ratio, 'text'


def measure(audio):
    x = decode(audio)
    s0, s1 = speech_bounds(x)
    return {'dur': round(len(x) / SR, 3), 's0': round(s0, 3), 's1': round(s1, 3), 'rms': round(active_rms_db(x), 1),
            'peak': round(float(20 * np.log10(np.abs(x).max() + 1e-9)), 1), 'f0': round(f0_median(x))}


def check_one(w, c, t, fix, tries):
    d, mp3, js = paths(w, t)
    meta = read_meta(js)
    if not meta or not os.path.exists(mp3):
        return None
    if 'stt' not in meta:
        audio = open(mp3, 'rb').read()
        meta.update(measure(audio))
        meta['stt'] = stt(audio)
        meta['verdict'], meta['score'], meta['why'] = judge(t, meta['stt'], meta['s1'] - meta['s0'])
        write_meta(js, meta)
    else:                                                     # 받아쓴 글은 그대로 두고 판정만 다시 (판정 규칙을 고쳤을 때)
        v = judge(t, meta['stt'], meta['s1'] - meta['s0'])
        if [meta.get('verdict'), meta.get('score'), meta.get('why')] != list(v):
            meta['verdict'], meta['score'], meta['why'] = v
            write_meta(js, meta)
    if fix and meta['verdict'] == 'bad':
        rank = {'ok': 2, 'part': 1, 'bad': 0}
        best = (rank[meta['verdict']], meta['score'])
        for k in range(1, tries + 1):
            try:
                audio, m2 = make(w, c, t, attempt=meta.get('attempt', 0) + k)
                m2.update(measure(audio))
                m2['stt'] = stt(audio)
                m2['verdict'], m2['score'], m2['why'] = judge(t, m2['stt'], m2['s1'] - m2['s0'])
            except Exception as e:
                print('FAIL 다시 만들기 %s | %s | %s' % (w, t, str(e)[:160]), flush=True)
                continue
            if (rank[m2['verdict']], m2['score']) > best:
                best = (rank[m2['verdict']], m2['score'])
                save(w, t, audio, m2)
                meta = m2
            if meta['verdict'] == 'ok':
                break
    return meta


def check(a):
    only = set(a[a.index('--only') + 1].split(',')) if '--only' in a else None
    workers = int(a[a.index('--workers') + 1]) if '--workers' in a else 4
    tries = int(a[a.index('--tries') + 1]) if '--tries' in a else 3
    fix = '--fix' in a
    js_ = jobs(only)
    res = []

    def one(j):
        try:
            m = check_one(j[0], j[1], j[2], fix, tries)
        except Exception as e:
            print('FAIL 검사 %s | %s | %s' % (j[0], j[2], str(e)[:200]), flush=True)
            m = None
        with _lock:
            res.append((j, m))
            if len(res) % 50 == 0:
                print('  %d / %d' % (len(res), len(js_)), flush=True)

    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        list(ex.map(one, js_))
    cnt = {}
    for j, m in res:
        v = m['verdict'] if m else 'none'
        cnt[v] = cnt.get(v, 0) + 1
    print('검사 결과: ' + ' · '.join('%s %d' % kv for kv in sorted(cnt.items())), flush=True)
    for j, m in sorted(res, key=lambda r: (r[0][0], r[0][2])):
        if m and m['verdict'] != 'ok':
            print('%-4s %-6s %.2f %-7s %.2fs | %s  →  %s' % (m['verdict'], j[0], m['score'], m.get('why', ''), m['s1'] - m['s0'], j[2], m['stt']), flush=True)
    return 0


# ---------------------------------------------------------------- build
def char_times(display, al, offset, dur):
    """화면 글 한 글자마다 말이 시작되는 때(1/100초, 다듬은 소리 기준). 받은 정렬 정보의 글자와 화면 글을 맞춘다."""
    n = len(display)
    if not al or not al.get('c') or len(al['c']) != len(al['s']):
        return [int(round(100 * dur * i / max(1, n))) for i in range(n)]
    src, st = al['c'], al['s']
    out = [None] * n
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, display, src, autojunk=False).get_opcodes():
        if tag == 'equal':
            for k in range(i2 - i1):
                out[i1 + k] = st[j1 + k]
        elif i2 > i1:                                     # 화면에만 있는 글자(숫자 · 기호): 그 자리의 소리 구간에 고르게 나눈다
            t0 = st[j1] if j1 < len(st) else (al['e'][-1] if al.get('e') else dur)
            t1 = st[j2] if j2 < len(st) else (al['e'][-1] if al.get('e') else dur)
            for k in range(i2 - i1):
                out[i1 + k] = t0 + (t1 - t0) * k / (i2 - i1)
    last = 0.0
    res = []
    for v in out:
        v = last if v is None else max(last, v - offset)
        v = min(max(0.0, v), dur)
        last = v
        res.append(int(round(v * 100)))
    return res


def restyle(y, pitch, speed):
    """목소리를 어리고 귀엽게 바꾼다 (사용자: "목소리가 너무 어른이다 … 아이들 목소리 느낌으로", 2026-11-30).
    pitch: 높이 배수 — 테이프를 빨리 돌리듯 음색(성도 길이)도 함께 올라가 작은 아이 · 동물 캐릭터처럼 들린다.
    speed: 말 빠르기 배수 — 재잘재잘 빠르게. 높이와 따로 정한다 (모자라는 만큼만 atempo 로 늘이거나 줄인다).
    원본(assets/voice_src)은 그대로 두고 묶음을 만들 때만 적용하므로, cast.json 의 숫자를 고쳐 build 만 다시 하면 된다."""
    if abs(pitch - 1) < 1e-3 and abs(speed - 1) < 1e-3:
        return y
    f = []
    if abs(pitch - 1) >= 1e-3:
        f += ['asetrate=%d' % round(SR * pitch), 'aresample=%d:resampler=soxr:precision=28' % SR]
    t = speed / pitch
    if abs(t - 1) >= 1e-3:
        f.append('atempo=%.5f' % t)
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0', '-af', ','.join(f), '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1'],
                       input=np.asarray(y, dtype=np.float32).tobytes(), capture_output=True)
    if p.returncode != 0 or len(p.stdout) < 400:
        raise RuntimeError('ffmpeg(restyle): ' + p.stderr.decode('utf-8', 'replace')[:200])
    return np.frombuffer(p.stdout, dtype=np.float32).copy()


def is_syl(ch):
    return '가' <= ch <= '힣'


def animalese(y, syl_starts, bounce, dip, seed):
    """동물 마을 말투 (사용자: "더 동물의 숲 목소리 느낌 나게", 2026-12-10).
    글자(음절)마다 높이를 살짝 다르게 하고(bounce: 위아래 반음 폭) 글자 사이를 살짝 끊어(dip: 0~1, 소리를 줄이는 깊이)
    재잘재잘 통통 튀는 느낌을 낸다. 높이는 테이프를 조금 빠르게 · 느리게 돌리듯 바꾸고(그 글자 길이도 따라 바뀐다)
    바뀌는 곳은 25 ms 에 걸쳐 부드럽게 잇는다.
    y: 다듬은 소리(원래 빠르기), syl_starts: 음절이 시작하는 시각(초, y 기준, 오름차순).
    돌려주는 값: (새 소리, 시각 바꾸기 함수 t_in초 → t_out초)"""
    n = len(y)
    ident = (y, lambda t: t)
    if n < SR * 0.1 or (bounce <= 0 and dip <= 0) or len(syl_starts) < 2:
        return ident
    rng = np.random.RandomState(seed % (2 ** 31 - 1))
    semi = np.zeros(n)
    prev = 0.0
    bounds = [int(round(s * SR)) for s in syl_starts] + [n]
    for k in range(len(syl_starts)):
        a, b = max(0, bounds[k]), min(n, bounds[k + 1])
        if b <= a:
            continue
        j = rng.uniform(-bounce, bounce)
        if abs(j - prev) < bounce * 0.6:                    # 이웃 글자와 너무 비슷하면 반대쪽으로 (밋밋하게 이어지지 않게)
            j = -np.sign(prev or 1) * rng.uniform(bounce * 0.4, bounce)
        semi[a:b] = j
        prev = j
    if bounds[0] > 0:
        semi[:bounds[0]] = semi[bounds[0]]
    w = max(3, int(0.025 * SR))
    semi = np.convolve(semi, np.ones(w) / w, mode='same')       # 높이가 바뀌는 곳을 부드럽게
    r = 2 ** (semi / 12)                                          # 읽는 빠르기 (1 = 그대로)
    tau = np.concatenate([[0.0], np.cumsum(1.0 / r)])[:n]          # 원래 표본 i 가 나오는 새 시각(표본)
    m = int(tau[-1])
    pos = np.interp(np.arange(m), tau, np.arange(n))              # 새 표본 m 이 읽을 원래 위치
    # 2배로 늘린 뒤 선형으로 읽는다 (빠르게 읽는 쪽의 겹침을 막으려고 가볍게 거른다)
    from scipy.signal import resample_poly
    y2 = resample_poly(np.asarray(y, dtype=np.float64), 2, 1)
    out = np.interp(pos * 2, np.arange(len(y2)), y2)
    if dip > 0:                                                    # 글자 사이를 살짝 끊는다 (40 ms 동안 소리를 줄였다 올린다)
        env = np.ones(m)
        hw = int(0.02 * SR)
        win = 1 - dip * 0.5 * (1 + np.cos(np.linspace(-np.pi, np.pi, 2 * hw)))
        for s in syl_starts[1:]:
            c = int(np.interp(s * SR, np.arange(n), tau)) - int(0.008 * SR)
            a, b = c - hw, c + hw
            if a < 0 or b > m:
                continue
            env[a:b] = np.minimum(env[a:b], win)
        out = out * env
    warp = lambda t: float(np.interp(t * SR, np.arange(n), tau)) / SR
    return out.astype(np.float32), warp


def process(audio, meta, text, c):
    x = decode(audio)
    s0, s1 = speech_bounds(x)
    i0, i1 = max(0, int((s0 - 0.02) * SR)), min(len(x), int((s1 + 0.08) * SR))
    y = x[i0:i1].astype(np.float64)
    g = 10 ** ((c.get('level', -20.0) - active_rms_db(y.astype(np.float32))) / 20)
    y = y * min(g, 10 ** (18 / 20))
    lim = 10 ** (-1.5 / 20)                               # 넘치는 봉우리만 부드럽게 누른다
    over = np.abs(y) > lim * 0.8
    if over.any():
        k = lim * 0.8
        y[over] = np.sign(y[over]) * (k + (lim - k) * np.tanh((np.abs(y[over]) - k) / (lim - k)))
    fi, fo = int(0.004 * SR), int(0.03 * SR)
    if len(y) > fi + fo:
        y[:fi] *= np.linspace(0, 1, fi)
        y[-fo:] *= np.linspace(1, 0, fo)
    nat = len(y) / SR                                      # 바꾸기 전(원래 빠르기) 길이
    times = char_times(text, meta.get('al'), i0 / SR, nat)
    speed = float(c.get('speed', 1.0))
    # 동물 마을 말투: 음절마다 높이를 튀게 하고 사이를 살짝 끊는다 (cast.json 의 bounce · dip). 글자 시각도 같이 옮긴다
    bounce, dip = float(c.get('bounce', 0)), float(c.get('dip', 0))
    if bounce > 0 or dip > 0:
        syl = []
        for i, ch in enumerate(text):
            if is_syl(ch):
                s = times[i] / 100.0
                if not syl or s > syl[-1] + 0.03:
                    syl.append(s)
        y2, warp = animalese(y, syl, bounce, dip, int(fid(meta.get('who', ''), text), 16))
        rho = len(y2) / max(1, len(y))
        times = [int(round(warp(t / 100.0) * 100)) for t in times]
        y = np.asarray(y2, dtype=np.float64)
        speed = speed * rho                                # 전체 길이는 예전 빠르기 기준 그대로 맞춘다
    y = restyle(y, float(c.get('pitch', 1.0)), speed).astype(np.float64)
    pk = np.abs(y).max() if len(y) else 0
    if pk > lim:                                           # 바꾼 뒤 봉우리가 넘치면 전체를 살짝 줄인다
        y *= lim / pk
    dur = len(y) / SR
    times = [min(int(round(t / speed)), int(dur * 100)) for t in times]      # 글자 타이밍도 빠르기에 맞춘다
    e = envelope(y.astype(np.float32), SR, 0.05)
    ref = np.percentile(e, 92) if len(e) > 3 else (e.max() if len(e) else 1)
    env = ''.join(str(int(min(9, round(9 * min(1.0, (v / (ref + 1e-9)) ** 0.6))))) for v in e)
    return y.astype(np.float32), dur, times, env


def encode(y, q):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0', '-ar', str(q['sr']), '-ac', '1', '-c:a', 'libmp3lame'] + q['args'] +
                       ['-id3v2_version', '0', '-write_id3v1', '0', '-f', 'mp3', 'pipe:1'], input=y.tobytes(), capture_output=True)
    if p.returncode != 0 or len(p.stdout) < 100:
        raise RuntimeError('ffmpeg: ' + p.stderr.decode('utf-8', 'replace')[:200])
    return p.stdout


# 게임에 담는 형식: MP3 44.1 kHz 모노 VBR -q:a 2 (≈ 103 kbps, 묶음 전체 약 18.6 MB) — 사용자가 "음질 높여 줘"(2026-11-30)
#   원본(192 kbps)은 16 kHz 위에 소리가 없다. 이 설정은 모든 대역을 ±0.2 dB 안으로 지킨다 (SNR 31 dB).
#   예전 설정 24 kHz -q:a 6 (≈ 48 kbps, 8.4 MB)은 12 kHz 위가 20 dB 깎였다. 용량이 급하면 32 kHz -q:a 3 (≈ 87 kbps, 15.7 MB)도 대역은 그대로 지킨다.
QUALITY = {'sr': 44100, 'args': ['-q:a', '2']}


def build(a):
    only = set(a[a.index('--only') + 1].split(',')) if '--only' in a else None
    out_dir = a[a.index('--out') + 1] if '--out' in a else OUT      # --out <폴더>: 다른 곳에 만들어 보고 옮길 때
    cast = load_cast()
    os.makedirs(out_dir, exist_ok=True)
    by = {}
    for w, c, t in jobs(only):
        by.setdefault(w, []).append(t)
    tot_b, tot_s, tot_n = 0, 0.0, 0
    for w, texts in by.items():
        c = cast[w]

        def one(t):
            d, mp3, js = paths(w, t)
            meta = read_meta(js)
            if not meta or not os.path.exists(mp3):
                return t, None
            if meta.get('verdict') == 'bad' and '--with-bad' not in a:
                return t, None
            y, dur, times, env = process(open(mp3, 'rb').read(), meta, t, c)
            return t, (encode(y, QUALITY), dur, times, env)

        with cf.ThreadPoolExecutor(max_workers=6) as ex:
            res = list(ex.map(one, texts))
        blob, lines, miss, secs = bytearray(), {}, [], 0.0
        for t, r in res:
            if not r:
                miss.append(t)
                continue
            data, dur, times, env = r
            lines[t] = [len(blob), len(data), int(round(dur * 1000)), times, env]
            blob += data
            secs += dur
        pack = {'v': hashlib.sha1(bytes(blob)).hexdigest()[:10], 'voice': c.get('voice', ''), 'rate': c.get('rate', 1.0), 'gain': c.get('gain', 1.0), 'mime': 'audio/mpeg',
                'pitch': c.get('pitch', 1.0), 'speed': c.get('speed', 1.0),      # 이미 소리에 들어가 있는 값 (참고 · 옹알이 길이 계산용)
                'lines': lines, 'b64': base64.b64encode(bytes(blob)).decode('ascii')}
        js_text = '/* 생성물: tools/voice/voice.py build — 직접 고치지 말 것 */\n(window.G_VOICE = window.G_VOICE || {})[%s] = %s;\n' % (json.dumps(w), json.dumps(pack, ensure_ascii=False, separators=(',', ':')))
        p = os.path.join(out_dir, w + '.js')
        open(p + '.part', 'w', encoding='utf-8', newline='\n').write(js_text)
        os.replace(p + '.part', p)
        tot_b += os.path.getsize(p)
        tot_s += secs
        tot_n += len(lines)
        print('%-6s %3d줄 · %6.1f초 · %5.0f KB%s' % (w, len(lines), secs, os.path.getsize(p) / 1024, (' · 빠진 줄 %d' % len(miss)) if miss else ''), flush=True)
        for t in miss:
            print('       (소리 없음) ' + t, flush=True)
    print('모두 %d줄 · %.1f분 · %.2f MB' % (tot_n, tot_s / 60, tot_b / 1e6), flush=True)
    return 0


def game_judge(c, t, audio, meta):
    """게임 속 소리(높이 · 빠르기 · 동물 마을 효과를 입힌 것)를 받아써서 판정 → (verdict, score)."""
    y, dur, times, env = process(audio, meta, t, c)
    s0, s1 = speech_bounds(y)
    v = judge(t, stt(encode(y, QUALITY)), s1 - s0)
    return v[0], v[1]


def gamecheck(a):
    """게임 속 소리로 받아쓰기 검사. --fix: 알아듣기 어려운 줄만 새로 녹음해(원래 빠르기에서도 ok 인 것만) 가장 또렷한 것을 남긴다.
    빠르게 · 높게 다듬으면 같은 줄도 녹음마다 또렷함이 크게 달라진다 — 2026-12-10 남자 주인공 74줄: ok 21 → 42 (예전 목소리 41)."""
    only = set(a[a.index('--only') + 1].split(',')) if '--only' in a else None
    workers = int(a[a.index('--workers') + 1]) if '--workers' in a else 4
    tries = int(a[a.index('--tries') + 1]) if '--tries' in a else 3
    fix = '--fix' in a
    rank = {'ok': 2, 'part': 1, 'bad': 0}
    since = float(a[a.index('--since') + 1]) if '--since' in a else 0     # --since <유닉스 시각>: 그 뒤에 녹음한 줄만 (새 대사만 검사 · 다시 녹음)
    todo = [(w, c, t) for w, c, t in jobs(only) if os.path.exists(paths(w, t)[1]) and read_meta(paths(w, t)[2]) and os.path.getmtime(paths(w, t)[1]) >= since]

    def one(j):
        w, c, t = j
        d, mp3, js = paths(w, t)
        meta = read_meta(js)
        before = game_judge(c, t, open(mp3, 'rb').read(), meta)
        best, after = (rank[before[0]], before[1]), before
        if fix and before[0] != 'ok':
            base = max(30, int(meta.get('attempt', 0)) + 10)   # check --fix 가 쓰지 않는 씨앗부터
            for k in range(base, base + tries):
                a2, m2 = make(w, c, t, attempt=k)
                m2.update(measure(a2))
                m2['stt'] = stt(a2)
                m2['verdict'], m2['score'], m2['why'] = judge(t, m2['stt'], m2['s1'] - m2['s0'])
                if m2['verdict'] != 'ok':
                    continue
                g2 = game_judge(c, t, a2, m2)
                if (rank[g2[0]], g2[1]) > best:
                    best, after = (rank[g2[0]], g2[1]), g2
                    m2['game'] = list(g2)
                    save(w, t, a2, m2)
                    if g2[0] == 'ok':
                        break
        return w, before, after

    with cf.ThreadPoolExecutor(max_workers=workers) as ex:
        res = list(ex.map(one, todo))
    by = {}
    for w, b, af in res:
        s = by.setdefault(w, [0, 0, 0.0, 0.0, 0])
        s[0] += b[0] == 'ok'
        s[1] += af[0] == 'ok'
        s[2] += b[1]
        s[3] += af[1]
        s[4] += 1
    for w, s in by.items():
        print('%-6s 게임 속 받아쓰기 ok %d%s / %d · 평균 점수 %.2f%s' % (w, s[0], (' → %d' % s[1]) if fix else '', s[4], s[2] / s[4], (' → %.2f' % (s[3] / s[4])) if fix else ''), flush=True)
    return 0


def report(a):
    cnt, secs, chars = {}, {}, 0
    for w, c, t in jobs():
        m = read_meta(paths(w, t)[2])
        v = (m.get('verdict', '검사 전') if m else '없음')
        cnt.setdefault(w, {}).setdefault(v, 0)
        cnt[w][v] += 1
        if m and 's1' in m:
            secs[w] = secs.get(w, 0) + m['s1'] - m['s0']
        chars += len(tts_text(t))
    for w in cnt:
        print('%-6s %s · 말 길이 %.0f초' % (w, ' · '.join('%s %d' % kv for kv in sorted(cnt[w].items())), secs.get(w, 0)))
    print('읽는 글자 수 합계 %d' % chars)
    return 0


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    cmd = {'probe': probe, 'gen': gen, 'check': check, 'gamecheck': gamecheck, 'build': build, 'report': report}
    if a[0] == 'all':
        sys.exit(gen(a[1:]) or check(a[1:] + ['--fix']) or build(a[1:]))
    if a[0] in cmd:
        sys.exit(cmd[a[0]](a[1:]) or 0)
    sys.exit(__doc__)
