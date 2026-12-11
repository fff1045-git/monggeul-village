'use strict';
/* 몽글마을 · beach — 바닷가 손님 이벤트 (음유시인 해랑)
   처음 온 주인공에게 보리가 달려와 "바닷가에 손님이 왔다"는 소식을 전한다 → 마을 사람들이 남쪽 부두 앞 모래밭에 모여 있다
   → 가 보면 배를 타고 온 음유시인 해랑이 인사하고 환영의 노래(assets/audio/bgm_bard.mp3)를 들려준다 → 다 함께 박수, 환영 선물.
   그날 하루 해랑과 배는 바닷가에 남아 있고(말을 걸면 노래를 한 번 더 들을 수 있다), 다음 날 아침 떠난다.
   진행은 저장 칸 'beach' 에 남는다: [단계, 끝난 날]   단계 = none(아직) · gather(모여 있음) · done(끝남)
   이미 하던 저장으로 이어서 해도 아직 이 일을 겪지 않았으면 시작한다.
   모델: Meshy 로 만든 assets/evt_bard · evt_boat (manifest 의 bard · boat) 가 있으면 쓰고, 없으면 코드로 만든 임시 모델.
   대사(EVT)는 tools/voice/lines.mjs 가 그대로 읽어 목소리를 만든다 — 말하는 이 → 장면 → 줄. 고치면 목소리도 다시 만든다. */
