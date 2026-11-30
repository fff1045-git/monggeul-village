'use strict';
/* 몽글마을 · items — 아이템 정의와 모델 (열매·꽃·주울 것·물고기·곤충·도구·가구·실내) */
(function () {
  const THREE = window.THREE, G = window.G, P = G.P, PR = G.props, C = PR.C, box = PR.box;
  const TAU = Math.PI * 2, m4 = G.m4;
  const col = (h) => new THREE.Color(h);
  const IT = (G.items = { defs: {}, list: [], model: {}, furnSize: {}, glb: {} });
  const def = (id, name, cat, price, desc, extra) => { IT.defs[id] = Object.assign({ id, name, cat, price, desc }, extra || {}); IT.list.push(id); };

  /* ------------------------------------------------------------ 정의 */
  def('apple', '사과', 'fruit', 120, '아삭하고 새콤한 빨간 열매.');
  def('peach', '복숭아', 'fruit', 150, '보송보송한 껍질 속에 단물이 가득.');
  def('pear', '배', 'fruit', 140, '한 입 베어 물면 시원한 물이 뚝뚝.');
  def('orange', '귤', 'fruit', 130, '껍질을 까면 온 동네에 향이 퍼진다.');
  def('cherry', '체리', 'fruit', 160, '둘이 꼭 붙어 다니는 사이좋은 열매.');
  def('acorn', '도토리', 'find', 40, '나무를 흔들면 가끔 떨어진다. 모자가 귀엽다.');
  def('twig', '나뭇가지', 'find', 20, '모닥불 땔감으로 딱 좋은 가지.');
  def('pebble', '조약돌', 'find', 60, '물가에서 반들반들하게 닳은 돌.');
  def('shell', '민물조개', 'find', 110, '호숫가 모래에 숨어 있던 조개껍데기.');
  def('feather', '깃털', 'find', 130, '어느 새가 떨어뜨리고 간 깃털.');
  def('mushroom', '버섯', 'find', 100, '숲 그늘에서 자라는 통통한 버섯.');
  def('daisy', '데이지', 'flower', 60, '풀밭에 가장 먼저 피는 꽃.');
  def('tulip', '튤립', 'flower', 80, '오므린 꽃잎이 컵처럼 생겼다.');
  def('bell', '초롱꽃', 'flower', 100, '바람이 불면 종소리가 날 것 같은 꽃.');
  def('bfly_white', '흰나비', 'bug', 160, '꽃밭을 팔랑팔랑 날아다닌다.');
  def('bfly_yellow', '노랑나비', 'bug', 180, '햇살 같은 날개를 가진 나비.');
  def('bfly_blue', '푸른부전나비', 'bug', 420, '보기 드문 하늘빛 날개의 나비.');
  def('ladybug', '무당벌레', 'bug', 200, '등에 점이 일곱 개. 꽃 위에서 쉰다.');
  def('bee', '꿀벌', 'bug', 260, '꽃가루를 잔뜩 묻히고 바쁘게 일한다.');
  def('dragonfly', '고추잠자리', 'bug', 300, '물가를 빠르게 가로지른다.');
  def('firefly', '반딧불이', 'bug', 350, '밤이 되면 물가에서 깜빡깜빡 빛난다.', { night: true });
  def('minnow', '송사리', 'fish', 90, '개울에서 떼 지어 다니는 작은 물고기.');
  def('crucian', '붕어', 'fish', 180, '연못에서 흔히 만나는 느긋한 물고기.');
  def('carp', '잉어', 'fish', 400, '수염이 멋진 큼직한 물고기.');
  def('trout', '무지개송어', 'fish', 600, '옆구리에 무지갯빛 띠가 있다.');
  def('catfish', '메기', 'fish', 500, '밤에 활발해지는 수염쟁이.', { night: true });
  def('goldfish', '금빛잉어', 'fish', 1500, '호수의 주인이라 불리는 전설의 물고기.');
  def('seed', '꽃씨', 'seed', 80, '풀밭에 심으면 꽃이 자란다. 물을 주면 더 빨리 핀다.');
  def('f_bed', '포근 침대', 'furn', 1800, '둥근 머리판이 달린 나무 침대.');
  def('f_desk', '서랍 책상', 'furn', 1200, '서랍 하나가 달린 낮은 책상.');
  def('f_chair', '둥근 의자', 'furn', 600, '푹신한 파란 방석이 놓인 의자.');
  def('f_sofa', '풀빛 소파', 'furn', 2000, '둘이 앉기 좋은 폭신한 소파.');
  def('f_table', '콩 모양 탁자', 'furn', 900, '강낭콩처럼 생긴 낮은 탁자.');
  def('f_wardrobe', '새싹 옷장', 'furn', 1600, '손잡이에 새싹 무늬가 그려진 옷장.');
  def('f_dresser', '하늘 서랍장', 'furn', 1400, '서랍이 세 칸인 하늘색 서랍장.');
  def('f_shelf', '아치 책장', 'furn', 1300, '윗부분이 둥근 나무 책장.');
  def('f_nightstand', '협탁', 'furn', 800, '분홍 손잡이 서랍이 달린 작은 탁자.');
  IT.furnSize = { f_bed: [1.6, 2.4], f_desk: [1.7, 1.0], f_chair: [0.8, 0.8], f_sofa: [2.1, 1.0], f_table: [1.6, 1.0], f_wardrobe: [1.35, 0.7], f_dresser: [1.6, 0.75], f_shelf: [1.5, 0.6], f_nightstand: [0.9, 0.7] };
  IT.furnKey = { f_bed: 'bed', f_desk: 'desk', f_chair: 'chair', f_sofa: 'sofa', f_table: 'table', f_wardrobe: 'wardrobe', f_dresser: 'dresser', f_shelf: 'shelf', f_nightstand: 'nightstand' };
  IT.cats = [['fruit', '열매'], ['flower', '꽃'], ['find', '주운 것'], ['bug', '곤충'], ['fish', '물고기'], ['furn', '가구']];

  /* ------------------------------------------------------------ 모델 도우미 */
  const geo = {};
  const cached = (key, fn) => geo[key] || (geo[key] = fn());
  const meshOf = (key, fn, mat) => () => G.mesh(cached(key, fn), G.M[mat || 'std']);
  const leafBit = (b, p, r, s, hex) => b.add(P.ico(1, 0), hex || '#7fb45a', { p, r, s: s || [0.09, 0.02, 0.05], facet: 0.08 });

  /* 열매 */
  IT.model.apple = meshOf('apple', () => { const b = G.B(); b.add(P.ico(0.16, 1), '#d84f48', { s: [1, 0.9, 1], top: '#f08458', jit: 0.012, facet: 0.09 }); b.add(box(0.025, 0.09, 0.025), C.WOOD_D, { p: [0, 0.17, 0] }); leafBit(b, [0.06, 0.2, 0], [0, 0, 0.5]); return b.build(); }, 'gloss');
  IT.model.peach = meshOf('peach', () => { const b = G.B(); b.add(P.ico(0.16, 1), '#f29a78', { s: [1, 0.95, 0.95], top: '#fbc4a0', jit: 0.012, facet: 0.08 }); leafBit(b, [0.05, 0.17, 0], [0, 0.4, 0.5]); return b.build(); }, 'gloss');
  IT.model.pear = meshOf('pear', () => { const b = G.B(); b.add(P.ico(0.15, 1), '#c6d468', { p: [0, -0.02, 0], top: '#e4e08c', facet: 0.08 }); b.add(P.ico(0.1, 1), '#dcdc80', { p: [0, 0.13, 0], facet: 0.08 }); b.add(box(0.025, 0.09, 0.025), C.WOOD_D, { p: [0, 0.25, 0] }); return b.build(); }, 'gloss');
  IT.model.orange = meshOf('orange', () => { const b = G.B(); b.add(P.ico(0.155, 1), '#f09a44', { s: [1, 0.88, 1], top: '#f8be5e', jit: 0.01, facet: 0.08 }); leafBit(b, [0.03, 0.15, 0], [0, 0, 0.3]); return b.build(); }, 'gloss');
  IT.model.cherry = meshOf('cherry', () => { const b = G.B(); for (const sx of [-1, 1]) { b.add(P.ico(0.09, 1), '#d2405a', { p: [sx * 0.09, 0, 0], top: '#ee6a78', facet: 0.08 }); b.add(box(0.016, 0.2, 0.016), '#6f9a4e', { p: [sx * 0.05, 0.15, 0], r: [0, 0, sx * 0.4] }); } leafBit(b, [0.04, 0.26, 0], [0, 0, 0.3]); return b.build(); }, 'gloss');
  /* 주울 것 */
  IT.model.acorn = meshOf('acorn', () => { const b = G.B(); b.add(P.ico(0.11, 1), '#c98a50', { s: [0.85, 1.1, 0.85], top: '#e2aa6c', facet: 0.08 }); b.add(P.dome(0.105, 7, 3), '#8a5a44', { p: [0, 0.05, 0], facet: 0.1 }); b.add(box(0.02, 0.06, 0.02), '#6a4638', { p: [0, 0.17, 0] }); return b.build(); });
  IT.model.twig = meshOf('twig', () => { const b = G.B(); b.add(P.cyl(0.022, 0.03, 0.5, 5), C.TRUNK, { r: [0, 0, 1.4], facet: 0.12 }); b.add(P.cyl(0.015, 0.02, 0.2, 5), C.TRUNK_D, { p: [0.08, 0.07, 0], r: [0, 0, 0.6] }); leafBit(b, [0.17, 0.14, 0], [0, 0, 0.6], [0.06, 0.015, 0.035]); return b.build(); });
  IT.model.pebble = meshOf('pebble', () => { const b = G.B(); b.add(P.ico(1, 1), '#c9c0d6', { s: [0.15, 0.09, 0.12], top: '#f0e8f0', jit: 0.12, facet: 0.07 }); return b.build(); });
  IT.model.shell = meshOf('shell', () => { const b = G.B(); const g = P.dome(0.15, 8, 3); b.add(g, '#f2b8b0', { s: [1, 0.5, 0.85], top: '#fff0e4', facet: 0.1, hue: 0.02 }); b.add(box(0.1, 0.03, 0.05), '#e0a098', { p: [0, 0.01, -0.12] }); return b.build(); }, 'gloss');
  IT.model.feather = meshOf('feather', () => { const b = G.B(); b.add(P.ico(1, 1), '#e8f0ff', { s: [0.07, 0.012, 0.22], top: '#ffffff', facet: 0.06, fn: (c, x, y, z) => { if (z > 0.1) c.lerp(col('#8fb0e8'), 0.6); } }); b.add(box(0.012, 0.012, 0.5), '#c8ccd8', { p: [0, 0.008, -0.03] }); return b.build(); });
  IT.model.mushroom = meshOf('mushroom', () => { const b = G.B(); b.add(P.cylB(0.05, 0.065, 0.16, 6), '#f6ead8', { facet: 0.06 }); b.add(P.dome(0.15, 8, 3), '#d8684e', { p: [0, 0.13, 0], s: [1, 0.75, 1], top: '#ee8a62', facet: 0.09 }); for (let i = 0; i < 4; i++) { const a = i * 1.7; b.add(P.ico(0.024, 0), '#fff6e6', { p: [Math.cos(a) * 0.08, 0.2, Math.sin(a) * 0.08] }); } return b.build(); });
  IT.model.seed = meshOf('seed', () => { const b = G.B(); b.add(box(0.26, 0.3, 0.12, 0.05), '#e8d2a8', { p: [0, 0.15, 0], tess: 0.2, facet: 0.08 }); b.add(box(0.2, 0.05, 0.13, 0.02), C.TERRA, { p: [0, 0.3, 0] }); b.add(P.ico(0.045, 0), '#f2a6c0', { p: [0, 0.14, 0.07], s: [1, 1, 0.4] }); return b.build(); });
  IT.model.coin = meshOf('coin', () => { const b = G.B(); b.add(P.cylB(0.13, 0.13, 0.04, 9), C.GOLD, { r: [Math.PI / 2, 0, 0], p: [0, 0.13, 0], top: '#fff0a8', facet: 0.08 }); return b.build(); }, 'gloss');

  /* 꽃: species × 색 × 단계(0 새싹, 1 봉오리, 2 활짝) */
  IT.flowerColors = { daisy: ['#ffffff', '#ffd9e6', '#fff0a0', '#cfe0ff'], tulip: ['#e8584c', '#f6a03c', '#f2a6c0', '#b89cff', '#fff2e0'], bell: ['#8fa8f0', '#c8a8f0', '#f2b0d0'] };
  IT.flowerGeo = (sp, hex, stage) => cached('fl' + sp + hex + stage, () => {
    const b = G.B(), green = '#6aa856', dark = '#4f8f56';
    const h = stage === 0 ? 0.1 : stage === 1 ? 0.24 : sp === 'tulip' ? 0.34 : sp === 'bell' ? 0.4 : 0.3;
    b.add(P.cylB(0.016, 0.024, h, 5), green, { sway: 0, swayTop: 0.7, facet: 0.08 });
    for (const sx of [-1, 1]) b.add(P.ico(1, 0), stage ? dark : green, { p: [sx * 0.07, stage ? 0.07 : 0.09, 0], r: [0, 0, sx * 0.7], s: [0.09, 0.022, 0.05], sway: 0.25, facet: 0.08 });
    if (stage === 1) b.add(P.ico(0.05, 0), hex, { p: [0, h + 0.03, 0], s: [0.8, 1.2, 0.8], sway: 0.7, top: green });
    if (stage === 2) {
      if (sp === 'daisy') {
        for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; b.add(P.ico(1, 0), hex, { m: m4([Math.cos(a) * 0.075, h + 0.02, Math.sin(a) * 0.075], [0.25, -a, 0.3, 'YZX'], [0.075, 0.02, 0.045]), sway: 0.75, facet: 0.05 }); }
        b.add(P.ico(0.045, 1), '#f6c84a', { p: [0, h + 0.035, 0], s: [1, 0.6, 1], sway: 0.75 });
      } else if (sp === 'tulip') {
        b.add(P.ico(0.085, 1), hex, { p: [0, h + 0.06, 0], s: [0.85, 1.15, 0.85], sway: 0.75, facet: 0.09, fn: (c, x, y) => { c.multiplyScalar(0.86 + 0.3 * G.sat((y + 0.08) / 0.16)); } });
        for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + 0.5; b.add(new THREE.ConeGeometry(0.045, 0.1, 4), hex, { p: [Math.cos(a) * 0.045, h + 0.16, Math.sin(a) * 0.045], sway: 0.8, facet: 0.08 }); }
      } else {
        for (let i = 0; i < 3; i++) { const yy = h - 0.04 - i * 0.09, sx = i % 2 ? 1 : -1; b.add(box(0.012, 0.012, 0.07), green, { p: [sx * 0.035, yy + 0.04, 0], sway: 0.7 }); b.add(new THREE.ConeGeometry(0.055, 0.09, 5, 1, true).rotateX(Math.PI), hex, { p: [sx * 0.07, yy, 0], sway: 0.75, facet: 0.09, top: '#ffffff', topPow: 3 }); }
      }
    }
    return b.build();
  });
  for (const sp of ['daisy', 'tulip', 'bell']) IT.model[sp] = () => { const g = new THREE.Group(); for (let i = 0; i < 3; i++) { const m = G.mesh(IT.flowerGeo(sp, IT.flowerColors[sp][i % IT.flowerColors[sp].length], 2), G.M.plant); m.position.set((i - 1) * 0.1, -0.12, i === 1 ? 0.03 : 0); m.rotation.z = (i - 1) * -0.3; g.add(m); } return g; };

  /* 물고기 */
  const FISH = { minnow: ['#b8c4d8', '#f0f4f8', 0.55, '#e8a0a0'], crucian: ['#b08a58', '#f0dcb0', 0.9, '#c9783c'], carp: ['#d8a050', '#f6e2b8', 1.2, '#e07848'], trout: ['#7f9f8a', '#f2c0c8', 1.1, '#e88a8a'], catfish: ['#5f5a70', '#c9c0c8', 1.25, '#4a4660'], goldfish: ['#f0a030', '#fff0c0', 1.35, '#ffd24a'] };
  IT.fishInfo = FISH;
  for (const id in FISH) IT.model[id] = meshOf('fish' + id, () => {
    const f = FISH[id], b = G.B(), s = f[2];
    b.add(P.ico(1, 1), f[0], { s: [0.26 * s, 0.13 * s, 0.075 * s], facet: 0.09, hue: 0.02, fn: (c, x, y) => { if (y < -0.02) c.set(f[1]); if (id === 'trout' && Math.abs(y) < 0.03) c.lerp(col('#f08aa0'), 0.6); } });
    b.add(new THREE.ConeGeometry(0.11 * s, 0.16 * s, 4), f[3], { p: [-0.3 * s, 0, 0], r: [0, 0, -Math.PI / 2], s: [1, 1, 0.35], facet: 0.08 });
    b.add(new THREE.ConeGeometry(0.06 * s, 0.1 * s, 4), f[3], { p: [0, 0.14 * s, 0], s: [1.4, 1, 0.3] });
    b.add(P.ico(0.018 * s, 0), '#2a2030', { p: [0.17 * s, 0.03 * s, 0.062 * s] }); b.add(P.ico(0.018 * s, 0), '#2a2030', { p: [0.17 * s, 0.03 * s, -0.062 * s] });
    if (id === 'catfish' || id === 'carp') for (const sz of [-1, 1]) b.add(box(0.1 * s, 0.01, 0.01), f[0], { p: [0.27 * s, -0.02, sz * 0.04], r: [0, sz * 0.5, -0.3] });
    return b.build();
  }, 'gloss');

  /* 곤충: 날개가 따로 움직이도록 그룹으로 */
  const BUG = { bfly_white: ['#ffffff', '#e8eef8'], bfly_yellow: ['#ffe45e', '#ffb84a'], bfly_blue: ['#7fb4ff', '#a8a0f8'] };
  IT.bugModel = function (id) {
    const g = new THREE.Group();
    if (BUG[id]) {
      g.add(G.mesh(cached('bfbody', () => { const b = G.B(); b.add(P.ico(1, 0), '#5a4a48', { s: [0.02, 0.02, 0.09] }); return b.build(); }), G.M.std, { cast: false }));
      const wg = cached('bfw' + id, () => { const b = G.B(); b.add(P.ico(1, 0), BUG[id][0], { p: [0.085, 0, 0.03], s: [0.09, 0.006, 0.085], facet: 0.05 }); b.add(P.ico(1, 0), BUG[id][1], { p: [0.065, 0, -0.06], s: [0.065, 0.006, 0.06], facet: 0.05 }); return b.build(); });
      const l = G.mesh(wg, G.M.std, { cast: false }), r = G.mesh(wg, G.M.std, { cast: false });
      r.scale.x = -1; r.material = G.M.stdBack || (G.M.stdBack = G.makeMat({ rim: 0.16, side: THREE.DoubleSide }));
      l.material = G.M.stdBack;
      g.add(l); g.add(r); g.userData.wings = [l, r];
    } else if (id === 'ladybug') {
      g.add(G.mesh(cached('ladybug', () => { const b = G.B(); b.add(P.dome(0.07, 8, 3), '#e04a3c', { s: [1, 0.8, 1.15], facet: 0.08 }); b.add(P.ico(0.035, 0), '#2a2028', { p: [0, 0.02, 0.07] }); for (let i = 0; i < 5; i++) b.add(P.ico(0.014, 0), '#2a2028', { p: [Math.cos(i * 1.3) * 0.04, 0.05, Math.sin(i * 1.3) * 0.045] }); return b.build(); }), G.M.gloss, { cast: false }));
    } else if (id === 'bee') {
      g.add(G.mesh(cached('bee', () => { const b = G.B(); b.add(P.ico(1, 1), '#f6c23c', { s: [0.05, 0.05, 0.075], fn: (c, x, y, z) => { if (Math.abs(((z + 1) * 14) % 2 - 1) < 0.45) c.set('#3a3038'); } }); b.add(P.ico(0.035, 0), '#3a3038', { p: [0, 0, 0.07] }); return b.build(); }), G.M.std, { cast: false }));
      const wg = cached('beew', () => { const b = G.B(); b.add(P.ico(1, 0), '#eaf4ff', { p: [0.05, 0.04, 0], s: [0.055, 0.005, 0.03] }); return b.build(); });
      const l = G.mesh(wg, G.M.stdBack || (G.M.stdBack = G.makeMat({ rim: 0.16, side: THREE.DoubleSide })), { cast: false }), r = G.mesh(wg, G.M.stdBack, { cast: false });
      r.scale.x = -1; g.add(l); g.add(r); g.userData.wings = [l, r];
    } else if (id === 'dragonfly') {
      g.add(G.mesh(cached('dfly', () => { const b = G.B(); b.add(box(0.03, 0.03, 0.26, 0.01), '#e0503c', { p: [0, 0, -0.06] }); b.add(P.ico(0.035, 0), '#b83a30', { p: [0, 0.005, 0.08] }); return b.build(); }), G.M.std, { cast: false }));
      const wg = cached('dflyw', () => { const b = G.B(); b.add(P.ico(1, 0), '#e4f2ff', { p: [0.1, 0.01, 0.03], s: [0.11, 0.004, 0.028] }); b.add(P.ico(1, 0), '#d4e8ff', { p: [0.09, 0.01, -0.03], s: [0.1, 0.004, 0.026] }); return b.build(); });
      const l = G.mesh(wg, G.M.stdBack || (G.M.stdBack = G.makeMat({ rim: 0.16, side: THREE.DoubleSide })), { cast: false }), r = G.mesh(wg, G.M.stdBack, { cast: false });
      r.scale.x = -1; g.add(l); g.add(r); g.userData.wings = [l, r];
    } else {
      g.add(G.mesh(cached('ffly', () => { const b = G.B(); b.add(P.ico(1, 0), '#4a4048', { s: [0.03, 0.025, 0.05] }); return b.build(); }), G.M.std, { cast: false }));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.T.dot, color: 0xe8ff8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(0.5); g.add(glow); g.userData.glow = glow;
    }
    return g;
  };
  for (const id of ['bfly_white', 'bfly_yellow', 'bfly_blue', 'ladybug', 'bee', 'dragonfly', 'firefly']) IT.model[id] = () => { const g = IT.bugModel(id); if (g.userData.wings) { g.userData.wings[0].rotation.z = 0.5; g.userData.wings[1].rotation.z = -0.5; } g.scale.setScalar(id === 'ladybug' ? 2.4 : 1.7); return g; };

  /* 도구 (손잡이가 원점, 위쪽 +Y) */
  IT.tool = {
    net: meshOf('net', () => { const b = G.B(); b.add(P.cylB(0.022, 0.026, 1.0, 5), C.WOOD_L, { p: [0, -0.12, 0] }); b.add(P.torus(0.2, 0.02, 5, 10), C.WOOD_D, { p: [0, 1.07, 0], facet: 0.08 }); b.add(new THREE.LatheGeometry([[0.001, -0.36], [0.07, -0.33], [0.14, -0.24], [0.185, -0.11], [0.2, 0]].map((q) => new THREE.Vector2(q[0], q[1])), 9).rotateX(Math.PI / 2), '#fbf6ea', { p: [0, 1.07, 0], facet: 0.1, tess: 0.14 }); return b.build(); }, 'stdBack'),   // 그물 주머니: 입구(반지름 0.2)가 테두리에 붙고, 둥근 끝이 뒤(-z)로 늘어진다
    rod: meshOf('rod', () => { const b = G.B(); b.add(P.cylB(0.012, 0.03, 1.5, 5), C.WOOD, { p: [0, -0.12, 0], top: C.WOOD_L }); b.add(P.cyl(0.05, 0.05, 0.05, 7), C.TERRA, { p: [0.04, 0.12, 0], r: [0, 0, Math.PI / 2] }); return b.build(); }),
    can: meshOf('can', () => { const b = G.B(); b.add(P.cylB(0.13, 0.15, 0.24, 7), '#8fb0c8', { p: [0, -0.26, 0.1], top: '#b4d0e2', facet: 0.08 }); b.add(P.cyl(0.03, 0.04, 0.3, 5), '#7a9cb8', { p: [0, -0.1, 0.3], r: [1.0, 0, 0] }); b.add(P.ico(0.055, 0), '#b4d0e2', { p: [0, 0.02, 0.43], s: [1, 1, 0.5] }); b.add(P.torus(0.1, 0.018, 5, 8, Math.PI), '#7a9cb8', { p: [0, -0.04, 0.06], r: [0, Math.PI / 2, 0] }); return b.build(); }),
    hand: meshOf('hand', () => { const b = G.B(); b.add(P.ico(0.15, 2), '#f2c9a4', { top: '#fbdcc0', smooth: true }); b.add(P.ico(0.06, 1), '#f2c9a4', { p: [0.13, 0.03, 0.04], smooth: true }); return b.build(); }, 'char'),
  };
  IT.model.t_hand = IT.tool.hand; IT.model.t_net = () => { const m = IT.tool.net(); m.scale.setScalar(0.34); m.position.y = -0.2; m.rotation.z = -0.5; return m; };
  IT.model.t_rod = () => { const m = IT.tool.rod(); m.scale.setScalar(0.3); m.position.y = -0.2; m.rotation.z = -0.6; return m; };
  IT.model.t_can = () => { const m = IT.tool.can(); m.scale.setScalar(0.85); m.position.set(0, 0.12, -0.1); m.rotation.y = 0.9; return m; };

  /* ------------------------------------------------------------ 가구 9종 (가구.png: 둥글둥글한 나무 장난감 느낌) */
  const WD = '#e0a868', WD_D = '#c98a4e', WH = '#f6f0e6', BLUE = '#8fb0c8', GREEN = '#9db88a';
  const paint = (amt) => (c, x, y, z) => { c.multiplyScalar(1 - amt + 2 * amt * G.noise3(x * 2.6 + 3, y * 2.6, z * 2.6 + 9)); };
  const sm = (o) => Object.assign({ smooth: true, fn: paint(0.07) }, o || {});
  const rbox = (w, h, d, r) => P.box(w, h, d, r, 3);
  const leg = (b, x, z, h, r, lean) => b.add(P.rcyl(r || 0.085, h, 0.05, 10, (r || 0.085) * 1.12), WD_D, sm({ p: [x, 0, z], r: [lean ? Math.sign(z) * -0.08 : 0, 0, lean ? Math.sign(x) * 0.08 : 0] }));
  const knob = (b, p, hex) => b.add(P.sphere(0.055, 10, 8), hex || '#fbeed8', sm({ p, fn: null }));
  const FURN = {
    f_bed() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.58, sz * 0.95, 0.24, 0.1);
      b.add(rbox(1.5, 0.22, 2.3, 0.1), WD, sm({ p: [0, 0.33, 0] })); b.add(rbox(1.5, 0.74, 0.18, 0.09), WD, sm({ p: [0, 0.6, -1.08] })); b.add(P.rcyl(0.75, 0.18, 0.08, 20), WD, sm({ m: m4([0, 0.95, -1.17], [Math.PI / 2, 0, 0]) }));
      b.add(rbox(1.36, 0.34, 2.0, 0.15), WH, sm({ p: [0, 0.58, 0.08], fn: paint(0.035) })); for (let i = 0; i < 3; i++) b.add(rbox(1.4, 0.2, 0.62, 0.1), WH, sm({ p: [0, 0.72, 0.42 + (i - 1) * 0.6], fn: paint(0.035) }));
      b.add(rbox(0.72, 0.18, 0.44, 0.09), GREEN, sm({ m: m4([0, 0.86, -0.62], [0.35, 0, 0]) })); return b.build(); },
    f_desk() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.62, sz * 0.3, 0.68, 0.085, true);
      b.add(rbox(1.6, 0.15, 0.9, 0.07), WD, sm({ p: [0, 0.74, 0] })); b.add(rbox(0.72, 0.2, 0.1, 0.04), WD_D, sm({ p: [0, 0.57, 0.38] })); knob(b, [0, 0.57, 0.45]); return b.build(); },
    f_chair() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.24, sz * 0.22, 0.4, 0.07, true);
      b.add(P.rcyl(0.36, 0.1, 0.045, 18), WD, sm({ p: [0, 0.36, 0] })); b.add(P.rcyl(0.37, 0.16, 0.075, 18), BLUE, sm({ p: [0, 0.44, 0.01], fn: paint(0.05) }));
      b.add(P.torus(0.3, 0.055, 8, 16, Math.PI), WD, sm({ p: [0, 0.74, -0.3] })); for (const sx of [-1, 1]) b.add(P.rcyl(0.055, 0.42, 0.03, 8), WD, sm({ p: [sx * 0.3, 0.36, -0.3] })); b.add(rbox(0.56, 0.08, 0.07, 0.03), WD_D, sm({ p: [0, 0.82, -0.3] })); return b.build(); },
    f_sofa() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.72, sz * 0.3, 0.16, 0.085);
      b.add(rbox(1.9, 0.44, 0.9, 0.2), GREEN, sm({ p: [0, 0.38, 0.02], fn: paint(0.05) })); b.add(rbox(1.9, 0.86, 0.34, 0.17), GREEN, sm({ p: [0, 0.74, -0.32], fn: paint(0.05) }));
      for (const sx of [-1, 1]) { b.add(rbox(0.4, 0.62, 0.95, 0.19), GREEN, sm({ p: [sx * 0.86, 0.52, 0.02], fn: paint(0.05) })); b.add(rbox(0.72, 0.22, 0.62, 0.1), '#aac49a', sm({ p: [sx * 0.34, 0.62, 0.1], fn: paint(0.04) })); b.add(rbox(0.36, 0.34, 0.14, 0.07), WH, sm({ m: m4([sx * 0.34, 0.86, -0.1], [-0.3, 0, sx * 0.25]), fn: paint(0.03) })); }
      return b.build(); },
    f_table() { const b = G.B(); for (const p of [[-0.55, 0.26], [0.55, 0.26], [-0.5, -0.22], [0.5, -0.22]]) leg(b, p[0], p[1], 0.36, 0.085, true);
      b.add(P.rcyl(0.5, 0.14, 0.06, 20), WD, sm({ p: [-0.36, 0.36, 0.02], s: [1, 1, 0.92] })); b.add(P.rcyl(0.44, 0.14, 0.06, 20), WD, sm({ p: [0.42, 0.36, 0.06], s: [1, 1, 0.95] })); b.add(rbox(0.7, 0.14, 0.62, 0.06), WD, sm({ p: [0.04, 0.43, -0.03] })); return b.build(); },
    f_wardrobe() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.48, sz * 0.2, 0.16, 0.08);
      b.add(rbox(1.26, 0.12, 0.62, 0.05), WD, sm({ p: [0, 0.2, 0] })); b.add(rbox(1.22, 1.7, 0.6, 0.26), WH, sm({ p: [0, 1.1, 0], fn: paint(0.03) }));
      for (const sx of [-1, 1]) { b.add(rbox(0.5, 1.36, 0.06, 0.12), '#fbf7ee', sm({ p: [sx * 0.27, 1.02, 0.3], fn: paint(0.025) })); b.add(P.rcyl(0.075, 0.04, 0.015, 12), '#f2d27a', sm({ m: m4([sx * 0.1, 1.0, 0.33], [Math.PI / 2, 0, 0]), fn: null })); b.add(P.ico(0.03, 0), '#7fa860', { p: [sx * 0.1, 1.0, 0.375], s: [1, 1, 0.3] }); }
      return b.build(); },
    f_dresser() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.6, sz * 0.22, 0.16, 0.08);
      b.add(rbox(1.5, 0.82, 0.66, 0.1), BLUE, sm({ p: [0, 0.56, 0], fn: paint(0.05) })); b.add(rbox(1.62, 0.13, 0.74, 0.06), WD, sm({ p: [0, 1.03, 0] }));
      for (let i = 0; i < 3; i++) { const y = 0.3 + i * 0.26; b.add(rbox(1.38, 0.22, 0.06, 0.05), '#9dbcd2', sm({ p: [0, y, 0.32], fn: paint(0.04) })); for (const sx of [-1, 1]) knob(b, [sx * 0.42, y, 0.37]); }
      return b.build(); },
    f_shelf() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.55, sz * 0.16, 0.14, 0.075);
      b.add(rbox(1.4, 0.12, 0.5, 0.05), WD, sm({ p: [0, 0.2, 0] })); for (const sx of [-1, 1]) b.add(rbox(0.13, 1.1, 0.5, 0.05), WD, sm({ p: [sx * 0.635, 0.76, 0] }));
      b.add(P.rcyl(0.7, 0.5, 0.05, 20), WD, sm({ m: m4([0, 1.2, -0.25], [Math.PI / 2, 0, 0]) })); b.add(P.rcyl(0.57, 0.52, 0.02, 20), '#b87c48', sm({ m: m4([0, 1.2, -0.2], [Math.PI / 2, 0, 0]), fn: null }));
      b.add(rbox(1.2, 1.0, 0.06, 0.02), '#c98e56', sm({ p: [0, 0.74, -0.2] })); for (const y of [0.62, 1.0]) b.add(rbox(1.2, 0.08, 0.44, 0.03), WD, sm({ p: [0, y, 0.01] })); return b.build(); },
    f_nightstand() { const b = G.B(); for (const sx of [-1, 1]) for (const sz of [-1, 1]) leg(b, sx * 0.28, sz * 0.2, 0.18, 0.07, true);
      b.add(rbox(0.8, 0.72, 0.6, 0.12), WH, sm({ p: [0, 0.52, 0], fn: paint(0.03) })); b.add(rbox(0.9, 0.13, 0.68, 0.06), WD, sm({ p: [0, 0.93, 0] }));
      b.add(rbox(0.6, 0.2, 0.06, 0.05), '#fbf7ee', sm({ p: [0, 0.7, 0.3], fn: paint(0.02) })); knob(b, [0, 0.7, 0.35], '#f0a8a0'); b.add(rbox(0.56, 0.26, 0.05, 0.06), '#d8cfc4', sm({ p: [0, 0.38, 0.285], fn: null })); return b.build(); },
  };
  for (const id in FURN) IT.model[id] = () => {
    if (IT.glb[id]) return IT.glb[id].clone();
    return G.mesh(cached(id, FURN[id]), G.M.soft);
  };
  // Meshy로 만든 가구 GLB가 준비되어 있으면 그것을 쓴다 (크기는 가구별 기준 폭에 맞춘다)
  IT.preload = async function () {
    for (const id in IT.furnKey) {
      const g = await G.assets.glb(IT.furnKey[id]);
      if (!g) continue;
      const root = G.assets.restyle(g.scene, { paint: 0.75, brush: 0.12, rim: 0.14 });
      const bb = new THREE.Box3().setFromObject(root), sz = bb.getSize(new THREE.Vector3());
      const sc = Math.max(IT.furnSize[id][0], IT.furnSize[id][1]) / Math.max(sz.x, sz.z);
      root.scale.setScalar(sc);
      root.position.set(-(bb.min.x + sz.x / 2) * sc, -bb.min.y * sc, -(bb.min.z + sz.z / 2) * sc);
      const wrap = new THREE.Group(); wrap.add(root);
      IT.glb[id] = wrap;
    }
  };

  /* ------------------------------------------------------------ 실내 (집 내부.png) */
  // 맞은 지점의 텍스처 색 (바닥색을 알아낼 때 쓴다)
  function texColor(hit) {
    try {
      const map = hit && hit.object.material && hit.object.material.map, img = map && map.image, uv = hit && hit.uv;
      if (!img || !uv) return null;
      const c = document.createElement('canvas'); c.width = c.height = 8;
      const g = c.getContext('2d'), w = img.width, h = img.height;
      const u = ((uv.x % 1) + 1) % 1, v = ((uv.y % 1) + 1) % 1;
      g.drawImage(img, Math.max(0, Math.min(w - 24, u * w - 12)), Math.max(0, Math.min(h - 24, (map.flipY ? 1 - v : v) * h - 12)), 24, 24, 0, 0, 8, 8);
      const d = g.getImageData(0, 0, 8, 8).data;
      let r = 0, gr = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4 * 255;
      return new THREE.Color().setRGB(r / n, gr / n, b / n, THREE.SRGBColorSpace).getHex();
    } catch (e) { return null; }
  }
  IT.room = async function () {
    const S = 3.6, WH2 = 3.1, TH = 0.34;      // 바닥 반폭, 벽 높이, 벽 두께
    const grp = new THREE.Group();
    const info = { half: S, door: { x: -S + 0.2, z: 1.7 }, spawn: { x: -S + 1.3, z: 1.7 }, colliders: [] };
    const gl = await G.assets.glb('interior');
    if (gl) {
      const root = G.assets.restyle(gl.scene, { paint: 0.75, brush: 0.1, rim: 0.1 });
      const bb = new THREE.Box3().setFromObject(root), sz = bb.getSize(new THREE.Vector3());
      const fit = (window.G_MANIFEST && window.G_MANIFEST.interiorFit) || {};
      const sc = (S * 2 + TH) / Math.max(sz.x, sz.z);
      root.scale.setScalar(sc);
      root.rotation.y = fit.yaw || 0;
      const bb2 = new THREE.Box3().setFromObject(root), c2 = bb2.getCenter(new THREE.Vector3());
      root.position.x -= c2.x + TH / 2; root.position.z -= c2.z + TH / 2; root.position.y -= bb2.min.y;
      grp.add(root);
      // 바닥 윗면의 높이를 재서 y=0 에 맞춘다 (모델마다 바닥 두께가 다르다)
      grp.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(), hits = [];
      for (let ix = -2; ix <= 2; ix++) for (let iz = -2; iz <= 2; iz++) { rc.set(new THREE.Vector3(ix * S * 0.3, 50, iz * S * 0.3), new THREE.Vector3(0, -1, 0)); const h = rc.intersectObject(root, true)[0]; if (h) hits.push(h); }
      hits.sort((a, b) => a.point.y - b.point.y);
      const mid = hits[Math.floor(hits.length / 2)];
      root.position.y -= fit.floor !== undefined ? fit.floor : (mid ? mid.point.y : 0.42);
      // 방 모델은 그림자를 드리우지도 받지도 않게 한다: 부드러운 그림자(VSM)는 받는 물체도 그림자 지도에 그려서,
      // 통짜 방 모델이 제 벽에 어색한 쐐기 그림자를 만든다. 가구·주인공의 그림자는 아래의 투명한 판이 대신 받는다.
      root.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
      // 바닥의 작은 틈으로 뒤가 비치지 않게 바닥색 판을 바로 아래에 깐다
      // (판에는 꼭짓점 색이 없으므로 vertexColors 를 꺼야 한다: 켜 두면 색이 0 으로 곱해져 검게 나와, 바닥의 작은 구멍마다 어두운 세모가 보였다)
      const under = new THREE.Mesh(new THREE.PlaneGeometry(S * 2, S * 2).rotateX(-Math.PI / 2), G.makeMat({ color: new THREE.Color(texColor(mid) || 0xc9925a).multiplyScalar(0.9).getHex(), vertexColors: false }));
      under.position.set(0, -0.02, 0); under.receiveShadow = false; grp.add(under);
      const sm = new THREE.ShadowMaterial({ opacity: 0.26, color: 0x4a3452 });
      sm.blending = THREE.CustomBlending; sm.blendSrc = THREE.SrcAlphaFactor; sm.blendDst = THREE.OneMinusSrcAlphaFactor; sm.blendSrcAlpha = THREE.ZeroFactor; sm.blendDstAlpha = THREE.OneFactor;   // 붓터치 세기(알파)는 건드리지 않는다
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(S * 2 - 0.5, S * 2 - 0.5).rotateX(-Math.PI / 2), sm);
      catcher.position.set(0.1, 0.012, 0.1); catcher.receiveShadow = true; catcher.renderOrder = 2; grp.add(catcher);
      info.glb = true;
    } else {
      const b = G.B();
      const floorFn = (c, x, y, z) => { const k = Math.floor((x + z * 0.0 + 10) / 0.6); c.multiplyScalar(0.94 + 0.1 * G.hash(k, 3, 1) + 0.05 * G.noise3(x * 2, 0, z * 0.4)); };
      b.add(P.box(S * 2 + TH, 0.5, S * 2 + TH, 0.14, 3), '#dba76c', { smooth: true, p: [-TH / 2, -0.26, -TH / 2], fn: paint(0.06) });
      for (let i = 0; i < 12; i++) b.add(P.box(S * 2 / 12 - 0.015, 0.05, S * 2, 0.012, 1), '#eec392', { smooth: true, p: [-S + (i + 0.5) * (S * 2 / 12), 0.0, 0], fn: (c, x, y, z) => { c.multiplyScalar(0.93 + 0.12 * G.hash(i, 5, 2) + 0.05 * G.noise3(x * 3, 1, z * 0.5)); } });
      const wallFn = paint(0.022);
      b.add(P.box(TH, WH2, S * 2 + TH, 0.1, 3), '#fdfbf7', { smooth: true, p: [-S - TH / 2, WH2 / 2, -TH / 2], fn: wallFn });
      b.add(P.box(S * 2, WH2, TH, 0.1, 3), '#fdfbf7', { smooth: true, p: [0, WH2 / 2, -S - TH / 2], fn: wallFn });
      b.add(P.box(0.05, 0.16, S * 2, 0.02, 1), '#f0dcc0', { smooth: true, p: [-S + 0.02, 0.1, 0] });
      b.add(P.box(S * 2, 0.16, 0.05, 0.02, 1), '#f0dcc0', { smooth: true, p: [0, 0.1, -S + 0.02] });
      // 아치문 (왼쪽 벽)
      const sh = new THREE.Shape(); const dw = 1.1, dh = 1.35;
      sh.moveTo(-dw / 2, 0); sh.lineTo(dw / 2, 0); sh.lineTo(dw / 2, dh); sh.absarc(0, dh, dw / 2, 0, Math.PI, false); sh.lineTo(-dw / 2, 0);
      const dM = m4([-S + 0.01, 0.03, 1.7], [0, Math.PI / 2, 0]);
      b.add(new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false, curveSegments: 10 }), '#c98a50', { smooth: false, flat: true, facet: 0.05, hue: 0.01, m: dM.clone() });
      for (const px of [-0.27, 0, 0.27]) b.add(P.box(0.025, dh + 0.42, 0.02, 0.004, 1), '#a86c3c', { smooth: true, m: dM.clone().multiply(m4([px, (dh + 0.42) / 2, 0.075])) });
      b.add(P.sphere(0.075, 12, 8), '#f0c478', { smooth: true, m: dM.clone().multiply(m4([0.34, 0.95, 0.12])) });
      // 창문 (오른쪽 벽)
      const wM = m4([0.9, 1.75, -S + 0.02]);
      b.add(P.box(1.7, 1.25, 0.06, 0.02, 1), '#fdfcf8', { smooth: true, m: wM.clone() });
      const fr = '#c98a50';
      for (const y of [0.66, -0.66, 0]) b.add(P.box(1.86, 0.1, 0.1, 0.03, 2), fr, { smooth: true, m: wM.clone().multiply(m4([0, y, 0.06])), fn: paint(0.05) });
      for (const x of [0.88, -0.88, 0]) b.add(P.box(0.1, 1.36, 0.1, 0.03, 2), fr, { smooth: true, m: wM.clone().multiply(m4([x, 0, 0.06])), fn: paint(0.05) });
      b.add(P.box(2.2, 0.11, 0.3, 0.04, 2), fr, { smooth: true, m: wM.clone().multiply(m4([0, -0.76, 0.16])), fn: paint(0.05) });
      grp.add(b.mesh(G.M.soft));
    }
    info.group = grp;
    return info;
  };
})();
