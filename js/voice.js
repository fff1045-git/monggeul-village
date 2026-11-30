'use strict';
/* 몽글마을 · voice — 캐릭터 목소리
   대사 한 줄마다 ElevenLabs(eleven_v4)로 만든 실제 음성을 낸다.
   묶음의 소리는 어리고 귀엽게(높고 빠르게) 바꿔서 담는다 — 높이 · 빠르기는 tools/voice/cast.json 의 pitch · speed (원본은 assets/voice_src 에 그대로).
     묶음   assets/voice/<캐릭터>.js      moka · bori · ruru · pong(이웃) · me_m · me_f(주인공 남 · 여) · guide(첫 환영 안내)
     만들기 node tools/voice/lines.mjs → python tools/voice/voice.py gen → check --fix → build   (배역: tools/voice/cast.json)
   묶음에 없는 문장(직접 써서 하는 말 등)은 그 캐릭터의 음성에서 글자 소리를 잘라 이어 붙인 '옹알이'로 낸다.

   G.voice.say(key, text, o)  → 재생 손잡이 h, 또는 null(목소리 없음 → 부른 쪽은 예전처럼 글자만 찍는다)
       o.actor  말하는 동안 입을 움직일 캐릭터 · o.vol 0~1 · o.strict 묶음에 있는 줄만(옹알이 안 함)
       h.started · h.done · h.failed · h.dur(초) · h.chars()(지금까지 말한 글자 수) · h.level()(소리 크기 0~1) · h.stop() · h.space(pan, vol)
   G.voice.setMode('voice' | 'babble' | 'off')   실제 목소리 · 옹알이 · 끄기(글자 소리만)
   G.voice.miss                                   목소리 없이 지나간 줄(대사를 고친 뒤 다시 만들 때 참고) */
