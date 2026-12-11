# -*- coding: utf-8 -*-
"""해랑의 노래를 해랑이 말할 때의 목소리(게임 속 목소리)로 다시 부르게 한다.
(사용자: "노래 목소리가 말할 때 목소리랑 너무 다르다. 말할 때 … 목소리로 노래 부르게 수정해. 노래 3곡 다", 2026-12-11)

    python -I tools/voice/sing.py all                 # 세 곡 모두: 나누기 → 바꾸기 → 다듬기 → 섞기 → 확인
    python -I tools/voice/sing.py all bgm_bard2       # 한 곡만
    python -I tools/voice/sing.py make bgm_bard       # 확인 없이 만들기만
    python -I tools/voice/sing.py check               # 다시 만들지 않고 확인만

  1) 나누기 : ElevenLabs Music stem-separation(two_stems_v1) 으로 노래를 목소리 · 반주로 나눈다
  2) 바꾸기 : Voice Changer v2 (singing 모드 — 부른 음은 그대로 두고 옥타브만 그 목소리에 맞춘다) 로
             목소리를 해랑의 목소리(tools/voice/cast.json 의 bard)로 바꾼다
  3) 다듬기 : 말소리와 같은 '테이프 빨리 돌리기'(높이와 음색을 함께 ×pitch, voice.py restyle 과 같은 배수)를
             길이는 그대로 두고(rubberband, formant=shifted) 입힌다. 바꿀 때 -12·log2(pitch) 반음만큼 내려 두어
             (해랑 목소리가 편한 남자 음역에서 부르고) 합치면 원래 노래와 같은 높이가 되므로 반주와 음이 맞고,
             높이도 게임 속 말소리(약 330 Hz)와 비슷해진다. (+12 로 한 옥타브 올리면 600 Hz 로 말소리보다 훨씬 높아졌다)
  4) 섞기   : 원래 목소리와 같은 크기로 반주에 얹어 assets/audio_src/<이름>.wav 로 쓴다
             (원래 노래 <이름>.mp3 는 그대로 둔다 — tools/audio_build.py 는 wav 를 먼저 쓰고, eleven.py 는 mp3 가 있으니 다시 만들지 않는다)
  그 다음 python -I tools/audio_build.py 가 게임용(-20 LUFS) assets/audio/<이름>.mp3 를 만든다.
  중간 결과는 assets/audio_src/stems/<이름>/ 에 남는다 (있으면 그 단계는 건너뛴다. 다시 하려면 그 파일을 지운다).
API 키는 환경 변수 ELEVENLABS_API_KEY 에서만 읽고, 어디에도 출력 · 저장하지 않는다."""
import difflib
import io
import json
import math
import os
import re
import subprocess
import sys
import zipfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import voice as V  # noqa: E402  (http · stt · envelope 를 같이 쓴다)

ROOT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(ROOT, 'assets', 'audio_src')
STEMS = os.path.join(SRC, 'stems')
SONGS = ['bgm_bard', 'bgm_bard2', 'bgm_bard3']
SR = 48000
VC_MODEL = 'eleven_voice_changer_v2'
# 바꾸기에 더하는 옥타브(처음 시도). singing 모드의 '옥타브 맞춤'은 원래 목소리 높이에 따라 한 옥타브 내려 잡기도 한다
# (2026-12-11 측정: 원래 294 Hz 는 그대로, 308 · 421 Hz 는 한 옥타브 아래). 그래서 바꾼 뒤 높이를 재어 게임 속 말소리
# 높이에서 7반음 넘게 벗어나면 옥타브를 한 번 고쳐 다시 바꾼다 (make 의 자동 맞춤). 고른 값은 stems/<곡>/octave.txt.
OCTAVE = {'bgm_bard': 0, 'bgm_bard2': 0, 'bgm_bard3': 0}
# 곡마다 목소리를 원래 목소리보다 얼마나 키울지(dB)와 또렷하게(3 kHz 살짝 올림) 할지.
# 3곡(춤곡)은 반주가 두꺼워 목소리가 묻힌다 (사용자: "세번째 댄스곡은 노래 목소리가 좀 작아서 잘 안들림", 2026-12-11)
VOCAL = {'bgm_bard3': {'db': 5.0, 'presence': 3.0}}


def bard():
    return json.load(open(os.path.join(HERE, 'cast.json'), encoding='utf-8'))['bard']


def ff(args, data=None):
    p = subprocess.run(['ffmpeg', '-v', 'error'] + args, input=data, capture_output=True)
    if p.returncode != 0:
        raise RuntimeError('ffmpeg: ' + p.stderr.decode('utf-8', 'replace')[:300])
    return p.stdout


