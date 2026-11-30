'use strict';
/* 몽글마을 · props — 나무·오두막·소품 모델 (각진 면 + 붓 자국, 컨셉 그림 '집.png' 기준) */
(function () {
  const THREE = window.THREE, G = window.G, P = G.P, W = G.world;
  const PR = (G.props = { glows: [], lamps: [], refs: {} });
  const TAU = Math.PI * 2;
  /* 그림에서 뽑은 팔레트 */
  const C = (PR.C = {
    WALL: '#f2d6b8', WALL_T: '#f8e4c8', WALL_S: '#e6bfae',
    ROOF: '#cf7f6c', ROOF_L: '#e59c82', ROOF_D: '#a65a56',
    STONE: '#e8c8b6', STONE_L: '#f6dcc8', STONE_D: '#c2a0aa',
    WOOD: '#c98a50', WOOD_L: '#e2aa6c', WOOD_D: '#9a6044',
    TRUNK: '#c08262', TRUNK_D: '#7c5068',
    GLASS: '#5c66a4', DOOR: '#c9783c', GOLD: '#e6b85a',
    CLOTH: '#fbeeda', SAGE: '#8fb37a', TERRA: '#d98268', LAV: '#a9a6d8',
  });
  const LEAF = {
    green: ['#3f8f6a', '#86b955', '#cbd86a'],
    lime: ['#5a9f64', '#a6cc5e', '#e0e07a'],
    blossom: ['#c97a9a', '#f2a6c0', '#ffd9e2'],
    autumn: ['#b8643c', '#e59a4a', '#f6cf6a'],
    pine: ['#2f7a62', '#4f9f72', '#8cc67e'],
  };
  PR.LEAF = LEAF;
  const box = (w, h, d, bev) => P.box(w, h, d, bev === undefined ? Math.min(w, h, d) * 0.16 : bev, 1);
  const col = (h) => new THREE.Color(h);
  const m4 = G.m4;
  const at = (M, p, r, s) => M.clone().multiply(m4(p, r, s));
  PR.box = box;

  /* ------------------------------------------------------------ 나무 */
  const treeCache = {};
  PR.tree = function (kind, variant) {
    const key = kind + ':' + variant;
    if (treeCache[key]) return treeCache[key];
    const r = G.rng(900 + variant * 37 + kind.length * 11);
    const pal = LEAF[kind] || LEAF.green;
    const cD = col(pal[0]), cM = col(pal[1]), cL = col(pal[2]);
    const tb = G.B(), cb = G.B();
    const out = { fruit: [], kind };
    if (kind === 'pine') {
      tb.add(P.cylB(0.16, 0.26, 1.0, 6), C.TRUNK_D, { top: C.TRUNK, jit: 0.02, facet: 0.12, hue: 0.03 });
      for (let k = 0; k < 4; k++) {
        const rad = 1.3 - k * 0.27, y = 0.7 + k * 0.72;
        cb.add(new THREE.ConeGeometry(rad, 1.25, 7, 1).translate(0, 0.62, 0), 0xffffff, {
          p: [(r() - 0.5) * 0.08, y, (r() - 0.5) * 0.08], r: [0, r() * TAU, 0], jit: 0.07, facet: 0.1, hue: 0.02, sway: 0.25 + k * 0.2, swayTop: 0.5 + k * 0.25,
          fn: (c, x, yy, z, nx, ny) => { c.copy(cD).lerp(cM, G.sat(0.25 + k * 0.2 + yy * 0.3)).lerp(cL, G.sat(ny * 0.9 - 0.25) * 0.8); },
        });
      }
      out.height = 3.9; out.radius = 1.2; out.cy = 2.2;
    } else {
      // 줄기: 밑동이 퍼지고 살짝 휜 육각 기둥 + 갈라진 가지
      const lean = (r() - 0.5) * 0.35, la = r() * TAU;
      const tg = new THREE.CylinderGeometry(0.2, 0.4, 1.9, 6, 4).translate(0, 0.95, 0);
      G.deform(tg, (v) => {
        const f = v.y < 0.55 ? 1 + 0.55 * Math.pow(1 - v.y / 0.55, 2) : 1;
        v.x *= f; v.z *= f;
        const b = lean * v.y * v.y * 0.3;
        v.x += Math.cos(la) * b; v.z += Math.sin(la) * b;
      }, true);
      const trunkCol = (c, x, y, z, nx, ny, nz) => { c.set(C.TRUNK_D).lerp(col(C.TRUNK), G.sat(nx * 0.6 + nz * 0.35 + 0.5 + (y - 0.6) * 0.12)); };
      tb.add(tg, 0xffffff, { jit: 0.025, facet: 0.13, hue: 0.03, fn: trunkCol });
      const topX = Math.cos(la) * lean * 1.08, topZ = Math.sin(la) * lean * 1.08;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + r() * 0.8, tilt = 0.55 + r() * 0.3, len = 1.0 + r() * 0.3;
        tb.add(P.cylB(0.07, 0.14, len, 5), 0xffffff, { p: [topX, 1.72, topZ], r: [0, -a, -tilt + Math.PI / 2 - Math.PI / 2, 'YZX'], m: m4([topX, 1.72, topZ], [0, -a, tilt, 'YZX']).multiply(m4(null, [0, 0, -Math.PI / 2])), jit: 0.015, facet: 0.13, hue: 0.03, fn: trunkCol });
      }
      // 수관: 넓적한 덩어리 위에 각진 판을 겹겹이 얹는다
      const cy = 2.62 + r() * 0.15, R = 1.75 + r() * 0.25, H = 1.12;
      const leafCol = (lo, hi) => (c, x, y, z, nx, ny) => { c.copy(cD).lerp(cM, G.sat(ny * 0.55 + 0.5 + lo)).lerp(cL, G.sat(ny * 1.1 - 0.35 + hi)); };
      cb.add(P.ico(1, 1), 0xffffff, { p: [topX * 0.6, cy + 0.08, topZ * 0.6], s: [R * 0.8, H * 0.78, R * 0.76], jit: 0.17, facet: 0.09, hue: 0.02, sway: 0.5, fn: leafCol(0, 0) });
      const nSlab = 15 + Math.floor(r() * 4);
      for (let i = 0; i < nSlab; i++) {
        const a = (i / nSlab) * TAU + r() * 0.5, el = 0.18 + r() * 1.15;
        const dx = Math.cos(a) * Math.cos(el), dy = Math.sin(el), dz = Math.sin(a) * Math.cos(el);
        const w = 0.85 + r() * 0.65, t = 0.15 + r() * 0.09, d = 0.5 + r() * 0.45;
        const tilt = (Math.PI / 2 - el) * 0.72 + 0.1 + (r() - 0.5) * 0.3;
        cb.add(box(w, t, d, t * 0.3), 0xffffff, {
          m: m4([topX * 0.6 + dx * R * 0.84, cy + dy * H * 0.92, topZ * 0.6 + dz * R * 0.8], [0, -a, -tilt, 'YZX']).multiply(m4(null, [(r() - 0.5) * 0.5, 0, 0])),
          jit: 0.03, facet: 0.11, hue: 0.025, sway: 0.7 + dy * 0.3, fn: leafCol(dy * 0.25 - 0.1, dy * 0.3 - 0.1),
        });
      }
      const nHang = 9 + Math.floor(r() * 3);
      for (let i = 0; i < nHang; i++) {   // 가장자리에 늘어진 붓 자국
        const a = (i / nHang) * TAU + r() * 0.4, rr = R * (0.8 + r() * 0.14);
        cb.add(box(0.5 + r() * 0.3, 0.1, 0.26 + r() * 0.16, 0.02), 0xffffff, {
          m: m4([topX * 0.6 + Math.cos(a) * rr, cy - 0.2 - r() * 0.2, topZ * 0.6 + Math.sin(a) * rr * 0.95], [0, -a, -1.15 - r() * 0.3, 'YZX']),
          facet: 0.1, hue: 0.02, sway: 0.9, fn: (c) => { c.copy(cD).lerp(cM, 0.25 + r() * 0.3); },
        });
      }
      for (const fa of [0.75, 1.55, 2.4]) out.fruit.push([topX * 0.6 + Math.cos(fa) * R * 0.74, cy - 0.34, topZ * 0.6 + Math.sin(fa) * R * 0.7]);
      out.height = cy + H + 0.3; out.radius = R; out.cy = cy;
    }
    out.trunk = tb.build(); out.canopy = cb.build();
    out.leafHex = pal[1];
    return (treeCache[key] = out);
  };
  // 나무 한 그루의 씬 오브젝트
  PR.makeTree = function (kind, variant, scale) {
    const t = PR.tree(kind, variant);
    const g = new THREE.Group();
    const trunk = G.mesh(t.trunk, G.M.std), canopy = G.mesh(t.canopy, G.M.leaf);
    const cg = new THREE.Group();          // 흔들 때 줄기 꼭대기를 축으로 기운다
    cg.position.y = 1.7; canopy.position.y = -1.7;
    cg.add(canopy); g.add(trunk); g.add(cg);
    g.scale.setScalar(scale || 1);
    g.userData = { def: t, canopy: cg, canopyMesh: canopy, trunkMesh: trunk };
    return g;
  };

  /* ------------------------------------------------------------ 덤불·바위·디딤돌 */
  const geoCache = {};
  const cached = (key, fn) => geoCache[key] || (geoCache[key] = fn());
  PR.bushGeo = (v, flower) => cached('bush' + v + (flower || ''), () => {
    const r = G.rng(70 + v * 13), b = G.B();
    const cD = col('#4a9468'), cM = col('#86b955'), cL = col('#c6d66a');
    const n = 3 + (v % 2);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + r(), d = i ? 0.3 + r() * 0.2 : 0, s = i ? 0.36 + r() * 0.16 : 0.5;
      b.add(P.ico(1, 1), 0xffffff, { p: [Math.cos(a) * d, s * 0.62, Math.sin(a) * d], s: [s * 1.1, s * 0.82, s], jit: 0.16, facet: 0.1, hue: 0.02, sway: 0.15, swayTop: 0.4, fn: (c, x, y, z, nx, ny) => { c.copy(cD).lerp(cM, G.sat(ny * 0.6 + 0.45)).lerp(cL, G.sat(ny * 1.1 - 0.4)); } });
    }
    if (flower) for (let i = 0; i < 7; i++) { const a = r() * TAU, d = r() * 0.5; b.add(P.ico(0.06, 0), flower, { p: [Math.cos(a) * d, 0.5 + r() * 0.35, Math.sin(a) * d], sway: 0.4, facet: 0.05 }); }
    return b.build();
  });
  PR.rockGeo = (v) => cached('rock' + v, () => {
    const r = G.rng(40 + v * 7), b = G.B();
    const cD = col(C.STONE_D), cM = col(C.STONE), cL = col(C.STONE_L);
    b.add(P.ico(1, 1), 0xffffff, { p: [0, 0.3, 0], s: [0.6 + r() * 0.3, 0.42 + r() * 0.2, 0.5 + r() * 0.25], r: [0, r() * TAU, 0], jit: 0.2, facet: 0.08, hue: 0.015, fn: (c, x, y, z, nx, ny) => { c.copy(cD).lerp(cM, G.sat(ny * 0.7 + 0.45)).lerp(cL, G.sat(ny * 1.3 - 0.5)); } });
    if (v % 2) b.add(P.ico(1, 1), 0xffffff, { p: [0.5, 0.16, 0.2], s: [0.3, 0.22, 0.26], jit: 0.2, facet: 0.08, fn: (c, x, y, z, nx, ny) => { c.copy(cD).lerp(cL, G.sat(ny * 0.8 + 0.3)); } });
    return b.build();
  });
  // 그림의 디딤돌: 윗면이 넓적하고 밝은 다각형 돌
  PR.slabGeo = (v) => cached('slab' + v, () => {
    const r = G.rng(20 + v * 5), b = G.B();
    const n = 6 + (v % 3);
    const g = new THREE.CylinderGeometry(0.52, 0.6, 0.16, n, 1).translate(0, 0.08, 0);
    G.deform(g, (p) => { const k = 1 + (G.hash(Math.round(p.x * 30) + v, 1, Math.round(p.z * 30)) - 0.5) * 0.3; p.x *= k * (1 + r() * 0); p.z *= k * 0.8; }, true);
    b.add(g, 0xffffff, { tess: 0.45, facet: 0.07, hue: 0.012, fn: (c, x, y, z, nx, ny) => { c.set(ny > 0.5 ? C.STONE_L : C.STONE_D); if (ny > 0.5) c.lerp(col(C.STONE), 0.35); } });
    return b.build();
  });

  /* ------------------------------------------------------------ 창문·문 */
  function addWindow(mb, glow, w, h, M) {
    mb.add('std', box(w, h, 0.06, 0.01), C.GLASS, { m: at(M, [0, 0, 0]), tess: 0.34, facet: 0.16, hue: 0.03 });
    const f = 0.11, d = 0.16;
    mb.add('std', box(w + f * 2, f, d), C.WOOD, { m: at(M, [0, h / 2 + f / 2, 0.04]) });
    mb.add('std', box(w + f * 2, f, d), C.WOOD_D, { m: at(M, [0, -h / 2 - f / 2, 0.04]) });
    mb.add('std', box(f, h, d), C.WOOD, { m: at(M, [-w / 2 - f / 2, 0, 0.04]) });
    mb.add('std', box(f, h, d), C.WOOD, { m: at(M, [w / 2 + f / 2, 0, 0.04]) });
    mb.add('std', box(0.07, h, 0.1), C.WOOD_L, { m: at(M, [0, 0, 0.05]) });
    mb.add('std', box(w, 0.07, 0.1), C.WOOD_L, { m: at(M, [0, 0, 0.05]) });
    glow.add(new THREE.PlaneGeometry(w, h), 0xffffff, { m: at(M, [0, 0, 0.036]), flat: false });
  }
  function archShape(w, hRect) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, hRect);
    s.absarc(0, hRect, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    return s;
  }
  function addDoor(mb, w, hRect, M, doorHex, frameHex) {
    const dg = new THREE.ExtrudeGeometry(archShape(w, hRect), { depth: 0.1, bevelEnabled: false, curveSegments: 5 });
    mb.add('std', dg, doorHex, { m: at(M, [0, 0, 0]), tess: 0.42, facet: 0.1, hue: 0.02 });
    for (const px of [-w * 0.25, 0, w * 0.25]) mb.add('std', box(0.035, hRect + w * 0.38, 0.03, 0.005), C.WOOD_D, { m: at(M, [px, (hRect + w * 0.38) / 2, 0.105]) });
    mb.add('std', P.ico(0.075, 1), C.GOLD, { m: at(M, [-w * 0.3, hRect * 0.62, 0.15]) });
    // 아치 돌 테두리
    const rr = w / 2 + 0.13;
    for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI; mb.add('std', box(0.3, 0.24, 0.2), frameHex, { m: at(M, [Math.cos(a) * rr, hRect + Math.sin(a) * rr, 0.04], [0, 0, a - Math.PI / 2]), jit: 0.012 }); }
    for (let k = 0; k < 3; k++) for (const sx of [-1, 1]) mb.add('std', box(0.24, hRect / 3 - 0.02, 0.2), frameHex, { m: at(M, [sx * rr, hRect / 6 + (k * hRect) / 3, 0.04]), jit: 0.012 });
  }

  /* ------------------------------------------------------------ 오두막 (집.png) */
  PR.house = function (o) {
    o = o || {};
    const Lx = o.Lx || 3.1, Dz = o.Dz || 2.3, E = o.E || 2.35, Rg = o.Rg || 4.25;
    const wall = o.wall || C.WALL, roof = o.roof || [C.ROOF, C.ROOF_L, C.ROOF_D], doorHex = o.door || C.DOOR;
    const mb = G.MB(), glow = G.B();
    // 벽: 박공 단면을 길이 방향으로 뽑고, 아래로 갈수록 살짝 벌어지게
    const sh = new THREE.Shape();
    sh.moveTo(-Dz, 0); sh.lineTo(Dz, 0); sh.lineTo(Dz, E); sh.lineTo(0, Rg - 0.12); sh.lineTo(-Dz, E); sh.lineTo(-Dz, 0);
    const wg = new THREE.ExtrudeGeometry(sh, { depth: Lx * 2, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-Lx, 0, 0);
    G.deform(wg, (v) => { if (v.y < E) { const k = 1 - v.y / E; v.z += Math.sign(v.z) * 0.2 * k; v.x += Math.sign(v.x) * 0.16 * k; } }, true);
    const cW = col(wall), cT = col(o.wallTop || C.WALL_T), cS = col(o.wallShade || C.WALL_S);
    mb.add('std', wg, 0xffffff, { tess: 1.05, facet: 0.075, hue: 0.016, fn: (c, x, y) => { c.copy(cS).lerp(cW, G.sat(y / 1.2)).lerp(cT, G.sat((y - 1.6) / 2.4)); } });
    // 지붕: 두꺼운 판 두 장 + 용마루
    const a = Math.atan2(Rg - E, Dz), sl = Math.hypot(Rg - E, Dz) + 0.6, rl = Lx * 2 + 0.95;
    const cR = col(roof[0]), cRL = col(roof[1]), cRD = col(roof[2]);
    const roofFn = (c, x, y, z, nx, ny) => { if (ny > 0.5) c.copy(cR).lerp(cRL, G.sat(0.35 + z * 0.12)); else c.copy(cRD); };
    for (const sg of [1, -1]) {
      const d = [0, -Math.sin(a), Math.cos(a) * sg], n = [0, Math.cos(a), Math.sin(a) * sg];
      const k = sl / 2 - 0.1;
      mb.add('std', box(rl, 0.22, sl, 0.04), 0xffffff, { m: m4([0, Rg + d[1] * k + n[1] * 0.1, d[2] * k + n[2] * 0.1], [a * sg, 0, 0]), tess: 0.95, facet: 0.1, hue: 0.022, fn: roofFn });
    }
    mb.add('std', box(rl + 0.1, 0.18, 0.46, 0.05), roof[2], { p: [0, Rg + 0.16, 0], facet: 0.08 });
    // 굴뚝
    if (o.chimney !== false) {
      mb.add('std', P.cylB(0.4, 0.5, 2.0, 4), 0xffffff, { p: [-Lx * 0.55, Rg - 1.15, -0.55], r: [0, Math.PI / 4, 0], tess: 0.6, facet: 0.09, hue: 0.02, fn: (c, x, y) => { c.set(C.STONE_D).lerp(col(C.STONE_L), G.sat(y / 1.6)); } });
      mb.add('std', box(0.84, 0.16, 0.84, 0.03), C.STONE, { p: [-Lx * 0.55, Rg + 0.9, -0.55] });
    }
    const front = Dz + 0.02;
    const dx = o.doorX !== undefined ? o.doorX : 0.5;
    // 현관 포치
    if (o.porch !== false) {
      mb.add('std', box(4.3, 0.2, 2.1, 0.04), 0xffffff, { m: m4([dx + 0.05, 2.56, front + 0.86], [0.2, 0, 0]), tess: 0.9, facet: 0.1, hue: 0.022, fn: roofFn });
      mb.add('std', box(3.3, 0.2, 0.24), C.WOOD_D, { p: [dx, 2.2, front + 1.46] });
      for (const px of [dx - 1.05, dx + 1.05]) {
        mb.add('std', box(0.68, 0.5, 0.68, 0.06), C.STONE, { p: [px, 0.25, front + 1.4], tess: 0.5, facet: 0.08 });
        mb.add('std', P.cylB(0.2, 0.31, 1.6, 4), 0xffffff, { p: [px, 0.5, front + 1.4], r: [0, Math.PI / 4, 0], tess: 0.5, facet: 0.09, fn: (c, x, y) => { c.set(C.STONE_D).lerp(col(C.STONE_L), G.sat(y / 1.3)); } });
      }
    }
    mb.add('std', box(2.1, 0.18, 1.1, 0.04), C.STONE_L, { p: [dx, 0.09, front + 0.62], tess: 0.6, facet: 0.07 });
    mb.add('std', box(1.95, 2.4, 0.3, 0.05), wall, { p: [dx, 1.2, front + 0.04], tess: 0.8, facet: 0.06 });
    addDoor(mb, 1.16, 1.22, m4([dx, 0.16, front + 0.2]), doorHex, C.STONE_L);
    // 창문
    addWindow(mb, glow, 0.82, 0.76, m4([dx + 1.78, 1.5, front + 0.03]));
    if (o.wideFront) addWindow(mb, glow, 0.82, 0.76, m4([dx - 1.9, 1.5, front + 0.03]));
    const gx = -Lx - 0.06;
    addWindow(mb, glow, 0.72, 0.72, m4([gx, 3.0, 0], [0, -Math.PI / 2, 0]));
    addWindow(mb, glow, 1.14, 0.94, m4([gx - 0.06, 1.42, 0.25], [0, -Math.PI / 2, 0]));
    mb.add('std', box(0.4, 0.28, 1.5, 0.05), C.STONE, { p: [gx - 0.24, 0.8, 0.25], tess: 0.5, facet: 0.08 });
    addWindow(mb, glow, 0.8, 0.8, m4([Lx + 0.06, 1.5, -0.2], [0, Math.PI / 2, 0]));
    const grp = mb.group();
    const gm = new THREE.Mesh(glow.build(), new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    gm.renderOrder = 3; grp.add(gm); PR.glows.push(gm);
    grp.userData = { Lx, Dz, doorX: dx, front };
    return grp;
  };

  /* ------------------------------------------------------------ 돌 탁자와 그루터기 의자 (그림 오른쪽) */
  PR.stoneTable = function () {
    const mb = G.MB();
    const stone = (c, x, y, z, nx, ny) => { c.set(ny > 0.5 ? C.STONE_L : C.STONE_D).lerp(col(C.STONE), 0.4); };
    mb.add('std', P.cylB(1.08, 1.0, 0.22, 9), 0xffffff, { p: [0, 0.56, 0], tess: 0.6, facet: 0.08, hue: 0.015, jit: 0.02, fn: stone });
    mb.add('std', P.cylB(0.46, 0.54, 0.56, 8), 0xffffff, { tess: 0.5, facet: 0.08, fn: stone });
    return mb.group();
  };
  PR.stumpGeo = () => cached('stump', () => {
    const b = G.B();
    b.add(P.cylB(0.36, 0.42, 0.42, 8), 0xffffff, { tess: 0.45, facet: 0.09, jit: 0.02, fn: (c, x, y, z, nx, ny) => { c.set(ny > 0.5 ? C.STONE_L : C.STONE_D).lerp(col(C.STONE), 0.45); } });
    return b.build();
  });

  /* ------------------------------------------------------------ 가게 좌판 */
  PR.stall = function () {
    const mb = G.MB();
    mb.add('std', box(3.4, 0.9, 1.0, 0.05), C.WOOD, { p: [0, 0.45, 0], tess: 0.8, facet: 0.09 });
    mb.add('std', box(3.7, 0.14, 1.25, 0.04), C.WOOD_L, { p: [0, 0.97, 0.02], tess: 0.8, facet: 0.08 });
    for (const px of [-1.72, 1.72]) for (const pz of [0.5, -1.0]) mb.add('std', box(0.17, 2.55, 0.17), C.WOOD_D, { p: [px, 1.27, pz] });
    for (let i = 0; i < 7; i++) {      // 줄무늬 차양
      mb.add('std', box(0.56, 0.07, 2.25, 0.01), i % 2 ? C.TERRA : C.CLOTH, { m: m4([-1.68 + i * 0.56, 2.62, -0.1], [0.3, 0, 0]), tess: 0.7, facet: 0.07 });
      mb.add('std', box(0.5, 0.3, 0.05, 0.01), i % 2 ? C.TERRA : C.CLOTH, { p: [-1.68 + i * 0.56, 2.16, 0.98], r: [0, 0, 0] });
    }
    mb.add('std', box(3.3, 1.5, 0.28, 0.04), C.WOOD_D, { p: [0, 1.25, -1.05], tess: 0.8, facet: 0.08 });
    for (const py of [1.0, 1.55]) mb.add('std', box(3.3, 0.09, 0.5), C.WOOD_L, { p: [0, py, -0.86] });
    const jars = ['#e59a4a', '#a9a6d8', '#8fb37a', '#f2a6c0', '#f6cf6a', '#d98268'];
    for (let i = 0; i < 6; i++) mb.add('std', P.cylB(0.14, 0.16, 0.3, 6), jars[i], { p: [-1.3 + i * 0.52, i % 2 ? 1.6 : 1.05, -0.82] });
    // 상자와 과일
    mb.add('std', box(0.8, 0.5, 0.7, 0.04), C.WOOD_L, { p: [2.4, 0.25, 0.5], r: [0, 0.3, 0], tess: 0.5 });
    for (let i = 0; i < 5; i++) mb.add('std', P.ico(0.15, 1), i % 2 ? '#e0584a' : '#f0a04a', { p: [2.2 + (i % 3) * 0.2, 0.58, 0.36 + Math.floor(i / 3) * 0.22] });
    mb.add('std', box(0.6, 0.6, 0.6, 0.04), C.WOOD, { p: [-2.4, 0.3, 0.2], r: [0, -0.2, 0], tess: 0.5 });
    // 간판
    mb.add('std', box(1.5, 0.62, 0.1, 0.04), C.WALL_T, { p: [0, 3.2, 0.5], tess: 0.5 });
    mb.add('std', P.cylB(0.2, 0.2, 0.06, 9), C.GOLD, { p: [0, 3.2, 0.57], r: [Math.PI / 2, 0, 0] });
    mb.add('std', box(0.08, 0.5, 0.08), C.WOOD_D, { p: [-0.5, 2.85, 0.5] });
    mb.add('std', box(0.08, 0.5, 0.08), C.WOOD_D, { p: [0.5, 2.85, 0.5] });
    return mb.group();
  };

  /* ------------------------------------------------------------ 캠프: 천막·모닥불·통나무 */
  PR.tent = function () {
    const mb = G.MB();
    const tg = G.faceColor(new THREE.ConeGeometry(1.65, 2.1, 8, 1, true).translate(0, 1.05, 0), (x, y, z) => (Math.floor(((Math.atan2(z, x) + Math.PI) / TAU) * 8 + 0.01) % 2 ? C.CLOTH : C.SAGE));
    mb.add('std', tg, null, { jit: 0.04, tess: 0.7, facet: 0.08 });
    mb.add('std', box(0.66, 1.15, 0.06, 0.01), '#4a4468', { m: m4([0, 0.56, 1.36], [-0.62, 0, 0]) });
    mb.add('std', box(0.05, 0.6, 0.05), C.WOOD_D, { p: [0, 2.3, 0] });
    mb.add('std', box(0.42, 0.22, 0.03, 0.005), C.TERRA, { p: [0.22, 2.46, 0] });
    return mb.group();
  };
  PR.campfire = function () {
    const mb = G.MB(), r = G.rng(5);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; mb.add('std', P.ico(1, 1), C.STONE, { p: [Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55], s: [0.18, 0.14, 0.16], jit: 0.2, r: [0, r() * 6, 0] }); }
    for (let i = 0; i < 3; i++) mb.add('std', P.cylB(0.07, 0.08, 0.9, 5), C.WOOD_D, { m: m4([0, 0.12, 0], [0, (i / 3) * Math.PI, Math.PI / 2 - 0.25]).multiply(m4([0, -0.45, 0])) });
    const g = mb.group();
    const flames = [];
    const fc = [0xff8a3c, 0xffc04a, 0xfff0a8];
    for (let i = 0; i < 3; i++) {
      const fg = new THREE.ConeGeometry(0.3 - i * 0.08, 0.75 - i * 0.16, 6).translate(0, (0.75 - i * 0.16) / 2, 0);
      const fm = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: fc[i], fog: false }));
      fm.position.y = 0.14 + i * 0.03; g.add(fm); flames.push(fm);
    }
    g.userData.flames = flames;
    return g;
  };
  PR.logGeo = () => cached('log', () => {
    const b = G.B();
    b.add(P.cyl(0.3, 0.32, 1.4, 7), 0xffffff, { r: [0, 0, Math.PI / 2], p: [0, 0.3, 0], jit: 0.02, facet: 0.1, fn: (c, x, y, z, nx, ny) => { c.set(Math.abs(ny) > 0.8 ? C.WOOD_L : C.TRUNK_D).lerp(col(C.TRUNK), 0.3); } });
    return b.build();
  });

  /* ------------------------------------------------------------ 광장 소품 */
  PR.well = function () {
    const mb = G.MB(), r = G.rng(8);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU; for (let k = 0; k < 2; k++) mb.add('std', box(0.5, 0.36, 0.3, 0.05), r() < 0.5 ? C.STONE : C.STONE_L, { m: m4([Math.cos(a + k * 0.3) * 0.78, 0.18 + k * 0.36, Math.sin(a + k * 0.3) * 0.78], [0, -a - k * 0.3 + Math.PI / 2, 0]), jit: 0.02, facet: 0.1 }); }
    mb.add('std', P.cylB(0.68, 0.68, 0.06, 10), '#5a86b4', { p: [0, 0.5, 0] });
    for (const px of [-0.86, 0.86]) mb.add('std', box(0.14, 2.0, 0.14), C.WOOD_D, { p: [px, 1.0, 0] });
    mb.add('std', P.cyl(0.07, 0.07, 1.8, 6), C.WOOD, { p: [0, 1.75, 0], r: [0, 0, Math.PI / 2] });
    for (const sg of [1, -1]) mb.add('std', box(2.3, 0.12, 0.95, 0.03), C.ROOF, { m: m4([0, 2.25, sg * 0.36], [sg * 0.62, 0, 0]), tess: 0.6, facet: 0.1 });
    mb.add('std', P.cylB(0.15, 0.12, 0.24, 6), C.WOOD_L, { p: [0.2, 1.2, 0] });
    mb.add('std', box(0.03, 0.5, 0.03), '#6a5a52', { p: [0.2, 1.5, 0] });
    return mb.group();
  };
  PR.benchGeo = () => cached('bench', () => {
    const b = G.B();
    b.add(box(1.5, 0.1, 0.5, 0.03), C.WOOD_L, { p: [0, 0.48, 0], tess: 0.5 });
    b.add(box(1.5, 0.42, 0.09, 0.03), C.WOOD, { m: m4([0, 0.82, -0.24], [-0.14, 0, 0]), tess: 0.5 });
    for (const px of [-0.62, 0.62]) { b.add(box(0.11, 0.48, 0.44), C.WOOD_D, { p: [px, 0.24, 0] }); b.add(box(0.1, 0.6, 0.1), C.WOOD_D, { m: m4([px, 0.7, -0.24], [-0.14, 0, 0]) }); }
    return b.build();
  });
  PR.lamp = function () {
    const mb = G.MB();
    mb.add('std', P.cylB(0.07, 0.1, 2.4, 6), C.WOOD_D, {});
    mb.add('std', box(0.6, 0.08, 0.08), C.WOOD_D, { p: [0.26, 2.3, 0] });
    mb.add('std', box(0.3, 0.06, 0.3), C.WOOD_D, { p: [0.5, 2.2, 0] });
    mb.add('std', box(0.3, 0.06, 0.3), C.WOOD_D, { p: [0.5, 1.82, 0] });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) mb.add('std', box(0.04, 0.36, 0.04), C.WOOD_D, { p: [0.5 + sx * 0.12, 2.01, sz * 0.12] });
    const g = mb.group();
    const glass = new THREE.Mesh(box(0.22, 0.3, 0.22, 0.03), new THREE.MeshBasicMaterial({ color: 0xfff0c0, fog: false }));
    glass.position.set(0.5, 2.01, 0); g.add(glass);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.T.dot, color: 0xffc070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    halo.position.set(0.5, 2.01, 0); halo.scale.setScalar(2.4); g.add(halo);
    g.userData.glass = glass; g.userData.halo = halo;
    return g;
  };
  PR.signpost = function () {
    const mb = G.MB();
    mb.add('std', P.cylB(0.07, 0.09, 1.9, 6), C.WOOD_D, {});
    mb.add('std', box(0.9, 0.26, 0.07, 0.03), C.WOOD_L, { p: [0.3, 1.6, 0.03], r: [0, 0, 0.06], tess: 0.4 });
    mb.add('std', box(0.8, 0.24, 0.07, 0.03), C.WALL_T, { p: [-0.26, 1.24, 0.03], r: [0, 0, -0.08], tess: 0.4 });
    return mb.group();
  };
  PR.mailbox = function () {
    const mb = G.MB();
    mb.add('std', P.cylB(0.06, 0.08, 1.0, 6), C.WOOD_D, {});
    mb.add('std', box(0.46, 0.34, 0.6, 0.1), C.TERRA, { p: [0, 1.14, 0], tess: 0.4, facet: 0.09 });
    mb.add('std', box(0.04, 0.26, 0.14, 0.01), C.GOLD, { p: [0.26, 1.24, 0.1] });
    return mb.group();
  };
  PR.fenceGeo = () => cached('fence', () => {
    const b = G.B();
    for (const px of [-0.7, 0.7]) b.add(box(0.15, 0.95, 0.15, 0.03), C.WOOD_D, { p: [px, 0.47, 0], r: [0, 0, (px > 0 ? 1 : -1) * 0.03], jit: 0.01 });
    b.add(box(1.62, 0.12, 0.07, 0.02), C.WOOD, { p: [0, 0.66, 0.02], r: [0, 0, 0.03], tess: 0.5 });
    b.add(box(1.62, 0.12, 0.07, 0.02), C.WOOD_L, { p: [0, 0.34, 0.02], r: [0, 0, -0.03], tess: 0.5 });
    return b.build();
  });
  PR.crateGeo = () => cached('crate', () => { const b = G.B(); b.add(box(0.7, 0.6, 0.7, 0.04), C.WOOD_L, { p: [0, 0.3, 0], tess: 0.4, facet: 0.1 }); b.add(box(0.74, 0.1, 0.74, 0.02), C.WOOD_D, { p: [0, 0.56, 0] }); return b.build(); });

  /* ------------------------------------------------------------ 다리·부두·풍차·폭포 */
  PR.deckMesh = function (d) {
    const mb = G.MB();
    const n = Math.round(d.len / 0.42);
    for (let i = 0; i < n; i++) {
      const u = -d.len / 2 + (i + 0.5) * (d.len / n), y = d.y + d.rise * (1 - Math.pow((2 * u) / d.len, 2));
      const sl = Math.atan((-8 * d.rise * u) / (d.len * d.len));
      mb.add('std', box(d.len / n - 0.03, 0.1, d.wid, 0.02), i % 2 ? C.WOOD : C.WOOD_L, { m: m4([u, y - 0.05, 0], [0, 0, sl]), facet: 0.1, hue: 0.02, jit: 0.008 });
    }
    if (d.kind === 'arch' || d.kind === 'log') {
      for (const sz of [-1, 1]) {
        const posts = d.kind === 'arch' ? 5 : 3;
        for (let i = 0; i < posts; i++) {
          const u = -d.len / 2 + 0.25 + (i * (d.len - 0.5)) / (posts - 1), y = d.y + d.rise * (1 - Math.pow((2 * u) / d.len, 2));
          mb.add('std', box(0.13, 0.85, 0.13, 0.02), C.WOOD_D, { p: [u, y + 0.38, sz * (d.wid / 2 - 0.06)] });
          if (i < posts - 1) {
            const u2 = -d.len / 2 + 0.25 + ((i + 1) * (d.len - 0.5)) / (posts - 1), y2 = d.y + d.rise * (1 - Math.pow((2 * u2) / d.len, 2));
            mb.add('std', box(Math.hypot(u2 - u, y2 - y) + 0.05, 0.1, 0.08, 0.02), C.WOOD, { m: m4([(u + u2) / 2, (y + y2) / 2 + 0.72, sz * (d.wid / 2 - 0.06)], [0, 0, Math.atan2(y2 - y, u2 - u)]) });
          }
        }
      }
    } else {
      for (const sz of [-1, 1]) for (let u = -d.len / 2 + 0.4; u < d.len / 2; u += 1.6) mb.add('std', P.cylB(0.1, 0.11, 1.5, 6), C.WOOD_D, { p: [u, d.y - 1.25, sz * (d.wid / 2 - 0.1)] });
    }
    const g = mb.group();
    g.position.set(d.x, 0, d.z); g.rotation.y = -d.ang;
    return g;
  };
  PR.windmill = function () {
    const mb = G.MB();
    mb.add('std', P.cylB(1.02, 1.5, 4.3, 8), 0xffffff, { r: [0, Math.PI / 8, 0], tess: 0.9, facet: 0.075, hue: 0.016, fn: (c, x, y) => { c.set(C.WALL_S).lerp(col(C.WALL), G.sat(y / 1.2)).lerp(col(C.WALL_T), G.sat((y - 2) / 2)); } });
    mb.add('std', new THREE.ConeGeometry(1.38, 1.4, 8).translate(0, 0.7, 0), C.ROOF, { p: [0, 4.25, 0], r: [0, Math.PI / 8, 0], tess: 0.7, facet: 0.1, top: C.ROOF_L });
    addDoor(mb, 0.86, 1.0, m4([0, 0, 1.42], [-0.11, 0, 0]), C.DOOR, C.STONE_L);
    mb.add('std', box(0.5, 0.5, 0.2), C.GLASS, { p: [0, 2.7, 1.12], tess: 0.3, facet: 0.14 });
    mb.add('std', P.cyl(0.14, 0.14, 0.7, 6), C.WOOD_D, { p: [0, 3.85, 1.3], r: [Math.PI / 2, 0, 0] });
    const g = mb.group();
    const sb = G.MB();
    for (let i = 0; i < 4; i++) {
      const M = m4(null, [0, 0, (i / 4) * TAU]);
      sb.add('std', box(0.12, 3.1, 0.1), C.WOOD_D, { m: at(M, [0, 1.6, 0]) });
      sb.add('std', box(0.72, 2.2, 0.04, 0.01), C.CLOTH, { m: at(M, [0.42, 1.95, 0.02]), tess: 0.6, facet: 0.08 });
      for (let k = 0; k < 4; k++) sb.add('std', box(0.74, 0.05, 0.07), C.WOOD, { m: at(M, [0.42, 0.95 + k * 0.66, 0.04]) });
    }
    sb.add('std', P.ico(0.2, 1), C.WOOD_D, {});
    const sails = sb.group();
    sails.position.set(0, 3.85, 1.68);
    g.add(sails);
    g.userData.sails = sails;
    return g;
  };
  PR.waterfall = function () {
    const g = new THREE.Group();
    const mb = G.MB(), r = G.rng(77);
    for (let i = 0; i < 9; i++) {
      const sd = i % 2 ? 1 : -1, y = 0.2 + Math.floor(i / 2) * 0.62;
      mb.add('std', P.ico(1, 1), 0xffffff, { p: [sd * (0.95 + r() * 0.3), y, -0.2 + r() * 0.3], s: [0.55 + r() * 0.25, 0.42 + r() * 0.2, 0.5], jit: 0.2, facet: 0.08, fn: (c, x, yy, z, nx, ny) => { c.set(C.STONE_D).lerp(col(C.STONE_L), G.sat(ny * 0.8 + 0.35)); } });
    }
    mb.add('std', P.ico(1, 1), C.STONE, { p: [0, 2.95, -0.35], s: [1.5, 0.5, 0.7], jit: 0.2, facet: 0.08 });
    g.add(mb.group());
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { uTime: G.U.uTime, uStroke: { value: G.T.dStroke }, uLight: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `uniform float uTime; uniform sampler2D uStroke; uniform vec3 uLight; varying vec2 vUv;
        void main() {
          float s1 = texture2D( uStroke, vec2( vUv.x * 0.6, vUv.y * 0.35 + uTime * 0.55 ) ).r;
          float s2 = texture2D( uStroke, vec2( vUv.x * 0.9 + 0.3, vUv.y * 0.6 + uTime * 0.85 ) ).r;
          float k = smoothstep( 0.38, 0.62, s1 * 0.6 + s2 * 0.4 );
          vec3 c = mix( vec3( 0.56, 0.78, 0.94 ), vec3( 1.0, 0.99, 0.96 ), k );
          float edge = smoothstep( 0.0, 0.12, vUv.x ) * smoothstep( 1.0, 0.88, vUv.x );
          gl_FragColor = vec4( c * uLight, ( 0.78 + 0.2 * k ) * edge );
          #include <colorspace_fragment>
        }`,
    });
    const rib = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 3.0, 1, 6), mat);
    const rp = rib.geometry.attributes.position;
    for (let i = 0; i < rp.count; i++) { const y = rp.getY(i); rp.setZ(i, Math.pow((1.5 - y) / 3, 2) * 0.55); }
    rib.position.set(0, 1.42, 0.12); rib.renderOrder = 2;
    g.add(rib);
    g.userData.mat = mat;
    return g;
  };

  /* ------------------------------------------------------------ 마을 배치 */
  const _v = new THREE.Vector3();
  function place(obj, x, z, yaw, scale, yOff) {
    obj.position.set(x, W.heightAt(x, z) + (yOff || 0), z);
    if (yaw) obj.rotation.y = yaw;
    if (scale) obj.scale.setScalar(scale);
    G.scene.add(obj);
    return obj;
  }
  function instanced(geo, mat, list, cast) {  // list: [x, z, yaw, scale, yOff]
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length), d = new THREE.Object3D();
    list.forEach((it, i) => { d.position.set(it[0], W.heightAt(it[0], it[1]) + (it[4] || 0), it[1]); d.rotation.set(0, it[2] || 0, 0); d.scale.setScalar(it[3] || 1); d.updateMatrix(); im.setMatrixAt(i, d.matrix); });
    im.castShadow = cast !== false; im.receiveShadow = true;
    G.scene.add(im);
    return im;
  }
  PR.local = (o, lx, lz) => ({ x: o.x + Math.cos(o.yaw) * lx + Math.sin(o.yaw) * lz, z: o.z - Math.sin(o.yaw) * lx + Math.cos(o.yaw) * lz });

  PR.buildWorld = async function (scene, step) {
    const L = W.L, r = G.rng(31337);
    const R = PR.refs;
    /* --- 우리 집 (Meshy GLB가 있으면 그것을, 없으면 그림을 따라 만든 모델을) --- */
    const home = L.home;
    let houseObj = null;
    // 집 모델에 맞춘 치수 (tools/import_meshy.py 가 manifest 의 houseFit 에 적는다. 가로폭 width 기준의 집 좌표: x·z 는 모델 가운데가 0, y 는 바닥이 0, 앞 = +z)
    const fit = (window.G_MANIFEST && window.G_MANIFEST.house && window.G_MANIFEST.houseFit) || null;
    const hg = await G.assets.glb('house');
    if (hg) {
      const f = fit || {};
      houseObj = G.assets.restyle(hg.scene, { paint: 1, brush: 0.2, rim: 0.12 });
      const bb = new THREE.Box3().setFromObject(houseObj), sz = bb.getSize(new THREE.Vector3());
      const sc = (f.width || 7.2) / Math.max(sz.x, sz.z);
      const wrap = new THREE.Group();
      houseObj.scale.setScalar(sc);
      houseObj.position.set(-(bb.min.x + sz.x / 2) * sc, -bb.min.y * sc + (f.y || 0), -(bb.min.z + sz.z / 2) * sc);
      houseObj.rotation.y = f.yaw || 0;
      wrap.add(houseObj);
      // 밤에 켜지는 창문 불빛: 모델의 창 유리 자리에 얇은 판을 덧댄다 (창살이 가려지지 않게 네 칸으로 나눈다)
      if (f.windows && f.windows.length) {
        const gb = G.B(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
        for (const w of f.windows) {
          Z.fromArray(w.n).normalize(); X.crossVectors(up, Z).normalize(); Y.crossVectors(Z, X);
          const out = w.out === undefined ? 0.03 : w.out;
          M.makeBasis(X, Y, Z).setPosition(w.c[0] + Z.x * out, w.c[1] + (f.y || 0) + Z.y * out, w.c[2] + Z.z * out);
          const gap = w.gap === undefined ? 0.07 : w.gap, pw = (w.w - gap) / 2, ph = (w.h - gap) / 2;
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) gb.add(new THREE.PlaneGeometry(pw, ph), 0xffffff, { m: at(M, [(sx * (pw + gap)) / 2, (sy * (ph + gap)) / 2, 0]), flat: false });
        }
        const gm = new THREE.Mesh(gb.build(), new THREE.MeshBasicMaterial({ color: 0xffd58a, transparent: true, opacity: 0, depthWrite: false, fog: false }));
        gm.renderOrder = 3; wrap.add(gm); PR.glows.push(gm);
      }
      // 모델의 작은 틈 메우기: 지붕 두 장이 만나는 곳에 벽이 비쳐 보이는 틈이 있어, 지붕 무늬의 작은 판을 지붕 기울기대로 덧댄다
      if (f.patches && f.patches.length) {
        let hm = null; houseObj.traverse((o) => { if (!hm && o.isMesh) hm = o; });
        const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
        if (hm) for (const p of f.patches) {
          Z.fromArray(p.n).normalize(); X.crossVectors(up, Z).normalize(); Y.crossVectors(Z, X);
          const geo = new THREE.PlaneGeometry(p.w, p.h), uv = geo.attributes.uv, s = p.uvSpan === undefined ? 0.012 : p.uvSpan;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, p.uv[0] + (uv.getX(i) - 0.5) * s, p.uv[1] + (uv.getY(i) - 0.5) * s);   // 텍스처에서 지붕 한 조각만 쓴다
          const pm = new THREE.Mesh(geo, hm.material);
          pm.applyMatrix4(M.makeBasis(X, Y, Z).setPosition(p.c[0], p.c[1] + (f.y || 0), p.c[2]));
          pm.castShadow = true; pm.receiveShadow = true; wrap.add(pm);
        }
      }
      houseObj = wrap;
      houseObj.userData = { Lx: 3.1, Dz: 2.3, doorX: f.doorX !== undefined ? f.doorX : 0.5, front: f.front !== undefined ? f.front : 2.32, glb: true };
    } else houseObj = PR.house(fit && fit.doorX !== undefined ? { doorX: fit.doorX } : undefined);   // 모델을 못 읽어도 문 자리는 길·울타리와 맞춘다
    place(houseObj, home.x, home.z, home.yaw);
    const ud = houseObj.userData, gy = W.heightAt(home.x, home.z), gfit = ud.glb && fit ? fit : {};
    // 현관 발판 (올라설 수 있게): 모델은 잰 자리에, 코드 모델은 문 앞에
    if (gfit.step) { const s = gfit.step, st = PR.local(home, s[0], s[1]); W.addPlatform({ x: st.x, z: st.z, hw: s[2], hd: s[3], ang: -home.yaw, y: gy + s[4] }); }
    else if (!ud.glb) { const st = PR.local(home, ud.doorX, ud.front + 0.62); W.addPlatform({ x: st.x, z: st.z, hw: 1.05, hd: 0.55, ang: -home.yaw, y: gy + 0.18 }); }
    // 벽과 현관 기둥은 지나갈 수 없다
    if (gfit.box) { const b = gfit.box, bc = PR.local(home, b[0], b[1]); W.addBox(bc.x, bc.z, b[2], b[3], -home.yaw, 'home'); }
    else W.addBox(home.x, home.z, 3.35, 2.55, -home.yaw, 'home');
    for (const p of gfit.posts || [[ud.doorX - 1.05, ud.front + 1.4, 0.42], [ud.doorX + 1.05, ud.front + 1.4, 0.42]]) { const q = PR.local(home, p[0], p[1]); W.addCircle(q.x, q.z, p[2]); }
    R.homeDoor = Object.assign(PR.local(home, ud.doorX, ud.front + 1.0), { yaw: home.yaw });
    R.homeOut = PR.local(home, ud.doorX, ud.front + 2.5);
    // 디딤돌 길
    const slabs = [];
    const sp = W.paths[0].samples;
    for (let i = 2; i < sp.length; i += 5) slabs.push([sp[i].x + (r() - 0.5) * 0.3, sp[i].z + (r() - 0.5) * 0.3, r() * TAU, 0.95 + r() * 0.45, -0.03, Math.floor(r() * 3)]);
    for (let v = 0; v < 3; v++) instanced(PR.slabGeo(v), G.M.std, slabs.filter((s) => s[5] === v));
    // 디딤돌 위에 올라설 수 있게 (윗면 높이 = 땅 - 0.03 + 0.16 × 크기)
    for (const sl of slabs) W.addPlatform({ x: sl[0], z: sl[1], r: 0.47 * sl[3], y: W.heightAt(sl[0], sl[1]) + sl[4] + 0.16 * sl[3] });
    // 돌 탁자와 의자
    const tq = PR.local(home, 5.6, 2.2);
    place(PR.stoneTable(), tq.x, tq.z, 0.3);
    W.addCircle(tq.x, tq.z, 1.1);
    const stumps = [[tq.x - 1.7, tq.z + 0.2], [tq.x + 1.75, tq.z + 0.1], [tq.x + 0.2, tq.z + 1.75]];
    instanced(PR.stumpGeo(), G.M.std, stumps.map((s) => [s[0], s[1], r() * 6, 1]));
    stumps.forEach((s) => W.addCircle(s[0], s[1], 0.42));
    // 우편함·울타리
    const mq = PR.local(home, 2.6, 4.6);
    place(PR.mailbox(), mq.x, mq.z, home.yaw + 0.2); W.addCircle(mq.x, mq.z, 0.25);
    const fences = [];
    const fenceLine = (lx0, lz0, lx1, lz1) => {
      const a = PR.local(home, lx0, lz0), b = PR.local(home, lx1, lz1);
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 1.5));
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; fences.push([a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, Math.atan2(-(b.z - a.z), b.x - a.x), 1]); }
      W.addBox((a.x + b.x) / 2, (a.z + b.z) / 2, Math.hypot(b.x - a.x, b.z - a.z) / 2, 0.12, Math.atan2(b.z - a.z, b.x - a.x));
    };
    fenceLine(-6.6, 4.8, -6.6, -1.0); fenceLine(-6.6, 4.8, Math.min(-2.4, ud.doorX - 2.1), 4.8);   // 앞 울타리는 문 앞을 막지 않는 데까지만

    /* --- 이웃집·가게·캠프·풍차 --- */
    const cabin = L.cabin;
    place(PR.house({ Lx: 2.5, Dz: 2.0, E: 2.1, Rg: 3.7, roof: ['#7f9fc8', '#a6c2e2', '#5a76a6'], door: '#8f6aa8', chimney: false, doorX: 0 }), cabin.x, cabin.z, cabin.yaw);
    W.addBox(cabin.x, cabin.z, 2.75, 2.25, -cabin.yaw, 'cabin');
    { const st = PR.local(cabin, 0, 2.02 + 0.62); W.addPlatform({ x: st.x, z: st.z, hw: 1.05, hd: 0.55, ang: -cabin.yaw, y: W.heightAt(cabin.x, cabin.z) + 0.18 }); }
    R.cabinDoor = PR.local(cabin, 0, 3.6);
    for (const px of [-1.05, 1.05]) { const q = PR.local(cabin, px, 2.02 + 1.4); W.addCircle(q.x, q.z, 0.42); }
    place(PR.stall(), L.shop.x, L.shop.z, 0);
    W.addBox(L.shop.x, L.shop.z - 0.1, 1.95, 1.15, 0, 'shop');
    W.addCircle(L.shop.x + 2.4, L.shop.z + 0.5, 0.5); W.addCircle(L.shop.x - 2.4, L.shop.z + 0.2, 0.42);
    R.shopSpot = { x: L.shop.x - 0.2, z: L.shop.z - 0.72 };
    R.shopFront = { x: L.shop.x - 0.2, z: L.shop.z + 1.5 };
    place(PR.tent(), L.camp.x - 1.4, L.camp.z - 1.6, 0.5);
    W.addCircle(L.camp.x - 1.4, L.camp.z - 1.6, 1.5);
    const fire = place(PR.campfire(), L.camp.x + 1.3, L.camp.z + 0.8);
    W.addCircle(L.camp.x + 1.3, L.camp.z + 0.8, 0.62);
    R.fire = fire;
    const logs = [[L.camp.x + 3.0, L.camp.z + 0.6, Math.PI / 2 + 0.2], [L.camp.x + 1.2, L.camp.z + 2.6, 0.1]];
    instanced(PR.logGeo(), G.M.std, logs.map((l) => [l[0], l[1], l[2], 1]));
    logs.forEach((l) => W.addBox(l[0], l[1], 0.72, 0.32, -l[2]));
    const mill = place(PR.windmill(), L.mill.x, L.mill.z, -0.35);
    W.addCircle(L.mill.x, L.mill.z, 1.62);
    R.sails = mill.userData.sails;

    /* --- 광장 --- */
    place(PR.well(), L.plaza.x, L.plaza.z, 0.4);
    W.addCircle(L.plaza.x, L.plaza.z, 1.08);
    const benches = [[L.plaza.x - 3.0, L.plaza.z + 1.2, 1.2], [L.plaza.x + 2.9, L.plaza.z + 1.6, -1.1]];
    instanced(PR.benchGeo(), G.M.std, benches.map((b) => [b[0], b[1], b[2], 1]));
    benches.forEach((b) => W.addBox(b[0], b[1], 0.78, 0.3, -b[2]));
    place(PR.signpost(), L.plaza.x + 2.6, L.plaza.z - 2.6, -0.4); W.addCircle(L.plaza.x + 2.6, L.plaza.z - 2.6, 0.22);
    const lampAt = [[L.plaza.x - 3.4, L.plaza.z - 2.2, 0.6], [L.plaza.x + 3.6, L.plaza.z + 3.2, 2.6], [home.x + 4.4, home.z + 5.4, 2.2], [L.shop.x - 2.9, L.shop.z + 1.6, 0.2], [cabin.x - 3.2, cabin.z + 3.2, 1.0], [-6.8, 15.6, 1.4]];
    for (const la of lampAt) {
      const lp = place(PR.lamp(), la[0], la[1], la[2]);
      W.addCircle(la[0], la[1], 0.2);
      const pl = new THREE.PointLight(0xffc878, 0, 8, 1.8);
      pl.position.set(la[0] + Math.cos(la[2]) * 0.5, W.heightAt(la[0], la[1]) + 2.0, la[1] - Math.sin(la[2]) * 0.5);
      scene.add(pl);
      PR.lamps.push({ glass: lp.userData.glass, halo: lp.userData.halo, light: pl });
    }
    const fl = new THREE.PointLight(0xff9a4a, 6, 8, 1.7);
    fl.position.set(L.camp.x + 1.3, W.heightAt(L.camp.x + 1.3, L.camp.z + 0.8) + 0.8, L.camp.z + 0.8);
    scene.add(fl); R.fireLight = fl;

    /* --- 다리·부두·폭포 --- */
    for (const d of W.decks) scene.add(PR.deckMesh(d));
    for (const d of W.decks) if (d.kind !== 'pier') { // 난간 충돌
      for (const sg of [-1, 1]) W.addBox(d.x - d.s * sg * (d.wid / 2), d.z + d.c * sg * (d.wid / 2), d.len / 2 - 0.5, 0.1, d.ang);
    }
    const wf = PR.waterfall();
    wf.position.set(L.fall.x, W.WL - 0.1, L.fall.z + 0.3);
    scene.add(wf); R.fallMat = wf.userData.mat; R.fallPos = { x: L.fall.x, z: L.fall.z + 0.9 };

    await step(52, '숲을 심는 중…');
    /* --- 배경 숲 (언덕 위·가장자리) --- */
    const hill = { green0: [], green1: [], lime0: [], pine0: [], pine1: [], autumn0: [] };
    let tries = 0, count = 0;
    while (count < 230 && tries < 12000) {
      tries++;
      const x = (r() - 0.5) * 88, z = -18 - r() * 24;
      const h = W.heightAt(x, z), d = W.coastD(x, z);
      if (h < 0.7 || d < 3 || W.streamDist(x, z) < 2.6) continue;
      const k = r();
      const key = k < 0.34 ? 'green0' : k < 0.56 ? 'green1' : k < 0.72 ? 'lime0' : k < 0.86 ? 'pine0' : k < 0.96 ? 'pine1' : 'autumn0';
      const list = hill[key];
      let ok = true;
      for (const kk in hill) for (const t of hill[kk]) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < 4.4) { ok = false; break; }
      if (!ok) continue;
      list.push([x, z, r() * TAU, 0.9 + r() * 0.55, -0.1]);
      count++;
    }
    // 풀밭 가장자리(호숫가·양옆)를 두르는 나무들
    tries = 0; count = 0;
    while (count < 54 && tries < 9000) {
      tries++;
      const x = (r() - 0.5) * 70, z = (r() - 0.5) * 50 + 1;
      const d = W.coastD(x, z);
      if (!W.isMeadow(x, z) || d < 6.9 || (d > 12.5 && Math.abs(x) < 25) || W.blocked(x, z, 1.6) || W.streamDist(x, z) < 3) continue;
      let ok = true;
      for (const dk of W.decks) if (Math.hypot(x - dk.x, z - dk.z) < 4.5) ok = false;
      for (const p of W.paths) for (const q of p.samples) if ((q.x - x) ** 2 + (q.z - z) ** 2 < 5) { ok = false; break; }
      for (const kk in hill) for (const t of hill[kk]) if ((t[0] - x) ** 2 + (t[1] - z) ** 2 < 10) { ok = false; break; }
      if (!ok) continue;
      const k = r(), s2 = 0.85 + r() * 0.4;
      hill[k < 0.4 ? 'green0' : k < 0.62 ? 'green1' : k < 0.8 ? 'lime0' : k < 0.92 ? 'pine0' : 'autumn0'].push([x, z, r() * TAU, s2, -0.06]);
      W.addCircle(x, z, 0.46 * s2, 'tree');
      count++;
    }
    PR.sceneTrees = [];
    for (const key in hill) {
      const kind = key.slice(0, -1), v = +key.slice(-1), t = PR.tree(kind, v + 5);
      const imT = instanced(t.trunk, G.M.std, hill[key]);
      const im = instanced(t.canopy, G.M.leaf, hill[key]);
      // 주인공이나 이웃을 가릴 때 잎과 줄기를 비쳐 보이게 할 수 있도록 한 그루씩 적어 둔다 (js/game.js 의 updateTrees 가 쓴다)
      if (im) hill[key].forEach((it, i) => PR.sceneTrees.push({ x: it[0], z: it[1], yaw: it[2] || 0, scale: it[3] || 1, y: W.heightAt(it[0], it[1]) + (it[4] || 0), kind, def: t, im, imT, i, fade: 0, mesh: null, meshT: null, m0: null }));
    }
    /* --- 덤불·바위 --- */
    const bushes = [[], [], [], []], rocks = [[], [], [], []];
    const edge = (x, z) => W.heightAt(x, z);
    tries = 0; count = 0;
    while (count < 46 && tries < 4000) {
      tries++;
      const x = (r() - 0.5) * 72, z = (r() - 0.5) * 58 - 2;
      const h = edge(x, z);
      const nearHill = W.heightAt(x, z - 2.5) > 0.9;
      if (!W.isMeadow(x, z) || W.blocked(x, z, 0.9)) continue;
      if (!nearHill && r() < 0.72) continue;
      const v = Math.floor(r() * 4);
      bushes[v].push([x, z, r() * TAU, 0.8 + r() * 0.6, -0.05]);
      W.addCircle(x, z, 0.5);
      count++;
    }
    const bushFlowers = [null, '#f2a6c0', null, '#fff2c0'];
    bushes.forEach((list, v) => { if (list.length) instanced(PR.bushGeo(v, bushFlowers[v]), G.M.leaf, list); });
    tries = 0; count = 0;
    while (count < 34 && tries < 4000) {
      tries++;
      const x = (r() - 0.5) * 76, z = (r() - 0.5) * 62 - 1;
      const h = edge(x, z), nearWater = W.heightAt(x + 1.5, z) < W.WL || W.heightAt(x - 1.5, z) < W.WL || W.heightAt(x, z + 1.6) < W.WL;
      if (h < W.WL + 0.1 || h > 0.9 || W.blocked(x, z, 0.9) || W.maskAt(x, z, 0) > 0.3 || W.maskAt(x, z, 2) > 0.2) continue;
      if (!nearWater && r() < 0.8) continue;
      const v = Math.floor(r() * 4), s = 0.7 + r() * 0.9;
      rocks[v].push([x, z, r() * TAU, s, -0.08]);
      W.addCircle(x, z, 0.5 * s);
      count++;
    }
    rocks.forEach((list, v) => { if (list.length) instanced(PR.rockGeo(v), G.M.std, list); });
    instanced(PR.fenceGeo(), G.M.std, fences);
    // 가게 옆 상자
    instanced(PR.crateGeo(), G.M.std, [[L.shop.x + 3.4, L.shop.z - 0.6, 0.4, 1], [cabin.x + 3.4, cabin.z + 1.4, 0.2, 0.9]]);
    W.addCircle(L.shop.x + 3.4, L.shop.z - 0.6, 0.5); W.addCircle(cabin.x + 3.4, cabin.z + 1.4, 0.45);
  };

  /* 매 프레임: 풍차·모닥불·창문·가로등 */
  PR.update = function (dt, t) {
    const R = PR.refs, lamp = G.env.lamp;
    if (R.sails) R.sails.rotation.z -= dt * 0.55;
    if (R.fire) R.fire.userData.flames.forEach((f, i) => { const k = 1 + Math.sin(t * (9 + i * 3.1) + i) * 0.13; f.scale.set(k, 1 + Math.sin(t * (7 + i * 2.3)) * 0.2, k); f.rotation.y += dt * (2 + i); });
    if (R.fireLight) R.fireLight.intensity = (4.5 + lamp * 9) * (0.85 + 0.15 * Math.sin(t * 11) * Math.sin(t * 7.3));
    for (const g of PR.glows) g.material.opacity = lamp * 0.88;
    for (const l of PR.lamps) { l.light.intensity = lamp * 12; l.glass.material.color.setHex(0x8a7f8c).lerp(_lc, lamp); l.halo.material.opacity = lamp * 0.5; }
    if (R.fallMat) R.fallMat.uniforms.uLight.value.copy(G.env.cur.water);
  };
  const _lc = new THREE.Color(0xfff0c0);
})();
