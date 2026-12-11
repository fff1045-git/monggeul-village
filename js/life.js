'use strict';
/* 몽글마을 · life — 텃밭 가꾸기, 곤충 채집, 낚시, 마을 사람들(대화·부탁·가게) */
(function () {
  const THREE = window.THREE, G = window.G, W = G.world, PR = G.props, IT = G.items, F = G.farm, UI = G.ui, CH = G.chars;
  const GM = G.game, P = GM.player, cam = GM.cam;
  const TAU = Math.PI * 2, R = Math.random;
  const snd = (n, o) => G.audio.play(n, o);
  const josa = GM.josa;
  const _v = new THREE.Vector3();

  /* ============================================================ 텃밭 */
  const plots = (GM.plots = []);
  const WET_TIME = 55;
  let wetGeo = null, wetMat = null;
  function addPlot(type, x, z, yaw, saved) {
    const pl = F.plots[type];
    if (!wetGeo) { wetGeo = new THREE.CircleGeometry(0.34, 14).rotateX(-Math.PI / 2); wetMat = new THREE.MeshBasicMaterial({ color: 0x1e120c, transparent: true, opacity: 0, depthWrite: false }); }
    const g = new THREE.Group();
    g.add(F.glb[type] ? F.glb[type].clone() : G.mesh(F.plotGeo(type), G.M.soft));
    g.position.set(x, W.heightAt(x, z) - 0.02, z); g.rotation.y = yaw;
    G.scene.add(g);
    const turned = Math.abs(Math.sin(yaw)) > 0.7;
    const col = W.addBox(x, z, (turned ? pl.d : pl.w) / 2 - 0.06, (turned ? pl.w : pl.d) / 2 - 0.06, 0, 'plot');
    const p = { type, x, z, yaw, obj: g, col, slots: pl.slots.map(() => ({ crop: null, g: 0, wet: 0, mesh: null, wetMesh: null })) };
    p.slots.forEach((s, i) => { const m = new THREE.Mesh(wetGeo, wetMat.clone()); m.position.set(pl.slots[i][0], pl.y + 0.03, pl.slots[i][1]); m.renderOrder = 2; g.add(m); s.wetMesh = m; });
    if (saved) saved.forEach((sv, i) => { if (sv && F.crops[sv[0]] && p.slots[i]) { p.slots[i].crop = sv[0]; p.slots[i].g = sv[1] || 0; p.slots[i].wet = sv[2] || 0; refresh(p, i); } });
    plots.push(p);
    return p;
  }
  function refresh(p, i) {
    const s = p.slots[i], pl = F.plots[p.type];
    if (!s.crop) { if (s.mesh) { p.obj.remove(s.mesh); s.mesh = null; } return; }
    const m = F.cropMesh(s.crop, s.g, s.mesh);
    if (m !== s.mesh) { if (s.mesh) p.obj.remove(s.mesh); m.position.set(pl.slots[i][0], pl.y, pl.slots[i][1]); m.rotation.y = i * 1.3; p.obj.add(m); s.mesh = m; }
  }
  function removePlot(p) { G.scene.remove(p.obj); W.removeCollider(p.col); plots.splice(plots.indexOf(p), 1); }
  // 고른 텃밭을 주인공 바로 앞에 놓는다
  function placePlot(type) {
    const pl = F.plots[type];
    const yaw = Math.round(P.yaw / (Math.PI / 2)) * (Math.PI / 2);
    const d = pl.d / 2 + 0.95, x = P.x + Math.sin(yaw) * d, z = P.z + Math.cos(yaw) * d;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let ok = !GM.indoor && !W.blocked(x, z, Math.min(pl.w, pl.d) / 2);
    for (const cx of [-1, 0, 1]) for (const cz of [-1, 0, 1]) { const lx = (cx * pl.w) / 2, lz = (cz * pl.d) / 2; if (!W.isMeadow(x + c * lx + s * lz, z - s * lx + c * lz)) ok = false; }
    if (plots.some((q) => Math.hypot(q.x - x, q.z - z) < 3.2) || GM.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 2.2)) ok = false;
    if (!ok) { UI.toast('여기는 텃밭을 놓을 수 없어요. 넓은 풀밭에서 해 보세요.'); snd('nope'); return; }
    if (!GM.remove(type, 1)) return;
    for (const f of GM.flowers.slice()) if (Math.hypot(f.x - x, f.z - z) < Math.max(pl.w, pl.d) / 2) { G.scene.remove(f.mesh); GM.flowers.splice(GM.flowers.indexOf(f), 1); }
    addPlot(type, x, z, yaw);
    snd('thud'); G.fx.burst('dust', x, W.heightAt(x, z) + 0.1, z, 8);
    UI.toast(josa(IT.defs[type].name, '을', '를') + ' 놓았다! 다가가서 씨앗을 심어 보세요.', type);
    GM.save();
  }
  const ownedSeeds = () => F.order.filter((id) => GM.count('s_' + id) > 0);
  function plantSeed(p, id) {
    const i = p.slots.findIndex((s) => !s.crop);
    if (i < 0 || !GM.remove('s_' + id, 1)) return;
    GM.faceTo(p.x, p.z);
    P.actor.play('plant'); GM.lock(0.8);
    GM.after(0.4, () => {
      p.slots[i].crop = id; p.slots[i].g = 0; p.slots[i].wet = 0; refresh(p, i);
      snd('plant');
      p.obj.localToWorld(_v.set(F.plots[p.type].slots[i][0], 0.3, F.plots[p.type].slots[i][1]));
      G.fx.burst('dust', _v.x, _v.y, _v.z, 4, { color: 0xb08a6a });
      UI.toast(josa(F.crops[id].name + ' 씨앗', '을', '를') + ' 심었다! 물뿌리개(4)로 물을 주세요.', 's_' + id);
      GM.save();
    });
  }
  function plantMenu(p) {
    const seeds = ownedSeeds();
    if (seeds.length === 1) { plantSeed(p, seeds[0]); return; }
    const choices = seeds.map((id) => ({ label: F.crops[id].name + ' 씨앗 (' + GM.count('s_' + id) + '개)', fn: () => plantSeed(p, id) }));
    choices.push({ label: '그만두기' });
    UI.dialog.start({ lines: ['어떤 씨앗을 심을까요?'], choices });
  }
  function harvest(p, i) {
    const s = p.slots[i], c = F.crops[s.crop];
    GM.faceTo(p.x, p.z);
    P.actor.play('pull'); GM.lock(0.95);
    GM.after(0.42, () => {
      if (!s.crop) return;
      if (!GM.give(c.id, c.n, '뽑았다')) return;
      p.obj.localToWorld(_v.set(F.plots[p.type].slots[i][0], 0.4, F.plots[p.type].slots[i][1]));
      G.fx.burst('dust', _v.x, _v.y, _v.z, 6, { color: 0xb08a6a }); G.fx.burst('spark', _v.x, _v.y + 0.3, _v.z, 6);
      snd('pull');
      s.crop = null; s.g = 0; refresh(p, i);
      GM.save();
    });
  }
  function emptyPlotMenu(p) {
    UI.dialog.start({ lines: ['빈 텃밭이에요. 씨앗이 있으면 심을 수 있어요.'], choices: [{ label: '텃밭 거두기', fn: () => { if (!GM.add(p.type, 1)) { UI.toast('가방이 가득 찼어요!'); return; } removePlot(p); snd('pop'); UI.toast(josa(IT.defs[p.type].name, '을', '를') + ' 가방에 넣었다.', p.type); GM.save(); } }, { label: '그만두기' }] });
  }
  G.system({
    name: 'farm',
    targets(out) {
      for (const p of plots) {
        if (GM.dist(p.x, p.z) > 4.5) continue;
        const pl = F.plots[p.type];
        const mature = p.slots.findIndex((s) => s.crop && s.g >= 1), empty = p.slots.some((s) => !s.crop), planted = p.slots.some((s) => s.crop);
        let label, act;
        if (mature >= 0) { label = F.crops[p.slots[mature].crop].name + ' 뽑기'; act = () => harvest(p, mature); }
        else if (empty && ownedSeeds().length) { label = '씨앗 심기'; act = () => plantMenu(p); }
        else if (!planted) { label = '텃밭 살펴보기'; act = () => emptyPlotMenu(p); }
        else {
          const dry = p.slots.some((s) => s.crop && s.wet <= 0);
          label = dry ? '물이 필요해요' : '쑥쑥 자라는 중';
          act = () => UI.toast(dry ? '흙이 말랐어요. 물뿌리개(4)를 들고 ' + (G.input && G.input.touch ? '도구 단추로' : 'Space나 마우스 오른쪽 버튼으로') + ' 물을 주세요.' : '물을 머금고 자라는 중이에요. 조금만 기다려요!', 't_can');
        }
        out.push({ x: p.x, z: p.z, r: Math.min(pl.w, pl.d) / 2 + 0.25, h: 1.25, label, act, pri: -0.2 });
      }
    },
    water(x, z, rad) {
      let n = 0;
      for (const p of plots) {
        const pl = F.plots[p.type];
        if (Math.hypot(p.x - x, p.z - z) > Math.max(pl.w, pl.d) / 2 + rad) continue;
        for (const s of p.slots) if (s.crop && s.g < 1) { s.wet = 1; n++; }
        if (n) G.fx.burst('drop', p.x, W.heightAt(p.x, p.z) + 1.0, p.z, 16);
      }
      if (n) UI.toast('흙이 촉촉해졌어요. 젖어 있는 동안 쑥쑥 자라요!', 't_can');
    },
    itemAction(id, d) {
      if (d.cat === 'plot') return GM.indoor ? { label: '앞에 놓기', disabled: true, why: '텃밭은 바깥 풀밭에 놓아요.' } : { label: '바로 앞에 놓기', fn: () => placePlot(id) };
      if (d.cat === 'seed' && d.crop) {
        const p = plots.find((q) => GM.dist(q.x, q.z) < 3.4 && q.slots.some((s) => !s.crop));
        return p ? { label: '텃밭에 심기', fn: () => plantSeed(p, d.crop) } : { label: '텃밭에 심기', disabled: true, why: '빈 칸이 있는 텃밭 가까이에서 심을 수 있어요.' };
      }
      return null;
    },
    update(dt) {
      for (const p of plots) {
        const near = !GM.indoor && GM.dist(p.x, p.z) < 14;
        p.slots.forEach((s, i) => {
          if (s.crop && s.g < 1 && s.wet > 0) {
            const st = F.stageOf(s.g);
            s.g = Math.min(1, s.g + dt / F.crops[s.crop].time);
            s.wet -= dt / WET_TIME;
            if (near || F.stageOf(s.g) !== st) refresh(p, i);
            if (s.g >= 1) { refresh(p, i); p.obj.localToWorld(_v.set(F.plots[p.type].slots[i][0], 0.5, F.plots[p.type].slots[i][1])); if (near) { G.fx.burst('spark', _v.x, _v.y, _v.z, 8); snd('pop'); UI.toast(josa(F.crops[s.crop].name, '이', '가') + ' 다 자랐다! 다가가서 뽑아 보세요.', s.crop); } }
          }
          s.wetMesh.material.opacity = s.crop && s.g < 1 ? 0.34 * G.sat(s.wet * 3) : 0;
        });
      }
    },
    save: () => plots.map((p) => [p.type, +p.x.toFixed(2), +p.z.toFixed(2), p.yaw, p.slots.map((s) => (s.crop ? [s.crop, +s.g.toFixed(3), +Math.max(0, s.wet).toFixed(2)] : 0))]),
    load(d) { for (const p of plots.slice()) removePlot(p); if (d) for (const p of d) if (F.plots[p[0]]) addPlot(p[0], p[1], p[2], p[3], p[4]); },
    newGame() { GM.add('plot_wood', 1); GM.add('s_carrot', 3); GM.add('s_tomato', 2); GM.add('s_strawberry', 2); GM.add('s_turnip', 2); },
  });

  /* ============================================================ 곤충 */
  const bugs = (GM.bugs = []);
  const BUG = {
    bfly_white: { y: 0.85, sp: 1.2, day: true, n: 4 }, bfly_yellow: { y: 0.9, sp: 1.3, day: true, n: 3 }, bfly_blue: { y: 1.0, sp: 1.6, day: true, n: 1 },
    bee: { y: 0.6, sp: 1.9, day: true, n: 2 }, ladybug: { sit: true, day: true, n: 3 }, dragonfly: { y: 0.95, sp: 3.0, day: true, water: true, n: 2 }, firefly: { y: 1.0, sp: 0.45, night: true, water: true, n: 7 },
  };
  const waterSpots = () => [[W.L.pond.x + 4.6, W.L.pond.z + 1.5], [W.L.pond.x - 4.4, W.L.pond.z - 2.2], [W.L.pond.x + 1, W.L.pond.z + 5], [11.2, 1.5], [6.2, -9.8], [10.2, -14.5], [W.L.pool.x + 2.6, W.L.pool.z + 1.8], [14, 15.5]];
  function anchor(def) {
    if (def.water) { const s = waterSpots()[Math.floor(R() * 8)]; return { x: s[0] + (R() - 0.5) * 2, z: s[1] + (R() - 0.5) * 2 }; }
    const f = GM.flowers[Math.floor(R() * GM.flowers.length)];
    return f ? { x: f.x, z: f.z, f } : { x: 0, z: 0 };
  }
  function spawnBug(id) {
    const def = BUG[id];
    let a = null;
    for (let t = 0; t < 12; t++) { a = anchor(def); if (GM.dist(a.x, a.z) > 7) break; }
    const obj = IT.bugModel(id);
    obj.scale.setScalar(id === 'ladybug' ? 1.5 : 1.25);
    G.scene.add(obj);
    const b = { id, def, obj, x: a.x, z: a.z, y: W.heightAt(a.x, a.z) + (def.sit ? 0.5 : def.y), hx: a.x, hz: a.z, tx: a.x, tz: a.z, t: R() * 9, wait: 0, flee: 0, ph: R() * 9 };
    bugs.push(b);
    return b;
  }
  function removeBug(b) { G.scene.remove(b.obj); bugs.splice(bugs.indexOf(b), 1); }
  let bugT = 0;
  G.system({
    name: 'bugs',
    init() { for (const id in BUG) if (BUG[id].day) for (let i = 0; i < BUG[id].n; i++) spawnBug(id); },
    update(dt, t) {
      const night = G.env.night > 0.5;
      bugT -= dt;
      if (bugT <= 0) {      // 잡힌 만큼 조금씩 다시 채운다
        bugT = 5;
        for (const id in BUG) { const def = BUG[id]; if ((def.night && !night) || (def.day && night)) continue; if (bugs.filter((b) => b.id === id).length < def.n && R() < 0.6) spawnBug(id); }
      }
      for (const b of bugs) {
        const def = b.def, active = def.night ? night : !night;
        b.obj.visible = active && !GM.indoor;
        if (!active) continue;
        b.t += dt;
        const pd = GM.indoor ? 99 : Math.hypot(b.x - P.x, b.z - P.z);
        if (pd < 1.9 && P.speed > 4.2 && b.flee <= 0) { b.flee = 2.5; const a = Math.atan2(b.x - P.x, b.z - P.z); b.tx = b.x + Math.sin(a) * 7; b.tz = b.z + Math.cos(a) * 7; b.sitting = false; }
        if (b.flee > 0) b.flee -= dt;
        if (def.sit && b.flee <= 0) {
          if (!b.sitting) { const a = anchor(def); b.hx = b.tx = a.x; b.hz = b.tz = a.z; b.sitting = true; }
          b.x = G.damp(b.x, b.hx, 3, dt); b.z = G.damp(b.z, b.hz, 3, dt); b.y = G.damp(b.y, W.heightAt(b.hx, b.hz) + 0.5, 3, dt);
          b.obj.position.set(b.x, b.y, b.z); b.obj.rotation.y = b.ph;
          continue;
        }
        const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
        b.wait -= dt;
        if (d < 0.25 || b.wait < -6) { b.wait = 0.4 + R() * 1.6; const rad = def.water ? 3 : 2.6; b.tx = b.hx + (R() - 0.5) * 2 * rad; b.tz = b.hz + (R() - 0.5) * 2 * rad; if (R() < 0.12 && !def.water) { const a = anchor(def); b.hx = a.x; b.hz = a.z; } }
        if (d > 0.01 && (b.wait <= 0 || b.flee > 0)) {
          const sp = def.sp * (b.flee > 0 ? 2.6 : 1);
          b.x += (dx / d) * sp * dt + Math.cos(b.t * 4 + b.ph) * 0.5 * dt; b.z += (dz / d) * sp * dt + Math.sin(b.t * 3.3 + b.ph) * 0.5 * dt;
          b.obj.rotation.y = G.dampAngle(b.obj.rotation.y, Math.atan2(dx, dz), 6, dt);
        }
        const gy = Math.max(W.heightAt(b.x, b.z), W.WL);
        b.y = G.damp(b.y, gy + def.y + 0.22 * Math.sin(b.t * 2.6 + b.ph) + (b.flee > 0 ? 0.9 : 0), 3, dt);
        b.obj.position.set(b.x, b.y, b.z);
        const w = b.obj.userData.wings;
        if (w) { const a = 0.15 + 1.0 * Math.abs(Math.sin(b.t * (b.id === 'bee' || b.id === 'dragonfly' ? 38 : 13) + b.ph)); w[0].rotation.z = a; w[1].rotation.z = -a; }
        if (b.obj.userData.glow) b.obj.userData.glow.material.opacity = 0.35 + 0.65 * Math.max(0, Math.sin(b.t * 1.7 + b.ph));
      }
    },
    useTool(tool) {
      if (tool !== 1) return false;
      P.actor.play('swing'); GM.toolAnim('swing'); GM.lock(0.62); snd('whoosh');
      GM.after(0.25, () => {
        const q = GM.front(1.1);
        let best = null, bd = 1.35;
        for (const b of bugs) { if (!b.obj.visible) continue; const d = Math.hypot(b.x - q.x, b.z - q.z); if (d < bd && Math.abs(b.y - (P.y + 0.8)) < 1.6) { bd = d; best = b; } }
        if (!best) return;
        if (!GM.give(best.id, 1, '잡았다')) return;
        G.fx.burst('spark', best.x, best.y, best.z, 7);
        UI.emote(() => ({ x: P.x, y: P.y + 1.75, z: P.z }), '♪', 1.2);
        removeBug(best);
      });
      return true;
    },
  });

  /* ============================================================ 낚시 */
  const fish = (GM.fish = []);
  const SPOTS = () => [
    { x: W.L.pond.x, z: W.L.pond.z, r: 2.8, kind: 'pond', n: 3 }, { x: W.L.pool.x, z: W.L.pool.z + 0.3, r: 1.2, kind: 'stream', n: 1 },
    { x: 9.1, z: -12.2, r: 0.4, kind: 'stream', n: 1 }, { x: 10.2, z: 0.4, r: 0.4, kind: 'stream', n: 1 },
    { x: -6, z: 31, r: 3.5, kind: 'lake', n: 2 }, { x: 5, z: 31, r: 3.5, kind: 'lake', n: 1 }, { x: -37, z: 6, r: 3, kind: 'lake', n: 1 }, { x: 38, z: 6, r: 3, kind: 'lake', n: 1 },
  ];
  function species(kind) {
    const k = R(), night = G.env.night > 0.5;
    if (kind === 'pond') return k < 0.04 ? 'goldfish' : night && k < 0.4 ? 'catfish' : k < 0.3 ? 'carp' : 'crucian';
    if (kind === 'stream') return k < 0.3 ? 'trout' : 'minnow';
    return k < 0.03 ? 'goldfish' : k < 0.3 ? 'trout' : k < 0.55 ? 'carp' : k < 0.8 ? 'crucian' : 'minnow';
  }
  let shadowGeo = null;
  function spawnFish(spot) {
    if (!shadowGeo) shadowGeo = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ map: G.T.fishShadow, color: 0x16284a, transparent: true, opacity: 0.5, depthWrite: false }));
    m.renderOrder = 0;
    G.scene.add(m);
    const f = { spot, mesh: m, x: spot.x, z: spot.z, a: R() * TAU, turn: 0, t: R() * 5, state: 'swim', id: species(spot.kind), respawn: 0 };
    f.size = IT.fishInfo[f.id][2];
    fish.push(f);
    return f;
  }
  const isWater = (x, z) => W.heightAt(x, z) < W.WL - 0.18;
  const FS = (GM.fishState = { bob: null, line: null });
  function endFishing() {
    if (!GM.fishing) return;
    const fs = GM.fishing;
    if (fs.fish && fs.fish.state !== 'gone') fs.fish.state = 'flee';
    FS.bob.visible = false; FS.line.visible = false;
    P.actor.stop('hold');
    GM.fishing = null;
  }
  function catchFish(fs) {
    const f = fs.fish, id = f.id;
    f.state = 'gone'; f.respawn = 25; f.mesh.visible = false;
    snd('splash'); G.fx.burst('splash', fs.bx, W.WL + 0.05, fs.bz, 14);
    FS.bob.visible = false; FS.line.visible = false;
    P.actor.stop('hold'); P.actor.play('reel'); GM.toolAnim('reel');
    GM.fishing = null;
    GM.lock(2.3);
    const m = IT.model[id]();
    m.scale.setScalar(1.5); G.scene.add(m);
    const fly = { t: 0 };
    GM.flying = { m, fly, from: [fs.bx, W.WL, fs.bz] };
    GM.after(0.5, () => { P.actor.play('show'); GM.give(id, 1, '낚았다'); });
    GM.after(2.1, () => { G.scene.remove(m); GM.flying = null; });
  }
  G.system({
    name: 'fishing',
    init() {
      for (const s of SPOTS()) for (let i = 0; i < s.n; i++) spawnFish(s);
      const bg = new THREE.Group();
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 6, 0, TAU, 0, Math.PI / 2), G.makeMat({ color: 0xe0503c, vertexColors: false, paint: 0.4 }));
      const bot = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 6, 0, TAU, Math.PI / 2, Math.PI / 2), G.makeMat({ color: 0xfff6e8, vertexColors: false, paint: 0.4 }));
      bg.add(top); bg.add(bot); bg.visible = false; G.scene.add(bg); FS.bob = bg;
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      FS.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xfffdf2, transparent: true, opacity: 0.8 }));
      FS.line.visible = false; FS.line.frustumCulled = false; G.scene.add(FS.line);
    },
    hint() { if (!GM.fishing) return null; return GM.fishing.state === 'bite' ? '지금 당기기!' : '거두기'; },
    onKey(code) {
      const fs = GM.fishing;
      if (!fs) return false;
      if (code === 'Space' || code === 'KeyE' || code === 'Enter') {
        if (fs.state === 'bite') catchFish(fs);
        else if (fs.state === 'wait') { if (fs.fish && (fs.fish.state === 'approach' || fs.fish.state === 'nibble')) { UI.toast('앗, 너무 빨리 당겼어요!'); snd('nope'); } endFishing(); }
      } else if (code === 'Escape') endFishing();
      return true;
    },
    useTool(tool) {
      if (tool !== 2 || GM.indoor) return false;
      let hit = 0;
      for (let d = 1.6; d <= 4.4; d += 0.2) { const q = GM.front(d); if (isWater(q.x, q.z) && !W.onDeck(q.x, q.z)) { hit = d; break; } }
      if (!hit) { UI.toast('물가에 바짝 서서 물 쪽을 보고 던져 보세요.'); snd('nope'); return true; }
      let far = hit;
      for (let d = hit; d <= hit + 1.4; d += 0.2) { const q = GM.front(d); if (isWater(q.x, q.z)) far = d; else break; }
      const q = GM.front(Math.min(far, hit + 1.0));
      P.actor.play('cast'); GM.toolAnim('cast'); GM.lock(0.75);
      GM.fishing = { state: 'cast', t: 0, bx: q.x, bz: q.z, fish: null, dip: 0 };
      snd('whoosh');
      return true;
    },
    update(dt, t) {
      // 물고기 그림자
      for (const f of fish) {
        if (f.state === 'gone') { f.respawn -= dt; if (f.respawn <= 0) { f.state = 'swim'; f.id = species(f.spot.kind); f.size = IT.fishInfo[f.id][2]; f.x = f.spot.x; f.z = f.spot.z; f.mesh.visible = true; } continue; }
        f.t += dt;
        let sp = 0.32;
        if (f.state === 'swim' || f.state === 'flee') {
          if (f.state === 'flee') { sp = 1.6; f.fleeT = (f.fleeT || 1.5) - dt; if (f.fleeT <= 0) { f.state = 'swim'; f.fleeT = 0; } }
          f.turn += (R() - 0.5) * dt * 3; f.turn = G.clamp(f.turn, -1, 1);
          const nx = f.x + Math.sin(f.a) * 0.6, nz = f.z + Math.cos(f.a) * 0.6;
          if (!isWater(nx, nz) || Math.hypot(nx - f.spot.x, nz - f.spot.z) > f.spot.r + 1.6) f.a = G.dampAngle(f.a, Math.atan2(f.spot.x - f.x, f.spot.z - f.z), 3, dt); else f.a += f.turn * dt;
        } else if (GM.fishing && GM.fishing.fish === f) {
          const fs = GM.fishing, dx = fs.bx - f.x, dz = fs.bz - f.z, d = Math.hypot(dx, dz);
          f.a = G.dampAngle(f.a, Math.atan2(dx, dz), 5, dt);
          sp = d > 0.32 ? 0.8 : 0;
          if (f.state === 'approach' && d <= 0.34) { f.state = 'nibble'; f.nib = 1 + Math.floor(R() * 3); f.nt = 0.5 + R() * 0.6; }
          else if (f.state === 'nibble') {
            f.nt -= dt;
            if (f.nt <= 0) {
              if (f.nib > 0) { f.nib--; f.nt = 0.5 + R() * 0.7; fs.dip = 0.07; snd('plop'); G.fx.burst('splash', fs.bx, W.WL + 0.03, fs.bz, 2); }
              else { f.state = 'bite'; fs.state = 'bite'; fs.t = 0; fs.dip = 0.2; snd('bite'); G.fx.burst('splash', fs.bx, W.WL + 0.05, fs.bz, 8); P.actor.stop('hold'); P.actor.play('bite'); GM.after(0.45, () => { if (GM.fishing === fs) P.actor.play('hold'); }); UI.emote(() => ({ x: P.x, y: P.y + 1.8, z: P.z }), '!', 0.9); }
            }
          }
        } else f.state = 'swim';
        f.x += Math.sin(f.a) * sp * dt; f.z += Math.cos(f.a) * sp * dt;
        f.mesh.position.set(f.x, W.WL - 0.06, f.z);
        f.mesh.rotation.y = f.a - Math.PI / 2 + Math.sin(f.t * 5) * 0.12;
        f.mesh.scale.set(f.size * 0.85, 1, f.size * 0.85);
        f.mesh.visible = !GM.indoor;
      }
      // 낚는 중
      if (GM.flying) { const fl = GM.flying; fl.fly.t = Math.min(1, fl.fly.t + dt / 0.45); const k = fl.fly.t, tx = P.x, ty = P.y + 1.78, tz = P.z; fl.m.position.set(G.lerp(fl.from[0], tx, k), G.lerp(fl.from[1], ty, k) + Math.sin(k * Math.PI) * 1.2, G.lerp(fl.from[2], tz, k)); fl.m.rotation.y += dt * (k < 1 ? 9 : 1.2); fl.m.rotation.z = k < 1 ? 0 : 0.15 * Math.sin(t * 9); }
      const fs = GM.fishing;
      if (!fs) return;
      const k = G.input.keys, j = G.input.joy;
      if (fs.state !== 'cast' && (k.KeyW || k.KeyA || k.KeyS || k.KeyD || k.ArrowUp || k.ArrowDown || k.ArrowLeft || k.ArrowRight || Math.hypot(j.x, j.z || j.y) > 0.5)) { endFishing(); return; }
      fs.t += dt;
      const rod = GM.toolObjs[2];
      rod.updateWorldMatrix(true, false);
      rod.localToWorld(_v.set(0, 1.38, 0));
      const bob = FS.bob;
      if (fs.state === 'cast') {
        const u = G.sat((fs.t - 0.38) / 0.5);
        if (fs.t > 0.38) { bob.visible = true; FS.line.visible = true; bob.position.set(G.lerp(_v.x, fs.bx, u), G.lerp(_v.y, W.WL + 0.02, u) + Math.sin(u * Math.PI) * 1.3, G.lerp(_v.z, fs.bz, u)); }
        if (u >= 1) { fs.state = 'wait'; fs.t = 0; snd('plop'); G.fx.burst('splash', fs.bx, W.WL + 0.05, fs.bz, 6); P.actor.play('hold'); }
      } else {
        fs.dip = G.damp(fs.dip, fs.state === 'bite' ? 0.16 : 0, 6, dt);
        bob.position.set(fs.bx, W.WL + 0.02 + 0.015 * Math.sin(t * 3) - fs.dip, fs.bz);
        if (fs.state === 'wait' && !fs.fish) { let best = null, bd = 3.2; for (const f of fish) { if (f.state !== 'swim') continue; const d = Math.hypot(f.x - fs.bx, f.z - fs.bz); if (d < bd) { bd = d; best = f; } } if (best && fs.t > 0.8) { fs.fish = best; best.state = 'approach'; } }
        if (fs.state === 'bite' && fs.t > 0.9) { UI.toast('놓쳤다… 다음엔 찌가 쑥 들어갈 때 바로!'); snd('nope'); fs.fish.state = 'flee'; fs.fish.fleeT = 2; fs.fish = null; fs.state = 'wait'; fs.t = 0; }
      }
      const lp = FS.line.geometry.attributes.position;
      lp.setXYZ(0, _v.x, _v.y, _v.z); lp.setXYZ(1, bob.position.x, bob.position.y + 0.06, bob.position.z); lp.needsUpdate = true;
    },
  });

  /* ============================================================ 마을 사람들 */
  const npcs = (GM.npcs = []);
  const TALK = {
    moka: {
      color: '#b9785a', pitch: 0.82,
      greet: ['좋은 아침! 오늘도 좌판 열었어. 천천히 구경해.', '어서 와! 필요한 게 있으면 말해.', '해가 기우네. 저녁거리는 챙겼어?', '이 밤에 안 자고 뭐 해? 그래도 가게는 열려 있지.'],
      chat: ['씨앗은 텃밭에 심고 물을 줘야 자라. 흙이 젖어 있는 동안에만 쑥쑥 크니까 잊지 마!', '가구를 사면 집 안에서 가방을 열고 놓을 수 있어. 침대에서는 아침까지 잘 수도 있고.', '연못에는 금빛잉어가 산다는 소문이 있어. 나는 한 번도 못 봤지만.', '달리면 나비가 도망가. 살금살금 걸어가서 잠자리채를 휘둘러 봐.'],
      quests: [
        { need: ['mushroom', 2], ask: '버섯 수프 재료가 똑 떨어졌어. 숲 그늘에서 버섯 2개만 구해 줄래?', thanks: '오, 통통하네! 오늘 수프는 맛있겠다.', coins: 350, gift: ['s_cabbage', 2] },
        { need: ['acorn', 3], ask: '도토리 장식을 만들 거야. 3개만 부탁해. 나무를 흔들면 가끔 떨어져.', thanks: '딱 좋은 크기야. 고마워!', coins: 260 },
        { need: ['tomato', 2], ask: '좌판에 올릴 토마토가 필요해. 텃밭에서 2개만 키워다 줄래?', thanks: '빨갛게 잘 익었네. 손님들이 좋아하겠어.', coins: 560, gift: ['plot_stone', 1] },
      ],
    },
    bori: {
      color: '#dd8a3c', pitch: 1.28,
      greet: ['하암… 좋은 아침! 아침밥은 먹었어?', '안녕! 오늘은 뭐 맛있는 거 없을까?', '저녁엔 모닥불 앞이 최고야. 같이 앉을래?', '별이 많다, 그치? 모닥불 옆은 따뜻해.'],
      chat: ['열매 나무는 흔들면 열매가 떨어져. 조금 기다리면 또 열리고!', '체리는 분홍 꽃나무에서 열려. 예쁘고 맛있고, 최고지.', '나는 도토리 모자가 제일 마음에 들어. 넌 새싹이 잘 어울려!', '배가 부르면 졸리고, 졸리면 또 배가 고파. 신기하지?'],
      quests: [
        { need: ['apple', 3], ask: '배에서 꼬르륵 소리가 나. 사과 3개만 구해 줄 수 있어?', thanks: '아삭아삭! 살 것 같다. 정말 고마워!', coins: 380, gift: ['s_strawberry', 2] },
        { need: ['twig', 4], ask: '모닥불 땔감이 모자라. 나뭇가지 4개만 부탁해도 될까?', thanks: '이제 밤새 따뜻하겠다!', coins: 240 },
        { need: ['carrot', 2], ask: '당근 수프가 먹고 싶어. 텃밭에서 당근 2개만 키워 줄래?', thanks: '직접 키운 당근이라니, 최고야!', coins: 520, gift: ['s_potato', 3] },
        { need: ['peach', 2], ask: '말랑한 복숭아가 생각나. 2개만 따다 줄 수 있어?', thanks: '달다, 달아! 넌 정말 좋은 친구야.', coins: 420 },
      ],
    },
    ruru: {
      color: '#e488ae', pitch: 1.55,
      greet: ['좋은 아침이에요. 꽃들이 이슬을 머금었어요.', '안녕하세요! 오늘은 꽃이 참 예쁘죠?', '노을빛에 꽃잎 색이 달라 보여요.', '밤에는 반딧불이가 꽃밭까지 놀러 와요.'],
      chat: ['꽃을 따도 뿌리는 남아서 다시 피어요. 물을 주면 더 빨리요.', '꽃씨는 풀밭 어디에나 심을 수 있어요. 어떤 꽃이 필지는 피어 봐야 알아요.', '푸른부전나비는 아주 드물어요. 보면 소원을 빌어 보세요.', '저는 머리의 꽃에 아침마다 물을 줘요. 그래서 늘 싱싱하답니다.'],
      quests: [
        { need: ['daisy', 3], ask: '꽃다발을 만들고 싶어요. 데이지 3송이만 따다 줄래요?', thanks: '어머, 향기 좋아라. 고마워요!', coins: 300, gift: ['seed', 3] },
        { need: ['tulip', 2], ask: '창가에 둘 튤립이 필요해요. 2송이만 부탁할게요.', thanks: '창가가 환해지겠어요.', coins: 320 },
        { need: ['bfly_white', 1], ask: '흰나비를 가까이에서 보고 싶어요. 잠자리채로 한 마리만 데려와 줄래요?', thanks: '날개가 꼭 꽃잎 같아요. 잠깐 보고 놓아줄게요.', coins: 440, gift: ['s_grape', 1] },
        { need: ['strawberry', 2], ask: '딸기 케이크를 굽고 싶어요. 딸기 2개만 키워 줄 수 있을까요?', thanks: '케이크가 다 되면 꼭 나눠 드릴게요!', coins: 620, gift: ['seed', 4] },
      ],
    },
    pong: {
      color: '#5a98cc', pitch: 1.04,
      greet: ['쉿… 아침 물고기는 예민해.', '어이, 찌는 잘 보고 있어?', '해 질 녘이 제일 잘 물려.', '밤에는 메기가 나와. 수염이 멋진 녀석이지.'],
      chat: ['찌가 톡톡 흔들릴 땐 참아. 쑥 들어갈 때 Space를 눌러 당기는 거야.', '개울에는 송사리와 송어, 연못에는 붕어와 잉어가 살아.', '물고기 그림자가 큰 놈일수록 값도 비싸.', '부두 끝에 서면 호수의 큰 놈들이 닿아.'],
      quests: [
        { need: ['crucian', 1], ask: '연못 붕어 손맛이 그리워. 한 마리만 낚아다 줄래?', thanks: '오, 씨알 좋네! 솜씨가 제법이야.', coins: 420 },
        { need: ['pebble', 3], ask: '낚싯봉으로 쓸 조약돌이 필요해. 물가에서 3개만 주워다 줘.', thanks: '반들반들한 게 딱이야.', coins: 300 },
        { need: ['minnow', 2], ask: '미끼로 쓸 송사리 2마리가 필요해. 개울에서 잡을 수 있어.', thanks: '좋아, 이걸로 큰 놈을 노려 보지.', coins: 360 },
        { need: ['trout', 1], ask: '무지개송어를 본 적 있어? 한 마리 낚으면 보여 줘.', thanks: '와… 옆구리 빛깔 좀 봐. 대단해!', coins: 820, gift: ['f_chair', 1] },
      ],
    },
  };
  const timeIdx = () => { const h = G.env.hour; return h >= 5 && h < 11 ? 0 : h < 17 ? 1 : h < 20 ? 2 : 3; };
  const quest = (n) => TALK[n.id].quests[n.q % TALK[n.id].quests.length];
  function endTalk(n) { n.state = 'idle'; n.t = 1.5; cam.focus = null; n.actor.talking = 0; GM.save(); }
  function say(n, lines, choices, onDone) {
    const T = TALK[n.id];
    UI.dialog.start({ name: CH.FOLK[n.id].name, color: T.color, hearts: n.friend, lines, choices, speaker: n.actor, pitch: T.pitch, onDone: choices ? null : onDone || (() => endTalk(n)) });
  }
  function talk(n) {
    const T = TALK[n.id], q = quest(n);
    n.state = 'talk'; n.actor.setMotion('idle');
    n.yawT = Math.atan2(P.x - n.x, P.z - n.z);
    GM.faceTo(n.x, n.z);
    cam.focus = n;
    P.actor.play('talk'); n.actor.play('wave');
    const need = q.need, have = GM.count(need[0]);
    const choices = [];
    if (n.id === 'moka') choices.push({ label: '물건 볼래', fn: () => { endTalk(n); UI.openShop({ title: '모카네 좌판', stock: ['seed'].concat(F.order.map((id) => 's_' + id), ['plot_wood', 'plot_stone'], Object.keys(IT.furnSize)) }); } });
    if (n.acc && have >= need[1]) choices.push({ label: '부탁한 것 가져왔어!', fn: () => {
      GM.remove(need[0], need[1]); n.acc = false; n.q++; n.friend = Math.min(5, n.friend + 1);
      n.actor.play('cheer'); snd('fanfare');
      say(n, [q.thanks, '답례로 ' + q.coins + '코인' + (q.gift ? '이랑 ' + josa(IT.defs[q.gift[0]].name, '을', '를') : '을') + ' 줄게!'], null, () => { GM.addCoins(q.coins); if (q.gift) GM.give(q.gift[0], q.gift[1], '받았다'); UI.toast(CH.FOLK[n.id].name + '와(과) 더 친해졌다! ♥' + n.friend); endTalk(n); });
    } });
    else if (n.acc) choices.push({ label: '부탁이 뭐였지?', fn: () => say(n, [q.ask, '지금은 ' + have + '개 가지고 있네. ' + need[1] + '개가 모이면 다시 말 걸어 줘!']) });
    else choices.push({ label: '도울 일 있어?', fn: () => say(n, [q.ask], [{ label: '맡겨 줘!', fn: () => { n.acc = true; say(n, ['고마워! ' + josa(IT.defs[need[0]].name, '을', '를') + ' ' + need[1] + '개 모으면 다시 와 줘.']); } }, { label: '다음에…', fn: () => say(n, ['괜찮아. 언제든 생각나면 말해 줘.']) }]) });
    choices.push({ label: '수다 떨기', fn: () => say(n, [T.chat[Math.floor(R() * T.chat.length)]]) });
    choices.push({ label: '다음에 봐', fn: () => endTalk(n) });
    say(n, [T.greet[timeIdx()]], choices);
  }
  G.system({
    name: 'npc',
    init() {
      const Rf = PR.refs, L = W.L;
      const homes = { moka: [Rf.shopSpot.x, Rf.shopSpot.z, 0.35, 0], bori: [L.camp.x + 2.8, L.camp.z + 2.6, 3.0, 0], ruru: [Rf.cabinDoor.x + 1.4, Rf.cabinDoor.z + 1.6, 3.2, 0], pong: [19.6, 10.0, 1.5, -1.6] };
      for (const id in homes) {
        const h = homes[id], actor = CH.createFolk(id);
        const root = new THREE.Group(); root.add(actor.group); G.scene.add(root);
        const n = { id, actor, root, x: h[0], z: h[1], hx: h[0], hz: h[1], wander: h[2], yaw: h[3], yawT: h[3], y: W.heightAt(h[0], h[1]), state: 'idle', t: 1 + R() * 3, tx: h[0], tz: h[1], friend: 0, q: 0, acc: false };
        n.col = W.addCircle(n.x, n.z, 0.36, 'npc');
        npcs.push(n);
      }
    },
    targets(out) {
      for (const n of npcs) {
        if (n.state === 'evt') continue;    // 이벤트(바닷가 손님 등)가 움직이는 중
        const counter = n.id === 'moka' && !n.away;   // 모카는 좌판 너머에 있으니 좌판 앞에서 말을 건다 (좌판을 떠나 있을 때는 빼고)
        const tx = n.x, tz = counter ? n.z + 1.7 : n.z;
        if (GM.dist(tx, tz) < 3.5) out.push({ x: tx, z: tz, r: counter ? 0.95 : 0.4, h: 1.75, label: CH.FOLK[n.id].name + '에게 말 걸기', act: () => talk(n), pri: -0.4 });
      }
    },
    update(dt) {
      for (const n of npcs) {
        if (n.state === 'idle') {
          n.t -= dt;
          n.actor.setMotion('idle');
          const pd = GM.indoor ? 99 : GM.dist(n.x, n.z);
          if (pd < 2.4) n.yawT = Math.atan2(P.x - n.x, P.z - n.z);
          else if (n.faceAt) n.yawT = Math.atan2(n.faceAt.x - n.x, n.faceAt.z - n.z);   // 바라볼 곳이 정해져 있다 (바닷가 모임 등, js/beach.js)
          else if (n.id === 'moka') n.yawT = 0;
          if (n.t <= 0 && n.wander > 0.5 && pd > 2.2) {
            const a = R() * TAU, d = R() * n.wander, tx = n.hx + Math.cos(a) * d, tz = n.hz + Math.sin(a) * d;
            if (!isNaN(W.groundY(tx, tz)) && W.heightAt(tx, tz) > W.WL + 0.1 && !W.blocked(tx, tz, 0.5, W.colliders.filter((c) => c !== n.col))) { n.tx = tx; n.tz = tz; n.state = 'walk'; n.t = 6; } else n.t = 1;
          }
        } else if (n.state === 'walk') {
          const dx = n.tx - n.x, dz = n.tz - n.z, d = Math.hypot(dx, dz);
          n.t -= dt;
          if (d < 0.12 || n.t <= 0 || (!GM.indoor && GM.dist(n.x, n.z) < 1.0)) { n.state = 'idle'; n.t = 2 + R() * 5; }
          else {
            const nx = n.x + (dx / d) * 1.05 * dt, nz = n.z + (dz / d) * 1.05 * dt;
            if (isNaN(W.groundY(nx, nz))) { n.state = 'idle'; n.t = 1; } else { n.x = nx; n.z = nz; n.yawT = Math.atan2(dx, dz); n.actor.setMotion('walk'); }
          }
        }
        n.yaw = G.dampAngle(n.yaw, n.yawT, 7, dt);
        n.y = G.damp(n.y, W.standY(n.x, n.z), 12, dt);
        n.col.x = n.x; n.col.z = n.z;
        n.actor.update(dt);
        n.root.position.set(n.x, n.y, n.z); n.root.rotation.y = n.yaw;
      }
    },
    save: () => npcs.map((n) => [n.id, n.friend, n.q, n.acc ? 1 : 0]),
    load(d) { for (const n of npcs) { n.friend = 0; n.q = 0; n.acc = false; } if (d) for (const s of d) { const n = npcs.find((q) => q.id === s[0]); if (n) { n.friend = s[1] || 0; n.q = s[2] || 0; n.acc = !!s[3]; } } },
  });
})();
