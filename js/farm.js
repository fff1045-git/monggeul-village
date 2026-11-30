'use strict';
/* 몽글마을 · farm — 텃밭과 작물 (야채.png 기준: 나무 텃밭·돌 텃밭, 채소·과일 7종)
   씨앗 심기 → 물 주기(젖어 있는 동안만 자람) → 다 자라면 뽑기 */
(function () {
  const THREE = window.THREE, G = window.G, P = G.P, IT = G.items;
  const m4 = G.m4, TAU = Math.PI * 2;
  const F = (G.farm = { crops: {}, order: [], glb: {} });
  const geo = {};
  const cached = (key, fn) => geo[key] || (geo[key] = fn());
  const paint = (amt) => (c, x, y, z) => { c.multiplyScalar(1 - amt + 2 * amt * G.noise3(x * 6 + 1, y * 6, z * 6 + 4)); };
  const S = (o) => Object.assign({ smooth: true, fn: paint(0.06) }, o || {});
  const GREEN = '#7fb45a', GREEN_D = '#5c9a4e', GREEN_L = '#a6cc6e';

  /* ------------------------------------------------------------ 작물 정의 (time: 다 자라는 데 필요한 '젖은' 시간, 초) */
  const crop = (id, name, time, price, n, desc) => { F.crops[id] = { id, name, seed: 's_' + id, time, price, n }; F.order.push(id); IT.defs[id] = { id, name, cat: 'crop', price, desc }; IT.list.push(id); IT.defs['s_' + id] = { id: 's_' + id, name: name + ' 씨앗', cat: 'seed', price: Math.round(price * 0.3 / 10) * 10, desc: '텃밭에 심는 ' + name + ' 씨앗. 물을 주면 자란다.', crop: id }; IT.list.push('s_' + id); };
  crop('carrot', '당근', 70, 140, 1, '흙에서 쑥 뽑아낸 주황빛 뿌리채소.');
  crop('turnip', '순무', 80, 160, 1, '하얗고 동그란 뿌리에 잎이 무성하다.');
  crop('potato', '감자', 85, 150, 2, '땅속에서 조용히 굵어진 포슬포슬한 감자.');
  crop('cabbage', '양배추', 100, 210, 1, '겹겹이 싸인 잎이 아삭하다.');
  crop('tomato', '토마토', 110, 180, 2, '햇볕을 듬뿍 받아 빨갛게 익었다.');
  crop('strawberry', '딸기', 120, 220, 2, '새콤달콤, 씨가 콕콕 박힌 열매.');
  crop('grape', '포도', 140, 320, 1, '송이송이 탐스러운 보랏빛 열매.');
  IT.defs.plot_wood = { id: 'plot_wood', name: '나무 텃밭', cat: 'plot', price: 500, desc: '나무틀로 짠 텃밭. 여섯 칸에 작물을 심을 수 있다.' };
  IT.defs.plot_stone = { id: 'plot_stone', name: '돌 텃밭', cat: 'plot', price: 380, desc: '돌을 둘러 만든 텃밭. 세 칸에 작물을 심을 수 있다.' };
  IT.list.push('plot_wood', 'plot_stone');
  IT.cats.splice(1, 0, ['crop', '채소']);

  /* ------------------------------------------------------------ 수확물 모델 */
  const leaf = (b, p, r, s, hex) => b.add(P.sphere(1, 10, 8), hex || GREEN, S({ m: m4(p, r, s || [0.12, 0.025, 0.07]), fn: paint(0.07) }));
  const PROD = {
    carrot() { const b = G.B(); b.add(P.latheS([[0, 0], [0.05, 0.03], [0.105, 0.2], [0.13, 0.35], [0.1, 0.42], [0, 0.44]], 12, 16), '#f08a3c', S({ top: '#f6a652' })); for (let i = 0; i < 3; i++) leaf(b, [Math.cos(i * 2.1) * 0.05, 0.55, Math.sin(i * 2.1) * 0.05], [0, -i * 2.1, 1.2, 'YZX'], [0.14, 0.03, 0.065]); return b.build(); },
    turnip() { const b = G.B(); b.add(P.sphere(0.19, 14, 10), '#f6f0e4', S({ p: [0, 0.2, 0], s: [1, 0.92, 1], top: '#dfe8c4', topPow: 3 })); b.add(new THREE.ConeGeometry(0.05, 0.1, 8).rotateX(Math.PI), '#f6f0e4', S({ p: [0, 0.0, 0] })); for (let i = 0; i < 4; i++) leaf(b, [Math.cos(i * 1.6) * 0.07, 0.5, Math.sin(i * 1.6) * 0.07], [0, -i * 1.6, 1.05, 'YZX'], [0.17, 0.03, 0.09]); return b.build(); },
    potato() { const b = G.B(); const g = P.blob(11, 2, 0.1, 1.2); b.add(g, '#e4c48c', { smooth: true, p: [0, 0.14, 0], s: [0.22, 0.16, 0.17], fn: paint(0.07) }); for (let i = 0; i < 4; i++) b.add(P.sphere(0.014, 6, 5), '#c49a62', S({ p: [Math.cos(i * 1.9) * 0.12, 0.16 + Math.sin(i * 2.3) * 0.06, 0.13], fn: null })); return b.build(); },
    cabbage() { const b = G.B(); b.add(P.sphere(0.2, 14, 10), '#b8d67c', S({ p: [0, 0.2, 0], top: '#d4e8a0' })); for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; b.add(P.sphere(1, 12, 8), '#7fb45a', S({ m: m4([Math.cos(a) * 0.16, 0.13, Math.sin(a) * 0.16], [0, -a, 0.9, 'YZX'], [0.2, 0.035, 0.17]), fn: paint(0.07) })); } return b.build(); },
    tomato() { const b = G.B(); b.add(P.sphere(0.19, 14, 10), '#e8483a', S({ p: [0, 0.17, 0], s: [1, 0.86, 1], top: '#f06a4a' })); for (let i = 0; i < 5; i++) leaf(b, [Math.cos(i * 1.257) * 0.07, 0.335, Math.sin(i * 1.257) * 0.07], [0, -i * 1.257, 0.15, 'YZX'], [0.08, 0.016, 0.035], GREEN_D); b.add(P.cylB(0.018, 0.022, 0.07, 6), GREEN_D, S({ p: [0, 0.33, 0] })); return b.build(); },
    strawberry() { const b = G.B(); b.add(P.latheS([[0, 0], [0.085, 0.07], [0.145, 0.2], [0.125, 0.3], [0, 0.33]], 12, 16), '#e8484a', S({ top: '#f0685c' })); for (let i = 0; i < 10; i++) { const a = i * 2.4, y = 0.07 + (i % 4) * 0.055, r = 0.07 + (y - 0.07) * 0.45; b.add(P.sphere(0.012, 6, 4), '#ffe6a0', S({ p: [Math.cos(a) * r, y, Math.sin(a) * r], fn: null })); } for (let i = 0; i < 5; i++) leaf(b, [Math.cos(i * 1.257) * 0.06, 0.335, Math.sin(i * 1.257) * 0.06], [0, -i * 1.257, 0.2, 'YZX'], [0.08, 0.016, 0.04], GREEN); return b.build(); },
    grape() { const b = G.B(); const pts = [[0, 0.3, 0], [-0.08, 0.3, 0.02], [0.08, 0.3, -0.02], [0, 0.3, 0.09], [-0.045, 0.2, 0.04], [0.045, 0.2, 0], [0, 0.2, -0.06], [0, 0.11, 0.02], [0.02, 0.24, 0.1]]; for (const p of pts) b.add(P.sphere(0.065, 10, 8), '#8a5cb4', S({ p, top: '#a67ccc' })); b.add(P.cylB(0.016, 0.02, 0.1, 6), '#7a9a4e', S({ p: [0, 0.34, 0] })); leaf(b, [0.08, 0.42, 0], [0, 0, 0.3], [0.1, 0.02, 0.06]); return b.build(); },
  };
  for (const id in PROD) IT.model[id] = () => (F.glb[id] ? F.glb[id].clone() : G.mesh(cached('prod' + id, PROD[id]), G.M.gloss));
  // 씨앗 봉투: 봉투에 작물 색 점
  const seedCol = { carrot: '#f08a3c', turnip: '#f6f0e4', potato: '#e4c48c', cabbage: '#b8d67c', tomato: '#e8483a', strawberry: '#e8484a', grape: '#8a5cb4' };
  for (const id of F.order) IT.model['s_' + id] = () => G.mesh(cached('seed' + id, () => { const b = G.B(); b.add(P.box(0.26, 0.3, 0.1, 0.05, 2), '#ecd9b4', S({ p: [0, 0.15, 0] })); b.add(P.box(0.2, 0.05, 0.11, 0.02, 2), '#b9a27c', S({ p: [0, 0.3, 0], fn: null })); b.add(P.sphere(0.07, 10, 8), seedCol[id], S({ p: [0, 0.14, 0.05], s: [1, 1, 0.4], fn: null })); return b.build(); }), G.M.std);

  /* ------------------------------------------------------------ 밭에서 자라는 모습 (단계: 0 씨앗, 1 새싹, 2 자라는 중, 3 다 자람) */
  const mound = (b) => b.add(P.sphere(1, 12, 8), '#7a4e36', S({ p: [0, 0.0, 0], s: [0.2, 0.07, 0.2], top: '#96664a' }));
  const stake = (b, h) => b.add(P.cylB(0.022, 0.028, h, 6), '#c98a50', S({ p: [0.05, 0, -0.04] }));
  const GROW = {
    seed(b) { mound(b); b.add(P.sphere(0.022, 6, 5), GREEN_L, S({ p: [0, 0.07, 0], fn: null })); },
    sprout(b) { mound(b); b.add(P.cylB(0.014, 0.02, 0.1, 6), GREEN, S({ sway: 0, swayTop: 0.4 })); for (const sx of [-1, 1]) b.add(P.sphere(1, 10, 8), GREEN_L, S({ m: m4([sx * 0.06, 0.12, 0], [0, 0, sx * 0.5], [0.075, 0.018, 0.045]), sway: 0.5 })); },
    carrot(b, m) { for (let i = 0; i < 5; i++) { const a = i * 1.26; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN : GREEN_L, S({ m: m4([Math.cos(a) * 0.05, 0.2, Math.sin(a) * 0.05], [0, -a, 1.2, 'YZX'], [0.2, 0.03, 0.07]), sway: 0.6 })); } if (m) b.add(P.sphere(0.11, 12, 8), '#f08a3c', S({ p: [0, 0.03, 0], s: [1, 0.8, 1] })); },
    turnip(b, m) { for (let i = 0; i < 5; i++) { const a = i * 1.26; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN : GREEN_D, S({ m: m4([Math.cos(a) * 0.07, 0.22, Math.sin(a) * 0.07], [0, -a, 1.0, 'YZX'], [0.22, 0.03, 0.11]), sway: 0.6 })); } if (m) b.add(P.sphere(0.15, 12, 8), '#f6f0e4', S({ p: [0, 0.04, 0], s: [1, 0.75, 1] })); },
    potato(b, m) { for (let i = 0; i < 7; i++) { const a = i * 0.9, r = 0.05 + (i % 3) * 0.05; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN_D : GREEN, S({ m: m4([Math.cos(a) * r, 0.12 + (i % 3) * 0.06, Math.sin(a) * r], [0.3, a, 0.4], [0.12, 0.03, 0.09]), sway: 0.5 })); } if (m) for (let i = 0; i < 3; i++) b.add(P.sphere(0.03, 8, 6), '#fbf6ea', S({ p: [Math.cos(i * 2.1) * 0.09, 0.3, Math.sin(i * 2.1) * 0.09], sway: 0.6, fn: null })); },
    cabbage(b, m) { b.add(P.sphere(m ? 0.21 : 0.13, 14, 10), '#b8d67c', S({ p: [0, m ? 0.2 : 0.13, 0], top: '#d4e8a0' })); const n = m ? 6 : 4; for (let i = 0; i < n; i++) { const a = (i / n) * TAU; b.add(P.sphere(1, 12, 8), '#7fb45a', S({ m: m4([Math.cos(a) * (m ? 0.18 : 0.12), 0.12, Math.sin(a) * (m ? 0.18 : 0.12)], [0, -a, 0.85, 'YZX'], [m ? 0.22 : 0.15, 0.035, m ? 0.18 : 0.12]), sway: 0.25 })); } },
    tomato(b, m) { stake(b, 0.9); b.add(P.cylB(0.022, 0.03, 0.78, 6), GREEN_D, S({ sway: 0, swayTop: 0.4 })); for (let i = 0; i < 7; i++) { const a = i * 2.2, y = 0.2 + i * 0.09; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN : GREEN_D, S({ m: m4([Math.cos(a) * 0.14, y, Math.sin(a) * 0.14], [0, -a, 0.3, 'YZX'], [0.17, 0.025, 0.11]), sway: 0.5 })); } if (m) for (const p of [[0.12, 0.42, 0.1], [-0.13, 0.3, 0.08], [0.04, 0.6, 0.13]]) { b.add(P.sphere(0.085, 12, 8), '#e8483a', S({ p, s: [1, 0.88, 1], sway: 0.35 })); } },
    strawberry(b, m) { for (let i = 0; i < 7; i++) { const a = i * 0.9; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN : GREEN_D, S({ m: m4([Math.cos(a) * 0.12, 0.16 + (i % 2) * 0.05, Math.sin(a) * 0.12], [0, -a, 0.35, 'YZX'], [0.15, 0.028, 0.12]), sway: 0.4 })); } if (m) for (const p of [[0.17, 0.08, 0.12], [-0.15, 0.07, 0.14], [0.02, 0.07, 0.2]]) b.add(new THREE.ConeGeometry(0.06, 0.12, 8).rotateX(Math.PI), '#e8484a', S({ p, sway: 0.2 })); },
    grape(b, m) { stake(b, 1.05); b.add(P.cylB(0.02, 0.028, 0.95, 6), '#8a6a4a', S({})); b.add(P.box(0.5, 0.035, 0.035, 0.012, 1), '#c98a50', S({ p: [0.02, 0.92, -0.04] })); for (let i = 0; i < 6; i++) { const a = i * 1.1, y = 0.45 + (i % 3) * 0.2; b.add(P.sphere(1, 10, 8), i % 2 ? GREEN : GREEN_D, S({ m: m4([Math.cos(a) * 0.16, y, Math.sin(a) * 0.1], [0.2, a, 0.3], [0.16, 0.025, 0.13]), sway: 0.45 })); } if (m) for (const p of [[0.1, 0.66, 0.1], [0.05, 0.6, 0.12], [0.15, 0.6, 0.1], [0.1, 0.54, 0.12], [0.1, 0.47, 0.11], [-0.14, 0.5, 0.09], [-0.1, 0.44, 0.1], [-0.17, 0.44, 0.09], [-0.13, 0.38, 0.1]]) b.add(P.sphere(0.045, 8, 6), '#8a5cb4', S({ p, sway: 0.3, top: '#a67ccc' })); },
  };
  F.stageGeo = (id, stage) => cached('grow' + id + stage, () => { const b = G.B(); if (stage === 0) GROW.seed(b); else if (stage === 1) GROW.sprout(b); else GROW[id](b, stage === 3); return b.build(); });
  F.stageOf = (g) => (g < 0.1 ? 0 : g < 0.38 ? 1 : g < 1 ? 2 : 3);
  // 성장도 g(0..1)에 맞는 메시를 준다 (단계가 바뀔 때만 새로 만든다)
  // 다 자란 작물은 Meshy 로 만든 수확물 모델(있을 때)을 흙에 심긴 모습으로 보여 준다.
  //   sink: 흙에 묻히는 비율, size: 크기, plant: 잎·줄기(코드로 만든 것)도 함께 그릴지, at: 열매를 다는 자리
  const RIPE = {
    carrot: { sink: 0.5, size: 0.62 },
    turnip: { sink: 0.3, size: 0.6 },
    cabbage: { sink: 0.06, size: 0.6 },
    potato: { plant: true, size: 0.3, sink: 0.4, at: [[0.16, 0, 0.1], [-0.13, 0, -0.1]] },
    tomato: { plant: true, size: 0.24, at: [[0.17, 0.4, 0.07], [-0.14, 0.58, 0.1], [0.04, 0.26, -0.17]] },
    strawberry: { plant: true, size: 0.2, at: [[0.2, 0.03, 0.12], [-0.19, 0.03, 0.1], [0.02, 0.03, -0.23]] },
    grape: { plant: true, size: 0.36, at: [[0.02, 0.5, 0.13]] },
  };
  function ripeMesh(id) {
    const r = RIPE[id], src = F.glb[id];
    const grp = new THREE.Group();
    if (r.plant) grp.add(G.mesh(F.stageGeo(id, 2), G.M.plant));          // 열매가 달리기 전의 포기
    const k = r.size / 0.42, h = (src.userData.h || 0.42) * k;
    for (const at of r.at || [[0, 0, 0]]) {
      const c = src.clone();
      c.scale.setScalar(k);
      c.position.set(at[0], at[1] - (r.sink || 0) * h, at[2]);
      c.rotation.y = at[0] * 7 + at[2] * 3;
      grp.add(c);
    }
    return grp;
  }
  F.cropMesh = function (id, g, old) {
    const st = F.stageOf(g);
    let m = old;
    if (!m || m.userData.stage !== st) {
      m = st === 3 && F.glb[id] && RIPE[id] ? ripeMesh(id) : G.mesh(F.stageGeo(id, st), G.M.plant);
      m.userData.stage = st;
    }
    const k = st === 1 ? G.lerp(0.6, 1.25, (g - 0.1) / 0.28) : st === 2 ? G.lerp(0.5, 1.0, (g - 0.38) / 0.62) : 1;
    m.scale.setScalar(k);
    return m;
  };

  /* ------------------------------------------------------------ 텃밭 모델 */
  const SOIL = '#7a4e36', SOIL_L = '#96664a';
  F.plots = {
    plot_wood: { w: 3.0, d: 2.0, slots: [[-0.95, -0.42], [0, -0.42], [0.95, -0.42], [-0.95, 0.44], [0, 0.44], [0.95, 0.44]], y: 0.3 },
    plot_stone: { w: 3.3, d: 1.6, slots: [[-0.95, 0], [0, 0], [0.95, 0]], y: 0.12 },
  };
  F.plotGeo = (type) => cached(type, () => {
    const b = G.B(), pl = F.plots[type];
    if (type === 'plot_wood') {
      const W2 = pl.w, D2 = pl.d, wood = '#e0a868', woodD = '#c98a4e';
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(P.rcyl(0.13, 0.16, 0.05, 10), woodD, S({ p: [sx * (W2 / 2 - 0.3), 0, sz * (D2 / 2 - 0.25)] }));
      b.add(P.box(W2, 0.1, D2, 0.05, 2), woodD, S({ p: [0, 0.16, 0] }));
      for (const sz of [-1, 1]) b.add(P.box(W2, 0.3, 0.18, 0.08, 3), wood, S({ p: [0, 0.31, sz * (D2 / 2 - 0.09)] }));
      for (const sx of [-1, 1]) b.add(P.box(0.18, 0.3, D2, 0.08, 3), wood, S({ p: [sx * (W2 / 2 - 0.09), 0.31, 0] }));
      const sg = new THREE.BoxGeometry(W2 - 0.3, 0.16, D2 - 0.3, 12, 1, 8);
      G.deform(sg, (v) => { if (v.y > 0) v.y += (G.noise2(v.x * 3.1 + 5, v.z * 3.1) - 0.5) * 0.09; }, true);
      b.add(sg, SOIL, { smooth: true, p: [0, 0.27, 0], fn: (c, x, y, z) => { c.lerp(new THREE.Color(SOIL_L), G.noise2(x * 4, z * 4) * 0.6); } });
    } else {
      const sg = new THREE.SphereGeometry(1, 20, 8, 0, TAU, 0, Math.PI / 2);
      G.deform(sg, (v) => { v.y *= 0.2 + (G.noise2(v.x * 3 + 2, v.z * 3) - 0.5) * 0.06; }, true);
      b.add(sg, SOIL, { smooth: true, s: [pl.w / 2 - 0.22, 1, pl.d / 2 - 0.2], p: [0, 0.02, 0], fn: (c, x, y, z) => { c.lerp(new THREE.Color(SOIL_L), G.noise2(x * 4, z * 4) * 0.6); } });
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU, x = Math.cos(a) * (pl.w / 2 - 0.12), z = Math.sin(a) * (pl.d / 2 - 0.12);
        b.add(P.blob(30 + i, 2, 0.1, 1.3), i % 3 ? '#d9d2c4' : '#c9c0b2', { smooth: true, p: [x, 0.1, z], s: [0.3, 0.17, 0.22], r: [0, -a + Math.PI / 2, 0], fn: paint(0.05), top: '#ece6da' });
      }
    }
    return b.build();
  });
  for (const type of ['plot_wood', 'plot_stone']) IT.model[type] = () => {
    const g = new THREE.Group();
    const m = F.glb[type + '_full'] ? F.glb[type + '_full'].clone() : F.glb[type] ? F.glb[type].clone() : G.mesh(F.plotGeo(type), G.M.soft);
    g.add(m);
    if (!F.glb[type]) { const pl = F.plots[type]; pl.slots.forEach((s, i) => { if (i % 2 === 0) { const c = G.mesh(F.stageGeo(i % 4 ? 'cabbage' : 'carrot', 3), G.M.plant); c.position.set(s[0], pl.y, s[1]); g.add(c); } }); }
    g.scale.setScalar(0.3);
    return g;
  };

  // Meshy GLB가 등록되어 있으면 수확물·텃밭·나무 열매 모델을 그것으로 바꾼다
  const PLOT_SIZE = { plot_wood: 2.5, plot_stone: 3.3 };      // 텃밭 모델의 가장 긴 변 (m)
  F.preload = async function () {
    const mf = window.G_MANIFEST || {}, man = mf.crops || {}, pfit = mf.plotFit || {};
    for (const id in man) {
      const g = await G.assets.glb('assets/' + man[id]);
      if (!g) continue;
      const root = G.assets.restyle(g.scene, { paint: 0.7, brush: 0.1, rim: 0.16 });
      const bb = new THREE.Box3().setFromObject(root), sz = bb.getSize(new THREE.Vector3());
      const base = id.replace(/_full$/, ''), isPlot = !!F.plots[base], isFruit = !!(IT.defs[id] && IT.defs[id].cat === 'fruit');
      const target = isPlot ? PLOT_SIZE[base] : isFruit ? 0.36 : 0.42;
      const sc = target / Math.max(sz.x, sz.y, sz.z);
      root.scale.setScalar(sc);
      // 나무 열매는 가운데를, 그 밖의 것은 밑바닥을 기준점으로 삼는다
      root.position.set(-(bb.min.x + sz.x / 2) * sc, (isFruit ? -(bb.min.y + sz.y / 2) : -bb.min.y) * sc, -(bb.min.z + sz.z / 2) * sc);
      const wrap = new THREE.Group(); wrap.add(root);
      wrap.userData.h = sz.y * sc;
      F.glb[id] = wrap;
      if (isPlot && id === base && pfit[base]) {            // 모델에 맞춰 텃밭의 크기·심는 칸·흙 높이를 바꾼다
        const f = pfit[base], pl = F.plots[base];
        pl.w = f.w * target; pl.d = f.d * target; pl.y = f.y * target - 0.04;
        if (f.slots && f.slots.length === pl.slots.length) pl.slots = f.slots.map((q) => [q[0] * target, q[1] * target]);
      }
      if (isFruit) IT.model[id] = () => wrap.clone();
    }
  };
})();
