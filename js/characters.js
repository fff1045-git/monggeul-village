'use strict';
/* 몽글마을 · characters — 주인공(PlayerKit 연결) + 마을 사람들(절차적 모델) + 공통 동작
   모든 캐릭터는 같은 인터페이스(actor)를 가진다:
     group, height, handR, setMotion(name), play(action) → 길이(초), update(dt), busy */
(function () {
  const THREE = window.THREE, G = window.G, P = G.P;
  const CH = (G.chars = {});
  const TAU = Math.PI * 2, m4 = G.m4;
  const col = (h) => new THREE.Color(h);
  const bell = G.ease.bell, smooth = G.smooth, lerp = G.lerp, damp = G.damp, clamp = G.clamp;

  /* ------------------------------------------------------------ 추가 포즈 (키트·리그 공통, update 뒤에 더한다) */
  // b: { hips, chest, head, armL, armR, legL, legR }
  const EXTRA = {
    water: { dur: 1.15, f(u, b) { const k = smooth(0, 0.18, u) * (1 - smooth(0.85, 1, u)); b.armR.rotation.x -= 0.45 * k; b.chest.rotation.x += 0.14 * k; b.head.rotation.x += 0.1 * k; } },
    pull: { dur: 0.85, f(u, b) { const down = bell(u / 0.55) * (u < 0.55 ? 1 : 0), up = smooth(0.5, 0.7, u) * (1 - smooth(0.9, 1, u)); b.chest.rotation.x += 0.7 * down - 0.12 * up; b.armL.rotation.x -= 0.8 * down + 1.5 * up; b.armR.rotation.x -= 0.8 * down + 1.5 * up; b.head.rotation.x += 0.2 * down - 0.2 * up; } },
    hold: { dur: Infinity, f(u, b, t) { b.armR.rotation.x -= 0.2 + 0.03 * Math.sin(t * 2.4); b.armL.rotation.x -= 0.75; b.chest.rotation.x -= 0.05; } },
    bite: { dur: 0.5, f(u, b) { const k = bell(u); b.armR.rotation.x -= 0.4 + 0.35 * k; b.armL.rotation.x -= 0.95; b.chest.rotation.x -= 0.2 * k; b.head.rotation.x -= 0.15 * k; } },
    show: { dur: 1.5, f(u, b) { const k = smooth(0, 0.14, u) * (1 - smooth(0.88, 1, u)); b.armL.rotation.x -= 1.6 * k; b.armR.rotation.x -= 1.6 * k; b.armL.rotation.z += 0.45 * k; b.armR.rotation.z -= 0.45 * k; b.head.rotation.x -= 0.22 * k; } },
    plant: { dur: 0.8, f(u, b) { const k = bell(u); b.chest.rotation.x += 0.62 * k; b.armR.rotation.x -= 0.75 * k; b.armL.rotation.x -= 0.4 * k; b.head.rotation.x += 0.2 * k; } },
  };
  CH.extraActions = EXTRA;

  function addShadow(group, size) {
    const s = G.blobShadow(size, 0.34);
    group.add(s);
    return s;
  }
  // 손 뼈에 도구를 달 자리 (손잡이가 원점, 도구는 위로 선다)
  function handHolder(handBone, invScale) {
    const h = new THREE.Group();
    h.scale.setScalar(invScale);
    handBone.add(h);
    return h;
  }

  /* ------------------------------------------------------------ 주인공: PlayerKit 래퍼 */
  function wrapKit(kit) {
    const B = kit.bones;
    const b = { hips: B.Hips, chest: B.Chest, head: B.Head, armL: B.ArmL, armR: B.ArmR, legL: B.LegL, legR: B.LegR };
    // 얼굴 오버레이: 게임 조명 규칙을 따르되, 붓결 필터가 눈·눈썹을 뭉개지 않게 알파(필터 세기)는 건드리지 않는다
    if (kit.faceMesh && kit.face && kit.face.texture) {
      const fm = G.makeMat({ map: kit.face.texture, vertexColors: false, transparent: true, rim: 0.2, brush: 0.1 });
      fm.depthWrite = false; fm.alphaTest = 0.02;
      fm.polygonOffset = true; fm.polygonOffsetFactor = -4; fm.polygonOffsetUnits = -4;
      fm.blending = THREE.CustomBlending; fm.blendSrc = THREE.SrcAlphaFactor; fm.blendDst = THREE.OneMinusSrcAlphaFactor;
      fm.blendSrcAlpha = THREE.ZeroFactor; fm.blendDstAlpha = THREE.OneFactor;
      kit.faceMesh.material = fm;
      kit.faceMesh.castShadow = false;
    }
    kit.group.traverse((o) => { if (o.isMesh && o !== kit.faceMesh) { o.castShadow = true; o.receiveShadow = true; } });
    const actor = {
      kind: 'kit', kit, group: kit.group, height: kit.height, bones: b,
      handR: handHolder(kit.handR, 1 / kit.scale),
      extra: null, extraT: 0, t: 0,
      setMotion(name) { kit.setMotion(name); },
      play(name) {
        if (EXTRA[name]) { this.extra = name; this.extraT = 0; return EXTRA[name].dur; }
        const map = { cheer: 'joy' };
        return kit.play(map[name] || name) || 0;
      },
      stop(name) { if (this.extra === name) this.extra = null; },
      setHold(on) { if (kit.setHold) kit.setHold(on ? 'R' : null); },
      get busy() { return kit.isPlaying() || (this.extra && EXTRA[this.extra].dur !== Infinity); },
      update(dt) {
        this.t += dt;
        kit.update(dt);
        if (this.extra) {
          const e = EXTRA[this.extra];
          this.extraT += dt;
          const u = e.dur === Infinity ? 0 : this.extraT / e.dur;
          if (u >= 1) this.extra = null; else e.f(u, b, this.t);
        }
        // 큰 머리에 닿지 않도록 팔을 앞으로 드는 각도를 제한한다
        if (b.armL.rotation.x < -1.72) b.armL.rotation.x = -1.72;
        if (b.armR.rotation.x < -1.72) b.armR.rotation.x = -1.72;
      },
      setLook(l) { kit.setLook(l); },
      getLook() { return kit.getLook(); },
      face(id) { if (kit.setExpression) kit.setExpression(id); },
    };
    addShadow(actor.group, 0.95 / kit.scale);
    return actor;
  }

  /* ------------------------------------------------------------ 직접 만든 리그 (마을 사람들 · 폴백 주인공) */
  const REST = {
    hips: [0, 0.34, -0.015], spine: [0, 0.52, -0.015], head: [0, 0.895, -0.02],
    armL: [0.15, 0.85, -0.02], armR: [-0.16, 0.85, -0.02], legL: [0.105, 0.295, -0.02], legR: [-0.125, 0.295, -0.02],
    handL: [0.288, 0.53, -0.03], handR: [-0.312, 0.53, -0.03],
  };
  const ACT = {
    pickup: { dur: 0.62, f(u, o) { const k = bell(u); o.chestX += 0.75 * k; o.headX += 0.25 * k; o.armLX -= 0.55 * k; o.armRX -= 0.55 * k; o.rootY -= 0.1 * k; } },
    shake: { dur: 0.95, f(u, o) { const k = smooth(0, 0.15, u) * (1 - smooth(0.85, 1, u)), w = Math.sin(u * 46); o.chestX += 0.22 * k; o.armLX -= (1.15 + 0.2 * w) * k; o.armRX -= (1.15 - 0.2 * w) * k; o.rootY += 0.012 * Math.abs(w) * k; } },
    swing: { dur: 0.55, f(u, o) { const k = smooth(0, 0.2, u) * (1 - smooth(0.8, 1, u)); const sw = lerp(-0.75, 0.65, smooth(0.15, 0.6, u)); o.twist += sw * k; o.armRX -= 1.5 * k; o.chestX += 0.12 * k; } },
    cast: { dur: 0.7, f(u, o) { const back = bell(u / 0.45) * (u < 0.45 ? 1 : 0), fwd = smooth(0.4, 0.62, u) * (1 - smooth(0.85, 1, u)); o.chestX += -0.22 * back + 0.25 * fwd; o.armRX += 0.6 * back - 1.4 * fwd; } },
    reel: { dur: 0.5, f(u, o) { const k = bell(u), w = Math.sin(u * 40); o.chestX -= 0.16 * k; o.armRX -= (0.9 + 0.12 * w) * k; o.armLX -= 0.7 * k; } },
    cheer: { dur: 1.05, f(u, o) { const hop = Math.abs(Math.sin(u * Math.PI * 2)), k = 1 - smooth(0.88, 1, u); o.rootY += 0.22 * hop * k; o.squash += (0.06 - 0.12 * hop) * k; o.armLZ += 2.2 * k; o.armRZ -= 2.2 * k; o.headX -= 0.16 * k; } },
    wave: { dur: 1.3, f(u, o) { const k = smooth(0, 0.15, u) * (1 - smooth(0.85, 1, u)); o.armRZ -= (2.3 + 0.3 * Math.sin(u * 30)) * k; o.headZ += 0.08 * k; } },
    talk: { dur: 0.6, f(u, o) { const k = bell(u); o.headX += 0.07 * Math.sin(u * Math.PI * 4) * k; o.armLX -= 0.1 * k; o.armRX -= 0.1 * k; } },
    nod: { dur: 0.5, f(u, o) { o.headX += 0.2 * bell(u); } },
  };
  function wrapRig(rig, height) {
    const B = rig.bones;
    const b = { hips: B.hips, chest: B.spine, head: B.head, armL: B.armL, armR: B.armR, legL: B.legL, legR: B.legR };
    for (const k in B) B[k].userData.rest = B[k].position.clone();
    const scale = height / rig.height;
    const group = new THREE.Group();
    group.add(rig.model);
    group.scale.setScalar(scale);
    const s = { t: Math.random() * 10, phase: 0, wWalk: 0, wRun: 0, motion: 'idle', action: null, actT: 0, blinkT: 1 + Math.random() * 3, blink: 0, look: 0, lookTarget: 0, lookT: 2, spA: 0, spV: 0, prevBob: 0 };
    const o = {};
    const actor = {
      kind: 'rig', group, height, bones: b, state: s, scale,
      handR: handHolder(B.handR || B.armR, 1 / scale),
      extra: null, extraT: 0, talking: 0,
      setMotion(name) { s.motion = name === 'walk' || name === 'run' ? name : 'idle'; },
      play(name) {
        if (EXTRA[name]) { this.extra = name; this.extraT = 0; return EXTRA[name].dur; }
        const a = ACT[name === 'joy' ? 'cheer' : name];
        if (!a) return 0;
        s.action = name === 'joy' ? 'cheer' : name; s.actT = 0;
        return a.dur;
      },
      stop(name) { if (this.extra === name) this.extra = null; },
      setHold(on) { s.hold = !!on; },
      get busy() { return !!s.action || (this.extra && EXTRA[this.extra].dur !== Infinity); },
      face() {},
      update(dt) {
        dt = Math.min(dt, 0.05);
        s.t += dt;
        s.wWalk = damp(s.wWalk, s.motion === 'walk' ? 1 : 0, 9, dt);
        s.wRun = damp(s.wRun, s.motion === 'run' ? 1 : 0, 9, dt);
        const mv = Math.min(1, s.wWalk + s.wRun), idle = 1 - mv;
        s.phase += dt * (s.wWalk * 9.6 + s.wRun * 14.5);
        const sn = Math.sin(s.phase), cs = Math.cos(s.phase), t = s.t;
        o.chestX = o.chestZ = o.headX = o.headY = o.headZ = o.armLX = o.armRX = o.armLZ = o.armRZ = o.rootY = o.squash = o.twist = 0;
        if (s.action) { const a = ACT[s.action]; s.actT += dt; const u = s.actT / a.dur; if (u >= 1) s.action = null; else a.f(u, o); }
        const aLeg = 0.55 * s.wWalk + 0.85 * s.wRun, aArm = 0.4 * s.wWalk + 0.6 * s.wRun;
        const bob = (0.022 * s.wWalk + 0.05 * s.wRun) * (0.5 - 0.5 * Math.cos(s.phase * 2)) + 0.006 * Math.sin(t * 2.2) * idle;
        const lift = 0.03 * s.wWalk + 0.06 * s.wRun;
        s.lookT -= dt;
        if (s.lookT <= 0) { s.lookT = 2.5 + Math.random() * 3.5; s.lookTarget = (Math.random() - 0.5) * 0.5; }
        s.look = damp(s.look, s.lookTarget * idle, 3, dt);
        rig.model.position.y = o.rootY;
        rig.model.rotation.y = o.twist;
        rig.model.scale.set(1 - o.squash * 0.5, 1 + o.squash, 1 - o.squash * 0.5);
        B.hips.position.y = B.hips.userData.rest.y + bob;
        B.hips.rotation.set(0, 0.1 * sn * mv, 0.035 * cs * mv);
        B.spine.rotation.set(0.04 * s.wWalk + 0.17 * s.wRun + 0.012 * Math.sin(t * 2.2) * idle + o.chestX, -0.16 * sn * mv, o.chestZ);
        const talkNod = this.talking ? 0.05 * Math.sin(t * 9) : 0;
        B.head.rotation.set(-0.03 * s.wWalk - 0.09 * s.wRun + 0.02 * Math.sin(s.phase * 2) * mv + o.headX + talkNod, 0.07 * sn * mv + s.look + o.headY, 0.03 * cs * mv + 0.022 * Math.sin(t * 0.9) * idle + o.headZ);
        B.legL.rotation.x = -aLeg * sn; B.legR.rotation.x = aLeg * sn;
        B.legL.position.y = B.legL.userData.rest.y + Math.max(0, cs) * lift - bob * 0.9;
        B.legR.position.y = B.legR.userData.rest.y + Math.max(0, -cs) * lift - bob * 0.9;
        const breath = 0.02 * Math.sin(t * 2.2) * idle;
        B.armL.rotation.set(aArm * sn + o.armLX, 0, 0.05 + breath + o.armLZ);
        s.holdW = damp(s.holdW || 0, s.hold ? 1 : 0, 10, dt);
        B.armR.rotation.set(-aArm * sn * (1 - 0.7 * s.holdW) - 0.8 * s.holdW + o.armRX, 0, -0.05 - breath + o.armRZ);
        // 머리 장식(새싹 등)은 스프링처럼 늦게 따라온다
        if (B.sprout1) {
          const bobV = (bob - s.prevBob) / Math.max(dt, 1e-4); s.prevBob = bob;
          const f = -bobV * 3.2 - (0.04 * s.wWalk + 0.17 * s.wRun) * 6;
          s.spV += (-90 * s.spA - 9 * s.spV + f) * dt; s.spA += s.spV * dt;
          B.sprout1.rotation.set(clamp(s.spA, -0.6, 0.6) + 0.03 * Math.sin(t * 1.7), 0, 0.04 * Math.sin(t * 1.3 + 1) - 0.4 * sn * mv * 0.2);
          if (B.sprout2) B.sprout2.rotation.copy(B.sprout1.rotation);
        }
        // 눈 깜빡임 · 말할 때 입
        s.blinkT -= dt;
        if (s.blinkT <= 0) { if (s.blink) { s.blink = 0; s.blinkT = 2.2 + Math.random() * 3.6; } else { s.blink = 1; s.blinkT = 0.12; } if (rig.eyes) for (const e of rig.eyes) { if (!e.userData.sy) e.userData.sy = e.scale.y; e.scale.y = e.userData.sy * (s.blink ? 0.12 : 1); } /* 눈을 뜰 때는 원래 세로 크기로 — 1 로 되돌리면 눈이 길쭉한 줄이 된다 */ if (rig.lids) for (const l of rig.lids) l.visible = !!s.blink; }
        if (rig.mouth) rig.mouth.scale.y = this.talking ? 1 + 1.6 * Math.abs(Math.sin(t * 13)) : 1;
        if (this.extra) {
          const e = EXTRA[this.extra];
          this.extraT += dt;
          const u = e.dur === Infinity ? 0 : this.extraT / e.dur;
          if (u >= 1) this.extra = null; else e.f(u, b, t);
        }
      },
    };
    addShadow(group, 0.95 / scale);
    return actor;
  }
  // tools/rig_player.py 가 만든 GLB → 리그
  function rigFromGLB(gltf) {
    const model = G.assets.restyle(gltf.scene, { paint: 0.38, brush: 0.12, rim: 0.2 });
    const bones = {};
    for (const n of ['hips', 'spine', 'head', 'armL', 'armR', 'legL', 'legR', 'sprout1', 'sprout2', 'handL', 'handR']) bones[n] = model.getObjectByName(n);
    const ex = (model.userData && model.userData.eyes) || (model.children[0] && model.children[0].userData && model.children[0].userData.eyes) || null;
    const rig = { model, bones, height: 1.8, lids: [] };
    const root = model.getObjectByName('Sproutling') || model;
    const info = root.userData || {};
    if (info.eyes && bones.head) {
      const lidCol = info.lid ? new THREE.Color().setRGB(info.lid[0], info.lid[1], info.lid[2], THREE.SRGBColorSpace) : col('#ecbd8d');
      const hp = new THREE.Vector3().fromArray(REST.head);
      for (const e of info.eyes) {
        const lid = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), G.makeMat({ color: lidCol, vertexColors: false, rim: 0.2, brush: 0, paint: 0.38 }));
        lid.scale.set(e.w * 1.1 + 0.012, e.h * 0.62, 0.012);
        lid.position.set(e.c[0] - hp.x, e.c[1] - hp.y, e.c[2] - hp.z + 0.004);
        lid.visible = false;
        bones.head.add(lid); rig.lids.push(lid);
      }
    }
    return rig;
  }

  /* ------------------------------------------------------------ 마을 사람 (주인공과 같은 체형 · 머리에 저마다 다른 식물) */
  const noiseFn = (amt) => (c, x, y, z) => { c.multiplyScalar(1 - amt + 2 * amt * G.noise3(x * 5 + 2, y * 5, z * 5 + 7)); };
  function buildFolk(d) {
    const model = new THREE.Group();
    const bones = {};
    const mk = (name, parent) => { const g = new THREE.Group(); g.name = name; const p = REST[name], pp = parent ? REST[parent] : [0, 0, 0]; g.position.set(p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]); (parent ? bones[parent] : model).add(g); bones[name] = g; return g; };
    mk('hips'); mk('spine', 'hips'); mk('head', 'spine'); mk('armL', 'spine'); mk('armR', 'spine'); mk('legL', 'hips'); mk('legR', 'hips'); mk('handL', 'armL'); mk('handR', 'armR');
    const part = (bone, build) => { const b = G.B(); build(b, REST[bone]); const m = G.mesh(b.build(), G.M.char); bones[bone].add(m); return m; };
    const S = { smooth: true };
    const sk = d.skin || '#f4c9a4', sk2 = d.skinShade || '#e8a98a';
    // 머리
    const hy = 1.225;
    part('head', (b, r) => {
      const o = (p) => [p[0] - r[0], p[1] - r[1], p[2] - r[2]];
      b.add(P.box(0.84, 0.68, 0.7, 0.3, 4), sk, Object.assign({ p: o([0, hy, -0.02]), top: d.skinTop || '#fbdcc0', fn: noiseFn(0.04) }, S));
      for (const sx of [-1, 1]) {
        b.add(P.sphere(0.1, 12, 10), sk, Object.assign({ p: o([sx * 0.44, hy - 0.08, -0.04]), s: [0.7, 1.1, 0.9], fn: noiseFn(0.04) }, S));
        b.add(P.sphere(1, 12, 8), '#f09a8c', Object.assign({ p: o([sx * 0.24, hy - 0.13, 0.318]), s: [0.085, 0.06, 0.012] }, S));
        b.add(P.box(0.17, 0.05, 0.03, 0.02, 2), d.brow || '#5a3520', Object.assign({ p: o([sx * 0.14, hy + 0.09, 0.335]), r: [0, 0, sx * (d.browTilt !== undefined ? d.browTilt : -0.12)] }, S));
      }
      b.add(new THREE.ConeGeometry(0.03, 0.05, 5).rotateX(Math.PI / 2), sk2, Object.assign({ p: o([0, hy - 0.11, 0.35]) }, S));
    });
    const eyes = [];
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), G.makeMat({ color: 0x2a1c1c, vertexColors: false, rim: 0.1, brush: 0, paint: 0.45 })); e.scale.set(0.02, 0.05, 0.012); e.position.set(sx * 0.115 - REST.head[0], hy - 0.04 - REST.head[1], 0.332 - REST.head[2]); bones.head.add(e); eyes.push(e); }
    const mouth = new THREE.Mesh(P.box(0.06, 0.018, 0.02, 0.008, 1), eyes[0].material);
    mouth.position.set(0, hy - 0.22 - REST.head[1], 0.33 - REST.head[2]); bones.head.add(mouth);
    // 머리 장식
    part('head', (b, r) => {
      const top = [0 - r[0], 1.56 - r[1], -0.02 - r[2]];
      const at = (p) => [top[0] + p[0], top[1] + p[1], top[2] + p[2]];
      if (d.hat === 'mushroom') {
        b.add(P.dome(0.5, 16, 6), '#c9604a', Object.assign({ p: at([0, -0.1, 0]), s: [1, 0.72, 0.95], top: '#e58a66', fn: noiseFn(0.05) }, S));
        b.add(P.cylB(0.47, 0.47, 0.05, 16), '#f6e6d0', Object.assign({ p: at([0, -0.13, 0]) }, S));
        for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.3; b.add(P.sphere(1, 8, 6), '#fff4e2', Object.assign({ p: at([Math.cos(a) * 0.3, 0.1 + (i % 2) * 0.08, Math.sin(a) * 0.28]), s: [0.07, 0.03, 0.07] }, S)); }
      } else if (d.hat === 'acorn') {
        b.add(P.dome(0.46, 14, 5), '#8a5a44', Object.assign({ p: at([0, -0.16, 0]), s: [1, 0.7, 0.95], top: '#b07a58', flat: true, smooth: false, facet: 0.12 }, {}));
        b.add(P.cylB(0.03, 0.045, 0.16, 6), '#6a4638', Object.assign({ p: at([0, 0.14, 0]), r: [0, 0, 0.2] }, S));
      } else if (d.hat === 'flower') {
        b.add(P.cylB(0.02, 0.028, 0.14, 6), '#6aa856', Object.assign({ p: at([0, -0.02, 0]) }, S));
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.add(P.sphere(1, 10, 8), d.hatColor || '#f2a6c0', Object.assign({ m: m4(at([Math.cos(a) * 0.13, 0.15, Math.sin(a) * 0.13]), [0.3, -a, 0.35, 'YZX'], [0.13, 0.035, 0.085]) }, S)); }
        b.add(P.sphere(0.07, 10, 8), '#f6c84a', Object.assign({ p: at([0, 0.17, 0]), s: [1, 0.7, 1] }, S));
      } else if (d.hat === 'lily') {
        b.add(P.cylB(0.5, 0.46, 0.05, 14), '#6fae6a', Object.assign({ p: at([0, -0.02, 0]), top: '#9cd07e', r: [0.08, 0, -0.06] }, S));
        b.add(P.sphere(0.07, 10, 8), '#f6b8d0', Object.assign({ p: at([0.14, 0.09, 0.08]), s: [0.8, 1.2, 0.8] }, S));
      } else {
        b.add(P.cylB(0.014, 0.02, 0.16, 5), '#7a9a4e', Object.assign({ p: at([0.03, -0.02, 0.04]) }, S));
        b.add(P.sphere(1, 10, 8), '#8fae52', Object.assign({ p: at([0.14, 0.15, 0.04]), s: [0.14, 0.03, 0.075], r: [0, 0, 0.2] }, S));
      }
    });
    // 몸통·바지·다리·팔
    part('spine', (b, r) => { b.add(P.cylB(0.135, 0.24, 0.42, 12), d.top || '#8fb37a', Object.assign({ p: [0 - r[0], 0.47 - r[1], -0.01 - r[2]], top: d.topLight || d.top || '#a8c690', fn: noiseFn(0.07) }, S)); b.add(P.sphere(0.13, 10, 8), sk, Object.assign({ p: [0 - r[0], 0.87 - r[1], -0.01 - r[2]], s: [1.3, 0.5, 1] }, S)); if (d.apron) b.add(P.box(0.3, 0.3, 0.05, 0.03, 2), d.apron, Object.assign({ p: [0 - r[0], 0.56 - r[1], 0.2 - r[2]], r: [-0.2, 0, 0] }, S)); });
    part('hips', (b, r) => { b.add(P.cylB(0.2, 0.285, 0.25, 12), d.bottom || '#c98a3c', Object.assign({ p: [0 - r[0], 0.27 - r[1], -0.01 - r[2]], fn: noiseFn(0.07) }, S)); });
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      part('leg' + side, (b, r) => {
        b.add(P.cylB(0.07, 0.075, 0.12, 8), sk, Object.assign({ p: [0, 0.19 - r[1], 0] }, S));
        b.add(P.box(0.27, 0.2, 0.36, 0.09, 3), d.boots || '#f3e3c8', Object.assign({ p: [sx * 0.035, 0.1 - r[1], 0.06], fn: noiseFn(0.04) }, S));
      });
      part('arm' + side, (b, r) => {
        const S0 = REST['arm' + side], H0 = REST['hand' + side];
        const dx = H0[0] - S0[0], dy = H0[1] - S0[1], len = Math.hypot(dx, dy);
        b.add(P.cyl(0.042, 0.048, len, 8), sk, Object.assign({ p: [dx / 2, dy / 2, 0], r: [0, 0, Math.atan2(dx, -dy)] }, S));
        b.add(P.sphere(0.105, 12, 10), sk, Object.assign({ p: [dx, dy, -0.01], fn: noiseFn(0.04) }, S));
      });
    }
    return { model, bones, height: 1.8, eyes, mouth };
  }
  CH.FOLK = {
    moka: { name: '모카', hat: 'mushroom', top: '#e6d2b0', topLight: '#f4e6cc', bottom: '#7a5a48', apron: '#8fb37a', brow: '#6a4030', browTilt: 0.1, boots: '#b98a62' },
    bori: { name: '보리', hat: 'acorn', top: '#e59a4a', topLight: '#f2b468', bottom: '#5c7a9c', brow: '#4a3020', browTilt: 0.16, skin: '#f0c098', boots: '#f3e3c8' },
    ruru: { name: '루루', hat: 'flower', hatColor: '#f2a6c0', top: '#f6c4d4', topLight: '#fde0e8', bottom: '#b89cd8', brow: '#8a5a44', browTilt: 0.2, boots: '#fff2e0' },
    pong: { name: '퐁이', hat: 'lily', top: '#7fb0d8', topLight: '#a8cce8', bottom: '#4f6a8c', brow: '#3a3038', browTilt: -0.05, skin: '#f6d0b0', boots: '#6a8a5c' },
  };
  CH.createFolk = function (id, height) { return wrapRig(buildFolk(CH.FOLK[id]), height || 1.28); };

  CH.createPlayer = async function (look) {
    if (G.PlayerKit && G.PlayerKit.load) {
      try {
        const kit = await G.PlayerKit.load({ height: 1.3, look: look || undefined, makeMaterial: (m) => G.mapMat(m.map, { paint: 0.38, brush: 0.12, rim: 0.2 }) });
        return wrapKit(kit);
      } catch (e) { console.warn('[몽글마을] 주인공 키트를 쓰지 못해 기본 리그로 바꿉니다.', e); }
    }
    const gltf = await G.assets.glb('player');
    if (gltf) return wrapRig(rigFromGLB(gltf), 1.3);
    return wrapRig(buildFolk({ hat: 'sprout', top: '#7fa88a', bottom: '#c98a3c' }), 1.3);
  };
})();
