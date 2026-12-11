'use strict';
/* 몽글마을 · audio
   효과음·환경음·음악은 ElevenLabs(Sound Effects v3 · Music v2.5)로 만든 음원이다.
     효과음·환경음   assets/audio/pack.js            (묶음 → WebAudio 버퍼)
     음악            assets/audio/bgm_day|night|home.mp3   (<audio> 로 흘려 재생)
   음원을 읽지 못한 환경에서만 예전의 WebAudio 합성음으로 대신한다.
   음원을 다시 만들 때: tools/eleven.py(생성) → tools/audio_build.py(가공·묶음) */
(function () {
  const G = window.G;
  const A = (G.audio = { ctx: null, muted: false, env: { night: 0, water: 0, fire: 0, indoor: 0 }, bank: {}, pack: 'idle', music: 'idle', track: null });
  const BASE = window.G_AUDIO_BASE || 'assets/audio/';
  const SELF_V = (function () { try { const m = /[?&]v=([^&]+)/.exec(document.currentScript.src); return m ? m[1] : ''; } catch (e) { return ''; } })();
  const bank = A.bank, STEP = {};
  let ctx, master, sfx, mus, amb, noiseBuf;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const sat = (x) => Math.max(0, Math.min(1, x));
  const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  /* ------------------------------------------------------------ 음원 묶음 읽기 (첫 클릭 전에 미리 풀어 둔다) */
  function b64(s) { const bin = atob(s), n = bin.length, u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function fetchPack() {
    if (window.G_AUDIO_PACK) return Promise.resolve(window.G_AUDIO_PACK);
    return new Promise((res) => {
      const s = document.createElement('script');
      s.src = BASE + 'pack.js' + (SELF_V ? '?v=' + SELF_V : '');
      s.onload = () => res(window.G_AUDIO_PACK || null); s.onerror = () => res(null);
      document.head.appendChild(s);
    });
  }
  A.preload = function () {
    if (A.ready) return A.ready;
    A.pack = 'loading';
    A.ready = fetchPack().then((pack) => {
      const OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!pack || !pack.d || !OC) { A.pack = 'none'; return; }
      A.packV = pack.v || '';
      const dec = new OC(2, 4800, 48000);
      return Promise.all(Object.keys(pack.d).map((name) => new Promise((res) => {
        let done = false;
        const fin = (buf) => { if (done) return; done = true; if (buf) bank[name] = buf; res(); };
        try { const p = dec.decodeAudioData(b64(pack.d[name]), fin, () => fin(null)); if (p && p.catch) p.catch(() => fin(null)); }
        catch (e) { fin(null); }
      }))).then(() => {
        pack.d = null; try { delete window.G_AUDIO_PACK; } catch (e) { window.G_AUDIO_PACK = null; }
        for (const k of Object.keys(bank).sort()) { const m = /^step_([a-z]+)_\d+$/.exec(k); if (m) (STEP[m[1]] = STEP[m[1]] || []).push(bank[k]); }
        A.pack = bank.tick || bank.pop ? 'ready' : 'none';
      });
    }).catch(() => { A.pack = 'none'; });
    return A.ready;
  };

  /* ------------------------------------------------------------ 시작 */
  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden && !asleep) ctx.resume(); unlockMusic(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = A.ctx = new AC();
    master = ctx.createGain(); master.gain.value = A.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = 0.8; sfx.connect(master);
    mus = ctx.createGain(); mus.gain.value = 0.34; mus.connect(master);
    amb = ctx.createGain(); amb.gain.value = 0.5; amb.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    for (const n of ['amb_water', 'amb_night', 'amb_birds', 'amb_fire']) LOOPS[n] = new Loop(n);
    A.nodes = { master, comp, sfx, mus, amb }; A.loops = LOOPS; A.tracks = TR;   // 점검용
    A.preload();
    setupMusic();
  };
  A.setMuted = function (m) { A.muted = m; if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05); };
  // 화면이 가려지거나 게임 화면이 멈추면(탭·패널이 숨겨짐) 소리도 멈추고, 다시 돌기 시작하면 이어서 낸다
  let lastTick = 0, asleep = false;
  function hush() {
    if (!ctx || asleep) return;
    asleep = true;
    for (const k in TR) { try { TR[k].el.pause(); } catch (e) { /* 무시 */ } }
    try { ctx.suspend(); } catch (e) { /* 무시 */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) hush(); });
  setInterval(() => { if (ctx && !asleep && lastTick && performance.now() - lastTick > 1500) hush(); }, 500);

  /* ------------------------------------------------------------ 효과음 (음원) */
  function shot(buf, vol, rate, dest) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf; s.playbackRate.value = rate || 1; g.gain.value = vol;
    s.connect(g); g.connect(dest || sfx); s.start();
  }
  // 이름 → [음량, 음높이를 흔드는 폭]
  const MIX = {
    pop: [0.6, 0.06], get: [0.6, 0.015], fanfare: [0.7, 0], coin: [0.55, 0.03], rustle: [0.8, 0.06], thud: [0.6, 0.1],
    whoosh: [0.55, 0.08], splash: [0.8, 0.05], plop: [0.6, 0.1], bite: [0.85, 0], water: [0.7, 0.05], click: [0.4, 0.03],
    tick: [0.28, 0.04], open: [0.5, 0.02], close: [0.45, 0.02], plant: [0.65, 0.08], pull: [0.65, 0.04], door: [0.7, 0.03],
    sleep: [0.6, 0], nope: [0.45, 0.02],
    press: [0.5, 0.05], start: [0.6, 0], morning: [0.55, 0], clap: [0.6, 0.02],
  };
  const STEP_VOL = { grass: 0.34, dirt: 0.36, sand: 0.32, stone: 0.3, wood: 0.34 };
  let lastStep = -1;
  function sample(name, o) {
    if (name === 'step') {
      const s = (o && o.surface) || 'grass', list = STEP[s] || STEP.grass;
      if (!list || !list.length) return false;
      let i = Math.floor(Math.random() * list.length);
      if (list.length > 1 && i === lastStep) i = (i + 1) % list.length;   // 같은 걸음 소리가 연달아 나지 않게
      lastStep = i;
      shot(list[i], (STEP_VOL[s] || 0.34) * rnd(0.8, 1), rnd(0.93, 1.08));
      return true;
    }
    if (name === 'blip') { if (!bank.blip) return false; shot(bank.blip, 0.26, ((o && o.pitch) || 1) * rnd(0.95, 1.06)); return true; }
    const b = bank[name], m = MIX[name];
    if (!b || !m) return false;
    shot(b, m[0] * (o && o.vol != null ? o.vol : 1), 1 + rnd(-m[1], m[1]));   // o.vol: 멀리서 나는 소리를 작게
    return true;
  }
  const ALT = { press: 'click', start: 'get', morning: 'get' };        // 새 소리가 묶음에 없으면(예전 묶음 등) 비슷한 소리로 — 아무 소리도 안 나는 일이 없게
  A.play = function (name, o) {
    if (!ctx || A.muted) return;
    if (name === 'press') A.pressAt = performance.now();               // 단추를 누른 소리 (js/ui.js) — 같은 누름의 click · tick 은 겹쳐 내지 않는다
    else if ((name === 'click' || name === 'tick') && performance.now() - (A.pressAt || 0) < 450) return;
    try { if (!sample(name, o) && !(ALT[name] && sample(ALT[name], o)) && SYN[name]) SYN[name](o); } catch (e) { /* 오디오 오류는 무시 */ }
  };

  /* ------------------------------------------------------------ 환경음 (끝과 처음을 겹쳐 이어 붙이는 반복 재생) */
  const LOOPS = {}, NF = 64, FADE_IN = new Float32Array(NF), FADE_OUT = new Float32Array(NF);
  for (let i = 0; i < NF; i++) { FADE_IN[i] = Math.sin((Math.PI / 2) * (i / (NF - 1))); FADE_OUT[i] = Math.cos((Math.PI / 2) * (i / (NF - 1))); }
  function Loop(name) { this.name = name; this.g = ctx.createGain(); this.g.gain.value = 0; this.g.connect(amb); this.next = 0; this.until = 0; this.want = 0; }
  Loop.prototype.set = function (v, tc) { this.want = v; this.g.gain.setTargetAtTime(v, ctx.currentTime, tc); };
  Loop.prototype.pump = function () {
    const buf = bank[this.name];
    if (!buf) return;
    const t = ctx.currentTime;
    if (this.want > 0.003) this.until = t + 3;
    if (!(t < this.until)) { this.next = 0; return; }             // 들리지 않을 때는 돌리지 않는다
    const D = buf.duration, xf = Math.min(1.2, D * 0.15);
    let off = 0;
    if (this.next < t) { this.next = t + 0.03; off = Math.random() * (D - xf * 3); }   // 새로 시작할 때는 아무 데서나
    while (this.next < t + 0.6) {
      const s = ctx.createBufferSource(), g = ctx.createGain(), t0 = this.next, len = D - off;
      s.buffer = buf; g.gain.value = 0;
      g.gain.setValueCurveAtTime(FADE_IN, t0, xf);
      g.gain.setValueCurveAtTime(FADE_OUT, t0 + len - xf, xf);
      s.connect(g); g.connect(this.g); s.start(t0, off); s.stop(t0 + len + 0.05);
      this.next = t0 + len - xf; off = 0;
    }
  };

  A.update = function (dt) {
    if (!ctx) return;
    lastTick = performance.now();
    if (asleep) { if (document.hidden) return; asleep = false; try { ctx.resume(); } catch (e2) { /* 무시 */ } }
    const e = A.env;
    if (A.pack === 'ready') {
      LOOPS.amb_water.set(1.0 * e.water * (1 - e.indoor * 0.8), 0.3);
      LOOPS.amb_night.set(0.7 * sstep(0.35, 0.75, e.night) * (1 - e.indoor * 0.7), 0.6);
      LOOPS.amb_birds.set(0.6 * (1 - sstep(0.3, 0.6, e.night)) * (1 - e.indoor * 0.8), 0.8);
      LOOPS.amb_fire.set(1.5 * e.fire, 0.25);
      for (const k in LOOPS) LOOPS[k].pump();
    } else if (A.pack === 'none') synthAmbience(dt);
    updateMusic(dt);
  };

  /* ------------------------------------------------------------ 음악: 낮 · 밤 · 집 안 */
  const TR = {}, MUSIC_VOL = 0.4, TRACK_GAIN = { day: 1, night: 0.9, home: 0.95 };
  function setupMusic() {
    if (A.music !== 'idle') return;
    A.music = 'files';
    for (const k of ['day', 'night', 'home']) {
      const el = new Audio(), tr = (TR[k] = { el, vol: 0, gap: 0, wait: false, unlocked: false });
      el.preload = 'auto'; el.volume = 0;
      el.addEventListener('ended', () => { tr.gap = 2.5 + Math.random() * 3.5; try { el.currentTime = 0; } catch (e) { /* 무시 */ } });
      el.addEventListener('error', () => { if (A.music === 'files') { A.music = 'synth'; for (const j in TR) { try { TR[j].el.pause(); } catch (e2) { /* 무시 */ } } startSynthMusic(); } });
      el.src = BASE + 'bgm_' + k + '.mp3' + (A.packV ? '?v=' + A.packV : '');
    }
    unlockMusic();
  }
  // 브라우저의 자동 재생 제한: 사용자가 누른 순간에 한 번씩 재생을 걸어 둔다
  function unlockMusic() {
    if (A.music !== 'files') return;
    for (const k in TR) {
      const tr = TR[k];
      if (tr.unlocked) continue;
      tr.unlocked = true; tr.wait = true;
      let p;
      try { p = tr.el.play(); } catch (e) { p = null; }
      const fin = (ok) => { tr.wait = false; if (!ok) tr.unlocked = false; else if (k !== A.track || document.hidden) tr.el.pause(); };
      if (p && p.then) p.then(() => fin(true), () => fin(false)); else fin(!!p);
    }
  }
  function pickTrack() {
    const e = A.env, cur = A.track;
    if (e.indoor > 0.5) return 'home';
    if (cur === 'day') return e.night > 0.62 ? 'night' : 'day';       // 해 질 녘에 왔다 갔다 하지 않게 여유를 둔다
    if (cur === 'night') return e.night < 0.38 ? 'day' : 'night';
    return e.night > 0.5 ? 'night' : 'day';
  }
  function updateMusic(dt) {
    if (A.music !== 'files') return;
    A.track = pickTrack();
    for (const k in TR) {
      const tr = TR[k], el = tr.el;
      const on = k === A.track && !A.muted && !document.hidden && !A.hold;    // A.hold: 다른 곡(음유시인의 노래 등)이 흐르는 동안 배경 음악을 줄인다
      tr.vol = on ? Math.min(1, tr.vol + dt / 2.5) : Math.max(0, tr.vol - dt / 1.6);
      if (on && el.paused && !tr.wait) {
        if (tr.gap > 0) tr.gap -= dt;                                 // 곡이 끝나면 잠깐 쉬었다가 다시
        else { tr.wait = true; let p; try { p = el.play(); } catch (e) { p = null; } const fin = () => { tr.wait = false; }; if (p && p.then) p.then(fin, fin); else fin(); }
      } else if (!on && tr.vol <= 0 && !el.paused && !tr.wait) el.pause();
      let edge = 1;
      const d = el.duration, c = el.currentTime;
      if (d > 0 && isFinite(d)) edge = sat(Math.min((d - c) / 4, 0.25 + c / 1.2));   // 처음과 끝은 부드럽게
      const v = sat(MUSIC_VOL * TRACK_GAIN[k] * tr.vol * edge);
      if (Math.abs(el.volume - v) > 0.002) el.volume = v;
    }
  }

  /* ============================================================ 아래는 음원을 못 읽었을 때만 쓰는 합성음 */
  function tone(type, f0, f1, dur, gain, dest, when, attack) {
    const t = (when || ctx.currentTime), o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + (attack || 0.006)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || sfx); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(ftype, f0, f1, q, dur, gain, dest, when) {
    const t = (when || ctx.currentTime), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; s.loopStart = Math.random(); f.type = ftype; f.Q.value = q || 0.8;
    f.frequency.setValueAtTime(f0, t); if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || sfx); s.start(t, Math.random()); s.stop(t + dur + 0.03);
  }
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const SYN = {
    step(o) { const s = (o && o.surface) || 'grass'; const r = 0.9 + Math.random() * 0.25;
      if (s === 'wood') { tone('sine', 170 * r, 90, 0.07, 0.16); noise('bandpass', 1500, 0, 2, 0.03, 0.05); }
      else if (s === 'stone') noise('bandpass', 2100 * r, 0, 1.6, 0.045, 0.1);
      else if (s === 'sand') noise('lowpass', 1500 * r, 500, 0.6, 0.09, 0.09);
      else if (s === 'dirt') noise('bandpass', 760 * r, 0, 1, 0.06, 0.1);
      else noise('bandpass', 980 * r, 600, 0.9, 0.075, 0.085); },
    pop() { tone('sine', 480, 940, 0.09, 0.22); },
    get() { [72, 76, 79, 84].forEach((m, i) => tone('triangle', N(m), 0, 0.22, 0.16, sfx, ctx.currentTime + i * 0.07)); },
    fanfare() { [72, 76, 79, 84, 88].forEach((m, i) => tone('triangle', N(m), 0, 0.34, 0.16, sfx, ctx.currentTime + i * 0.09)); tone('sine', N(60), 0, 0.7, 0.1, sfx, ctx.currentTime); },
    coin() { tone('sine', 1320, 0, 0.12, 0.14); tone('sine', 1760, 0, 0.3, 0.14, sfx, ctx.currentTime + 0.07); },
    rustle() { for (let i = 0; i < 4; i++) noise('highpass', 2400 + Math.random() * 900, 0, 0.7, 0.13, 0.1, sfx, ctx.currentTime + i * 0.17); },
    thud() { tone('sine', 150, 62, 0.13, 0.3); noise('lowpass', 400, 0, 0.7, 0.05, 0.08); },
    whoosh() { noise('bandpass', 500, 2600, 1.4, 0.2, 0.16); },
    splash() { noise('lowpass', 2400, 500, 0.7, 0.36, 0.22); tone('sine', 420, 140, 0.18, 0.12); },
    plop() { tone('sine', 620, 240, 0.09, 0.18); },
    bite() { tone('square', 880, 0, 0.05, 0.08); tone('square', 1175, 0, 0.08, 0.08, sfx, ctx.currentTime + 0.07); },
    water() { for (let i = 0; i < 6; i++) noise('highpass', 3200, 0, 0.6, 0.12, 0.055, sfx, ctx.currentTime + i * 0.09); },
    blip(o) { tone('triangle', 500 * ((o && o.pitch) || 1) * (0.94 + Math.random() * 0.12), 0, 0.05, 0.085); },
    click() { tone('sine', 700, 500, 0.05, 0.12); },
    tick() { tone('sine', 920, 0, 0.03, 0.08); },
    open() { tone('sine', 420, 700, 0.1, 0.12); },
    close() { tone('sine', 640, 380, 0.1, 0.1); },
    plant() { tone('sine', 190, 110, 0.1, 0.2); noise('bandpass', 900, 0, 1, 0.08, 0.07, sfx, ctx.currentTime + 0.03); },
    pull() { tone('sine', 240, 620, 0.16, 0.18); tone('sine', 700, 1000, 0.08, 0.16, sfx, ctx.currentTime + 0.17); },
    door() { tone('sine', 210, 120, 0.09, 0.24); tone('sine', 180, 100, 0.1, 0.2, sfx, ctx.currentTime + 0.16); },
    sleep() { [79, 76, 72, 67, 64].forEach((m, i) => tone('sine', N(m), 0, 0.5, 0.12, sfx, ctx.currentTime + i * 0.22, 0.03)); },
    nope() { tone('triangle', 300, 220, 0.12, 0.12); },
    chirp() { const f = 2600 + Math.random() * 1500, t = ctx.currentTime, n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) tone('sine', f, f * (1.15 + Math.random() * 0.2), 0.07, 0.045, amb, t + i * 0.11); },
    crackle() { noise('highpass', 1800 + Math.random() * 2500, 0, 1.5, 0.03, 0.07, amb); },
  };
  // 합성 환경음: 물소리 · 귀뚜라미 · 새 · 모닥불
  let waterGain, cricketGain, fireT = 0, birdT = 2;
  function synthAmbience(dt) {
    const e = A.env, t = ctx.currentTime;
    if (!waterGain) {
      const ws = ctx.createBufferSource(); ws.buffer = noiseBuf; ws.loop = true;
      const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 520; wf.Q.value = 0.5;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23; const lg = ctx.createGain(); lg.gain.value = 180; lfo.connect(lg); lg.connect(wf.frequency); lfo.start();
      waterGain = ctx.createGain(); waterGain.gain.value = 0;
      ws.connect(wf); wf.connect(waterGain); waterGain.connect(amb); ws.start();
      const co = ctx.createOscillator(); co.type = 'sine'; co.frequency.value = 4300;
      const cm = ctx.createOscillator(); cm.type = 'square'; cm.frequency.value = 17; const cmg = ctx.createGain(); cmg.gain.value = 0.5;
      const cg = ctx.createGain(); cg.gain.value = 0;
      cricketGain = ctx.createGain(); cricketGain.gain.value = 0;
      cm.connect(cmg); cmg.connect(cg.gain); co.connect(cg); cg.connect(cricketGain); cricketGain.connect(amb); co.start(); cm.start();
      const slow = ctx.createOscillator(); slow.frequency.value = 0.7; const sg = ctx.createGain(); sg.gain.value = 0.5; slow.connect(sg); sg.connect(cg.gain); slow.start();
    }
    waterGain.gain.setTargetAtTime(0.5 * e.water * (1 - e.indoor * 0.8), t, 0.3);
    cricketGain.gain.setTargetAtTime(0.03 * e.night * (1 - e.indoor * 0.7), t, 0.6);
    if (A.muted) return;
    if (e.night < 0.4 && !e.indoor) { birdT -= dt; if (birdT <= 0) { birdT = 2.5 + Math.random() * 6; SYN.chirp(); } }
    if (e.fire > 0.05) { fireT -= dt; if (fireT <= 0) { fireT = 0.05 + Math.random() * 0.3; if (Math.random() < e.fire) SYN.crackle(); } }
  }
  // 합성 음악: 칼림바 + 패드 + 베이스
  const PROG = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65], [52, 55, 59, 62], [57, 60, 64, 67], [50, 53, 57, 60], [55, 59, 62, 65]];
  const PENTA = [60, 62, 64, 67, 69, 72, 74, 76, 79];
  let bar = 0, nextBar = 0, melIdx = 4, timer = null;
  function pluck(m, when, gain, dur) {
    const f = N(m), o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 3.0;
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(gain, when + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    g2.gain.setValueAtTime(gain * 0.22, when); g2.gain.exponentialRampToValueAtTime(0.0001, when + 0.18);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(mus);
    o.start(when); o2.start(when); o.stop(when + dur + 0.05); o2.stop(when + 0.25);
  }
  function pad(notes, when, dur, gain) {
    for (const m of notes) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = 'triangle'; o.frequency.value = N(m); o.detune.value = (Math.random() - 0.5) * 12;
      f.type = 'lowpass'; f.frequency.value = 900;
      g.gain.setValueAtTime(0.0001, when); g.gain.linearRampToValueAtTime(gain, when + dur * 0.35); g.gain.linearRampToValueAtTime(0.0001, when + dur);
      o.connect(f); f.connect(g); g.connect(mus); o.start(when); o.stop(when + dur + 0.05);
    }
  }
  function scheduleBar() {
    const night = A.env.night > 0.5, indoor = A.env.indoor > 0.5;
    const beat = night ? 0.82 : 0.68, barLen = beat * 4;
    const ch = PROG[bar % PROG.length], t0 = nextBar;
    pad(ch.map((m) => m - 12), t0, barLen * 1.05, night ? 0.035 : 0.045);
    tone('sine', N(ch[0] - 24), 0, beat * 1.8, 0.11, mus, t0, 0.02);
    if (!night) tone('sine', N(ch[2] - 24), 0, beat * 1.2, 0.07, mus, t0 + beat * 2, 0.02);
    const pat = night ? [0, 2, 1, 3] : [0, 1, 2, 3, 2, 1];
    pat.forEach((k, i) => { if (Math.random() < (night ? 0.8 : 0.9)) pluck(ch[k] + (indoor ? 12 : 0), t0 + i * (barLen / pat.length), 0.07, night ? 1.3 : 0.9); });
    const steps = night ? 4 : 8;
    for (let i = 0; i < steps; i++) {
      if (Math.random() < (night ? 0.42 : 0.55)) {
        melIdx = Math.max(0, Math.min(PENTA.length - 1, melIdx + Math.floor(Math.random() * 5) - 2));
        pluck(PENTA[melIdx] + 12, t0 + i * (barLen / steps) + (i % 2 ? 0.02 : 0), 0.085, 1.1);
      }
    }
    nextBar += barLen; bar++;
  }
  function startSynthMusic() {
    if (!ctx || timer) return;
    nextBar = ctx.currentTime + 0.4;
    timer = setInterval(() => { if (!ctx || ctx.state !== 'running') return; if (nextBar < ctx.currentTime) nextBar = ctx.currentTime + 0.1; while (nextBar < ctx.currentTime + 0.6) scheduleBar(); }, 200);
  }

  A.preload();
})();
