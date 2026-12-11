'use strict';
/* 몽글마을 · interior — 이웃집 · 텐트 안
   (사용자: "텐트랑 집은 다 들어갈 수 있게 만들어. 내부에 가구도 있고 다른 캐릭터 있게 만들어. 대화도 하고.
    추가로 그릴 것은 메쉬 ai로 만들어", 2026-12-11)
   · 루루네 집 = 파란 지붕 오두막(W.L.cabin, 문 앞 PR.refs.cabinDoor) · 보리네 텐트 = 캠프의 텐트(W.L.camp)
   · 들어가면 집주인이 맞아 준다(말풍선 + 목소리). 말을 걸면 집 구경 · 요즘 이야기 · 인사.
   · 방 껍데기 · 소품은 Meshy 로 만든 모델(manifest 의 in_* 키, 2026-12-11 생성)을 쓰고, 읽지 못하면 코드로 만든 임시 모델을 쓴다.
     원본: assets/meshy_src/in_<이름>/ (컨셉 그림은 assets/meshy_src/interior_concepts/) → tools/obj2glb.py → tools/import_glb.py
     가구는 내 방과 같은 가구 모델(js/items.js 의 IT.model)도 함께 쓴다.
   · 안에 있는 동안 GM.inside 가 땅 높이 · 부딪힘 · 상호작용 대상 · 저장 위치(문 밖) · 빛을 맡는다 (js/game.js).
   · 대사(IN_LINES)는 tools/voice/lines.mjs 가 그대로 읽어 집주인 목소리로 만든다 — 말하는 이 → 장면 → 줄. 고치면 목소리도 다시. */