(function () {
  const G = window.G;
  if (!G || !G.audio) return;
  const A = G.audio;
  const BASE = window.G_VOICE_BASE || 'assets/voice/';
  const SELF_V = (function () { try { const m = /[?&]v=([^&]+)/.exec(document.currentScript.src); return m ? m[1] : ''; } catch (e) { return ''; } })();
  const KEYS = ['guide', 'me_m', 'me_f', 'moka', 'bori', 'ruru', 'pong'];
  const MODES = ['voice', 'babble', 'off'], MODE_KEY = 'monggeul-voice';
  const V = (G.voice = { mode: 'voice', vol: 1, packs: {}, live: [], miss: {}, hush: false, keys: KEYS });
  try { const m = localStorage.getItem(MODE_KEY); if (MODES.indexOf(m) >= 0) V.mode = m; } catch (e) { /* 저장소를 못 써도 된다 */ }

  V.setMode = function (m) {
    if (MODES.indexOf(m) < 0) return;
    V.mode = m;
    try { localStorage.setItem(MODE_KEY, m); } catch (e) { /* 무시 */ }
    if (m === 'off') V.stopAll(); else V.preload();
  };
  V.on = () => V.mode !== 'off' && !!A.ctx && !A.muted && A.ctx.state === 'running';

  /* ------------------------------------------------------------ 묶음 읽기 (캐릭터마다 스크립트 하나, 필요할 때 읽는다) */
  const loading = {};
  function adopt(key, raw) {
    const bin = atob(raw.b64), n = bin.length, u8 = new Uint8Array(n);
    for (let i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    raw.b64 = null;
    try { delete window.G_VOICE[key]; } catch (e) { window.G_VOICE[key] = null; }
    // speed: 묶음의 소리에 이미 들어가 있는 말 빠르기 배수 (tools/voice/cast.json) — 옹알이 글자 길이를 여기에 맞춘다
    return (V.packs[key] = { key, v: raw.v, voice: raw.voice, rate: raw.rate || 1, gain: raw.gain || 1, speed: raw.speed || 1, lines: raw.lines, bytes: u8, syl: null });
  }
  V.load = function (key) {
    if (V.packs[key] !== undefined) return Promise.resolve(V.packs[key]);
    if (loading[key]) return loading[key];
    return (loading[key] = new Promise((res) => {
      const fin = () => {
        const raw = window.G_VOICE && window.G_VOICE[key];
        let p = null;
        try { if (raw && raw.b64 && raw.lines) p = adopt(key, raw); } catch (e) { p = null; }
        if (!p) V.packs[key] = null;                       // 묶음이 없다: 이 캐릭터는 글자만
        res(p);
      };
      if (window.G_VOICE && window.G_VOICE[key]) { fin(); return; }
      const s = document.createElement('script');
      s.src = BASE + key + '.js' + (SELF_V ? '?v=' + SELF_V : '');
      s.onload = fin; s.onerror = fin;
      document.head.appendChild(s);
    }));
  };
  // 한꺼번에 읽지 않고 하나씩 차례로 (게임 시작을 방해하지 않게)
  let preloading = null;
  V.preload = function (keys) {
    if (!keys && preloading) return preloading;
    let p = Promise.resolve();
    for (const k of keys || KEYS) p = p.then(() => V.load(k)).then(() => new Promise((r) => setTimeout(r, 60)));
    if (!keys) preloading = p;
    return p;
  };
  V.has = (key, text) => !!(V.packs[key] && V.packs[key].lines[text]);

  /* ------------------------------------------------------------ 소리 풀기 (쓸 때 풀고, 최근 것만 기억한다) */
  const bufs = new Map();
  function decode(p, text) {
    const id = p.key + '|' + text;
    let c = bufs.get(id);
    if (c) { bufs.delete(id); bufs.set(id, c); return c; }
    const e = p.lines[text];
    const ab = p.bytes.buffer.slice(e[0], e[0] + e[1]);
    c = new Promise((res) => {
      let done = false;
      const fin = (b) => { if (done) return; done = true; if (!b) bufs.delete(id); res(b || null); };
      try { const pr = A.ctx.decodeAudioData(ab, fin, () => fin(null)); if (pr && pr.catch) pr.catch(() => fin(null)); } catch (err) { fin(null); }
    });
    bufs.set(id, c);
    if (bufs.size > 36) bufs.delete(bufs.keys().next().value);
    return c;
  }
  let out = null;
  function chain() {
    if (out && out.context === A.ctx) return out;
    out = A.ctx.createGain(); out.gain.value = V.vol;
    out.connect((A.nodes && A.nodes.master) || A.ctx.destination);
    V.out = out;
    return out;
  }

  /* ------------------------------------------------------------ 재생 손잡이 */
  function Handle(key, text, o) {
    this.key = key; this.text = text; this.o = o; this.started = false; this.done = false; this.failed = false;
    this.dur = 0; this.t0 = 0; this.rate = 1; this.times = null; this.env = null; this.n = 0; this.age = 0; this.srcs = []; this.babble = false;
  }
  Handle.prototype.time = function () { return this.started ? Math.max(0, A.ctx.currentTime - this.t0) : 0; };
  // 지금까지 말한 글자 수 (글자가 소리보다 아주 조금 먼저 나온다)
  Handle.prototype.chars = function () {
    if (this.done) return this.text.length;
    if (!this.started || !this.times) return 0;
    const t = (this.time() + 0.05) * this.rate * 100, tm = this.times;
    let n = this.n;
    while (n < tm.length && tm[n] <= t) n++;
    return (this.n = n);
  };
  // 지금 소리 크기 0~1 (입 모양에 쓴다)
  Handle.prototype.level = function () {
    if (!this.started || this.done) return 0;
    if (!this.env) return 0.8;
    const i = Math.floor((this.time() * this.rate) / 0.05);
    return i < this.env.length ? (this.env.charCodeAt(i) - 48) / 9 : 0;
  };
  Handle.prototype.space = function (pan, vol) {
    if (pan !== undefined && pan !== null) { this.panV = pan; if (this.pan) this.pan.pan.value = pan; }
    if (vol !== undefined && vol !== null) { this.vol = vol; if (this.gain) this.gain.gain.setTargetAtTime(vol * this.pg, A.ctx.currentTime, 0.08); }
  };
  Handle.prototype.stop = function () {
    this.cancel = true;
    if (this.done) return;
    if (this.gain) {
      const t = A.ctx.currentTime;
      try { this.gain.gain.cancelScheduledValues(t); this.gain.gain.setTargetAtTime(0, t, 0.025); } catch (e) { /* 무시 */ }
      for (const s of this.srcs) { try { s.stop(t + 0.12); } catch (e) { /* 이미 멈춤 */ } }
    }
    finish(this);
  };
  function talk(a, on) {
    if (!a || a._vtalk === on) return;
    a._vtalk = on;
    if (a.kit && a.kit.setTalking) a.kit.setTalking(on); else a.talking = on ? 1 : 0;
  }
  function finish(h) {
    if (h.done) return;
    h.done = true;
    talk(h.o.actor, false);
    if (h.o.actor) h.o.actor._vtalk = undefined;
    if (h.o.onEnd) { try { h.o.onEnd(h); } catch (e) { /* 무시 */ } }
  }
  function wire(h, p) {
    const ctx = A.ctx, g = ctx.createGain();
    h.pg = p.gain; g.gain.value = h.vol * p.gain;
    let last = g;
    if (ctx.createStereoPanner) { h.pan = ctx.createStereoPanner(); h.pan.pan.value = h.panV || 0; g.connect(h.pan); last = h.pan; }
    last.connect(chain());
    h.gain = g;
    return g;
  }

  /* ------------------------------------------------------------ 실제 목소리 */
  function playClip(h, p, buf) {
    const ctx = A.ctx, g = wire(h, p), s = ctx.createBufferSource();
    s.buffer = buf; s.playbackRate.value = h.rate;
    s.connect(g);
    h.srcs.push(s);
    h.dur = buf.duration / h.rate;
    h.t0 = ctx.currentTime + 0.02;
    h.started = true;
    s.onended = () => finish(h);
    s.start(h.t0);
  }

  /* ------------------------------------------------------------ 옹알이: 그 캐릭터의 음성에서 글자 소리를 잘라 이어 붙인다 */
  const isSyl = (c) => c >= 0 && c <= 11171;
  function sylDB(p) {
    if (p.syl) return p.syl;
    const db = (p.syl = { exact: new Map(), cv: new Map(), v: new Map(), all: [] });
    const push = (m, k, u) => { let a = m.get(k); if (!a) m.set(k, (a = [])); a.push(u); };
    for (const text in p.lines) {
      const e = p.lines[text], tm = e[3], end = e[2] / 10, env = e[4] || '';
      if (!tm || tm.length !== text.length) continue;
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i) - 0xac00;
        if (!isSyl(c)) continue;
        let j = i + 1;
        while (j < text.length && tm[j] <= tm[i]) j++;
        const len = Math.min((j < text.length ? tm[j] : end) - tm[i], 20 / p.speed);
        if (len < 8 / p.speed) continue;
        // 소리가 또렷한 조각만 쓴다 (쉬는 구간 · 작은 소리는 뺀다): 그 구간의 소리 크기(0~9) 평균과 가장 작은 값
        const f0 = Math.floor(tm[i] / 5), f1 = Math.max(f0 + 1, Math.ceil((tm[i] + len) / 5));
        let sum = 0, min = 9, k = 0;
        for (let f = f0; f < f1 && f < env.length; f++) { const v = env.charCodeAt(f) - 48; sum += v; if (v < min) min = v; k++; }
        if (!k || sum / k < 5 || min < 3) continue;
        const u = [text, tm[i] / 100, len / 100];
        push(db.exact, text[i], u); push(db.cv, Math.floor(c / 28), u); push(db.v, Math.floor(c / 28) % 21, u); db.all.push(u);
      }
    }
    return db;
  }
  function pickUnit(db, ch, c, need, i) {
    const tiers = isSyl(c) ? [db.exact.get(ch), db.cv.get(Math.floor(c / 28)), db.v.get(Math.floor(c / 28) % 21), db.all] : [db.all];
    for (const list of tiers) {
      if (!list || !list.length) continue;
      for (const u of list) if (need.has(u[0])) return u;             // 이미 풀기로 한 음성에서 먼저 (풀 소리 수를 줄인다)
      if (need.size < 10) return list[(i * 7 + ch.charCodeAt(0)) % list.length];
    }
    return db.all[(i * 7) % db.all.length];
  }
  function canBabble(p, text) { return /[가-힣a-zA-Z0-9]/.test(text) && sylDB(p).all.length > 30; }
  function startBabble(h, p, text) {
    const db = sylDB(p), units = [], need = new Map(), times = [];
    let t = 0;
    for (let i = 0; i < text.length; i++) {
      times.push(Math.round(t * 100));
      const ch = text[i], c = ch.charCodeAt(0) - 0xac00;
      if (isSyl(c) || /[a-zA-Z0-9]/.test(ch)) {
        const u = pickUnit(db, ch, c, need, i);
        need.set(u[0], 1);
        const d = Math.max(0.12 / p.speed, Math.min(u[2], 0.19 / p.speed));   // 한 글자 길이 (묶음의 말 빠르기에 맞춘다 — 지금 설정으로 약 0.07~0.1초, 초당 열 글자 남짓 재잘재잘)
        units.push([u, t, d, i]);
        t += d * 0.92;                                                // 살짝 겹쳐서 끊기지 않게
      } else if (ch === ' ') t += 0.04 / p.speed;
      else if (ch === ',' || ch === '·') t += 0.1 / p.speed;
      else if ('.!?…~'.indexOf(ch) >= 0) t += 0.14 / p.speed;
    }
    h.babble = true; h.times = times; h.rate = p.rate * 1.06;
    Promise.all([...need.keys()].map((k) => decode(p, k).then((b) => [k, b]))).then((list) => {
      if (h.cancel) return;
      const map = new Map(list);
      const ctx = A.ctx, g = wire(h, p), r = h.rate, t0 = ctx.currentTime + 0.03;
      let any = false;
      for (const [u, at, d, i] of units) {
        const buf = map.get(u[0]);
        if (!buf) continue;
        const s = ctx.createBufferSource(), eg = ctx.createGain(), st = t0 + at / r, len = d / r;
        s.buffer = buf; s.playbackRate.value = r * (1 + (((i * 5) % 7) - 3) * 0.012);     // 글자마다 음높이를 조금씩 흔든다
        eg.gain.setValueAtTime(0, st); eg.gain.linearRampToValueAtTime(1, st + 0.012);
        eg.gain.setValueAtTime(1, st + Math.max(0.02, len - 0.03)); eg.gain.linearRampToValueAtTime(0, st + len);
        s.connect(eg); eg.connect(g);
        s.start(st, Math.min(u[1], Math.max(0, buf.duration - d)), d + 0.02); s.stop(st + len + 0.02);
        h.srcs.push(s);
        any = true;
      }
      if (!any) { h.failed = true; finish(h); return; }
      h.dur = t / r + 0.04; h.t0 = t0; h.started = true;
    });
  }

  /* ------------------------------------------------------------ 말하기 */
  V.say = function (key, text, o) {
    o = o || {};
    text = String(text || '');
    if (!text || !V.on()) return null;
    const p = V.packs[key];
    if (p === undefined) { V.load(key); return null; }                 // 아직 읽는 중: 이번 한 번은 글자만
    if (!p) return null;
    const e = p.lines[text];
    if (!e) V.miss[key + '|' + text] = 1;
    const babble = V.mode === 'babble' || !e;
    if (babble && (o.strict || !canBabble(p, text))) return null;
    const h = new Handle(key, text, o);
    h.rate = p.rate * (o.rate || 1); h.vol = o.vol === undefined ? 1 : o.vol; h.panV = o.pan || 0;
    V.live.push(h);
    if (babble) startBabble(h, p, text);
    else {
      h.times = e[3]; h.env = e[4];
      decode(p, text).then((buf) => { if (h.cancel) return; if (!buf) { h.failed = true; finish(h); return; } playClip(h, p, buf); });
    }
    return h;
  };
  V.stopAll = function () { for (const h of V.live.slice()) h.stop(); };
  V.busy = (key) => V.live.some((h) => !h.done && (!key || h.key === key));

  V.update = function (dt) {
    for (let i = V.live.length - 1; i >= 0; i--) {
      const h = V.live[i];
      if (!h.done && !h.started) { h.age += dt; if (h.age > 1.5) { h.cancel = true; h.failed = true; finish(h); } }   // 소리를 풀지 못했다
      if (!h.done && h.started && h.time() > h.dur + (h.babble ? 0.02 : 0.5)) finish(h);
      if (h.done) { V.live.splice(i, 1); continue; }
      if (h.o.actor) talk(h.o.actor, h.started && h.level() > 0.2);
    }
  };

  // 목소리가 나오는 줄에서는 글자 소리(삐)를 내지 않는다
  const play0 = A.play;
  A.play = function (name, o) { if (name === 'blip' && V.hush) return; return play0.call(A, name, o); };

  G.system({
    name: 'voice',
    init() { if (V.mode !== 'off') setTimeout(() => V.preload(), 1200); },
    update(dt) { V.update(dt); },
  });
})();
