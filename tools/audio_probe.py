# -*- coding: utf-8 -*-
"""assets/audio_src 의 원본 소리를 수치로 살펴본다 (길이·크기·타격 수·음높이).

    python -I tools/audio_probe.py [이름 ...]         이름을 주지 않으면 전부
    python -I tools/audio_probe.py --png <폴더>       스펙트로그램 그림도 저장 (ffmpeg)
"""
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'assets', 'audio_src')
SR = 48000
NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def decode(path, sr=SR):
    """ffmpeg 로 어떤 형식이든 float32 스테레오로 읽는다."""
    p = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(sr), '-'],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode != 0:
        raise RuntimeError(p.stderr.decode('utf-8', 'replace')[:300])
    return np.frombuffer(p.stdout, dtype=np.float32).reshape(-1, 2).copy()


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


def envelope(m, sr=SR, win=0.010):
    n = max(1, int(sr * win))
    k = len(m) // n
    return np.sqrt((m[:k * n].reshape(k, n) ** 2).mean(axis=1) + 1e-12), n


def onsets(m, sr=SR, rel=-24.0, gap=0.12):
    """에너지 봉우리(타격) 위치를 초 단위로 돌려준다."""
    e, n = envelope(m, sr)
    if not len(e):
        return []
    peak = e.max()
    th = peak * 10 ** (rel / 20)
    out, last = [], -1e9
    for i in range(1, len(e) - 1):
        if e[i] > th and e[i] >= e[i - 1] and e[i] > e[i + 1] and e[i] > 1.6 * e[max(0, i - 4):i].min():
            t = i * n / sr
            if t - last >= gap:
                out.append(round(t, 3))
                last = t
            elif e[i] > e[int(last * sr / n)]:
                out[-1] = round(t, 3)
                last = t
    return out


def pitch(m, sr=SR):
    """가장 센 주파수 성분(대략의 음높이)."""
    if len(m) < 2048:
        return None
    w = m[:min(len(m), sr * 2)] * np.hanning(min(len(m), sr * 2))
    sp = np.abs(np.fft.rfft(w, n=1 << 17))
    f = np.fft.rfftfreq(1 << 17, 1 / sr)
    lo = np.searchsorted(f, 80)
    hi = np.searchsorted(f, 6000)
    i = lo + int(np.argmax(sp[lo:hi]))
    hz = float(f[i])
    midi = 69 + 12 * np.log2(hz / 440)
    return hz, NOTE[int(round(midi)) % 12] + str(int(round(midi)) // 12 - 1)


def centroid(m, sr=SR):
    sp = np.abs(np.fft.rfft(m[:sr * 4] * np.hanning(len(m[:sr * 4]))))
    f = np.fft.rfftfreq(len(m[:sr * 4]), 1 / sr)
    return float((sp * f).sum() / (sp.sum() + 1e-9))


def main():
    a = sys.argv[1:]
    png = None
    if '--png' in a:
        png = a[a.index('--png') + 1]
        a = [x for i, x in enumerate(a) if x != '--png' and (i == 0 or a[i - 1] != '--png')]
        os.makedirs(png, exist_ok=True)
    files = sorted(os.listdir(SRC))
    if a:
        files = [f for f in files if os.path.splitext(f)[0] in a]
    print('%-12s %7s %7s %7s %6s %7s %-10s %s' % ('name', 'sec', 'peak', 'rms', 'width', 'cent', 'pitch', 'onsets'))
    for fn in files:
        path = os.path.join(SRC, fn)
        x = decode(path)
        m = x.mean(axis=1)
        side = (x[:, 0] - x[:, 1]) * 0.5
        e, _ = envelope(m)
        act = e[e > e.max() * 10 ** (-40 / 20)]
        on = onsets(m)
        pt = pitch(m)
        width = float(np.sqrt((side ** 2).mean()) / (np.sqrt((m ** 2).mean()) + 1e-9))
        print('%-12s %7.2f %7.1f %7.1f %6.2f %7.0f %-10s %s' % (
            os.path.splitext(fn)[0], len(m) / SR, db(np.abs(x).max()), db(np.sqrt((act ** 2).mean())) if len(act) else -99, width,
            centroid(m), ('%s %.0f' % (pt[1], pt[0])) if pt else '-', (' '.join('%.2f' % t for t in on[:14]) + (' …(%d)' % len(on) if len(on) > 14 else ''))))
        if png:
            out = os.path.join(png, os.path.splitext(fn)[0] + '.png')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', path, '-lavfi',
                            'aformat=channel_layouts=mono,showspectrumpic=s=900x300:legend=0:scale=log:fscale=log:start=60:stop=16000', out])


if __name__ == '__main__':
    main()