(function () {
  const THREE = window.THREE, G = window.G;
  const GM = G.game, UI = G.ui, W = G.world, CH = G.chars, PR = G.props, IT = G.items;
  if (!GM || !UI || !W || !CH || !THREE || !PR || !IT) return;
  const P = GM.player;
  const snd = (n, o) => G.audio.play(n, o);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const lerp = (a, b, t) => a + (b - a) * t;
  const C = PR.C;
  const box = (w, h, d, bev) => G.P.box(w, h, d, bev === undefined ? Math.min(w, h, d) * 0.16 : bev, 1);
  const m4 = G.m4;

  const IN_LINES = {
    ruru: {
      hello: ['어서 와! 우리 집에 놀러 왔구나!', '어머, 손님이다! 어서 들어와~'],
      greet: ['오늘도 꽃들이 방긋 웃고 있어.', '차 한 잔 할래? 꽃잎 차야!'],
      tour: ['창가 화분들은 내가 하나하나 키운 거야.', '이 의자에 앉으면 햇살이 딱 좋아.', '찻잔에는 늘 꽃잎을 하나 띄워.'],
      chat: ['요즘 튤립이 쑥쑥 자라서 기분이 좋아.', '바닷가 손님 노래 들었어? 나도 따라 불렀지!', '비 오는 날엔 창가에서 빗소리를 들어.'],
      bye: ['또 놀러 와! 꽃 피면 알려 줄게.'],
    },
    bori: {
      hello: ['오, 왔어? 내 텐트에 온 걸 환영해!', '들어와, 들어와! 좀 좁지만 아늑해.'],
      greet: ['오늘은 어디로 모험을 떠나 볼까?', '밤에는 여기서 별 보는 게 최고야!'],
      tour: ['이 침낭은 산 넘어 여행할 때도 들고 다녔어.', '랜턴 불빛 아래서 지도를 보면 두근두근해.', '주전자에 물 끓여 줄까? 코코아도 있어!'],
      chat: ['내일은 폭포 쪽으로 탐험 가 볼 거야.', '모닥불 너무 가까이 가지 마! 뜨겁다고.', '해랑이 들려준 바다 건너 이야기, 정말 신기했어.'],
      bye: ['조심히 가! 또 소식 생기면 달려갈게!'],
    },
    moka: {                                              // 풍차 = 모카네 집 (사용자: "풍차 안도 들어가게 해", 2026-12-11)
      hello: ['어서 와! 우리 풍차에 온 걸 환영해.', '오, 손님이네! 밀가루 냄새 좋지?'],
      greet: ['갓 구운 빵 냄새 맡았어? 하나 먹어 볼래?', '바람 좋은 날엔 맷돌이 쉬지 않고 돌아.'],
      tour: ['이 맷돌로 밀을 곱게 갈아. 바람이 대신 돌려 주지.', '자루마다 밀가루가 가득해. 좌판 빵도 여기서 구워.', '버섯 바구니는 내 보물이야. 숲에서 하나하나 땄어.'],
      chat: ['풍차 날개 소리를 들으면 마음이 편해져.', '해랑이 노래할 때 맷돌 박자가 딱 맞더라!', '밤에 굽는 빵이 제일 맛있어. 다들 잘 때 몰래 한 입!'],
      bye: ['또 와! 다음엔 버섯 빵 구워 놓을게.'],
    },
  };
  const WHO = {
    ruru: { name: '루루', color: '#e488ae', pitch: 1.55 },
    bori: { name: '보리', color: '#dd8a3c', pitch: 1.28 },
    moka: { name: '모카', color: '#b9785a', pitch: 0.82 },
  };

  /* ------------------------------------------------------------ Meshy 모델 (있으면) */
  // 가로 · 세로 중 넓은 쪽을 size 미터로 맞추고 바닥에 세운다. alongZ: 긴 쪽이 z 를 따라 놓이게 돌린다
  async function glbFit(key, size, alongZ) {
    try {
      const g = await G.assets.glb(key);
      if (!g) return null;
      const m = G.assets.restyle(g.scene, { paint: 0.75, brush: 0.12, rim: 0.14 });
      const holder = new THREE.Group(); holder.add(m);
      let b = new THREE.Box3().setFromObject(m), sz = b.getSize(new THREE.Vector3());
      if (alongZ && sz.x > sz.z * 1.15) { m.rotation.y = Math.PI / 2; m.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(m); sz = b.getSize(new THREE.Vector3()); }
      m.scale.multiplyScalar(size / Math.max(0.01, Math.max(sz.x, sz.z)));
      const b2 = new THREE.Box3().setFromObject(m), c = b2.getCenter(new THREE.Vector3());
      m.position.x -= c.x; m.position.z -= c.z; m.position.y -= b2.min.y;
      holder.userData.glb = key;
      return holder;
    } catch (e) { console.warn('[몽글마을] ' + key + ' 모델을 읽지 못했습니다', e); return null; }
  }
  // 방 · 텐트 껍데기 GLB: 가로 폭을 width 로, 바닥 윗면을 y=0 에 (바닥 높이는 가운데 몇 곳을 위에서 쏘아 잰다). yaw: 벽이 왼쪽(−x) · 뒤(−z)에 오게 돌리는 값
  // under: 바닥의 작은 틈으로 뒤가 비치지 않게 바로 아래에 까는 판 ({ disc: 둥근 판?, color })
  async function glbShell(key, width, yaw, under) {
    try {
      const g = await G.assets.glb(key);
      if (!g) return null;
      const root = G.assets.restyle(g.scene, { paint: 0.75, brush: 0.1, rim: 0.1 });
      root.rotation.y = yaw || 0;
      root.updateMatrixWorld(true);
      let bb = new THREE.Box3().setFromObject(root);
      const sz = bb.getSize(new THREE.Vector3());
      root.scale.setScalar(width / Math.max(sz.x, sz.z));
      root.updateMatrixWorld(true);
      bb = new THREE.Box3().setFromObject(root);
      const c = bb.getCenter(new THREE.Vector3());
      root.position.x -= c.x; root.position.z -= c.z; root.position.y -= bb.min.y;
      root.updateMatrixWorld(true);
      const rc = new THREE.Raycaster(), hits = [];
      for (let ix = -1; ix <= 1; ix++) for (let iz = -1; iz <= 1; iz++) {
        rc.set(new THREE.Vector3(ix * width * 0.15, 50, iz * width * 0.15), new THREE.Vector3(0, -1, 0));
        // 1.5 m 아래에서 처음 맞은 면 = 바닥 윗면 (텐트 천 · 기둥 머리는 건너뛰고, 양면 재질이라 함께 맞는 바닥 밑면도 피한다)
        const h = rc.intersectObject(root, true).filter((x) => x.point.y < 1.5);
        if (h.length) hits.push(h[0]);
      }
      hits.sort((a, b) => a.point.y - b.point.y);
      const mid = hits[Math.floor(hits.length / 2)];
      if (mid) root.position.y -= mid.point.y;
      root.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; } });
      const grp = new THREE.Group(); grp.add(root);
      if (under) {
        const ug = under.disc ? new THREE.CircleGeometry(width * 0.47, 40) : new THREE.PlaneGeometry(width * 0.94, width * 0.94);
        const um = new THREE.Mesh(ug.rotateX(-Math.PI / 2), G.makeMat({ color: new THREE.Color(under.color).getHex(), vertexColors: false }));
        um.position.y = -0.03; um.receiveShadow = false; grp.add(um);
      }
      const sm = new THREE.ShadowMaterial({ opacity: 0.24, color: 0x4a3452 });   // 가구 · 사람 그림자는 투명한 판이 받는다 (js/items.js 의 방과 같은 방법)
      const cg = under && under.disc ? new THREE.CircleGeometry(width * 0.46, 40) : new THREE.PlaneGeometry(width * 0.9, width * 0.9);   // 둥근 바닥이면 둥글게 (모서리 밖 허공에 그림자가 떠 보이지 않게)
      const catcher = new THREE.Mesh(cg.rotateX(-Math.PI / 2), sm);
      catcher.position.y = 0.012; catcher.receiveShadow = true; catcher.renderOrder = 2; grp.add(catcher);
      grp.userData.glb = key;
      return grp;
    } catch (e) { console.warn('[몽글마을] ' + key + ' 모델을 읽지 못했습니다', e); return null; }
  }

  /* ------------------------------------------------------------ 임시 모델 (Meshy 모델이 올 때까지) */
  const STAND = {
    in_plantstand() {                                   // 계단식 화분 선반
      const mb = G.MB();
      mb.add('std', box(1.25, 0.06, 0.42, 0.02), C.WOOD_L, { p: [0, 0.42, 0] });
      mb.add('std', box(1.0, 0.06, 0.32, 0.02), C.WOOD_L, { p: [0, 0.84, -0.05] });
      for (const x of [-0.58, 0.58]) mb.add('std', box(0.06, 0.88, 0.42, 0.02), C.WOOD, { p: [x, 0.44, 0] });
      const fl = ['#f28fb0', '#ffd25a', '#c7a6ff', '#ff9e7a', '#f6c4d4'];
      [[-0.4, 0.45, 0.02], [0, 0.45, 0.02], [0.4, 0.45, 0.02], [-0.22, 0.87, -0.05], [0.22, 0.87, -0.05]].forEach(([x, y, z], i) => {
        mb.add('std', G.P.cylB(0.11, 0.08, 0.16, 10), C.TERRA, { p: [x, y, z] });
        mb.add('std', G.P.ico(1, 1), C.SAGE, { p: [x, y + 0.24, z], s: [0.14, 0.12, 0.14] });
        mb.add('std', G.P.ico(1, 1), fl[i], { p: [x + 0.04, y + 0.33, z + 0.03], s: [0.07, 0.06, 0.07] });
      });
      return mb.group();
    },
    in_teatable() {                                     // 동그란 찻상 + 찻주전자 · 찻잔
      const mb = G.MB();
      mb.add('std', G.P.cylB(0.46, 0.46, 0.06, 20), C.WOOD_L, { p: [0, 0.56, 0] });
      mb.add('std', G.P.cylB(0.07, 0.09, 0.56, 10), C.WOOD, { p: [0, 0, 0] });
      mb.add('std', G.P.cylB(0.26, 0.3, 0.05, 14), C.WOOD, { p: [0, 0, 0] });
      mb.add('std', G.P.sphere(0.12, 14, 10), '#fbf3ea', { p: [0.08, 0.72, 0], s: [1, 0.85, 1] });
      mb.add('std', G.P.cylB(0.025, 0.02, 0.12, 6), '#fbf3ea', { m: m4([0.2, 0.7, 0], [0, 0, -0.9]) });
      mb.add('std', G.P.sphere(0.035, 8, 6), '#f28fb0', { p: [0.08, 0.83, 0] });
      for (const [x, z] of [[-0.22, 0.12], [-0.12, -0.24]]) mb.add('std', G.P.cylB(0.05, 0.04, 0.07, 10), '#fbf3ea', { p: [x, 0.62, z] });
      return mb.group();
    },
    in_armchair() {                                     // 뜨개 담요를 걸친 푹신한 안락의자
      const mb = G.MB(), cl = '#f2b8c8';
      mb.add('std', box(0.86, 0.36, 0.8, 0.12), cl, { p: [0, 0.3, 0.02] });
      mb.add('std', box(0.86, 0.66, 0.24, 0.12), cl, { p: [0, 0.68, -0.32] });
      for (const x of [-0.42, 0.42]) mb.add('std', box(0.16, 0.36, 0.74, 0.07), cl, { p: [x, 0.56, 0.02] });
      for (const [x, z] of [[-0.34, -0.3], [0.34, -0.3], [-0.34, 0.32], [0.34, 0.32]]) mb.add('std', G.P.cylB(0.04, 0.03, 0.14, 6), C.WOOD_D, { p: [x, 0, z] });
      mb.add('std', box(0.5, 0.05, 0.7, 0.02), '#fff0c8', { m: m4([0.1, 0.52, 0.05], [0, 0.2, 0.06]) });
      return mb.group();
    },
    in_sleepbag() {                                     // 침낭 + 베개 (긴 쪽이 z)
      const mb = G.MB();
      mb.add('std', box(0.82, 0.16, 1.9, 0.08), '#e59a4a', { p: [0, 0.09, 0] });
      mb.add('std', box(0.74, 0.12, 1.2, 0.06), '#f2b468', { p: [0, 0.18, 0.28] });
      mb.add('std', box(0.6, 0.14, 0.34, 0.07), '#fbeeda', { p: [0, 0.21, -0.72] });
      return mb.group();
    },
    in_crate() {                                        // 나무 상자 (걸상 겸 탁자)
      const mb = G.MB();
      mb.add('std', box(0.56, 0.48, 0.5, 0.03), C.WOOD_L, { p: [0, 0.24, 0] });
      for (const y of [0.12, 0.36]) mb.add('std', box(0.58, 0.04, 0.52, 0.01), C.WOOD_D, { p: [0, y, 0] });
      return mb.group();
    },
    in_lantern() {                                      // 캠핑 랜턴 (불빛은 따로 붙인다)
      const mb = G.MB();
      mb.add('std', G.P.cylB(0.11, 0.12, 0.05, 10), C.WOOD_D, { p: [0, 0, 0] });
      mb.add('std', G.P.cylB(0.08, 0.08, 0.2, 10, true), '#4a4468', { p: [0, 0.05, 0] });
      mb.add('std', G.P.cylB(0.06, 0.11, 0.06, 10), C.WOOD_D, { p: [0, 0.25, 0] });
      mb.add('std', G.P.torus(0.07, 0.012, 6, 14, Math.PI), C.WOOD_D, { p: [0, 0.31, 0] });
      return mb.group();
    },
    in_backpack() {                                     // 여행 배낭
      const mb = G.MB();
      mb.add('std', box(0.5, 0.62, 0.32, 0.12), '#5c7a9c', { p: [0, 0.31, 0] });
      mb.add('std', box(0.52, 0.2, 0.34, 0.08), '#7f9fc8', { p: [0, 0.56, 0.01] });
      mb.add('std', box(0.34, 0.22, 0.1, 0.05), '#7f9fc8', { p: [0, 0.22, 0.17] });
      mb.add('std', G.P.capsule(0.07, 0.36, 4, 8), '#e59a4a', { m: m4([0, 0.68, -0.02], [0, 0, Math.PI / 2]) });
      return mb.group();
    },
    in_stove() {                                        // 작은 캠핑 버너 + 주전자
      const mb = G.MB();
      mb.add('std', box(0.42, 0.16, 0.32, 0.04), '#8a8fa8', { p: [0, 0.08, 0] });
      mb.add('std', G.P.cylB(0.13, 0.15, 0.17, 14), '#f0c478', { p: [0, 0.17, 0] });
      mb.add('std', G.P.sphere(0.12, 12, 8), '#f0c478', { p: [0, 0.34, 0], s: [1, 0.6, 1] });
      mb.add('std', G.P.cylB(0.022, 0.018, 0.12, 6), '#f0c478', { m: m4([0.14, 0.24, 0], [0, 0, -0.8]) });
      mb.add('std', G.P.torus(0.07, 0.012, 6, 14, Math.PI), C.WOOD_D, { p: [0, 0.38, 0] });
      return mb.group();
    },
  };
  // 둥근 깔개
  function rug(rx, rz, col, col2) {
    const mb = G.MB();
    mb.add('std', G.P.disc(1, 28), col, { p: [0, 0.006, 0], s: [rx, 1, rz] });
    mb.add('std', G.P.disc(1, 28), col2, { p: [0, 0.01, 0], s: [rx * 0.72, 1, rz * 0.72] });
    return mb.group();
  }

  /* ------------------------------------------------------------ 방 껍데기 (루루네 집 임시) */
  function roomShell(S, o) {
    const mb = G.MB(), WH = 3.0, T = 0.3;
    mb.add('std', box(S * 2 + T, 0.4, S * 2 + T, 0.1), o.floor, { p: [-T / 2, -0.2, -T / 2] });
    for (let i = 0; i < 10; i++) mb.add('std', box(S / 5 - 0.02, 0.04, S * 2, 0.01), i % 2 ? o.floor : o.floorL, { p: [-S + (i + 0.5) * (S / 5), 0.005, 0] });
    mb.add('std', box(T, WH, S * 2 + T, 0.06), o.wall, { p: [-S - T / 2, WH / 2, -T / 2] });      // 왼쪽 벽 (문)
    mb.add('std', box(S * 2, WH, T, 0.06), o.wall, { p: [0, WH / 2, -S - T / 2] });                // 뒤 벽 (창)
    mb.add('std', box(0.05, 0.16, S * 2, 0.02), o.trim, { p: [-S + 0.02, 0.08, 0] });
    mb.add('std', box(S * 2, 0.16, 0.05, 0.02), o.trim, { p: [0, 0.08, -S + 0.02] });
    mb.add('std', box(0.05, 0.1, S * 2, 0.02), o.trim, { p: [-S + 0.02, WH - 0.05, 0] });
    mb.add('std', box(S * 2, 0.1, 0.05, 0.02), o.trim, { p: [0, WH - 0.05, -S + 0.02] });
    // 벽지의 작은 꽃 점 (문 · 창 자리는 비운다)
    const rng = G.rng(11);
    for (let i = 0; i < 64; i++) {
      const back = i % 2 === 0, u = (rng() * 2 - 1) * (S - 0.3), v = 0.45 + rng() * (WH - 0.9);
      if (back && Math.abs(u - 0.9) < 0.85 && Math.abs(v - 1.75) < 0.85) continue;
      if (!back && Math.abs(u - o.doorZ) < 0.75 && v < 2.1) continue;
      const p = back ? [u, v, -S + 0.01] : [-S + 0.01, v, u];
      mb.add('std', G.P.ico(1, 0), i % 3 ? o.dot : o.dot2, { p, s: back ? [0.045, 0.045, 0.012] : [0.012, 0.045, 0.045] });
    }
    // 아치문 (왼쪽 벽)
    const sh = new THREE.Shape(), dw = 1.1, dh = 1.35;
    sh.moveTo(-dw / 2, 0); sh.lineTo(dw / 2, 0); sh.lineTo(dw / 2, dh); sh.absarc(0, dh, dw / 2, 0, Math.PI, false); sh.lineTo(-dw / 2, 0);
    const dM = m4([-S + 0.01, 0.03, o.doorZ], [0, Math.PI / 2, 0]);
    mb.add('std', new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: false, curveSegments: 10 }), o.door, { m: dM.clone() });
    mb.add('std', G.P.sphere(0.075, 12, 8), C.GOLD, { m: dM.clone().multiply(m4([0.34, 0.95, 0.12])) });
    // 동그란 창 (뒤 벽) + 창가 화분 상자
    const wM = m4([0.9, 1.75, -S + 0.03]);
    mb.add('std', new THREE.CircleGeometry(0.56, 28), '#cfe9f4', { m: wM.clone() });
    mb.add('std', G.P.torus(0.6, 0.08, 8, 32), o.trim2, { m: wM.clone() });
    mb.add('std', box(1.12, 0.06, 0.06, 0.02), o.trim2, { m: wM.clone().multiply(m4([0, 0, 0.03])) });
    mb.add('std', box(0.06, 1.12, 0.06, 0.02), o.trim2, { m: wM.clone().multiply(m4([0, 0, 0.03])) });
    mb.add('std', box(1.3, 0.18, 0.26, 0.05), o.trim2, { p: [0.9, 1.02, -S + 0.14] });
    for (let i = 0; i < 5; i++) mb.add('std', G.P.ico(1, 1), ['#f28fb0', '#ffd25a', '#c7a6ff', '#ff9e7a', '#f6c4d4'][i], { p: [0.4 + i * 0.25, 1.17, -S + 0.14], s: [0.09, 0.08, 0.09] });
    return mb.group();
  }

  /* ------------------------------------------------------------ 텐트 껍데기 (보리네 텐트 임시) */
  function tentShell(R, H) {
    const g = new THREE.Group(), mb = G.MB();
    mb.add('std', G.P.cyl(R + 0.1, R + 0.16, 0.3, 12), C.WOOD, { p: [0, -0.15, 0] });            // 나무 바닥
    mb.add('std', G.P.cylB(0.06, 0.07, H, 8), C.WOOD_D, { p: [0, 0, 0] });                          // 가운데 기둥
    // 입구 천 자락 (−x 쪽, 벽 기울기에 맞춰)
    const lean = Math.atan2(R, H), wallX = (y) => -R * (1 - y / H) + 0.05;
    mb.add('std', box(0.05, 1.25, 0.95, 0.02), '#4a4468', { m: m4([wallX(0.62), 0.62, 0], [0, 0, -lean]) });
    mb.add('std', box(0.04, 1.3, 0.12, 0.02), C.TERRA, { m: m4([wallX(0.65) + 0.02, 0.65, 0.5], [0, 0, -lean]) });
    g.add(mb.group());
    // 천: 8각 원뿔에서 카메라 쪽 1/4(+x +z)을 열어 안이 보이게 — 안쪽에서 보므로 양면으로 그린다
    const cone = new THREE.ConeGeometry(R, H, 8, 3, true, Math.PI / 2, Math.PI * 1.5).translate(0, H / 2, 0);
    const geo = G.faceColor(cone, (x, y, z) => (Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8 + 0.01) % 2 ? C.CLOTH : C.SAGE));
    const cloth = new THREE.Mesh(geo, G.makeMat({ side: THREE.DoubleSide }));
    cloth.castShadow = false; cloth.receiveShadow = true;
    g.add(cloth);
    return g;
  }

  /* ------------------------------------------------------------ 풍차 껍데기 (모카네 풍차 임시) */
  function millShell(R) {
    const g = new THREE.Group(), mb = G.MB();
    mb.add('std', G.P.cyl(R + 0.1, R + 0.16, 0.3, 16), C.WOOD, { p: [0, -0.15, 0] });             // 나무 바닥
    mb.add('std', G.P.cylB(0.16, 0.18, 3.2, 10), C.WOOD_D, { p: [0, 0, 0] });                      // 가운데 굴대
    g.add(mb.group());
    // 벽: 원통의 뒤쪽 절반(−x −z 쪽, 각도 135°~315°)만 — 안쪽에서 보므로 양면
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 3.0, 24, 1, true, Math.PI * 0.75, Math.PI).translate(0, 1.5, 0),
      G.makeMat({ color: new THREE.Color(C.STONE_L).getHex(), side: THREE.DoubleSide, vertexColors: false }));
    wall.receiveShadow = true; g.add(wall);
    return g;
  }

  /* ------------------------------------------------------------ 집 정의 */
  const tentObj = () => ({ x: W.L.camp.x - 1.4, z: W.L.camp.z - 1.6, yaw: 0.5 });        // js/props.js 의 텐트 자리 · 방향 (입구는 앞 +z)
  const millObj = () => ({ x: W.L.mill.x, z: W.L.mill.z, yaw: -0.35 });                  // js/props.js 의 풍차 자리 · 방향 (문은 앞 +z, 벽 반지름 약 1.5)
  const HOMES = {
    // 루루네 방 (Meshy): 폭 5.6 m 로 맞추면 문 벽(−x) · 창 벽(−z)의 안쪽 면이 약 −2.3, 문 가운데 z ≈ 1.0 (폭 1.8 m), 둥근 창 가운데 x ≈ 0,
    // 벽 높이 3.4 m — 내 방(js/items.js, 폭 7.5 m)과 문 크기가 비슷해지는 폭이다. (Blender 로 잰 값, 2026-12-11)
    ruru: {
      id: 'ruru', owner: 'ruru', enter: '루루네 집에 들어가기',
      shellKey: 'in_ruru_room', shellYaw: 0, width: 5.6, under: { color: '#d9a066' },
      shell: () => roomShell(2.45, { floor: '#e3b27a', floorL: '#eec392', wall: '#e4f1de', trim: '#f4bfd0', trim2: '#f2a8bf', dot: '#f6a6c1', dot2: '#ffd8a8', door: '#a98ac8', doorZ: 1.0 }),
      groundY: (x, z) => (x > -2.1 && x < 2.55 && z > -2.1 && z < 2.55 ? 0.03 : NaN),
      out: () => { const d = PR.refs.cabinDoor; return d ? { x: d.x, z: d.z, yaw: W.L.cabin.yaw } : null; },
      door: { x: -2.05, z: 1.0 }, spawn: { x: -1.55, z: 1.0, yaw: Math.PI / 2 },
      ownerAt: { x: -0.35, z: 1.2, yaw: -1.7 },
      bgDay: 0xf3dde6, bgNight: 0x2a2440,
      items: [
        { key: 'f_bed', furn: true, x: -1.45, z: -1.05, rot: 0 },                                  // 머리판은 뒤 벽(−z)에
        { key: 'f_shelf', furn: true, x: 1.7, z: -1.95, rot: 0 },
        { key: 'in_plantstand', size: 1.15, x: 0.1, z: -1.62, rot: 0, hw: 0.55, hd: 0.42 },         // 둥근 창 아래 (높은 단이 벽 쪽)
        { key: 'in_teatable', size: 0.85, x: 0.45, z: 0.5, rot: 0.3, r: 0.44 },
        { key: 'in_armchair', size: 1.0, x: 1.6, z: 0.0, rot: -1.14, hw: 0.46, hd: 0.38 },          // 찻상을 바라본다
      ],
      rug: [0.45, 0.5, 1.25, 1.0, '#f6c4d4', '#fde0e8'],
    },
    // 보리네 텐트 (Meshy): 천이 뒤쪽 절반(−z)을 덮고 입구가 왼쪽 뒤에 있어, 45° 돌리면 열린 쪽이 카메라(+x +z)를 보고 입구가 −x (z ≈ −0.2) 에 온다.
    // 폭 5.5 m 에서 바닥 반지름 약 2.7 m, 가운데 기둥 반지름 약 0.15 m.
    bori: {
      id: 'bori', owner: 'bori', enter: '보리네 텐트에 들어가기',
      shellKey: 'in_bori_tent', shellYaw: Math.PI / 4, width: 5.5, under: { disc: true, color: '#c98a50' }, ceil: [0.6, 2.4, 0.5],
      shell: () => tentShell(2.6, 3.0),
      groundY: (x, z) => (x * x + z * z < 2.3 * 2.3 ? 0.03 : NaN),
      out: () => { const t = tentObj(), q = PR.local(t, 0, 2.2); return { x: q.x, z: q.z, yaw: t.yaw }; },
      door: { x: -2.15, z: -0.2 }, spawn: { x: -1.65, z: -0.15, yaw: Math.PI / 2 },
      ownerAt: { x: 0.55, z: 0.75, yaw: -1.9 },
      bgDay: 0xbcd3ab, bgNight: 0x1c2238,
      items: [                                                                                     // 천 안쪽 벽을 따라 (각도는 가운데에서 본 방향)
        { key: 'in_sleepbag', size: 1.65, alongZ: true, x: 0.38, z: -1.4, rot: 1.31, hw: 0.45, hd: 0.8 },
        { key: 'in_crate', size: 0.56, x: -1.17, z: -1.17, rot: 0.785, hw: 0.28, hd: 0.25 },
        { key: 'in_lantern', size: 0.26, x: -1.17, z: -1.17, y: 0.48, rot: 0.785, lamp: 0.2 },     // 상자 위 · lamp: 불꽃 높이
        { key: 'in_backpack', size: 0.55, x: -1.52, z: 0.88, rot: 2.09, hw: 0.26, hd: 0.24 },
        { key: 'in_stove', size: 0.45, x: 1.45, z: -0.39, rot: -1.31, r: 0.26 },
      ],
      extraCols: [{ t: 0, x: 0, z: 0, r: 0.18 }],                                          // 가운데 기둥
      rug: [0.2, 0.3, 1.15, 1.0, '#efe0c4', '#b8cfa2'],                                    // 텐트 줄무늬(크림 · 연초록)에 맞춘 작은 깔개
    },
    // 모카네 풍차 (Meshy): 벽이 뒤쪽(각도 140°~350°)을 덮고 열린 쪽이 +z 에서 20° 비껴 있어 0.35 돌린다 → 벽 120°~330°, 문은 −x (z ≈ 0.25),
    // 둥근 창은 뒤(−z 쪽), 가운데 굴대 위 톱니바퀴. 폭 5.6 m 에서 바닥 반지름 약 2.75 m, 벽 안쪽 반지름 약 2.2 m. (Blender 로 잰 값, 2026-12-11)
    moka: {
      id: 'moka', owner: 'moka', enter: '모카네 풍차에 들어가기',
      shellKey: 'in_moka_mill', shellYaw: 0.35, width: 5.6, under: { disc: true, color: '#c98a50' }, ceil: [0.6, 2.6, 0.6],
      shell: () => millShell(2.4),
      groundY: (x, z) => (x * x + z * z < 2.1 * 2.1 ? 0.03 : NaN),
      out: () => { const m = millObj(), q = PR.local(m, 0, 2.35); return { x: q.x, z: q.z, yaw: m.yaw }; },
      door: { x: -2.0, z: 0.25 }, spawn: { x: -1.6, z: 0.25, yaw: Math.PI / 2 },
      ownerAt: { x: 0.65, z: 0.55, yaw: -1.69 },
      bgDay: 0xeadcc4, bgNight: 0x221c38,
      items: [                                                                                     // 벽을 따라, 가운데(굴대)를 바라보게
        { key: 'in_millstone', size: 1.1, x: -0.70, z: -1.21, rot: 0.52, r: 0.52 },
        { key: 'in_flour', size: 0.7, x: 0.44, z: -1.64, rot: -0.26, r: 0.36 },
        { key: 'in_breadtable', size: 1.1, x: 1.03, z: -0.87, rot: -0.87, hw: 0.5, hd: 0.38 },
        { key: 'in_mushbasket', size: 0.6, x: -1.64, z: -0.60, rot: 1.22, r: 0.3 },
      ],
      extraCols: [{ t: 0, x: 0, z: 0, r: 0.22 }],                                          // 가운데 굴대
      rug: [0.35, 0.45, 1.1, 0.95, '#f3e6cc', '#e8c890'],                                  // 밀가루 · 밀 색 깔개
    },
  };

  /* ------------------------------------------------------------ 만들기 */
  async function build(h) {
    const sc = new THREE.Scene();
    sc.background = new THREE.Color(h.bgDay);
    sc.fog = new THREE.Fog(h.bgDay, 60, 200);
    const hemi = new THREE.HemisphereLight(0xfffaf4, 0xdcc8b4, 1.85); sc.add(hemi);
    const sun = new THREE.DirectionalLight(0xffeed8, 1.25);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5; sun.shadow.blurSamples = 12;
    const scm = sun.shadow.camera; scm.left = -7; scm.right = 7; scm.top = 7; scm.bottom = -7; scm.near = 1; scm.far = 40;
    sun.position.set(6.5, 11, 8.5); sc.add(sun); sc.add(sun.target);
    const ceil = new THREE.PointLight(0xffdcb0, 0, 14, 1.2);                 // 밤에 켜지는 천장 등 (js/game.js 의 GM.indoorLight)
    ceil.position.set(...(h.ceil || [0.3, 3.0, 0.3])); sc.add(ceil);
    const LT = { hemi, sun, lamp: ceil, hemiI: [1.85, 1.6], sunI: [1.25, 0.95], lampI: 6, sky: 0xfffaf4, gnd: 0xdcc8b4, sunC: 0xffeed8 };
    const shell =(await glbShell(h.shellKey, h.width, h.shellYaw, h.under)) || h.shell();
    sc.add(shell);
    if (h.rug) { const r = rug(h.rug[2], h.rug[3], h.rug[4], h.rug[5]); r.position.set(h.rug[0], 0.02, h.rug[1]); sc.add(r); }
    const cols = (h.extraCols || []).slice();
    for (const it of h.items) {
      let obj, sz = null;
      if (it.furn) { obj = IT.model[it.key](); sz = IT.furnSize[it.key]; }
      else obj = (await glbFit(it.key, it.size, it.alongZ)) || (STAND[it.key] ? STAND[it.key]() : new THREE.Group());   // 임시 모델이 없는 소품(풍차)은 비워 둔다
      obj.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      const g = new THREE.Group(); g.add(obj);
      g.position.set(it.x, 0.03 + (it.y || 0), it.z); g.rotation.y = it.rot || 0;
      sc.add(g);
      if (it.lamp) {                                       // 랜턴 불빛: 유리는 그림이라 불투명하므로, 빛 번짐은 유리 앞(카메라 쪽 +x +z)에 살짝 내어 단 반짝이로
        const fy = 0.03 + (it.y || 0) + (typeof it.lamp === 'number' ? it.lamp : 0.16);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.T.dot, color: 0xffc070, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        glow.position.set(it.x + 0.09, fy, it.z + 0.09); glow.renderOrder = 3; sc.add(glow);
        const lamp = new THREE.PointLight(0xffb468, 4, 7, 1.6);
        lamp.position.set(it.x, fy + 0.12, it.z); sc.add(lamp);
        h.lamp = lamp; h.glow = glow; h.glowS = 0.42;
      }
      if (it.r) cols.push({ t: 0, x: it.x, z: it.z, r: it.r });
      else if (sz || it.hw) {
        const hw = sz ? sz[0] / 2 - 0.08 : it.hw, hd = sz ? sz[1] / 2 - 0.08 : it.hd, a = -(it.rot || 0);
        cols.push({ t: 1, x: it.x, z: it.z, hw, hd, c: Math.cos(a), s: Math.sin(a) });
      }
    }
    // 집주인 (밖의 이웃과는 따로 만든 모습 — 안에 있는 동안만 보인다)
    const a = CH.createFolk(h.owner);
    a.vkey = h.owner;                                      // 대화 창의 목소리 묶음 (js/chatter.js: D.speaker.vkey)
    a.group.position.set(h.ownerAt.x, 0.03, h.ownerAt.z);
    a.group.rotation.y = h.ownerAt.yaw;
    a.group.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    sc.add(a.group);
    cols.push({ t: 0, x: h.ownerAt.x, z: h.ownerAt.z, r: 0.3 });
    h.actor = a;
    h.sp = {                                               // 말풍선 (js/chatter.js 의 CT.say)
      id: 'in_' + h.owner, name: WHO[h.owner].name, color: WHO[h.owner].color, pitch: WHO[h.owner].pitch,
      vkey: () => h.owner, actor: () => a,
      pos: (o) => o.set(a.group.position.x, 0.03 + (a.height || 1.3) + 0.36, a.group.position.z),
    };
    const dayBg = new THREE.Color(h.bgDay), nightBg = new THREE.Color(h.bgNight);
    h.scene = sc;
    h.inside = {
      id: h.id, home: h, colliders: cols, groundY: h.groundY,
      outPos() { const o = h.out(); return o ? [o.x, o.z, o.yaw] : null; },
      targets(out) {
        out.push({ x: h.door.x, z: h.door.z, r: 0.5, h: 1.6, label: '밖으로 나가기', act: leave });
        const p = a.group.position;
        out.push({ x: p.x, z: p.z, r: 0.45, h: 1.8, label: WHO[h.owner].name + '에게 말 걸기', act: () => talk(h), pri: -0.2 });
      },
      light(n) {
        GM.indoorLight(LT, n);                             // 밤에는 달빛 대신 따뜻한 등불 (사용자: "여기 너무 어두워")
        sc.background.copy(dayBg).lerp(nightBg, n); sc.fog.color.copy(sc.background);
        if (h.lamp) h.lamp.intensity = lerp(3, 9, n) * (0.9 + 0.1 * Math.sin(G.U.uTime.value * 9) * Math.sin(G.U.uTime.value * 5.3));
        if (h.glow) h.glow.material.opacity = lerp(0.4, 0.95, n);
      },
    };
  }

  /* ------------------------------------------------------------ 들어가기 · 나가기 */
  let busy = false;
  async function enter(id) {
    const h = HOMES[id];
    if (!h || busy || GM.state !== 'play' || GM.indoor || UI.dialog.open || UI.modal) return;
    busy = true;
    try {
      GM.state = 'cut'; snd('door');
      if (GM.nav) GM.nav.on = false;
      await UI.fade(true);
      if (!h.scene) await build(h);
      GM.inside = h.inside;
      GM.indoor = true;
      G.setScene(h.scene);
      h.scene.add(P.root);
      P.x = h.spawn.x; P.z = h.spawn.z; P.y = 0.03; P.yaw = P.yawTarget = h.spawn.yaw; P.vx = P.vz = 0;
      h.actor.group.rotation.y = h.ownerAt.yaw;
      h.inside.light(G.env.night);
      GM.buildHelpers.snapCamera();
      await UI.fade(false);
      GM.state = 'play';
      // 주인공의 "실례합니다~"(js/chatter.js) 다음에 집주인이 맞아 준다
      GM.after(1.9, () => { if (GM.inside === h.inside && !UI.dialog.open && G.chatter && G.chatter.say) { h.actor.play('wave'); G.chatter.say(h.sp, pick(IN_LINES[h.owner].hello), { force: true }); } });
    } finally { busy = false; }
  }
  async function leave() {
    const ins = GM.inside;
    if (!ins || busy || GM.state !== 'play') return;
    busy = true;
    try {
      GM.state = 'cut'; snd('door');
      await UI.fade(true);
      GM.inside = null;
      GM.indoor = false;
      G.setScene(G.scene);
      G.scene.add(P.root);
      const o = ins.home.out() || { x: P.x, z: P.z, yaw: 0 };
      P.x = o.x; P.z = o.z; P.y = W.standY ? W.standY(o.x, o.z) : W.heightAt(o.x, o.z); P.yaw = P.yawTarget = o.yaw; P.vx = P.vz = 0;
      GM.buildHelpers.snapCamera();
      await UI.fade(false);
      GM.state = 'play';
      GM.save();
    } finally { busy = false; }
  }

  /* ------------------------------------------------------------ 이야기 */
  function talk(h) {
    const w = WHO[h.owner], L = IN_LINES[h.owner], a = h.actor;
    GM.faceTo(a.group.position.x, a.group.position.z);
    P.actor.play('talk');
    a.play('wave');
    const say = (lines, more) => Object.assign({ name: w.name, color: w.color, pitch: w.pitch, speaker: a, lines }, more);
    UI.dialog.start(say([pick(L.greet)], {
      choices: [
        { label: '집 구경 시켜 줘', fn: () => { h.tourI = ((h.tourI === undefined ? -1 : h.tourI) + 1) % L.tour.length; UI.dialog.start(say([L.tour[h.tourI]])); } },
        { label: '요즘 어때?', fn: () => UI.dialog.start(say([pick(L.chat)])) },
        { label: '다음에 또 올게', fn: () => UI.dialog.start(say(L.bye)) },
      ],
    }));
  }

  /* ------------------------------------------------------------ 시스템 */
  G.system({
    name: 'interior',
    targets(out) {                                         // 밖: 문 앞에 서면 들어가기
      if (GM.indoor) return;
      for (const id in HOMES) {
        const o = HOMES[id].out();
        if (o && GM.dist(o.x, o.z) < 3.2) out.push({ x: o.x, z: o.z, r: 0.6, h: 1.9, label: HOMES[id].enter, act: () => enter(id) });
      }
    },
    update(dt) {
      const ins = GM.inside;
      if (!ins) return;
      const h = ins.home, a = h.actor;
      if (!a) return;
      a.update(dt);
      const p = a.group.position, d = Math.hypot(P.x - p.x, P.z - p.z);
      const talking = UI.dialog.open && UI.dialog.speaker === a;
      const want = d < 3.2 || talking ? Math.atan2(P.x - p.x, P.z - p.z) : h.ownerAt.yaw;   // 가까이 오면 바라본다
      a.group.rotation.y = G.dampAngle(a.group.rotation.y, want, 5, dt);
      if (h.glow) { const k = 0.9 + 0.1 * Math.sin(G.U.uTime.value * 9); h.glow.scale.setScalar(h.glowS * k); }
    },
  });
  G.interior = { homes: HOMES, enter, leave };
})();