def load(path, ch=1):
    """파일 → float32 (ch=1: 모노 1차원, ch=2: (n, 2))."""
    x = np.frombuffer(ff(['-i', path, '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), 'pipe:1']), dtype=np.float32).copy()
    return x if ch == 1 else x.reshape(-1, 2)


def save_wav(path, x):
    x = np.asarray(x, dtype=np.float32)
    ch = 1 if x.ndim == 1 else x.shape[1]
    ff(['-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', 'pipe:0', '-c:a', 'pcm_s24le', path], x.tobytes())


def lufs(path_or_x):
    """통합 음량(LUFS)."""
    if isinstance(path_or_x, str):
        args, data = ['-i', path_or_x], None
    else:
        x = np.asarray(path_or_x, dtype=np.float32)
        ch = 1 if x.ndim == 1 else x.shape[1]
        args, data = ['-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', 'pipe:0'], x.tobytes()
    p = subprocess.run(['ffmpeg', '-v', 'info', '-nostats'] + args + ['-af', 'ebur128', '-f', 'null', '-'], input=data, capture_output=True)
    m = re.findall(r'I:\s+(-?[\d.]+) LUFS', p.stderr.decode('utf-8', 'replace'))
    return float(m[-1]) if m else -70.0


# ---------------------------------------------------------------- 1) 나누기
def stems(name):
    d = os.path.join(STEMS, name)
    os.makedirs(d, exist_ok=True)
    if len([f for f in os.listdir(d) if f.startswith('stem_')]) >= 2:
        return pick(d)
    audio = open(os.path.join(SRC, name + '.mp3'), 'rb').read()
    st, raw = V.http('POST', '/v1/music/stem-separation?output_format=opus_48000_192',
                     form={'stem_variation_id': 'two_stems_v1', 'file': (name + '.mp3', audio, 'audio/mpeg')}, timeout=900)
    if st != 200:
        raise RuntimeError('stem-separation HTTP %s %s' % (st, raw[:300].decode('utf-8', 'replace')))
    if raw[:4] != b'PK\x03\x04':
        raise RuntimeError('stem-separation: zip 이 아닌 응답 (%d bytes)' % len(raw))
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        for info in z.infolist():
            if info.is_dir():
                continue
            base = re.sub(r'[^A-Za-z0-9._-]+', '_', os.path.basename(info.filename))
            with open(os.path.join(d, 'stem_' + base), 'wb') as f:
                f.write(z.read(info))
    print('  나눔', name, sorted(f for f in os.listdir(d) if f.startswith('stem_')))
    return pick(d)


def pick(d):
    fs = sorted(f for f in os.listdir(d) if f.startswith('stem_'))
    inst = [f for f in fs if re.search(r'no_?vocal|instrument|accomp|backing|music', f, re.I)]
    voc = [f for f in fs if re.search(r'vocal', f, re.I) and f not in inst]
    if len(voc) != 1 or len(inst) != 1:
        raise RuntimeError('목소리 · 반주 파일을 가려낼 수 없습니다: %s' % fs)
    return os.path.join(d, voc[0]), os.path.join(d, inst[0])


# ---------------------------------------------------------------- 2) 바꾸기
def convert(name, vocal_path, b, octave=None):
    out = os.path.join(STEMS, name, 'vc_bard.wav')
    if os.path.exists(out):
        return out
    octave = OCTAVE.get(name, 0) if octave is None else octave
    shift = 12 * octave - 12 * math.log2(b['pitch'])
    audio = ff(['-i', vocal_path, '-ac', '1', '-ar', str(SR), '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'])   # 손실 없이 wav 로 올린다
    form = {
        'model_id': VC_MODEL, 'voice_changer_mode': 'singing', 'pitch_shift_semitones': '%.4f' % shift,
        'remove_background_noise': 'false', 'seed': '11',
        'voice_settings': json.dumps({'stability': b.get('stability', 0.5), 'similarity_boost': 0.85}),
        'audio': ('vocals.wav', audio, 'audio/wav'),
    }
    st, raw = V.http('POST', '/v1/voice-changer/%s?output_format=pcm_48000' % b['voice_id'], form=form, timeout=900)
    if st != 200:
        raise RuntimeError('voice-changer HTTP %s %s' % (st, raw[:300].decode('utf-8', 'replace')))
    y = np.frombuffer(raw[: len(raw) // 2 * 2], dtype='<i2').astype(np.float32) / 32768.0
    save_wav(out, y)
    print('  바꿈', name, '%.1fs' % (len(y) / SR), '반음 %+.3f' % shift)
    return out


# ---------------------------------------------------------------- 3) 다듬기
def style(name, vc_path, b):
    out = os.path.join(STEMS, name, 'vc_bard_styled.wav')
    if os.path.exists(out):
        return out
    y = load(vc_path)
    z = np.frombuffer(ff(['-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0',
                          '-af', 'rubberband=pitch=%.5f:formant=shifted:pitchq=quality' % b['pitch'],
                          '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1'], y.tobytes()), dtype=np.float32).copy()
    save_wav(out, z)
    print('  다듬음', name, '%.1fs → %.1fs' % (len(y) / SR, len(z) / SR))
    return out


# ---------------------------------------------------------------- 4) 섞기
def lag(a, b, max_s=0.25):
    """b 가 a 보다 몇 표본 늦게 나오는지 (소리 크기 흐름으로 맞춘다)."""
    hop = 240
    ea, eb = V.envelope(a, SR, hop / SR), V.envelope(b, SR, hop / SR)
    n = min(len(ea), len(eb))
    ea, eb = ea[:n] - ea[:n].mean(), eb[:n] - eb[:n].mean()
    m = int(max_s * SR / hop)
    best, bk = -1e18, 0
    for k in range(-m, m + 1):
        c = float(np.dot(ea[: n - k], eb[k:])) if k >= 0 else float(np.dot(ea[-k:], eb[: n + k]))
        if c > best:
            best, bk = c, k
    return bk * hop


def mix(name, vocal_path, inst_path, styled_path):
    inst = load(inst_path, 2)
    vo, vn = load(vocal_path), load(styled_path)
    k = lag(vo, vn)                                   # 바꾼 목소리가 늦게(앞서) 나오면 맞춘다
    if k > 0:
        vn = vn[k:]
    elif k < 0:
        vn = np.concatenate([np.zeros(-k, np.float32), vn])
    n = len(inst)
    vn = np.pad(vn, (0, max(0, n - len(vn))))[:n]
    opt = VOCAL.get(name, {})
    if opt.get('presence'):                             # 말소리가 또렷하게 들리는 대역(3 kHz)을 살짝 올린다
        vn = np.frombuffer(ff(['-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0', '-af', 'equalizer=f=3000:t=q:w=1.0:g=%.1f' % opt['presence'],
                               '-f', 'f32le', '-ac', '1', '-ar', str(SR), 'pipe:1'], vn.astype(np.float32).tobytes()), dtype=np.float32).copy()
    g = 10 ** ((lufs(vocal_path) - lufs(vn) + opt.get('db', 0.0)) / 20)     # 원래 목소리와 같은 크기 (+ 곡마다 더 키울 만큼)
    out = inst + (vn * g)[:, None]
    pk = float(np.abs(out).max())
    if pk > 0.97:
        out *= 0.97 / pk
    dst = os.path.join(SRC, name + '.wav')
    save_wav(dst, out)
    print('  섞음', name, '어긋남 %+.0f ms' % (k / SR * 1000), '목소리 %+.1f dB' % (20 * math.log10(g)), '봉우리 %.2f' % pk, '→', os.path.relpath(dst, ROOT))
    return dst


# ---------------------------------------------------------------- 확인
def yin_track(x, fmin=70.0, fmax=1100.0, hop=0.02, win=0.04, thr=0.12):
    """YIN 으로 높이(Hz)를 hop 초마다. 소리가 없거나 불확실하면 0. (차이 함수는 FFT 로 한 번에)"""
    w, h = int(win * SR), int(hop * SR)
    tmin, tmax = int(SR / fmax), int(SR / fmin)
    N = 1 << int(np.ceil(np.log2(w + tmax + 1)) + 1)
    ts = np.arange(tmax + 1)
    out = []
    for s0 in range(0, len(x) - w - tmax - 1, h):
        f = x[s0: s0 + w + tmax + 1].astype(np.float64)
        if np.sqrt(np.mean(f[:w] ** 2)) < 0.01:
            out.append(0.0)
            continue
        r = np.fft.irfft(np.conj(np.fft.rfft(f[:w], N)) * np.fft.rfft(f, N), N)[: tmax + 1]
        c = np.concatenate([[0.0], np.cumsum(f ** 2)])
        d = (c[w] - c[0]) + (c[ts + w] - c[ts]) - 2 * r          # d(t) = Σ (f[j] - f[j+t])², j < w
        d[0] = 0.0
        cm = d[1:] * ts[1:] / (np.cumsum(d[1:]) + 1e-12)          # cm[k] ↔ t = k + 1
        idx = np.nonzero(cm[tmin - 1:] < thr)[0]
        if len(idx) == 0:
            out.append(0.0)
            continue
        k = idx[0] + tmin - 1
        while k + 1 < len(cm) and cm[k + 1] < cm[k]:
            k += 1
        out.append(SR / (k + 1))
    return np.array(out)


def speech_f0(b):
    """게임 속 해랑 말소리의 높이 (원본 녹음 높이 × pitch)."""
    d = os.path.join(ROOT, 'assets', 'voice_src', 'bard')
    fs = sorted(f for f in os.listdir(d) if f.endswith('.mp3'))[:8] if os.path.isdir(d) else []
    tr = [yin_track(load(os.path.join(d, f))) for f in fs]
    v = np.concatenate([t[t > 0] for t in tr]) if tr else np.zeros(0)
    return float(np.median(v) * b['pitch']) if len(v) else 0.0


def check(name, words):
    d = os.path.join(STEMS, name)
    vocal_path, _ = pick(d)
    styled = os.path.join(d, 'vc_bard_styled.wav')
    vo, vn = load(vocal_path), load(styled)
    n = min(len(vo), len(vn))
    fo, fn = yin_track(vo[:n]), yin_track(vn[:n])
    m = min(len(fo), len(fn))
    both = (fo[:m] > 0) & (fn[:m] > 0)
    st = 12 * np.log2(fn[:m][both] / fo[:m][both])
    cls = (st + 6) % 12 - 6                            # 음 이름 차이 (옥타브는 빼고)
    in_tune = float(np.mean(np.abs(cls) < 0.7)) if len(cls) else 0.0
    oct_ = float(np.median(np.round(st / 12))) if len(st) else 0.0
    text = V.stt(ff(['-i', styled, '-f', 'mp3', '-b:a', '128k', 'pipe:1']))
    clean = lambda s: re.sub(r'[^가-힣]', '', s)  # noqa: E731
    score = difflib.SequenceMatcher(None, clean(words), clean(text)).ratio()
    print('  확인 %-9s 원래 목소리 %4.0f Hz → 해랑 %4.0f Hz (%+.0f 옥타브)  같은 음 %3.0f%%  가사 일치 %.2f' % (
        name, np.median(fo[fo > 0]), np.median(fn[fn > 0]), oct_, in_tune * 100, score))
    print('    받아쓰기:', text[:160])
    return in_tune, score


def make(name, b, target):
    """나누기 → 바꾸기 → 다듬기 → (높이가 말소리에서 7반음 넘게 벗어나면 옥타브를 고쳐 한 번 더) → 섞기."""
    voc, inst = stems(name)
    d = os.path.join(STEMS, name)
    okf = os.path.join(d, 'octave.txt')
    octave = int(open(okf).read()) if os.path.exists(okf) else OCTAVE.get(name, 0)
    for attempt in range(2):
        sty = style(name, convert(name, voc, b, octave), b)
        f = yin_track(load(sty))
        f = float(np.median(f[f > 0])) if np.any(f > 0) else target
        off = 12 * math.log2(f / target)
        print('  높이 %s 옥타브 %+d → %.0f Hz (말소리보다 %+.1f 반음)' % (name, octave, f, off))
        alt = octave - int(round(off / 12))
        if attempt == 0 and abs(off) > 7 and alt != octave:
            for fn in ('vc_bard.wav', 'vc_bard_styled.wav'):
                os.replace(os.path.join(d, fn), os.path.join(d, 'oct%+d_' % octave + fn))   # 앞의 것은 이름만 바꿔 남긴다
            octave = alt
            continue
        break
    with open(okf, 'w') as fo:
        fo.write(str(octave))
    mix(name, voc, inst, sty)


def lyrics(name):
    spec = json.load(open(os.path.join(ROOT, 'tools', 'audio_spec.json'), encoding='utf-8'))
    it = next(i for i in spec['items'] if i['name'] == name)
    return '\n'.join(re.sub(r'^\[[^\]]*\]\s*', '', c['text']).strip() for c in it['plan']['chunks'])


def main():
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    cmd, names = a[0], (a[1:] or SONGS)
    b = bard()
    target = speech_f0(b)
    print('게임 속 해랑 말소리 높이 ≈ %.0f Hz' % target)
    for name in names:
        if cmd in ('all', 'make'):
            make(name, b, target)
        if cmd in ('all', 'check'):
            check(name, lyrics(name))


if __name__ == '__main__':
    main()
