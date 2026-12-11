# -*- coding: utf-8 -*-
"""ElevenLabs 원본(assets/audio_src) → 게임용 음원(assets/audio) 가공.

    python -I tools/audio_build.py

  효과음 : 앞뒤 무음 자르기 · 음량 맞춤 · (발소리) 한 걸음씩 나누기 · (말소리) 짧게 자르기
  환경음 : 음량 맞춤 · 혼자 튀는 소리 누르기
  음악   : 곡 사이 음량만 맞춰(-20 LUFS) 320kbps 로 저장
  결과   : assets/audio/sfx/*, assets/audio/amb/*, assets/audio/bgm_*.mp3, assets/audio/pack.js(효과음·환경음 묶음)

원본은 건드리지 않는다. 소리를 다시 뽑고 싶으면
    python tools/eleven.py batch tools/audio_spec.json --only <이름> --force
로 원본을 새로 만든 다음 이 스크립트를 다시 돌린다.
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import sys

import numpy as np
from scipy.ndimage import minimum_filter1d, uniform_filter1d

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'audio_src')
OUT = os.path.join(ROOT, 'assets', 'audio')
SR = 48000

# 짧은 효과음: 이름 → (최대 길이 초, 목표 음량 dB, 저장 형식, 강제 모노, 시작 지점 기준 dB)
#   시작 지점 기준: 가장 큰 부분보다 이만큼 작은 소리가 처음 나오는 곳부터 쓴다(값이 클수록 누르자마자 본 소리가 난다)
ONE = {
    'pop': (0.30, -18, 'wav', True, -26), 'tick': (0.10, -18, 'wav', True, -26), 'click': (0.16, -18, 'wav', True, -26),
    'plop': (0.45, -18, 'wav', True, -14), 'thud': (0.40, -18, 'wav', True, -26), 'nope': (None, -18, 'wav', False, -26),
    'whoosh': (None, -18, 'wav', True, -26),
    'get': (None, -18, 'mp3', False, -26), 'fanfare': (None, -18, 'mp3', False, -26), 'coin': (None, -18, 'mp3', False, -26),
    'bite': (None, -18, 'mp3', False, -26), 'open': (None, -18, 'mp3', False, -20), 'close': (None, -18, 'mp3', False, -26),
    'plant': (None, -18, 'mp3', False, -20), 'pull': (None, -18, 'mp3', False, -26), 'door': (None, -18, 'mp3', False, -38),
    'sleep': (None, -18, 'mp3', False, -38), 'rustle': (None, -18, 'mp3', False, -26), 'splash': (None, -18, 'mp3', False, -20),
    'water': (None, -18, 'mp3', False, -26),
    # 2026-12-11 (사용자: "버튼 누르는 소리 등 빠진 효과음도 일레븐 랩스로"): 단추 누름 · 게임 시작 · 아침 · 노래 끝 박수
    'press': (0.16, -18, 'wav', True, -26), 'start': (None, -18, 'mp3', False, -26), 'morning': (None, -18, 'mp3', False, -26),
    'clap': (None, -19, 'mp3', False, -30),
}
STEPS = ['grass', 'dirt', 'stone', 'sand', 'wood']
# 환경음: 이름 → (목표 RMS dB, 봉우리 상한 dB)
AMB = {'amb_water': (-24, -8), 'amb_night': (-25, -9), 'amb_birds': (-24, -7), 'amb_fire': (-25, -13)}
MUSIC = ['bgm_day', 'bgm_night', 'bgm_home', 'bgm_bard', 'bgm_bard2', 'bgm_bard3']   # bgm_bard*: 바닷가 손님(음유시인 해랑)의 노래 세 곡 — 한 번씩 부르는 곡 (js/beach.js)
MUSIC_LUFS = -20.0


def src(name):
    for ext in ('wav', 'mp3', 'pcm', 'opus'):
        p = os.path.join(SRC, name + '.' + ext)
        if os.path.exists(p):
            return p
    sys.exit('원본이 없습니다: ' + name)


def decode(path):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        sys.exit(p.stderr.decode('utf-8', 'replace')[:300])
    return np.frombuffer(p.stdout, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def save(x, path, kind):
    """x: (n,) 모노 또는 (n,2) 스테레오. wav = 16비트 무손실, mp3 = LAME V0(가장 높은 가변 음질)."""
    ch = 1 if x.ndim == 1 else 2
    args = ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-']
    if kind == 'wav':
        args += ['-af', 'aresample=osf=s16:dither_method=triangular', '-c:a', 'pcm_s16le']
    else:
        args += ['-c:a', 'libmp3lame', '-q:a', '0']
    args.append(path)
    p = subprocess.run(args, input=np.ascontiguousarray(x, dtype=np.float32).tobytes(), stderr=subprocess.PIPE)
    if p.returncode != 0:
        sys.exit(p.stderr.decode('utf-8', 'replace')[:300])


def db(v):
    return 20 * np.log10(max(float(v), 1e-9))


def mono(x):
    return x.mean(axis=1) if x.ndim == 2 else x


def env(m, win):
    """이동 RMS. e[i] 는 m[i:i+n] 구간의 크기."""
    n = max(1, int(SR * win))
    if len(m) <= n:
        return np.array([np.sqrt((m ** 2).mean())]), n
    c = np.cumsum(np.concatenate([[0.0], m ** 2]))
    return np.sqrt(np.maximum(0, (c[n:] - c[:-n]) / n)), n


def fade(x, t_in, t_out):
    n = len(x)
    a = min(n // 2, int(SR * t_in))
    b = min(n // 2, int(SR * t_out))
    w = np.ones(n)
    if a > 0:
        w[:a] = 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    if b > 0:
        w[n - b:] = 0.5 + 0.5 * np.cos(np.pi * np.arange(b) / b)
    return x * (w[:, None] if x.ndim == 2 else w)


def trim(x, head_db=-38, tail_db=-48, pre=0.004, post=0.03, max_len=None):
    e, n = env(mono(x), 0.005)
    pk = e.max()
    hot = np.nonzero(e > pk * 10 ** (head_db / 20))[0]
    a = max(0, hot[0] - int(pre * SR))
    live = np.nonzero(e > pk * 10 ** (tail_db / 20))[0]
    b = min(len(x), live[-1] + n + int(post * SR))
    ringing = b >= len(x) - int(0.01 * SR)          # 끝까지 울리다 잘린 소리 → 길게 줄인다
    if max_len and b - a > int(max_len * SR):
        b = a + int(max_len * SR)
        ringing = True
    y = x[a:b].copy()
    return fade(y, 0.003, min(0.16 if ringing else 0.03, len(y) / SR * 0.4))


def loud(x, win=0.1):
    e, _ = env(mono(x), min(win, len(x) / SR))
    return e.max()


def normalize(x, target_db, win=0.1, peak_db=-1.0):
    g = 10 ** (target_db / 20) / max(loud(x, win), 1e-9)
    g = min(g, 10 ** (peak_db / 20) / max(np.abs(x).max(), 1e-9))
    return x * g


def width(x):
    m = x.mean(axis=1)
    s = (x[:, 0] - x[:, 1]) * 0.5
    return float(np.sqrt((s ** 2).mean()) / (np.sqrt((m ** 2).mean()) + 1e-9))


def limiter(x, ceiling_db):
    """혼자 튀는 봉우리만 부드럽게 누른다(앞을 미리 보고 줄였다가 천천히 푼다)."""
    c = 10 ** (ceiling_db / 20)
    pk = np.abs(x).max(axis=1)
    need = np.minimum(1.0, c / np.maximum(pk, 1e-9))
    g = minimum_filter1d(need, size=int(SR * 0.012), mode='nearest')
    g = uniform_filter1d(g, size=int(SR * 0.008), mode='nearest')
    return x * np.minimum(g, need)[:, None], float(need.min())


def slice_steps(x, want=4):
    """걷는 소리에서 한 걸음씩 떼어 낸다. 가장 또렷하고 크기가 고른 걸음을 고른다."""
    m = mono(x)
    e, n = env(m, 0.010)
    pk = e.max()
    on = e > pk * 10 ** (-27 / 20)
    idx = np.nonzero(on)[0]
    regs = []
    if len(idx):
        a = prev = idx[0]
        for i in idx[1:]:
            if i - prev > int(0.10 * SR):            # 0.1초 넘게 조용하면 다른 걸음 (뒤꿈치-앞꿈치는 한 걸음으로)
                regs.append((a, prev + n))
                a = i
            prev = i
        regs.append((a, prev + n))
    cands = []
    for k, (a, b) in enumerate(regs):
        nxt = regs[k + 1][0] if k + 1 < len(regs) else len(m)
        a2 = max(0, a - int(0.008 * SR))
        b2 = min(b + int(0.05 * SR), nxt - int(0.004 * SR), a2 + int(0.46 * SR))
        if b2 - a2 < int(0.06 * SR):
            continue
        seg_pk = e[a:max(a + 1, min(b, len(e)))].max()
        before = e[max(0, a - int(0.06 * SR)):max(1, a - int(0.01 * SR))]
        quiet = (before.mean() if len(before) else 0.0) / seg_pk
        cands.append({'a': a2, 'b': b2, 'pk': seg_pk, 'quiet': quiet, 'len': (b2 - a2) / SR})
    if len(cands) < 3:
        # 걸음이 뭉개져 이어진 녹음(모래 등): 크기 봉우리를 중심으로 잘라 낸다
        es, ns = env(m, 0.030)
        cands, last = [], -10 ** 9
        order = np.argsort(-es)
        picked = []
        for i in order:
            if es[i] < es.max() * 0.3:
                break
            if all(abs(i - j) > int(0.30 * SR) for j in picked):
                picked.append(int(i))
            if len(picked) >= 8:
                break
        for i in sorted(picked):
            c0 = i + ns // 2
            a2 = max(0, c0 - int(0.07 * SR))
            b2 = min(len(m), c0 + int(0.24 * SR))
            before = es[max(0, i - int(0.20 * SR)):max(1, i - int(0.10 * SR))]
            cands.append({'a': a2, 'b': b2, 'pk': es[i], 'quiet': (before.mean() if len(before) else 0.0) / es[i], 'len': (b2 - a2) / SR, 'soft': True})
    if not cands:
        return []
    med = np.median([c['pk'] for c in cands])
    for c in cands:
        c['score'] = -abs(np.log(c['pk'] / med)) - 2.5 * c['quiet'] - (0.8 if c['len'] > 0.42 else 0) - (0.5 if c['pk'] < pk * 0.2 else 0)
    best = sorted(sorted(cands, key=lambda c: -c['score'])[:want], key=lambda c: c['a'])
    out = []
    for c in best:
        y = fade(m[c['a']:c['b']].copy(), 0.03 if c.get('soft') else 0.003, 0.09 if c.get('soft') else 0.045)
        out.append((normalize(y, -20, win=0.05), c))
    return out


def lufs(path):
    p = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    t = p.stderr.decode('utf-8', 'replace')
    i = re.findall(r'\bI:\s+(-?[\d.]+) LUFS', t)
    k = re.findall(r'Peak:\s+(-?[\d.]+) dBFS', t)
    return float(i[-1]), float(k[-1])


def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass
    for d in ('sfx', 'amb'):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)
        for f in os.listdir(os.path.join(OUT, d)):
            os.remove(os.path.join(OUT, d, f))
    made = []

    print('== 효과음')
    for name, (max_len, target, kind, force_mono, head) in ONE.items():
        x = decode(src(name))
        w = width(x)
        y = trim(x, head_db=head, max_len=max_len)
        y = mono(y) if (force_mono or w < 0.1) else y
        y = normalize(y, target)
        p = os.path.join(OUT, 'sfx', name + '.' + kind)
        save(y, p, kind)
        made.append(p)
        print('  %-10s %5.2fs  %s  peak %5.1f dB  loud %5.1f dB  %6d B' % (name, len(y) / SR, 'mono  ' if y.ndim == 1 else 'stereo', db(np.abs(y).max()), db(loud(y)), os.path.getsize(p)))

    # 말소리(대화 글자마다 나는 짧은 소리): 가장 또렷한 80ms 만 쓴다
    x = mono(decode(src('blip')))
    e, n = env(x, 0.003)
    a = max(0, int(np.nonzero(e > e.max() * 0.25)[0][0]) - int(0.002 * SR))
    y = normalize(fade(x[a:a + int(0.085 * SR)].copy(), 0.002, 0.035), -20, win=0.03)
    p = os.path.join(OUT, 'sfx', 'blip.wav')
    save(y, p, 'wav')
    made.append(p)
    print('  %-10s %5.2fs  mono    peak %5.1f dB  (원본 %.2fs 지점부터)' % ('blip', len(y) / SR, db(np.abs(y).max()), a / SR))

    print('== 발소리')
    for s in STEPS:
        parts = slice_steps(decode(src('step_' + s)))
        if len(parts) < 2:
            sys.exit('발소리를 나누지 못했습니다: ' + s)
        for i, (y, c) in enumerate(parts):
            p = os.path.join(OUT, 'sfx', 'step_%s_%d.wav' % (s, i))
            save(y, p, 'wav')
            made.append(p)
        print('  %-6s %d걸음: %s' % (s, len(parts), '  '.join('%.2fs~%.0fms' % (c['a'] / SR, c['len'] * 1000) for _, c in parts)))

    print('== 환경음')
    for name, (target, ceil) in AMB.items():
        x = decode(src(name))
        g = 10 ** (target / 20) / np.sqrt((x ** 2).mean())
        y, worst = limiter(x * g, ceil)
        p = os.path.join(OUT, 'amb', name + '.mp3')
        save(y, p, 'mp3')
        made.append(p)
        print('  %-10s %5.1fs  gain %+5.1f dB  rms %5.1f dB  peak %5.1f dB  (가장 크게 누른 정도 %.1f dB)  %6d B' % (
            name, len(y) / SR, db(g), db(np.sqrt((y ** 2).mean())), db(np.abs(y).max()), db(worst), os.path.getsize(p)))

    print('== 음악')
    music_files = []
    for name in MUSIC:
        i, pk = lufs(src(name))
        gain = min(MUSIC_LUFS - i, -1.5 - pk)
        p = os.path.join(OUT, name + '.mp3')
        r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src(name), '-af', 'volume=%.2fdB' % gain, '-c:a', 'libmp3lame', '-b:a', '320k', '-ar', str(SR), '-map_metadata', '-1', p],
                           stderr=subprocess.PIPE)
        if r.returncode != 0:
            sys.exit(r.stderr.decode('utf-8', 'replace')[:300])
        i2, pk2 = lufs(p)
        music_files.append(p)
        print('  %-10s 원본 %.1f LUFS (peak %.1f) → %+.1f dB → %.1f LUFS (peak %.1f)  %.2f MB' % (name, i, pk, gain, i2, pk2, os.path.getsize(p) / 1e6))

    # 효과음·환경음을 한 파일로 묶는다 (file:// 로 열어도 읽히도록 스크립트 형태)
    pack = {}
    h = hashlib.sha1()
    for p in sorted(made):
        raw = open(p, 'rb').read()
        h.update(raw)
        pack[os.path.splitext(os.path.basename(p))[0]] = base64.b64encode(raw).decode('ascii')
    for p in music_files:                      # 음악이 바뀌어도 버전이 달라지게
        h.update(open(p, 'rb').read())
    js = 'window.G_AUDIO_PACK={v:"%s",d:%s};\n' % (h.hexdigest()[:10], json.dumps(pack, separators=(',', ':')))
    with open(os.path.join(OUT, 'pack.js'), 'w', encoding='ascii', newline='\n') as f:
        f.write(js)
    print('== 묶음  pack.js %.2f MB  (%d개, v=%s)' % (len(js) / 1e6, len(pack), h.hexdigest()[:10]))


if __name__ == '__main__':
    main()