(function () {
  const THREE = window.THREE, G = window.G;
  const GM = G.game, UI = G.ui, W = G.world, CH = G.chars;
  if (!GM || !UI || !W || !CH || !THREE) return;
  const P = GM.player, cam = GM.cam;
  const snd = (n, o) => G.audio.play(n, o);

  /* ------------------------------------------------------------ 대사 */
  const EVT = {
    bori: {
      news: ['헉헉… 너 새로 이사 온 친구 맞지? 반가워, 나는 보리야!', '있잖아, 방금 바닷가에 배 한 척이 들어왔어! 바다 건너에서 손님이 왔대!', '마을 사람들 다 바닷가에 모여 있어. 남쪽 부두로 와! 나 먼저 간다!'],
      cheer: ['우와아! 최고야! 박수, 박수!'],
    },
    moka: {
      come: ['왔구나! 이쪽이야, 새 친구. 바다 건너에서 손님이 오셨어.'],
      gift: ['자, 이건 마을 사람들이 모은 환영 선물이야. 앞으로 잘 지내 보자!'],
    },
    ruru: { boat: ['저 배 좀 보세요. 저렇게 작은 배로 바다를 건너왔대요!'] },
    pong: { saw: ['배가 들어오는 걸 내가 제일 먼저 봤지. 부두 끝에서 찌를 보고 있었거든.'] },
    bard: {
      hello: ['반가워, 새 친구! 나는 바람 따라 바다를 건너 다니는 음유시인, 해랑이야.', '가는 마을마다 이야기를 모아 노래로 엮어. 이 마을에 새 친구가 왔다길래 서둘러 왔지.', '환영의 노래를 한 곡 들려줄게. 잘 들어 봐!'],
      after: ['고마워! 이 노래는 이제 이 마을의 노래야. 몽글마을에 온 걸 환영해!', '나는 오늘 하루 이 바닷가에 머물 거야. 노래가 또 듣고 싶으면 언제든 놀러 와.'],
      greet: ['어서 와! 바닷바람이 참 좋지?', '또 왔구나. 오늘은 무슨 이야기를 들려줄까?'],
      chat: ['바다 건너 마을에는 하늘을 헤엄치는 고래 이야기가 있어. 언젠가 노래로 만들 거야.', '내 배는 낡았지만 튼튼해. 밤에는 별을 보고 길을 찾지.', '이 마을은 바람이 순하고 사람들이 다정하네. 노래가 저절로 나와.'],
      pick: ['어떤 노래가 좋아? 골라 봐!'],
      song1: ['좋아, 바다를 건너오며 흥얼거리던 노래야.'],
      song2: ['신나는 걸로 간다! 빠르게 따라와!'],
      song3: ['다 같이 좌로 우로! 춤추는 노래야!'],
      bye: ['또 놀러 와, 새 친구!'],
    },
  };
  const WHO = {
    bard: { name: '해랑', color: '#3f8f8a', pitch: 1.12 },
    moka: { name: '모카', color: '#b9785a', pitch: 0.82 }, bori: { name: '보리', color: '#dd8a3c', pitch: 1.28 },
    ruru: { name: '루루', color: '#e488ae', pitch: 1.55 }, pong: { name: '퐁이', color: '#5a98cc', pitch: 1.04 },
  };
  const GIFT = 500;
  // 해랑의 노래 세 곡 (ElevenLabs Music, 가사는 tools/audio_spec.json) — dance: 해랑의 몸짓, bpm: 박자, every: 음표가 나오는 간격(초)
  const SONGS = [
    { file: 'bgm_bard.mp3', title: '바다 건너 왔어요', dance: 'sway', bpm: 92, len: 44, every: 0.42 },
    { file: 'bgm_bard2.mp3', title: '바람 타고 랩', dance: 'bob', bpm: 128, len: 39, every: 0.24 },
    { file: 'bgm_bard3.mp3', title: '몽글몽글 댄스', dance: 'dance', bpm: 124, len: 44, every: 0.28 },
  ];

  /* ------------------------------------------------------------ 자리 (남쪽 부두 앞 모래밭) */
  const BARD = { x: -6.0, z: 22.9, yaw: Math.PI };            // 부두 들머리, 마을(북쪽)을 본다
  const BOAT = { x: -3.75, z: 27.2, yaw: Math.PI };            // 부두 동쪽 물가에 끌어올린 배 (뱃머리는 뭍 쪽, 꼬리는 물에)
  const LOOK = { x: -5.1, z: 25.0 };                           // 장면에서 카메라가 볼 곳: 해랑과 그 뒤의 배 · 바다가 함께 들어온다
  const RING = { moka: -1.35, ruru: -0.62, pong: 0.62, bori: 1.35 };  // 해랑을 둘러싼 반원(각도) — 가운데는 주인공 자리
  const ringAt = (a, r) => ({ x: BARD.x + Math.sin(a) * r, z: BARD.z - Math.cos(a) * r });
  const SPOT = ringAt(0, 3.4);
  const NEAR = 7.5;                                            // 이만큼 다가오면 환영 장면이 시작된다

  const S = (G.beach = { s: 'none', day: 0, step: '', wait: 0, t: 0, bard: null, boat: null, song: null, homes: {}, runner: null, shown: false, EVT, BARD, BOAT });
  const npc = (id) => (GM.npcs || []).find((n) => n.id === id);
  const outdoorsFree = () => GM.state === 'play' && !GM.indoor && !UI.dialog.open && !UI.modal && !GM.fishing && !(G.lookStage && G.lookStage.open);

  /* ------------------------------------------------------------ 화면에 보이는지 */
  const _p = new THREE.Vector3();
  function seen(x, y, z) {
    if (GM.indoor || !G.camera) return false;
    _p.set(x, y, z).project(G.camera);
    return _p.z < 1 && Math.abs(_p.x) < 1.15 && Math.abs(_p.y) < 1.15;
  }
  const okGround = (x, z) => !isNaN(W.groundY(x, z)) && W.heightAt(x, z) > W.WL + 0.06;

  /* ------------------------------------------------------------ 모델 */
  // fit: 'y' = 높이를 size 로, 'len' = 가로 · 세로 중 긴 쪽을 size 로 (배처럼 길쭉한 것 — 긴 쪽을 z 축으로 돌려 둔다)
  async function glbModel(key, size, fit) {
    try {
      const g = await G.assets.glb(key);
      if (!g) return null;
      const m = G.assets.restyle(g.scene);
      const holder = new THREE.Group(); holder.add(m);
      let b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3());
      if (fit === 'len' && sz.x > sz.z * 1.15) { m.rotation.y = Math.PI / 2; m.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(m); sz = b.getSize(new THREE.Vector3()); }
      m.scale.multiplyScalar(size / Math.max(0.01, fit === 'len' ? Math.max(sz.x, sz.z) : sz.y));
      const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
      m.position.x -= c.x; m.position.z -= c.z; m.position.y -= b2.min.y;
      holder.userData.glb = true;
      return holder;
    } catch (e) { console.warn('[몽글마을] ' + key + ' 모델을 읽지 못했습니다', e); return null; }
  }
  // 임시 배: 작은 나무배 + 돛
  function standInBoat() {
    const C = G.props.C, B = G.props.box, mb = G.MB();
    mb.add('std', B(1.3, 0.5, 3.1, 0.22), C.WOOD, { p: [0, 0.26, 0], top: C.WOOD_L });
    mb.add('std', B(1.06, 0.1, 2.7, 0.04), C.WOOD_D, { p: [0, 0.48, 0] });
    mb.add('std', B(1.0, 0.08, 0.34, 0.03), C.WOOD_L, { p: [0, 0.58, 0.45] });
    mb.add('std', G.P.cylB(0.045, 0.06, 2.5, 7), C.WOOD_D, { p: [0, 0.5, 0.2] });
    mb.add('std', B(0.04, 1.45, 1.15, 0.02), C.CLOTH, { p: [0, 1.75, -0.18] });
    mb.add('std', B(0.05, 0.22, 1.17, 0.02), C.TERRA, { p: [0, 1.35, -0.18] });
    mb.add('std', B(0.02, 0.18, 0.34, 0.01), '#3f8f8a', { p: [0, 2.9, 0.05] });
    return mb.group();
  }
  // 임시 음유시인: 마을 사람과 같은 몸에 청록 옷 + 작은 류트
  function standInBard() {
    CH.FOLK.bard = CH.FOLK.bard || { name: '해랑', top: '#3f8f8a', topLight: '#6fb5a8', bottom: '#5a4a6a', brow: '#5a3a2a', browTilt: 0.04, skin: '#f2c8a2', boots: '#8a5a3c', hat: 'acorn' };
    const a = CH.createFolk('bard', 1.32);
    const C = G.props.C, mb = G.MB();
    mb.add('std', G.P.sphere(0.2, 12, 9), C.WOOD_L, { p: [0, 0, 0], s: [1, 1.15, 0.55] });
    mb.add('std', G.P.cylB(0.03, 0.035, 0.42, 6), C.WOOD_D, { p: [0, 0.12, 0] });
    mb.add('std', G.P.cylB(0.06, 0.06, 0.02, 10), C.WOOD_D, { p: [0, 0.02, 0.11], r: [Math.PI / 2, 0, 0] });
    const lute = mb.group();
    lute.rotation.set(0.3, 0, 0.9); lute.position.set(0.04, -0.05, 0.12);
    if (a.handR) a.handR.add(lute);
    return a;
  }
  // 몸짓: 리그(임시 모델)는 제 동작을 쓰고, Meshy 모델(굳은 모형)은 통째로 살짝 흔든다
  function wrapBard(model, rig) {
    const group = new THREE.Group();
    group.add(rig ? rig.group : model);
    const base = model ? model.position.y : 0;
    return {
      group, rig, model, height: 1.32, talking: 0, playing: 0, cheerT: 0, t: Math.random() * 5, vkey: 'bard',   // vkey: 목소리 묶음 assets/voice/bard.js (js/chatter.js)
      play(name) { if (rig) return rig.play(name); this.cheerT = 1; return 1; },
      setMotion(m) { if (rig) rig.setMotion(m); },
      update(dt) {
        this.t += dt;
        if (rig) { rig.talking = this.talking; rig.update(dt); }
        this.cheerT = Math.max(0, this.cheerT - dt * 1.1);
        this.pw = G.damp(this.pw || 0, this.playing ? 1 : 0, 4, dt);            // 노래 몸짓 세기 (부드럽게 들어가고 나온다)
        const inner = rig ? rig.group : model, b0 = rig ? 0 : base;
        const t = this.t, talk = this.talking ? 1 : 0, w = this.pw;
        // 박자: 노래가 흐르는 시각(songT)에 맞춘다
        const beat = 60 / (this.bpm || 96), u = (this.songT || 0) / beat, PI = Math.PI;
        let x = 0, y = 0, rz = 0, rx = 0, ry = 0;
        if (this.dance === 'dance') {                       // 좌우로 스텝을 밟으며 춤춘다 (한 박에 한쪽)
          const sw = Math.sin(PI * u);
          x = 0.15 * sw; rz = -0.13 * sw; ry = 0.28 * sw; y = 0.065 * Math.abs(Math.sin(2 * PI * u));
        } else if (this.dance === 'bob') {                  // 빠른 랩: 박마다 통통 튀며 고개를 끄덕인다
          y = 0.05 * Math.abs(Math.sin(PI * u)); rx = 0.07 * Math.sin(2 * PI * u); rz = 0.04 * Math.sin(PI * u * 0.5);
        } else {                                            // 웅얼웅얼 노래: 천천히 몸을 흔든다
          rz = 0.07 * Math.sin(PI * u / 2); ry = 0.06 * Math.sin(PI * u / 4); y = 0.015 * Math.abs(Math.sin(PI * u));
        }
        if (rig) { inner.position.set(x * w, y * w, 0); inner.rotation.set(rx * w, ry * w, rz * w); return; }
        inner.position.x = x * w;
        inner.position.y = b0 + 0.012 * Math.sin(t * 2.1) * (1 - w) + y * w + talk * 0.022 * Math.abs(Math.sin(t * 13)) + this.cheerT * 0.16 * Math.abs(Math.sin(t * 8.5));
        inner.rotation.z = rz * w + talk * 0.02 * Math.sin(t * 7);
        inner.rotation.x = rx * w;
        inner.rotation.y = ry * w;
      },
    };
  }

  /* ------------------------------------------------------------ 배치 */
  function placeBard() {
    const a = S.bard; if (!a) return;
    a.group.position.set(BARD.x, W.standY(BARD.x, BARD.z), BARD.z);
    a.group.rotation.y = BARD.yaw;
  }
  function setPresent(on) {
    S.shown = !!on;
    if (S.bard) S.bard.group.visible = !!on;
    if (S.boat) S.boat.visible = !!on;
    if (S.col) { S.col.r = on ? 0.42 : 0; }
    for (const c of S.boatCols || []) c.r = on ? c.r0 : 0;
  }
  // 마을 사람을 반원 자리로: 화면에 안 보이면 바로 옮기고, 보이면 그쪽으로 뛰어가다가 안 보일 때 옮긴다
  function sendToRing(n, instant) {
    if (!S.homes[n.id]) S.homes[n.id] = { hx: n.hx, hz: n.hz, wander: n.wander };
    const q = ringAt(RING[n.id], 2.6);
    n.away = true; n.faceAt = BARD; n.hx = q.x; n.hz = q.z; n.wander = 0;
    if (instant || !seen(n.x, n.y + 0.7, n.z)) { n.x = q.x; n.z = q.z; n.y = W.standY(q.x, q.z); n.yaw = n.yawT = Math.atan2(BARD.x - q.x, BARD.z - q.z); n.state = 'idle'; n.t = 2; n._go = null; }
    else { n.state = 'evt'; n._go = { x: q.x, z: q.z, run: 2.9, t: 0, vanish: true, ring: q }; }
  }
  function sendHome(n) {
    const h = S.homes[n.id];
    n.away = false; n.faceAt = null;
    if (h) { n.hx = h.hx; n.hz = h.hz; n.wander = h.wander; }
    n.x = n.hx; n.z = n.hz; n.y = W.standY(n.x, n.z); n.state = 'idle'; n.t = 1; n._go = null;
    delete S.homes[n.id];
  }
  function moveRunners(dt) {
    for (const n of GM.npcs || []) {
      const g = n._go;
      if (!g || n.state !== 'evt') continue;
      g.t += dt;
      const dx = g.x - n.x, dz = g.z - n.z, d = Math.hypot(dx, dz);
      const hidden = !seen(n.x, n.y + 0.7, n.z);
      if (d < 0.15 || (g.vanish && hidden && g.t > 0.4) || g.t > 25) {
        if (g.then) { const f = g.then; n._go = null; f(n); continue; }
        n._go = null; n.state = 'idle'; n.t = 2; n.actor.setMotion('idle');
        if (d >= 0.15) { const q = g.ring || g; n.x = q.x; n.z = q.z; n.y = W.standY(q.x, q.z); }
        continue;
      }
      const sp = Math.min(g.run, d * 3 + 0.4), nx = n.x + (dx / d) * sp * dt, nz = n.z + (dz / d) * sp * dt;
      if (!isNaN(W.groundY(nx, nz))) { n.x = nx; n.z = nz; }
      n.yawT = Math.atan2(dx, dz);
      n.actor.setMotion(g.run > 2 ? 'run' : 'walk');
    }
  }

  /* ------------------------------------------------------------ 대화 이어 가기 */
  function speakerOf(who) { if (who === 'bard') return S.bard; const n = npc(who); return n ? n.actor : null; }
  function chain(steps, done) {
    let i = 0;
    const next = () => {
      if (i >= steps.length) { if (done) done(); return; }
      const st = steps[i++];
      if (typeof st === 'function') { st(next); return; }
      const w = WHO[st.who], n = st.who === 'bard' ? null : npc(st.who);
      if (n) { n.yawT = Math.atan2(P.x - n.x, P.z - n.z); if (st.act) n.actor.play(st.act); }
      if (st.who === 'bard' && st.act && S.bard) S.bard.play(st.act);
      const focus = st.who === 'bard' ? LOOK : n;
      if (focus) cam.focus = focus;
      if (focus) GM.faceTo(focus.x, focus.z);
      UI.dialog.start({ name: w.name, color: w.color, pitch: w.pitch, speaker: speakerOf(st.who), lines: st.lines, onDone: () => { if (n && n.faceAt) n.yawT = Math.atan2(n.faceAt.x - n.x, n.faceAt.z - n.z); next(); } });
    };
    next();
  }

  /* ------------------------------------------------------------ 1) 소식: 보리가 달려온다 */
  function news() {
    S.step = 'news';
    for (const id of ['moka', 'ruru', 'pong']) { const n = npc(id); if (n) sendToRing(n, false); }
    const b = npc('bori');
    if (!b) { gather(); return; }
    if (!S.homes.bori) S.homes.bori = { hx: b.hx, hz: b.hz, wander: b.wander };
    // 카메라 뒤쪽(보이지 않는 곳)에서 나타나 주인공에게 뛰어온다
    const fx = P.x - G.camera.position.x, fz = P.z - G.camera.position.z, fl = Math.hypot(fx, fz) || 1;
    const back = Math.hypot(fx, fz) + 3.5;
    let sx = null, sz = null;
    for (const da of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {
      const c = Math.cos(da), s = Math.sin(da), ux = (fx / fl) * c - (fz / fl) * s, uz = (fx / fl) * s + (fz / fl) * c;
      const x = P.x - ux * back, z = P.z - uz * back;
      if (okGround(x, z) && !W.blocked(x, z, 0.4) && !seen(x, W.standY(x, z) + 0.6, z)) { sx = x; sz = z; break; }
    }
    if (sx === null) { const a = P.yaw + Math.PI * 0.75; sx = P.x + Math.sin(a) * 7; sz = P.z + Math.cos(a) * 7; if (!okGround(sx, sz)) { sx = P.x + 2; sz = P.z + 2; } }
    b.x = sx; b.z = sz; b.y = W.standY(sx, sz); b.away = true; b.faceAt = null;
    const stop = Math.atan2(sx - P.x, sz - P.z), gx = P.x + Math.sin(stop) * 1.35, gz = P.z + Math.cos(stop) * 1.35;
    b.state = 'evt';
    GM.lock(Math.hypot(gx - sx, gz - sz) / 3.4 + 0.4);                 // 보리가 달려오는 동안 잠깐 멈춰 기다린다
    b._go = { x: gx, z: gz, run: 3.4, t: 0, then: (n) => {
      n.state = 'evt'; n.actor.setMotion('idle'); n.yawT = Math.atan2(P.x - n.x, P.z - n.z);
      n.actor.play('wave'); P.actor.play('wave');
      chain([{ who: 'bori', lines: EVT.bori.news }], () => {
        cam.focus = null;
        // 바닷가 쪽으로 뛰어가다가 화면에서 벗어나면 반원 자리로 옮긴다
        const q = ringAt(RING.bori, 2.6);
        n.hx = q.x; n.hz = q.z; n.wander = 0; n.faceAt = BARD;
        n._go = { x: q.x, z: q.z, run: 3.4, t: 0, vanish: true, ring: q };
        gather();
      });
    } };
  }
  function gather() {
    S.s = 'gather'; S.step = '';
    setPresent(true);
    GM.save();
  }

  /* ------------------------------------------------------------ 2) 바닷가: 환영 장면 */
  function scene() {
    S.step = 'walk'; S.t = 0;
    cam.yawWant = Math.PI;                                               // 뭍에서 바다 쪽을 보게: 해랑 얼굴과 뒤쪽의 배 · 바다가 함께 보인다
    for (const id in RING) { const n = npc(id); if (n && n.state === 'evt' && n._go && !n._go.then) { const q = ringAt(RING[id], 2.6); n.x = q.x; n.z = q.z; n._go = null; n.state = 'idle'; } }
    const nav = GM.nav;
    if (nav && Math.hypot(P.x - SPOT.x, P.z - SPOT.z) > 0.9) {
      nav.on = true; nav.x = SPOT.x; nav.z = SPOT.z; nav.tree = null; nav.best = 1e9; nav.stall = 0; nav.indoor = GM.indoor; nav.hold = false; nav.follow = false;
    }
  }
  async function sceneTalk() {
    S.step = 'talk';
    if (GM.nav) GM.nav.on = false;
    P.speed = 0;
    // 걸어오다 막혔거나 다른 데로 가 버렸으면: 잠깐 화면을 어둡게 하고 제자리(반원 가운데)에 세운다 — 장면에 주인공이 꼭 들어오게
    if (Math.hypot(P.x - SPOT.x, P.z - SPOT.z) > 2.2) {
      GM.lock(2);
      await UI.fade(true);
      P.x = SPOT.x; P.z = SPOT.z; P.y = W.standY(P.x, P.z);
      P.yaw = P.yawTarget = Math.atan2(BARD.x - P.x, BARD.z - P.z);
      await UI.fade(false);
      P.lock = 0;
    }
    chain([
      { who: 'moka', lines: EVT.moka.come, act: 'wave' },
      { who: 'ruru', lines: EVT.ruru.boat },
      { who: 'pong', lines: EVT.pong.saw },
      { who: 'bard', lines: EVT.bard.hello, act: 'wave' },
    ], () => song(0, welcomeSongEnd));
  }
  // 노래를 듣다가 다른 데로 갔을 수도 있다: 가까이(12m) 있고 한가하면 바로 마무리, 아니면 돌아올 때까지 기다린다
  const nearAndFree = (r) => GM.state === 'play' && !GM.indoor && !UI.dialog.open && !UI.modal && !GM.fishing && GM.dist(BARD.x, BARD.z) < r;
  function welcomeSongEnd() { if (nearAndFree(12)) afterSong(); else S.step = 'after'; }
  function afterSong() {
    S.step = 'talk';
    cam.yawWant = Math.PI;
    for (const id in RING) { const n = npc(id); if (n) n.actor.play('cheer'); }
    P.actor.play('cheer'); if (S.bard) S.bard.play('cheer');
    snd('fanfare');
    G.fx.burst('confetti', BARD.x, W.standY(BARD.x, BARD.z) + 1.6, BARD.z - 1.2, 26);
    GM.after(1.1, () => chain([
      { who: 'bori', lines: EVT.bori.cheer, act: 'cheer' },
      { who: 'bard', lines: EVT.bard.after },
      { who: 'moka', lines: EVT.moka.gift },
    ], () => {
      GM.addCoins(GIFT);
      UI.toast('환영 선물로 ' + GIFT + '코인을 받았다!', 'coin', true);
      cam.focus = null; cam.yawWant = null;
      S.s = 'done'; S.day = G.env.day; S.step = ''; S.after = 0;
      GM.save();
    }));
  }

  /* ------------------------------------------------------------ 노래 (세 곡) */
  // 노래하는 동안에도 주인공은 자유롭다: 처음엔 노래하는 해랑을 보여 주다가, 움직이거나 무엇을 하면 곧바로 평소 카메라로 돌아간다.
  // 소리는 해랑에게서 멀어질수록 작아지고(7m 안은 그대로, 32m 밖은 안 들림), 가까이 있을 때만 배경 음악을 줄인다.
  function releaseCam() {
    if (!S.camHeld) return;
    S.camHeld = false;
    cam.focus = null; cam.yawWant = null; cam.yaw = 0;                    // 한 번에 평소 방향으로 (조작 방향이 도중에 돌지 않게)
  }
  function song(idx, onEnd) {
    const sg = SONGS[idx] || SONGS[0];
    S.step = 'song'; S.t = 0; S.songEnd = onEnd; S.songIdx = idx; S.noteT = 0.2; S.waveT = 1.5;
    S.camHeld = true; S.from = [P.x, P.z];
    cam.focus = LOOK; cam.yawWant = Math.PI;
    GM.faceTo(BARD.x, BARD.z);
    if (S.bard) { S.bard.playing = 1; S.bard.dance = sg.dance; S.bard.bpm = sg.bpm; S.bard.songT = 0; }
    if (G.chatter && 'quiet' in G.chatter) G.chatter.quiet = Math.max(G.chatter.quiet || 0, 6);
    let el = null;
    if (!G.audio.muted) {
      try {
        el = new Audio((window.G_AUDIO_BASE || 'assets/audio/') + sg.file);
        el.volume = 0;
        const p = el.play();
        if (p && p.catch) p.catch(() => { S.songFail = true; });
      } catch (e) { el = null; }
    }
    S.song = el; S.songFail = !el && !G.audio.muted;
    S.songLen = sg.len;
    UI.toast('♪ 해랑의 노래 「' + sg.title + '」');
  }
  function stopSong(ended) {
    const el = S.song;
    S.song = null;
    if (el) { try { el.pause(); } catch (e) { /* 무시 */ } }
    G.audio.hold = false;
    if (S.bard) { S.bard.playing = 0; }
    releaseCam();
    if (ended) applause();
    const f = S.songEnd; S.songEnd = null; S.step = '';
    if (f) f();
  }
  // 노래가 끝까지 불리면 들은 이들이 박수를 친다 (가까이 있을 때만, 멀수록 작게). 환영 노래 뒤의 환호는 afterSong 이 맡는다
  function applause() {
    if (GM.indoor) return;
    const d = GM.dist(BARD.x, BARD.z);
    if (d > 24) return;
    snd('clap', { vol: d < 8 ? 1 : Math.max(0.25, 1 - (d - 8) / 16) });
    if (S.s !== 'done') return;
    if (S.bard) S.bard.play('cheer');
    for (const id in RING) {
      const n = npc(id);
      if (n && !n.actor.busy && n.state !== 'talk' && Math.hypot(n.x - BARD.x, n.z - BARD.z) < 12) n.actor.play('cheer');
    }
  }
  function updateSong(dt) {
    S.t += dt;
    const el = S.song, sg = SONGS[S.songIdx] || SONGS[0];
    // 움직이거나 다른 일을 시작하면 장면 카메라를 푼다
    if (S.camHeld && (P.speed > 0.2 || (GM.nav && GM.nav.on) || UI.dialog.open || UI.modal || GM.indoor || GM.fishing || Math.hypot(P.x - S.from[0], P.z - S.from[1]) > 0.4)) releaseCam();
    if (S.camHeld && G.guide) G.guide.idle = 0;                       // 노래를 보고 있는 동안에는 조작 안내 카드를 띄우지 않는다
    const d = GM.indoor ? 99 : GM.dist(BARD.x, BARD.z);
    const near = d < 7 ? 1 : Math.max(0, 1 - (d - 7) / 25);
    G.audio.hold = true;                                               // 해랑이 노래하는 동안에는 배경 음악을 잠시 멈춘다 (사용자 요청 2026-12-11, 끝나면 다시 나온다)
    if (near > 0.25 && G.chatter && 'quiet' in G.chatter) G.chatter.quiet = Math.max(G.chatter.quiet || 0, 0.8);   // 노래가 들리는 곳에서는 다들 조용히 듣는다
    if (el) {
      const dur = el.duration > 0 && isFinite(el.duration) ? el.duration : S.songLen, c = el.currentTime || 0;
      const fade = Math.min(1, S.t / 0.6, (dur - c) / 0.5 + 0.2);
      el.volume = G.audio.muted ? 0 : Math.max(0, Math.min(1, 0.72 * fade * near));
      if (S.bard) S.bard.songT = c;
      if (el.ended || (c > 1 && c >= dur - 0.05)) { stopSong(true); return; }
    } else if (S.bard) S.bard.songT = S.t;
    if (!el && S.t > (G.audio.muted || S.songFail ? 4 : S.songLen)) { stopSong(true); return; }
    if (S.t > 90) { stopSong(); return; }
    // 기타에서 음표가 날아오른다
    S.noteT -= dt;
    if (S.noteT <= 0) { S.noteT = sg.every * (0.7 + Math.random() * 0.6); spawnNote(); if (sg.dance !== 'sway' && Math.random() < 0.4) spawnNote(); }
    // 마을 사람들: 춤곡에는 폴짝폴짝, 다른 곡에는 가끔 손을 흔든다
    S.waveT -= dt;
    if (S.waveT <= 0) {
      S.waveT = sg.dance === 'dance' ? 0.9 + Math.random() * 0.8 : sg.dance === 'bob' ? 1.8 + Math.random() * 1.2 : 2.5 + Math.random() * 2;
      const ids = Object.keys(RING), n = npc(ids[Math.floor(Math.random() * ids.length)]);
      if (n && n.away && !n.actor.busy && n.state !== 'talk') n.actor.play(sg.dance === 'dance' ? 'cheer' : 'wave');
    }
  }

  /* ------------------------------------------------------------ 음표 (기타 둘레에서 날아오르는 작은 그림) */
  const NOTE_COLORS = [0xffd25a, 0xff9ec2, 0x8fd3ff, 0x9be3a6, 0xc7a6ff];
  let noteTex = null;
  const notes = [], _nv = new THREE.Vector3();
  function noteTextures() {
    if (noteTex) return noteTex;
    const make = (beamed) => {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const g = c.getContext('2d');
      g.lineCap = 'round'; g.lineJoin = 'round';
      const shape = (pad, col) => {           // pad 만큼 두껍게 그리면 테두리, 0 이면 속
        g.fillStyle = col; g.strokeStyle = col;
        const head = (x, y) => { g.beginPath(); g.ellipse(x, y, 19 + pad, 13 + pad, -0.4, 0, Math.PI * 2); g.fill(); };
        const line = (x0, y0, x1, y1, w) => { g.lineWidth = w + pad * 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
        if (!beamed) {
          head(48, 94); line(64, 88, 64, 20, 9);
          g.lineWidth = 9 + pad * 2; g.beginPath(); g.moveTo(64, 22); g.quadraticCurveTo(92, 36, 86, 66); g.stroke();
        } else {
          head(34, 98); head(92, 86); line(50, 92, 50, 28, 9); line(108, 80, 108, 16, 9); line(50, 26, 108, 14, 15);
        }
      };
      shape(7, '#5a3a22');
      shape(0, '#ffffff');
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    noteTex = [make(false), make(true)];
    return noteTex;
  }
  // 해랑 모델에서 높이 yMin 위쪽(머리 · 모자 챙)이 앞으로 가장 많이 나온 곳 (해랑 기준 z, 미터)
  function frontOf(group, yMin) {
    let z = 0.3;
    const v = new THREE.Vector3();
    group.updateMatrixWorld(true);
    group.traverse((m) => {
      if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
      const pos = m.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 2) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); group.worldToLocal(v); if (v.y > yMin && v.z > z) z = v.z; }
    });
    return Math.min(z, 0.8);
  }
  function spawnNote() {
    if (!S.bard || !S.shown) return;
    const tex = noteTextures();
    let n = notes.find((o) => !o.on);
    if (!n) {
      if (notes.length >= 30) return;
      const m = new THREE.SpriteMaterial({ map: tex[0], transparent: true, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(m); sp.renderOrder = 1.5; sp.visible = false; G.scene.add(sp);   // 물(1) 다음, 비쳐 보이는 나무(2) 앞에 그린다 — 나무 너머로 가려지지 않게
      n = { s: sp, on: false }; notes.push(n);
    }
    const mat = n.s.material, map = tex[Math.random() < 0.6 ? 0 : 1];
    if (mat.map !== map) { mat.map = map; mat.needsUpdate = true; }
    mat.color.setHex(NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)]);
    // 기타 둘레 (해랑 앞, 가슴 높이) — 해랑의 몸 좌표에서 세상 좌표로
    // 모자 챙보다 앞에서 생겨 앞쪽으로 흘러 올라간다 (사용자: "음표가 … 모자를 뚫고 지나간다. 모자 앞에서 흘러가게", 2026-12-11)
    if (S.noteFront == null) S.noteFront = frontOf(S.bard.group, 0.6) + 0.12;
    _nv.set((Math.random() - 0.5) * 0.4 + 0.05, 0.45 + Math.random() * 0.2, S.noteFront + Math.random() * 0.06);
    S.bard.group.localToWorld(_nv);
    const fwd = 0.08 + Math.random() * 0.25, side = (Math.random() - 0.5) * 0.5;   // 해랑이 보는 쪽(앞)으로만 · 옆으로 조금
    Object.assign(n, { on: true, t: 0, x0: _nv.x, y0: _nv.y, z0: _nv.z, life: 1.7 + Math.random() * 0.8, rise: 1.1 + Math.random() * 0.8, sw: 0.1 + Math.random() * 0.14, ph: Math.random() * 6.28, size: 0.24 + Math.random() * 0.12, dx: Math.sin(BARD.yaw) * fwd + Math.cos(BARD.yaw) * side, dz: Math.cos(BARD.yaw) * fwd - Math.sin(BARD.yaw) * side });
    n.s.visible = true;
  }
  function updateNotes(dt) {
    for (const n of notes) {
      if (!n.on) continue;
      n.t += dt;
      const u = n.t / n.life;
      if (u >= 1 || !S.shown) { n.on = false; n.s.visible = false; continue; }
      const e = 1 - (1 - u) * (1 - u);
      n.s.position.set(n.x0 + Math.sin(n.t * 3 + n.ph) * n.sw + n.dx * e, n.y0 + n.rise * e, n.z0 + n.dz * e);
      const sc = n.size * (0.45 + 0.55 * Math.min(1, u * 6));
      n.s.scale.set(sc, sc, sc);
      n.s.material.opacity = Math.min(1, u * 8) * (1 - Math.max(0, (u - 0.6) / 0.4));
      n.s.material.rotation = Math.sin(n.t * 4 + n.ph) * 0.3;
    }
  }

  /* ------------------------------------------------------------ 3) 끝난 뒤: 해랑에게 말 걸기 */
  function talkBard() {
    const w = WHO.bard;
    if (S.bard) { S.bard.play('wave'); }
    cam.focus = { x: BARD.x, z: BARD.z };
    GM.faceTo(BARD.x, BARD.z);
    P.actor.play('talk');
    cam.yawWant = Math.PI;
    const end = () => { cam.focus = null; cam.yawWant = null; };
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    cam.focus = LOOK;
    UI.dialog.start({
      name: w.name, color: w.color, pitch: w.pitch, speaker: S.bard, lines: [pick(EVT.bard.greet)],
      choices: [
        { label: '노래 들려줘', fn: () => pickSong(end) },
        { label: '바다 건너 이야기 해 줘', fn: () => UI.dialog.start({ name: w.name, color: w.color, pitch: w.pitch, speaker: S.bard, lines: [pick(EVT.bard.chat)], onDone: end }) },
        { label: '다음에 봐', fn: () => UI.dialog.start({ name: w.name, color: w.color, pitch: w.pitch, speaker: S.bard, lines: EVT.bard.bye, onDone: end }) },
      ],
    });
  }

  function pickSong(end) {
    const w = WHO.bard, say = (lines, more) => Object.assign({ name: w.name, color: w.color, pitch: w.pitch, speaker: S.bard, lines }, more);
    UI.dialog.start(say(EVT.bard.pick, {
      choices: SONGS.map((sg, i) => ({ label: '♪ ' + sg.title, fn: () => UI.dialog.start(say(EVT.bard['song' + (i + 1)], { onDone: () => song(i, end) })) }))
        .concat([{ label: '다음에 들을게', fn: () => UI.dialog.start(say(EVT.bard.bye, { onDone: end })) }]),
    }));
  }

  /* ------------------------------------------------------------ 길 안내: 바닷가가 어느 쪽인지 화살표로 */
  const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  function arrowTo(x, z) {
    if (!G.camera) return '';
    const fx = P.x - G.camera.position.x, fz = P.z - G.camera.position.z, fl = Math.hypot(fx, fz) || 1;
    const dx = x - P.x, dz = z - P.z;
    const a = (dx * fx + dz * fz) / fl, b = (dx * -fz + dz * fx) / fl;
    const k = ((Math.round(Math.atan2(b, a) / (Math.PI / 4)) % 8) + 8) % 8;
    return ARROWS[k];
  }

  /* ------------------------------------------------------------ 시스템 */
  G.system({
    name: 'beach',
    async init() {
      const bardModel = await glbModel('bard', 1.32);
      S.bard = wrapBard(bardModel, bardModel ? null : standInBard());
      G.scene.add(S.bard.group);
      placeBard();
      const boatModel = await glbModel('boat', 3.0, 'len');
      S.boat = boatModel || standInBoat();
      if (!boatModel) S.boat.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      S.boatY = Math.max(W.heightAt(BOAT.x, BOAT.z), W.WL) - 0.12;
      S.boat.position.set(BOAT.x, S.boatY, BOAT.z);
      S.boat.rotation.y = BOAT.yaw;
      G.scene.add(S.boat);
      S.col = W.addCircle(BARD.x, BARD.z, 0.42, 'npc');
      // 배가 모래밭에 걸쳐 있으니 뭍 쪽 몸통으로 걸어 들어가지 않게 (뱃머리 · 가운데)
      S.boatCols = [[-1.0, 0.62], [0.1, 0.72]].map(([dz, r]) => { const c = W.addCircle(BOAT.x, BOAT.z + dz * (BOAT.yaw === Math.PI ? 1 : -1), r, 'prop'); c.r0 = r; return c; });
      setPresent(false);
    },
    newGame() { S.s = 'none'; S.day = 0; S.step = ''; setPresent(false); },
    save: () => [S.s, S.day],
    load(d) {
      S.s = d && d[0] ? d[0] : 'none'; S.day = (d && d[1]) || 0; S.step = ''; S.wait = 0;
      for (const id in S.homes) { const n = npc(id); if (n) sendHome(n); }
      if (S.s === 'gather') { for (const id in RING) { const n = npc(id); if (n) sendToRing(n, true); } setPresent(true); }
      else setPresent(S.s === 'done' && S.day === G.env.day);
    },
    newDay() {
      if (S.s === 'done' && S.day < G.env.day) setPresent(false);
      for (const id in S.homes) { const n = npc(id); if (n && S.s !== 'gather') sendHome(n); }
    },
    targets(out) {
      if (!S.shown || S.s !== 'done' || S.step || GM.indoor) return;
      if (GM.dist(BARD.x, BARD.z) < 3.2) out.push({ x: BARD.x, z: BARD.z, r: 0.9, h: 1.8, label: WHO.bard.name + '에게 말 걸기', act: talkBard, pri: -0.3 });
    },
    hint() {
      if (GM.indoor) return null;
      const d = GM.dist(BARD.x, BARD.z);
      if (S.s === 'gather' && !S.step) return '바닷가(남쪽 부두)로 가 보자 ' + arrowTo(BARD.x, BARD.z) + ' ' + Math.round(d) + 'm';
      if (S.step === 'after') return '해랑에게 돌아가 보자 ' + arrowTo(BARD.x, BARD.z) + ' ' + Math.round(d) + 'm';
      return null;
    },
    onKey() { return S.step === 'news'; },                     // 보리가 달려오는 동안만 — 노래하는 동안에는 무엇이든 할 수 있다
    update(dt) {
      if (S.bard) { S.bard.update(dt); placeBard(); }
      if (S.boat && S.shown) { const t = G.U.uTime.value; S.boat.position.y = S.boatY + 0.012 * Math.sin(t * 1.3); S.boat.rotation.z = 0.012 * Math.sin(t * 0.9); }   // 꼬리 쪽이 물에 떠 있어 아주 조금만 흔들린다
      moveRunners(dt);
      // 화살표 안내 (js/marker.js): 마을 사람들이 모여 있는 동안 해랑 머리 위 · 화면 가장자리에 화살표
      updateNotes(dt);
      if (G.marker) { if (S.s === 'gather' && (!S.step || S.step === 'after')) G.marker.set('beach', { x: BARD.x, z: BARD.z, h: 2.6, label: '바닷가 손님' }); else G.marker.clear('beach'); }
      if (GM.state !== 'play') { S.playT = 0; return; }
      S.playT = (S.playT || 0) + dt;
      if (S.step === 'song') { updateSong(dt); return; }
      if (S.step === 'after') { if (nearAndFree(9)) afterSong(); return; }
      if (S.step === 'walk') {
        S.t += dt;
        const d = Math.hypot(P.x - SPOT.x, P.z - SPOT.z);
        if ((!GM.nav || !GM.nav.on || d < 0.5 || S.t > 5) && !UI.dialog.open) sceneTalk();
        return;
      }
      if (S.step) return;
      // 아직 겪지 않았으면: 대화 · 창이 없을 때 잠깐 뒤 소식이 온다
      if (S.s === 'none') {
        if (outdoorsFree() && P.lock <= 0 && S.playT > 2.5) { S.wait += dt; if (S.wait > 1.4) { S.wait = 0; news(); } } else S.wait = 0;
        return;
      }
      if (S.s === 'gather') {
        if (outdoorsFree() && GM.dist(BARD.x, BARD.z) < NEAR) scene();
        return;
      }
      // 끝난 뒤: 주인공이 바닷가를 떠나면 마을 사람들은 집으로 돌아간다
      if (S.s === 'done') {
        const far = GM.indoor || GM.dist(BARD.x, BARD.z) > 16;
        for (const id in S.homes) {
          const n = npc(id);
          if (!n) { delete S.homes[id]; continue; }
          if (far && n.state !== 'talk' && !seen(n.x, n.y + 0.7, n.z) && !seen(S.homes[id].hx, n.y + 0.7, S.homes[id].hz)) sendHome(n);
        }
      }
    },
  });
})();
