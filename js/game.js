'use strict';
/* 몽글마을 · game — 주인공 조작, 카메라, 가방, 상호작용, 나무·꽃·주울 것, 집 안, 저장 */
(function () {
  const THREE = window.THREE, G = window.G, W = G.world, PR = G.props, IT = G.items, F = G.farm, UI = G.ui, CH = G.chars;
  const TAU = Math.PI * 2, R = Math.random;
  const damp = G.damp, clamp = G.clamp, lerp = G.lerp;
  const snd = (n, o) => G.audio.play(n, o);
  const SAVE_KEY = 'monggeul.save.v1';
  const GM = (G.game = { state: 'boot', inv: [], BAG_MAX: 24, coins: 0, book: {}, tool: 0, indoor: false, tasks: [], systems: [], drops: [], trees: [], flowers: [], flags: {} });
  G.system = (s) => GM.systems.push(s);
  const P = (GM.player = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, speed: 0, lock: 0, stepD: 0, actor: null, root: null });
  const cam = (GM.cam = { t: new THREE.Vector3(), zoom: 1, yaw: 0, pitch: 0.58, dist: 12, look: false, focus: null, orbit: 0 });

  /* 받침에 따라 조사를 고른다: josa('사과','을','를') → '사과를' */
  const josa = (GM.josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); if (c < 0xac00 || c > 0xd7a3) return w + b; return w + ((c - 0xac00) % 28 ? a : b); });
  GM.after = (t, fn) => GM.tasks.push({ t, fn });
  GM.lock = (t) => { P.lock = Math.max(P.lock, t); };
  GM.facing = () => ({ x: Math.sin(P.yaw), z: Math.cos(P.yaw) });
  GM.front = (d) => ({ x: P.x + Math.sin(P.yaw) * d, z: P.z + Math.cos(P.yaw) * d });
  GM.dist = (x, z) => Math.hypot(x - P.x, z - P.z);
  GM.faceTo = (x, z) => { P.yawTarget = Math.atan2(x - P.x, z - P.z); };

  /* ------------------------------------------------------------ 가방 */
  GM.BUY = { seed: 80, s_carrot: 40, s_turnip: 50, s_potato: 50, s_cabbage: 60, s_tomato: 60, s_strawberry: 80, s_grape: 110, plot_wood: 500, plot_stone: 380 };
  GM.buyPrice = (id) => GM.BUY[id] || IT.defs[id].price;
  GM.sellPrice = (id) => (GM.BUY[id] ? Math.floor(GM.BUY[id] * 0.4) : IT.defs[id].cat === 'furn' ? Math.floor(IT.defs[id].price * 0.4) : IT.defs[id].price);
  GM.count = (id) => { const s = GM.inv.find((q) => q.id === id); return s ? s.n : 0; };
  GM.add = function (id, n) {
    n = n || 1;
    const s = GM.inv.find((q) => q.id === id);
    if (s) s.n += n; else { if (GM.inv.length >= GM.BAG_MAX) return false; GM.inv.push({ id, n }); }
    return true;
  };
  GM.remove = function (id, n) {
    const i = GM.inv.findIndex((q) => q.id === id);
    if (i < 0 || GM.inv[i].n < (n || 1)) return false;
    GM.inv[i].n -= n || 1;
    if (GM.inv[i].n <= 0) GM.inv.splice(i, 1);
    return true;
  };
  // 아이템 얻기 + 알림 (처음 얻는 것은 도감에 기록)
  GM.give = function (id, n, verb) {
    n = n || 1;
    if (!GM.add(id, n)) { UI.toast('가방이 가득 찼어요!'); snd('nope'); return false; }
    const d = IT.defs[id], first = !GM.book[id];
    GM.book[id] = 1;
    if (first && d.cat !== 'seed' && d.cat !== 'plot' && d.cat !== 'furn') { UI.toast('새로운 발견! ' + d.name, id, true); snd('fanfare'); }
    else { UI.toast(josa(d.name, '을', '를') + (n > 1 ? ' ' + n + '개' : '') + ' ' + (verb || '얻었다') + '!', id); snd('get'); }
    return true;
  };
  GM.addCoins = function (n) { GM.coins = Math.max(0, GM.coins + n); UI.setCoins(GM.coins); if (n > 0) snd('coin'); };
  GM.buy = function (id) {
    const p = GM.buyPrice(id);
    if (GM.coins < p) { snd('nope'); return false; }
    if (!GM.add(id, 1)) { UI.toast('가방이 가득 찼어요!'); snd('nope'); return false; }
    GM.coins -= p; UI.setCoins(GM.coins); snd('coin'); GM.book[id] = GM.book[id] || 0;
    return true;
  };
  GM.sell = function (id, n) { if (!GM.remove(id, n)) return; GM.addCoins(GM.sellPrice(id) * n); };
  // 가방에서 고른 물건으로 할 수 있는 일
  GM.itemAction = function (id) {
    const d = IT.defs[id];
    for (const s of GM.systems) if (s.itemAction) { const a = s.itemAction(id, d); if (a) return a; }
    if (d.cat === 'furn') return GM.indoor && !GM.inside ? { label: '방에 놓기', fn: () => GM.placeFurniture(id) } : { label: '방에 놓기', disabled: true, why: '가구는 집 안에서 놓을 수 있어요.' };
    if (id === 'seed') return GM.indoor ? { label: '심기', disabled: true, why: '꽃씨는 바깥 풀밭에 심어요.' } : { label: '앞에 심기', fn: () => GM.plantFlower() };
    return null;
  };

  /* ------------------------------------------------------------ 도구 */
  GM.setTool = function (i) {
    if (GM.state !== 'play' || P.lock > 0 || GM.fishing) return;
    GM.tool = i;
    GM.toolObjs.forEach((o, k) => { if (o) o.visible = k === i; });
    P.actor.setHold(i > 0);
    UI.setTool(i); snd('tick');
  };
  GM.toggleSound = function () { G.audio.init(); const m = !G.audio.muted; G.audio.setMuted(m); UI.setSound(!m); if (!m) snd('press'); GM.flags.muted = m; GM.save(); };

  /* ------------------------------------------------------------ 바닥에 놓인 것 (떨어진 열매·주울 것) */
  GM.spawnDrop = function (id, x, z, o) {
    o = o || {};
    const m = IT.model[id]();
    const g = new THREE.Group(); g.add(m);
    const s = G.blobShadow(0.5, 0.26); g.add(s);
    const scene = o.scene || G.scene;
    scene.add(g);
    const gy = o.scene && o.scene !== G.scene ? (o.gy !== undefined ? o.gy : 0) : W.onTop(x, z, o.gy !== undefined ? o.gy : W.heightAt(x, z));
    const d = { id, x, z, gy, y: o.y !== undefined ? o.y : gy, vy: o.vy || 0, vx: o.vx || 0, vz: o.vz || 0, obj: g, mesh: m, shadow: s, t: R() * 6, falling: o.y !== undefined, scene };
    m.scale.multiplyScalar(o.scale || 1.25);
    g.position.set(x, d.y, z);
    GM.drops.push(d);
    return d;
  };
  GM.removeDrop = function (d) { d.scene.remove(d.obj); const i = GM.drops.indexOf(d); if (i >= 0) GM.drops.splice(i, 1); };
  function updateDrops(dt) {
    for (const d of GM.drops) {
      d.t += dt;
      if (d.falling) {
        d.vy -= 13 * dt; d.y += d.vy * dt; d.x += d.vx * dt; d.z += d.vz * dt;
        if (d.y <= d.gy + 0.12) { d.y = d.gy + 0.12; if (Math.abs(d.vy) > 1.6) { d.vy = -d.vy * 0.32; d.vx *= 0.5; d.vz *= 0.5; snd('thud'); } else { d.falling = false; d.vy = 0; } }
        d.mesh.rotation.x += dt * 5;
      } else d.mesh.rotation.y += dt * 0.7;
      const bob = d.falling ? 0 : 0.035 * Math.sin(d.t * 2.4);
      d.obj.position.set(d.x, d.falling ? d.y : d.gy, d.z);
      d.mesh.position.y = (d.falling ? 0 : 0.14) + bob;
      d.shadow.position.y = (d.falling ? d.gy - d.y : 0) + 0.03;
    }
  }
  function pickUp(d) {
    GM.faceTo(d.x, d.z);
    P.actor.play('pickup'); GM.lock(0.55);
    GM.after(0.3, () => {
      if (GM.drops.indexOf(d) < 0) return;
      if (!GM.give(d.id, 1, '주웠다')) return;
      G.fx.burst('spark', d.x, d.gy + 0.4, d.z, 5);
      GM.removeDrop(d);
    });
  }

  /* ------------------------------------------------------------ 나무 */
  const FRUIT_TREES = [['apple', 6], ['pear', 4], ['orange', 4], ['peach', 4], ['cherry', 3]];
  function buildTrees() {
    const r = G.rng(777), L = W.L, list = [];
    const ok = (x, z, gap) => {
      if (!W.isMeadow(x, z) || W.blocked(x, z, 1.5)) return false;
      for (const d of W.decks) if (Math.hypot(x - d.x, z - d.z) < 4) return false;
      if (Math.hypot(x - L.plaza.x, z - L.plaza.z) < 6.5) return false;
      for (const t of list) if ((t.x - x) ** 2 + (t.z - z) ** 2 < gap * gap) return false;
      for (const p of W.paths) for (const q of p.samples) if ((q.x - x) ** 2 + (q.z - z) ** 2 < 4.4) return false;
      return true;
    };
    // 그림처럼 집 둘레에 큰 나무
    for (const o of [[-6.4, 2.4, 'green', 1.25], [4.6, -4.6, 'green', 1.15], [9.6, -1.0, 'lime', 1.05], [12.6, 2.2, 'green', 0.95], [-7.2, -3.6, 'lime', 1.1]]) { const q = PR.local(L.home, o[0], o[1]); list.push({ x: q.x, z: q.z, kind: o[2], scale: o[3], fruit: null }); }
    const kinds = [];
    for (const f of FRUIT_TREES) for (let i = 0; i < f[1]; i++) kinds.push(['green', f[0]]);
    for (const k of ['green', 'green', 'green', 'green', 'green', 'green', 'lime', 'lime', 'lime', 'lime', 'blossom', 'blossom', 'autumn', 'autumn', 'pine', 'pine', 'pine', 'pine', 'pine', 'green', 'lime', 'green']) kinds.push([k, null]);
    let tries = 0;
    for (const k of kinds) {
      for (let t = 0; t < 400; t++) {
        tries++;
        const x = (r() - 0.5) * 62, z = (r() - 0.5) * 42 + 1.5;
        if (!ok(x, z, 3.5)) continue;
        list.push({ x, z, kind: k[1] === 'cherry' ? 'blossom' : k[0], scale: 0.9 + r() * 0.3, fruit: k[1] });
        break;
      }
    }
    list.forEach((t, i) => {
      const obj = PR.makeTree(t.kind, i % 4, t.scale);
      obj.position.set(t.x, W.heightAt(t.x, t.z) - 0.05, t.z);
      obj.rotation.y = t.kind === 'pine' ? r() * TAU : (r() - 0.5) * 1.2;
      G.scene.add(obj);
      const tr = { x: t.x, z: t.z, kind: t.kind, scale: t.scale, obj, canopy: obj.userData.canopy, canopyMesh: obj.userData.canopyMesh, trunkMesh: obj.userData.trunkMesh, fade: 0, def: obj.userData.def, fruit: t.fruit, fruits: [], shake: 0, goodies: 1 };
      W.addCircle(t.x, t.z, 0.46 * t.scale, 'tree');
      if (t.fruit) for (const fp of tr.def.fruit) {
        const m = IT.model[t.fruit]();
        m.position.set(fp[0], fp[1] - 1.7, fp[2]); m.scale.setScalar(1.35);
        tr.canopy.add(m);
        tr.fruits.push({ mesh: m, on: true, t: 0, p: fp });
      }
      GM.trees.push(tr);
    });
  }
  const _wv = new THREE.Vector3();
  function shakeTree(tr) {
    GM.faceTo(tr.x, tr.z);
    P.actor.play('shake'); GM.lock(1.0);
    GM.after(0.22, () => {
      tr.shake = 1; snd('rustle');
      const y = W.heightAt(tr.x, tr.z);
      G.fx.burst(tr.kind === 'blossom' ? 'petal' : 'leaf', tr.x, y + tr.def.cy * tr.scale, tr.z, 9, { color: tr.def.leafHex, floor: y + 0.05 });
    });
    GM.after(0.5, () => {
      const y = W.heightAt(tr.x, tr.z);
      let dropped = 0;
      for (const f of tr.fruits) {
        if (!f.on) continue;
        f.on = false; f.t = 150 + R() * 60; f.mesh.visible = false;
        f.mesh.getWorldPosition(_wv);
        const a = Math.atan2(P.x - tr.x, P.z - tr.z) + (R() - 0.5) * 2.4, d = 1.1 + R() * 0.7;
        const tx = tr.x + Math.sin(a) * d, tz = tr.z + Math.cos(a) * d;
        GM.spawnDrop(tr.fruit, _wv.x, _wv.z, { y: _wv.y, gy: W.heightAt(tx, tz), vx: (tx - _wv.x) / 0.62, vz: (tz - _wv.z) / 0.62, vy: 1.5 });
        dropped++;
      }
      if (!dropped && tr.goodies > 0) {
        tr.goodies--;
        const k = R(), id = k < 0.42 ? 'acorn' : k < 0.78 ? 'twig' : k < 0.9 ? 'coin' : null;
        const a = Math.atan2(P.x - tr.x, P.z - tr.z) + (R() - 0.5) * 2, tx = tr.x + Math.sin(a) * 1.3, tz = tr.z + Math.cos(a) * 1.3;
        if (id === 'coin') { GM.after(0.5, () => { GM.addCoins(100); UI.toast('나무에서 100코인이 떨어졌다!', 'coin'); G.fx.burst('spark', tx, y + 0.5, tz, 8); }); }
        else if (id) GM.spawnDrop(tr.kind === 'pine' ? 'twig' : id, tr.x + Math.sin(a) * 0.6, tr.z + Math.cos(a) * 0.6, { y: y + 2.2 * tr.scale, gy: W.heightAt(tx, tz), vx: (tx - tr.x) * 0.9, vz: (tz - tr.z) * 0.9, vy: 0.5 });
      }
    });
  }
  const fadePool = [];
  const fadeMat = (i) => fadePool[i] || (fadePool[i] = G.makeMat({ rim: 0.2, detail: G.T.dStroke, detailScale: 0.62, detailStrength: 0.2, wind: 1, transparent: true }));
  const trunkPool = [];      // 줄기도 함께 비친다 (가지가 얼굴을 가리지 않게). 잎보다는 덜 비치게 해서 나무가 서 있는 것은 알아볼 수 있게 한다
  const trunkMat = (i) => trunkPool[i] || (trunkPool[i] = G.makeMat({ rim: 0.16, detail: G.T.dStroke, detailScale: 1.05, detailStrength: 0.15, transparent: true }));
  // 카메라(cx, cy, cz)에서 한 점(bx, by, bz)을 보는 시선이 나무 tr 의 수관을 지나는가.
  // 수관을 타원체로 보고 재되, 가장자리로 삐져나온 넓적한 잎판까지 덮도록 넉넉하게 잡는다. oy = 수관 가운데 높이
  function canopyHides(tr, oy, cx, cy, cz, bx, by, bz) {
    const s = tr.scale, pine = tr.kind === 'pine';
    const rh = tr.def.radius * s + (pine ? 0.25 : 0.5), rv = (pine ? 1.85 : 1.3) * s + 0.15;
    // 수관이 반지름 1 인 공이 되는 좌표로 옮겨, 공 가운데에서 시선(선분)까지의 가장 가까운 거리를 본다
    const ax = (cx - tr.x) / rh, ay = (cy - oy) / rv, az = (cz - tr.z) / rh;
    const dx = (bx - tr.x) / rh - ax, dy = (by - oy) / rv - ay, dz = (bz - tr.z) / rh - az;
    const dd = dx * dx + dy * dy + dz * dz;
    if (dd < 1e-6) return false;
    let t = -(ax * dx + ay * dy + az * dz) / dd;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
    return px * px + py * py + pz * pz < 1;
  }
  const _np = new THREE.Vector3(), seenNpcs = [];
  // 이 나무(밑동 높이 baseY)의 잎이 주인공이나 화면 안의 이웃을 가리는가: 머리 · 몸통 · 발로 가는 시선을 본다
  function hidesSomeone(tr, baseY, cp) {
    const oy = baseY + tr.def.cy * tr.scale;
    if (canopyHides(tr, oy, cp.x, cp.y, cp.z, P.x, P.y + 1.2, P.z) || canopyHides(tr, oy, cp.x, cp.y, cp.z, P.x, P.y + 0.65, P.z) || canopyHides(tr, oy, cp.x, cp.y, cp.z, P.x, P.y + 0.12, P.z)) return true;
    for (const n of seenNpcs) {
      const h = (n.actor && n.actor.height) || 1.28;
      if (canopyHides(tr, oy, cp.x, cp.y, cp.z, n.x, n.y + h * 0.92, n.z) || canopyHides(tr, oy, cp.x, cp.y, cp.z, n.x, n.y + h * 0.45, n.z) || canopyHides(tr, oy, cp.x, cp.y, cp.z, n.x, n.y + 0.12, n.z)) return true;
    }
    return false;
  }
  // 배경 나무(풀밭 가장자리 · 언덕의 나무는 한 묶음으로 그린다)를 한 그루만 따로 떼어 내고, 다시 묶음으로 돌려놓기
  const _zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  function liftTree(tr) {
    const place = (m) => { m.position.set(tr.x, tr.y, tr.z); m.rotation.y = tr.yaw; m.scale.setScalar(tr.scale); G.scene.add(m); return m; };
    tr.mesh = place(G.mesh(tr.def.canopy, G.M.leaf));
    if (tr.imT) tr.meshT = place(G.mesh(tr.def.trunk, G.M.std));
    if (!tr.m0) { tr.m0 = new THREE.Matrix4(); tr.im.getMatrixAt(tr.i, tr.m0); }
    for (const im of [tr.im, tr.imT]) if (im) { im.setMatrixAt(tr.i, _zeroM); im.instanceMatrix.needsUpdate = true; }
  }
  function dropTree(tr) {
    G.scene.remove(tr.mesh); tr.mesh = null; tr.fade = 0;
    if (tr.meshT) { G.scene.remove(tr.meshT); tr.meshT = null; }
    for (const im of [tr.im, tr.imT]) if (im) { im.setMatrixAt(tr.i, tr.m0); im.instanceMatrix.needsUpdate = true; }
  }
  const FADE_TO = 0.16, TRUNK_TO = 0.3, FADE_MAX = 16;       // 비칠 때의 불투명도(잎 · 줄기), 한 번에 비치게 할 수 있는 나무 수
  // 비쳐 보이는 나무는 물(renderOrder 1)보다 뒤에 그린다: 먼저 그리면 반투명 잎이 깊이를 남겨 그 뒤의 물이 통째로 빠진다
  // (카메라가 바다 쪽을 볼 때 — 바닷가 손님 장면 — 앞의 나무 너머로 물이 사라지고 바닥 모래가 보이던 문제)
  const FADE_ORDER = 2;
  function fadeOrder(mesh, on) {
    if (on) { if (mesh.userData.ro0 === undefined) mesh.userData.ro0 = mesh.renderOrder; mesh.renderOrder = Math.max(mesh.userData.ro0, FADE_ORDER); }
    else if (mesh.userData.ro0 !== undefined) mesh.renderOrder = mesh.userData.ro0;
  }
  function updateTrees(dt) {
    let used = 0;
    const canFade = !GM.indoor && GM.state !== 'title';
    // 화면 안에 들어온 이웃: 이들을 가리는 나무도 주인공 때처럼 비쳐 보이게 한다
    seenNpcs.length = 0;
    if (canFade && GM.npcs) for (const n of GM.npcs) {
      if (!n.root || !n.root.visible) continue;
      _np.set(n.x, n.y + 0.7, n.z).project(G.camera);
      if (_np.z < 1 && Math.abs(_np.x) < 1.06 && Math.abs(_np.y) < 1.1) seenNpcs.push(n);
    }
    const cp = G.camera.position;
    // 카메라와 주인공 사이에 선 나무(주인공 앞쪽으로 8 안)는 가리지 않아도 미리 비쳐 보이게 한다
    const fx = cam.focus ? (P.x + cam.focus.x) / 2 : P.x, fz = cam.focus ? Math.min(P.z, cam.focus.z) : P.z, wide = cam.focus ? 1.6 : 0.5;
    // 카메라 쪽 방향(땅 위): 보통은 남쪽(+z)이지만 장면 연출(cam.yawWant)로 돌아가 있을 수 있다
    let ux = cp.x - fx, uz = cp.z - fz;
    const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    const inFront = (tr) => { const ax = tr.x - fx, az = tr.z - fz, along = ax * ux + az * uz, side = Math.abs(ax * uz - az * ux); return along > 0.3 && along < 8 && side < tr.def.radius * tr.scale + wide; };
    for (const tr of GM.trees) {
      const want = canFade && (inFront(tr) || hidesSomeone(tr, tr.obj.position.y, cp)) ? 1 : 0;
      tr.fade = damp(tr.fade, want, 9, dt);
      // 타이틀 화면에서는 집과 카메라 사이를 가리는 나무를 잠시 치운다
      tr.obj.visible = GM.state !== 'title' || !(tr.z > cam.t.z + 1.5 && Math.abs(tr.x - cam.t.x) < 8.5);
      if (tr.fade > 0.02 && used < FADE_MAX) {
        const k = used++, m = fadeMat(k), tm = trunkMat(k);
        m.opacity = lerp(1, FADE_TO, tr.fade); tm.opacity = lerp(1, TRUNK_TO, tr.fade);
        if (tr.canopyMesh.material !== m) { tr.canopyMesh.material = m; fadeOrder(tr.canopyMesh, true); }
        if (tr.trunkMesh && tr.trunkMesh.material !== tm) { tr.trunkMesh.material = tm; fadeOrder(tr.trunkMesh, true); }
      } else {
        if (tr.canopyMesh.material !== G.M.leaf) { tr.canopyMesh.material = G.M.leaf; fadeOrder(tr.canopyMesh, false); }
        if (tr.trunkMesh && tr.trunkMesh.material !== G.M.std) { tr.trunkMesh.material = G.M.std; fadeOrder(tr.trunkMesh, false); }
      }
      if (tr.shake > 0) {
        tr.shake = Math.max(0, tr.shake - dt * 1.25);
        const k = tr.shake * tr.shake;
        tr.canopy.rotation.z = Math.sin(tr.shake * 26) * 0.09 * k; tr.canopy.rotation.x = Math.cos(tr.shake * 21) * 0.06 * k;
      }
      const fruitShow = tr.fade < 0.55;                         // 잎이 비쳐 보일 때는 열매도 숨긴다 (안 그러면 열매만 공중에 떠 보인다)
      for (const f of tr.fruits) if (!f.on) {
        f.t -= dt;
        if (f.t <= 0) { f.on = true; f.mesh.visible = fruitShow; f.grow = 0; }
      } else {
        if (f.mesh.visible !== fruitShow) f.mesh.visible = fruitShow;
        if (f.grow !== undefined && f.grow < 1) { f.grow = Math.min(1, f.grow + dt * 0.8); f.mesh.scale.setScalar(1.35 * G.ease.outBack(f.grow)); }
      }
    }
    // 배경 나무도 주인공이나 이웃을 가리면 똑같이 비쳐 보이게 한다 (가까이 있는 것만 본다)
    for (const tr of PR.sceneTrees || []) {
      let want = 0;
      if (canFade) { const ax = tr.x - cam.t.x, az = tr.z - cam.t.z; if (ax * ax + az * az < 900 && (inFront(tr) || hidesSomeone(tr, tr.y, cp))) want = 1; }
      if (!want && !tr.mesh) continue;
      tr.fade = damp(tr.fade, want, 9, dt);
      if (tr.fade > 0.02 && used < FADE_MAX) {
        if (!tr.mesh) liftTree(tr);
        const k = used++, m = fadeMat(k), tm = trunkMat(k);
        m.opacity = lerp(1, FADE_TO, tr.fade); tm.opacity = lerp(1, TRUNK_TO, tr.fade);
        if (tr.mesh.material !== m) { tr.mesh.material = m; fadeOrder(tr.mesh, true); }
        if (tr.meshT && tr.meshT.material !== tm) { tr.meshT.material = tm; fadeOrder(tr.meshT, true); }
      } else if (tr.mesh) dropTree(tr);
    }
  }

  /* ------------------------------------------------------------ 꽃 */
  function setFlowerMesh(f) {
    const hex = IT.flowerColors[f.sp][f.ci % IT.flowerColors[f.sp].length];
    const g = IT.flowerGeo(f.sp, hex, f.stage);
    if (!f.mesh) { f.mesh = G.mesh(g, G.M.plant); f.mesh.position.set(f.x, W.heightAt(f.x, f.z) - 0.01, f.z); f.mesh.rotation.y = f.rot; f.mesh.scale.setScalar(1.55); G.scene.add(f.mesh); }
    else f.mesh.geometry = g;
  }
  GM.addFlower = function (x, z, sp, ci, stage) {
    const f = { x, z, sp, ci, stage: stage === undefined ? 2 : stage, t: 0, wet: 0, rot: (R() - 0.5) * 0.8 };
    setFlowerMesh(f); GM.flowers.push(f);
    return f;
  };
  function buildFlowers() {
    const r = G.rng(4242), L = W.L, sps = ['daisy', 'tulip', 'bell'];
    const free = (x, z) => W.isMeadow(x, z) && !W.blocked(x, z, 0.35) && !GM.flowers.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < 0.36);
    const cluster = (cx, cz, n, rad, sp) => { for (let i = 0, t = 0; i < n && t < n * 12; t++) { const a = r() * TAU, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (!free(x, z)) continue; GM.addFlower(x, z, sp || sps[Math.floor(r() * 3)], Math.floor(r() * 5)); i++; } };
    const h1 = PR.local(L.home, -4.6, 3.6), h2 = PR.local(L.home, 3.4, 4.2), c1 = PR.local(L.cabin, -2.6, 3.4), c2 = PR.local(L.cabin, 2.8, 3.2);
    cluster(h1.x, h1.z, 7, 1.4); cluster(h2.x, h2.z, 5, 1.1, 'tulip');
    cluster(c1.x, c1.z, 8, 1.5); cluster(c2.x, c2.z, 7, 1.4);
    cluster(L.plaza.x - 4.6, L.plaza.z + 3.6, 6, 1.3, 'daisy'); cluster(L.plaza.x + 4.9, L.plaza.z - 3.4, 6, 1.3, 'bell');
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) { const x = L.mill.x - 5.8 + i * 0.85, z = L.mill.z + 4.6 + row * 0.9; if (free(x, z)) GM.addFlower(x, z, 'tulip', row); }
    for (let i = 0; i < 9; i++) { const x = (r() - 0.5) * 58, z = (r() - 0.5) * 40 + 2; if (W.isMeadow(x, z)) cluster(x, z, 3 + Math.floor(r() * 3), 1.2, r() < 0.5 ? 'daisy' : 'bell'); }
  }
  function pickFlower(f) {
    GM.faceTo(f.x, f.z);
    P.actor.play('pickup'); GM.lock(0.55);
    GM.after(0.3, () => { if (f.stage !== 2) return; if (!GM.give(f.sp, 1, '땄다')) return; f.stage = 1; f.t = 80; setFlowerMesh(f); G.fx.burst('petal', f.x, W.heightAt(f.x, f.z) + 0.4, f.z, 4, { color: IT.flowerColors[f.sp][f.ci % IT.flowerColors[f.sp].length] }); });
  }
  GM.plantFlower = function () {
    const q = GM.front(0.9);
    if (GM.indoor || !W.isMeadow(q.x, q.z) || W.blocked(q.x, q.z, 0.3) || GM.flowers.some((f) => (f.x - q.x) ** 2 + (f.z - q.z) ** 2 < 0.3)) { UI.toast('여기는 심을 수 없어요.'); snd('nope'); return; }
    if (!GM.remove('seed', 1)) return;
    P.actor.play('plant'); GM.lock(0.8);
    GM.after(0.4, () => { const sps = ['daisy', 'tulip', 'bell']; const f = GM.addFlower(q.x, q.z, sps[Math.floor(R() * 3)], Math.floor(R() * 5), 0); f.t = 40; snd('plant'); UI.toast('꽃씨를 심었다! 물을 주면 빨리 자라요.', 'seed'); });
  };
  function updateFlowers(dt) {
    for (const f of GM.flowers) {
      if (f.wet > 0) f.wet -= dt / 60;
      if (f.stage < 2) { f.t -= dt * (f.wet > 0 ? 2.6 : 1); if (f.t <= 0) { f.stage++; f.t = 60; setFlowerMesh(f); if (GM.dist(f.x, f.z) < 9 && !GM.indoor) G.fx.burst('spark', f.x, W.heightAt(f.x, f.z) + 0.4, f.z, 3); } }
    }
  }
  GM.waterAt = function (x, z, rad) {
    let n = 0;
    for (const f of GM.flowers) if ((f.x - x) ** 2 + (f.z - z) ** 2 < rad * rad) { f.wet = 1; n++; }
    return n;
  };

  /* ------------------------------------------------------------ 주울 것 (조약돌·조개·버섯·깃털): 날마다 다시 생긴다 */
  function spawnFinds() {
    const want = { pebble: 4, shell: 3, mushroom: 4, feather: 2, acorn: 2 };
    for (const d of GM.drops) if (d.find && want[d.id] !== undefined) want[d.id]--;
    for (const id in want) for (let i = 0; i < want[id]; i++) {
      for (let t = 0; t < 200; t++) {
        const x = (R() - 0.5) * 66, z = (R() - 0.5) * 52;
        const h = W.heightAt(x, z), sand = W.maskAt(x, z, 1) > 0.6;
        if (isNaN(W.groundY(x, z)) || W.blocked(x, z, 0.4) || W.onDeck(x, z)) continue;
        if ((id === 'pebble' || id === 'shell') && !(sand && h > W.WL + 0.03)) continue;
        if (id === 'mushroom' && !(W.isMeadow(x, z) && (W.heightAt(x, z - 3) > 0.8 || GM.trees.some((tr) => Math.hypot(tr.x - x, tr.z - z) < 2.2)))) continue;
        if ((id === 'feather' || id === 'acorn') && !W.isMeadow(x, z)) continue;
        if (GM.drops.some((d) => Math.hypot(d.x - x, d.z - z) < 1.5)) continue;
        GM.spawnDrop(id, x, z).find = true;
        break;
      }
    }
  }

  /* ------------------------------------------------------------ 집 안 */
  const ROOM = (GM.room = { items: [], colliders: [], scene: null, info: null });
  GM.inside = null;      // 이웃집 · 텐트 안에 있을 때 그 집 (js/interior.js): 땅 높이 · 부딪힘 · 대상 · 저장 위치 · 빛을 맡는다
  async function buildRoom() {
    const info = (ROOM.info = await IT.room());
    const rs = (ROOM.scene = new THREE.Scene());
    rs.background = new THREE.Color('#9db9cc');
    rs.fog = new THREE.Fog(0x9db9cc, 60, 200);
    ROOM.hemi = new THREE.HemisphereLight(0xfffaf4, 0xdcc8b4, 1.95); rs.add(ROOM.hemi);
    const sun = (ROOM.sun = new THREE.DirectionalLight(0xffeed8, 1.35));
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5; sun.shadow.blurSamples = 12;
    const sc = sun.shadow.camera; sc.left = -8; sc.right = 8; sc.top = 8; sc.bottom = -8; sc.near = 1; sc.far = 40;
    sun.position.set(6.5, 11, 8.5); rs.add(sun); rs.add(sun.target);
    ROOM.lamp = new THREE.PointLight(0xffdcb0, 0, 16, 1.2); ROOM.lamp.position.set(0.4, 3.4, 0.4); rs.add(ROOM.lamp);   // 밤에 켜지는 천장 등
    rs.add(info.group);
  }
  // 실내 빛: 낮에는 창으로 드는 햇빛, 밤에는 바깥 달빛 대신 따뜻한 등불 (사용자: "여기 너무 어두워", 2026-12-11 — 밤 실내가 달빛처럼 어둡고 푸르렀다)
  //   o: { hemi, sun, lamp, hemiI: [낮, 밤], sunI: [낮, 밤], lampI, sky, gnd, sunC } · js/interior.js 의 이웃집 · 텐트도 같이 쓴다
  const _lampSun = new THREE.Color(0xffe2bc), _lampSky = new THREE.Color(0xfff2e2), _lampGnd = new THREE.Color(0xd8bca0);   // 너무 노라면 벽 색(민트 등)이 크림색으로 보인다
  const _rimIn = new THREE.Color(0xffe4c4).multiplyScalar(0.6), _veilIn = new THREE.Color(0x261e32);
  GM.indoorLight = function (o, n) {
    o.hemi.intensity = lerp(o.hemiI[0], o.hemiI[1], n);
    o.hemi.color.setHex(o.sky).lerp(_lampSky, n); o.hemi.groundColor.setHex(o.gnd).lerp(_lampGnd, n);
    o.sun.intensity = lerp(o.sunI[0], o.sunI[1], n); o.sun.color.setHex(o.sunC).lerp(_lampSun, n);
    if (o.lamp) o.lamp.intensity = (o.lampI || 6) * n;
    G.U.uRimColor.value.lerp(_rimIn, n); G.U.uVeil.value.lerp(_veilIn, n);     // 바깥 밤의 푸른 테두리 빛 · 그늘 색이 실내에 들지 않게 (G.env.apply 가 매 프레임 바깥 값으로 되돌린다)
  };
  function roomGroundY(x, z) { const S = ROOM.info.half; return x > -S + 0.34 && x < S - 0.25 && z > -S + 0.34 && z < S - 0.25 ? 0.03 : NaN; }
  GM.groundY = (x, z) => (GM.indoor ? (GM.inside ? GM.inside.groundY(x, z) : roomGroundY(x, z)) : W.groundY(x, z));
  GM.colliders = () => (GM.indoor ? (GM.inside ? GM.inside.colliders : ROOM.colliders) : W.colliders);
  function addRoomItem(id, x, z, rot) {
    const obj = IT.model[id]();
    const g = new THREE.Group(); g.add(obj);
    g.position.set(x, 0.03, z); g.rotation.y = rot;
    ROOM.scene.add(g);
    const sz = IT.furnSize[id], turned = Math.abs(Math.sin(rot)) > 0.7;
    const col = { t: 1, x, z, hw: (turned ? sz[1] : sz[0]) / 2 - 0.08, hd: (turned ? sz[0] : sz[1]) / 2 - 0.08, c: 1, s: 0 };
    ROOM.colliders.push(col);
    const it = { id, x, z, rot, obj: g, col };
    ROOM.items.push(it);
    return it;
  }
  function removeRoomItem(it) { ROOM.scene.remove(it.obj); ROOM.items.splice(ROOM.items.indexOf(it), 1); ROOM.colliders.splice(ROOM.colliders.indexOf(it.col), 1); }
  // 가구의 바닥 네모(가운데 x·z, 반너비 hw, 반깊이 hd)를 놓을 수 있는가: 방 안이고, 주인공 · 다른 가구 · 문으로 들어서는 자리를 막지 않아야 한다
  function furnFits(x, z, hw, hd) {
    const S = ROOM.info.half;
    if (x - hw < -S + 0.3 - 1e-6 || x + hw > S - 0.2 + 1e-6 || z - hd < -S + 0.3 - 1e-6 || z + hd > S - 0.2 + 1e-6) return false;
    const px = Math.max(Math.abs(P.x - x) - hw, 0), pz = Math.max(Math.abs(P.z - z) - hd, 0);
    if (px * px + pz * pz < 0.42 * 0.42) return false;
    const sp = ROOM.info.spawn;
    if (Math.abs(sp.x - x) < hw + 0.55 && Math.abs(sp.z - z) < hd + 0.5) return false;
    for (const it of ROOM.items) if (Math.abs(it.col.x - x) < it.col.hw + hw + 0.1 && Math.abs(it.col.z - z) < it.col.hd + hd + 0.1) return false;
    return true;
  }
  GM.placeFurniture = function (id) {
    if (!GM.indoor || GM.inside) return;
    const S = ROOM.info.half, sz = IT.furnSize[id];
    const rot0 = Math.round((P.yaw + Math.PI) / (Math.PI / 2)) * (Math.PI / 2);
    const want = GM.front(Math.max(sz[0], sz[1]) / 2 + 0.7);
    // 주인공 앞이 가장 좋지만, 벽 앞처럼 자리가 안 나면 방 안에서 그곳과 가장 가까운 빈자리를 찾아 놓는다 (돌려야 들어가면 돌려서)
    let best = null;
    for (const rot of [rot0, rot0 + Math.PI / 2]) {
      const turned = Math.abs(Math.sin(rot)) > 0.7, hw = (turned ? sz[1] : sz[0]) / 2, hd = (turned ? sz[0] : sz[1]) / 2;
      for (let x = -S + 0.3 + hw; x <= S - 0.2 - hw + 1e-6; x += 0.2) for (let z = -S + 0.3 + hd; z <= S - 0.2 - hd + 1e-6; z += 0.2) {
        if (!furnFits(x, z, hw, hd)) continue;
        const d = Math.hypot(x - want.x, z - want.z) + (rot === rot0 ? 0 : 0.6);
        if (!best || d < best.d) best = { x, z, rot, d };
      }
      if (best && best.d < 1.2) break;
    }
    if (!best) { UI.toast('방에 놓을 자리가 없어요. 가구를 조금 치운 뒤 다시 해 보세요.'); snd('nope'); return; }
    if (!GM.remove(id, 1)) return;
    const x = best.x, z = best.z;
    addRoomItem(id, x, z, best.rot);
    snd('thud'); G.fx.burst('dust', x, 0.1, z, 6);
    UI.toast(josa(IT.defs[id].name, '을', '를') + ' 놓았다!', id);
    GM.save();
  };
  function furnitureMenu(it) {
    const d = IT.defs[it.id];
    const choices = [];
    if (it.id === 'f_bed') choices.push({ label: '잠자기 (아침까지)', fn: () => GM.sleep() });
    if (it.id === 'f_wardrobe') choices.push({ label: '옷 갈아입기', fn: () => UI.openLook() });
    choices.push({ label: '돌리기', fn: () => { it.rot += Math.PI / 2; it.obj.rotation.y = it.rot; const t = it.col.hw; it.col.hw = it.col.hd; it.col.hd = t; snd('tick'); GM.save(); } });
    choices.push({ label: '가방에 넣기', fn: () => { if (!GM.add(it.id, 1)) { UI.toast('가방이 가득 찼어요!'); return; } removeRoomItem(it); snd('pop'); UI.toast(josa(d.name, '을', '를') + ' 가방에 넣었다.', it.id); GM.save(); } });
    choices.push({ label: '그만두기' });
    UI.dialog.start({ lines: [d.name + '. ' + d.desc], choices });
  }
  GM.sleep = async function () {
    GM.state = 'cut';
    snd('sleep');
    await UI.fade(true);
    if (G.env.hour >= 7) G.env.day++;   // 자정이 지나 이미 날이 바뀌었으면 그대로
    G.env.hour = 7; G.env.apply();
    GM.onNewDay();
    await new Promise((r) => setTimeout(r, 700));
    await UI.fade(false);
    GM.state = 'play';
    snd('morning');
    UI.toast(G.env.day + '일째 아침이 밝았어요!');
    GM.save();
  };
  GM.enterHome = async function () {
    if (GM.state !== 'play') return;
    GM.state = 'cut'; snd('door');
    await UI.fade(true);
    GM.indoor = true;
    G.setScene(ROOM.scene);
    ROOM.scene.add(P.root);
    const sp = ROOM.info.spawn;
    P.x = sp.x; P.z = sp.z; P.y = 0.03; P.yaw = Math.PI / 2; P.vx = P.vz = 0;
    snapCamera();
    await UI.fade(false);
    GM.state = 'play';
    if (!GM.flags.roomTip) { GM.flags.roomTip = 1; UI.toast('가방(I)에서 가구를 골라 방에 놓아 보세요.', 'f_bed', true); }
  };
  GM.leaveHome = async function () {
    if (GM.state !== 'play') return;
    GM.state = 'cut'; snd('door');
    await UI.fade(true);
    GM.indoor = false;
    G.setScene(G.scene);
    G.scene.add(P.root);
    const o = PR.refs.homeOut;
    P.x = o.x; P.z = o.z; P.y = W.heightAt(o.x, o.z); P.yaw = W.L.home.yaw; P.vx = P.vz = 0;
    snapCamera();
    await UI.fade(false);
    GM.state = 'play';
    GM.save();
  };

  /* ------------------------------------------------------------ 상호작용 대상 모으기 */
  function collectTargets(out) {
    if (GM.indoor && GM.inside) { GM.inside.targets(out); return; }   // 이웃집 · 텐트 안 (js/interior.js)
    if (GM.indoor) {
      const d = ROOM.info.door;
      out.push({ x: d.x, z: d.z, r: 0.5, h: 1.6, label: '밖으로 나가기', act: () => GM.leaveHome() });
      for (const it of ROOM.items) out.push({ x: it.x, z: it.z, r: Math.max(IT.furnSize[it.id][0], IT.furnSize[it.id][1]) / 2, h: 1.3, label: it.id === 'f_bed' ? '침대' : IT.defs[it.id].name, act: () => furnitureMenu(it) });
      return;
    }
    const hd = PR.refs.homeDoor;
    out.push({ x: hd.x, z: hd.z, r: 0.7, h: 1.9, label: '집에 들어가기', act: () => GM.enterHome() });
    for (const tr of GM.trees) if (GM.dist(tr.x, tr.z) < 3) out.push({ x: tr.x, z: tr.z, r: 0.5 * tr.scale, h: 2.0, label: '나무 흔들기', act: () => shakeTree(tr), pri: 0.5 });
    for (const d of GM.drops) if (!d.falling && d.scene === G.scene && GM.dist(d.x, d.z) < 2.5) out.push({ x: d.x, z: d.z, r: 0.1, h: 0.75, label: josa(IT.defs[d.id].name, '을', '를').slice(-1) === '을' ? IT.defs[d.id].name + ' 줍기' : IT.defs[d.id].name + ' 줍기', act: () => pickUp(d), pri: -0.3 });
    for (const f of GM.flowers) if (f.stage === 2 && GM.dist(f.x, f.z) < 2) out.push({ x: f.x, z: f.z, r: 0.05, h: 0.9, label: IT.defs[f.sp].name + ' 따기', act: () => pickFlower(f), pri: 0.1 });
    for (const s of GM.systems) if (s.targets) s.targets(out);
  }
  let target = null;
  function pickTarget() {
    const list = [];
    collectTargets(list);
    const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
    let best = null, bs = 1e9;
    for (const t of list) {
      const dx = t.x - P.x, dz = t.z - P.z, d = Math.hypot(dx, dz), e = d - (t.r || 0);
      if (e > 1.15) continue;
      const c = d > 0.05 ? (dx * fx + dz * fz) / d : 1;
      if (c < 0.15 && e > 0.35) continue;
      const s = e + (1 - c) * 0.9 + (t.pri || 0);
      if (s < bs) { bs = s; best = t; }
    }
    return best;
  }

  /* ------------------------------------------------------------ 입력 */
  GM.canOpenMenu = () => GM.state === 'play' && P.lock <= 0 && !UI.dialog.open && !GM.fishing;
  GM.onMenuClosed = () => { if (cam.look) GM.lookMode(false); };
  GM.lookMode = (on) => { cam.look = on; if (on) P.yawTarget = cam.yaw + 0.25; };
  GM.onWheel = (d) => { if (GM.state === 'play') cam.zoomT = clamp((cam.zoomT || 1) * (1 + d * 0.1), 0.6, 1.6); };
  GM.onKey = function (code) {
    G.audio.init();
    if (GM.state === 'title') return;
    if (UI.dialog.open) { UI.dialog.key(code); return; }
    if (UI.modal) { if (code === 'Escape' || code === 'KeyI' || code === 'KeyC' || code === 'KeyH' || code === 'KeyL' || code === 'Tab') UI.closeModal(); return; }
    if (GM.state !== 'play') return;
    for (const s of GM.systems) if (s.onKey && s.onKey(code)) return;
    if (code === 'KeyM') { GM.toggleSound(); return; }
    if (P.lock > 0) return;
    if (code === 'KeyE' || code === 'Enter') { if (target) target.act(); }
    else if (code === 'Space') useTool();
    else if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3' || code === 'Digit4') GM.setTool(+code.slice(5) - 1);
    else if (code === 'KeyQ') GM.setTool((GM.tool + 3) % 4);
    else if (code === 'KeyR') GM.setTool((GM.tool + 1) % 4);
    else if (code === 'KeyI' || code === 'Tab') UI.openBag();
    else if (code === 'KeyC') UI.openBook();
    else if (code === 'KeyH') UI.openPanel('p-help');
    else if (code === 'KeyL') UI.openLook();
  };
  function useTool() {
    if (GM.tool === 0) { if (target) target.act(); return; }
    for (const s of GM.systems) if (s.useTool && s.useTool(GM.tool)) return;
    if (GM.tool === 3) {    // 물뿌리개 (텃밭은 farm 시스템이 먼저 처리)
      const q = GM.front(1.0);
      P.actor.play('water'); GM.toolAnim('water'); GM.lock(1.15);
      GM.after(0.35, () => { snd('water'); G.fx.burst('drop', q.x, P.y + 0.75, q.z, 14, { vx: Math.sin(P.yaw) * 0.8, vz: Math.cos(P.yaw) * 0.8 }); const n = GM.indoor ? 0 : GM.waterAt(q.x, q.z, 1.25); for (const s of GM.systems) if (s.water) s.water(q.x, q.z, 1.5); if (n) G.fx.burst('spark', q.x, P.y + 0.4, q.z, 4, { color: 0xbfeeff }); });
    }
  }

  /* ------------------------------------------------------------ 마우스: 왼쪽 = 누른 곳으로 걷기, 오른쪽 = 도구 쓰기 */
  // (사용자: "마우스 좌 클릭을 이동으로 하고 우클릭을 잠자리채 같은 액션으로 하자", 2026-12-11 — 전에는 반대였다)
  // nav: 마우스로 정한 갈 곳. tree 가 있으면 그 나무 앞에서 멈추고 흔든다.
  // 왼쪽 버튼을 누른 채 끌거나(또는 잠깐 누르고 있으면) 커서가 가리키는 곳을 계속 따라 걷는다(follow)
  const MB_MOVE = 0, MB_ACT = 2;                 // 걷기 · 도구 버튼 (0 왼쪽, 2 오른쪽)
  const nav = (GM.nav = { on: false, x: 0, z: 0, tree: null, best: 1e9, stall: 0, indoor: false, hold: false, follow: false, t: 0, sx: 0, sy: 0, x0: 0, y0: 0 });
  const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2();
  function aim(cx, cy) {
    const r = G.renderer.domElement.getBoundingClientRect();
    _ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    _ray.setFromCamera(_ndc, G.camera);
    return _ray;
  }
  // 커서 아래의 땅 (집 안이면 마루, 물 위면 물낯). 땅 높이가 곳마다 달라서 몇 번 고쳐 가며 맞춘다. t = 카메라에서의 거리
  function groundAt(ray) {
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y > -0.03) return null;
    let h = GM.indoor ? 0.03 : P.y, x = o.x, z = o.z, t = 0;
    for (let i = 0; i < 6; i++) {
      t = (h - o.y) / d.y;
      if (t < 0) return null;
      x = o.x + d.x * t; z = o.z + d.z * t;
      h = GM.indoor ? 0.03 : Math.max(W.heightAt(x, z), W.WL);
    }
    return { x, z, t };
  }
  // 커서 아래의 흔들 수 있는 나무 (땅보다 앞에 있을 때만, 비쳐 보이게 해 둔 나무는 빼고)
  function treeAt(ray, g) {
    if (GM.indoor) return null;
    const objs = [];
    for (const tr of GM.trees) if (tr.obj.visible && tr.fade < 0.5 && Math.abs(tr.x - P.x) < 40 && Math.abs(tr.z - P.z) < 40) objs.push(tr.obj);
    const hit = ray.intersectObjects(objs, true)[0];
    if (!hit || (g && g.t < hit.distance)) return null;
    let o = hit.object;
    while (o && objs.indexOf(o) < 0) o = o.parent;
    return GM.trees.find((t) => t.obj === o) || null;
  }
  // 누른 곳 표시 (땅에 잠깐 퍼지는 동그라미)
  let mark = null;
  function clickMark(x, z) {
    if (!mark) {
      mark = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.23, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff3d2, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      mark.renderOrder = 4; mark.userData.t = 1;
    }
    const sc = G.activeScene || G.scene;
    if (mark.parent !== sc) sc.add(mark);
    mark.position.set(x, (GM.indoor ? 0.03 : Math.max(W.heightAt(x, z), W.WL)) + 0.04, z);
    mark.userData.t = 0;
  }
  function goTo(x, z, tree) {
    nav.on = true; nav.x = x; nav.z = z; nav.tree = tree || null; nav.best = 1e9; nav.stall = 0; nav.indoor = GM.indoor;
    if (!tree) clickMark(x, z);
  }
  function arrive() {
    const tr = nav.tree;
    nav.on = false; nav.tree = null;
    if (tr) { P.yaw = Math.atan2(tr.x - P.x, tr.z - P.z); P.yawTarget = undefined; shakeTree(tr); }
  }
  GM.onMouse = function (btn, cx, cy, kind) {
    if (kind === 'move') {
      nav.sx = cx; nav.sy = cy;
      if (nav.hold && !nav.follow && Math.hypot(cx - nav.x0, cy - nav.y0) > 12) nav.follow = true;
      return;
    }
    if (kind === 'up') { if (btn === MB_MOVE) { nav.hold = false; nav.follow = false; } return; }
    if (GM.state !== 'play') return;
    G.audio.init();
    if (UI.dialog.open) { if (btn === MB_MOVE || btn === MB_ACT) UI.dialog.key('Space'); return; }   // 대화 중: 어느 버튼이든 다음 대사
    if (UI.modal) return;
    const ray = aim(cx, cy), g = groundAt(ray);
    if (btn === MB_MOVE) {                                                        // 왼쪽: 걷기 (나무를 누르면 다가가서 흔든다)
      if (GM.fishing) return;
      nav.hold = true; nav.follow = false; nav.t = 0; nav.sx = nav.x0 = cx; nav.sy = nav.y0 = cy;
      const tr = treeAt(ray, g);
      if (tr) goTo(tr.x, tr.z, tr); else if (g) goTo(g.x, g.z, null);
      return;
    }
    if (btn !== MB_ACT) return;
    if (GM.fishing) { GM.onKey('Space'); return; }                               // 오른쪽: 도구 (낚시 중이면 당기기)
    if (P.lock > 0) return;
    if (GM.tool === 0) {                                                          // 빈손: 나무를 누르면 다가가서 흔들고, 아니면 앞에 있는 것과 (E 와 같다)
      const tr = treeAt(ray, g);
      if (tr) { goTo(tr.x, tr.z, tr); return; }
      GM.onKey('Space');
      return;
    }
    if (g && Math.hypot(g.x - P.x, g.z - P.z) > 0.4) { P.yaw = Math.atan2(g.x - P.x, g.z - P.z); P.yawTarget = undefined; }   // 누른 쪽을 보고 쓴다
    nav.on = false;
    GM.onKey('Space');
  };
  function updateNav(dt) {
    if (mark && mark.userData.t < 1) { const t = (mark.userData.t = Math.min(1, mark.userData.t + dt / 0.5)); mark.scale.setScalar(0.7 + t * 0.9); mark.material.opacity = 0.9 * (1 - t); }
    if (!nav.hold) return;
    nav.t += dt;
    if (!nav.follow && !nav.tree && nav.t > 0.35) nav.follow = true;               // 누르고 있으면 커서를 따라 계속 걷는다
    if (!nav.follow || GM.state !== 'play' || UI.dialog.open || UI.modal || GM.fishing) return;
    const g = groundAt(aim(nav.sx, nav.sy));
    if (g) { nav.on = true; nav.x = g.x; nav.z = g.z; nav.tree = null; nav.best = 1e9; nav.stall = 0; nav.indoor = GM.indoor; }
  }

  /* ------------------------------------------------------------ 주인공 이동 */
  const _q = { x: 0, z: 0 };
  // 모닥불에 너무 가까이 가면 "앗 뜨거!" 하고 불 쪽을 본 채 뒤로 폴짝 물러난다 (사용자 요청 2026-12-11)
  const HOT_R = 1.25;                                    // 불 가운데에서 이만큼 안으로 들어오면 (불을 막는 원은 0.62)
  const HOT_V = 5.2, HOT_T = 0.45;                       // 물러나는 처음 빠르기(m/s) · 시간(초) — 약 1 m 물러난다
  let hotCd = 0, hotT = 0, hotX = 0, hotZ = 0;
  function hotPush(dt) {
    hotCd -= dt;
    if (hotT > 0) { hotT -= dt; const sp = HOT_V * Math.max(0, hotT / HOT_T); return [hotX * sp, hotZ * sp]; }   // 점점 느려지며 물러난다
    if (GM.indoor || GM.state !== 'play' || hotCd > 0 || UI.dialog.open || UI.modal || GM.fishing || !W.L.camp) return null;
    const fx = W.L.camp.x + 1.3, fz = W.L.camp.z + 0.8, dx = P.x - fx, dz = P.z - fz, d = Math.hypot(dx, dz);
    if (d > HOT_R || d < 1e-3) return null;
    if (P.speed > 0.3 && P.vx * dx + P.vz * dz > 0) return null;              // 불에서 멀어지는 중이면 그대로 둔다
    hotCd = 2.5; hotT = HOT_T; hotX = dx / d; hotZ = dz / d;
    P.lock = Math.max(P.lock, HOT_T + 0.2);
    if (nav.on) { nav.on = false; nav.tree = null; }
    P.yawTarget = Math.atan2(-hotX, -hotZ);                                    // 불 쪽을 바라본 채로
    G.fx.burst('spark', fx, W.heightAt(fx, fz) + 0.6, fz, 7, { color: 0xffb060 });
    snd('whoosh');
    if (G.chatter && G.chatter.ouch) G.chatter.ouch();
    return [hotX * HOT_V, hotZ * HOT_V];
  }
  function updatePlayer(dt) {
    const k = G.input.keys, j = G.input.joy;
    const free = GM.state === 'play' && P.lock <= 0 && !UI.dialog.open && !UI.modal && !GM.fishing;
    let ix = 0, iy = 0;
    if (free) {
      ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + j.x;
      iy = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - j.y;
    }
    // 키보드 · 조이스틱으로 움직이거나, 집을 드나들었으면 마우스로 정한 갈 곳은 그만둔다
    if (nav.on && (ix || iy || nav.indoor !== GM.indoor)) { nav.on = false; nav.tree = null; }
    let len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; len = 1; }
    const run = k.ShiftLeft || k.ShiftRight || (G.input.touch && len > 0.92);
    const maxS = (run ? 5.5 : 3.3) * (GM.indoor ? 0.8 : 1);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    let tvx = (cy * ix - sy * iy) * maxS, tvz = (-sy * ix - cy * iy) * maxS, steer = len;
    if (free && nav.on && !len) {                                     // 마우스로 정한 곳으로 걷는다 (Shift 를 누르고 있으면 달린다)
      const dx = nav.x - P.x, dz = nav.z - P.z, d = Math.hypot(dx, dz);
      const stopAt = nav.tree ? 0.46 * nav.tree.scale + 0.62 : 0.1;  // 나무는 흔들 수 있는 거리에서 멈춘다
      if (d <= stopAt) arrive();
      else {
        if (d < nav.best - 0.01) { nav.best = d; nav.stall = 0; }
        else if ((nav.stall += dt) > 0.5) { if (nav.tree && d < stopAt + 1.1) arrive(); else nav.on = false; }   // 막혀서 더 못 다가간다
        if (nav.on) { const sp = maxS * Math.min(1, 0.35 + d * 0.9); tvx = (dx / d) * sp; tvz = (dz / d) * sp; steer = 1; }
      }
    }
    const hp = hotPush(dt);
    if (hp) { tvx = hp[0]; tvz = hp[1]; steer = 0; }
    P.vx = damp(P.vx, tvx, 13, dt); P.vz = damp(P.vz, tvz, 13, dt);
    P.speed = Math.hypot(P.vx, P.vz);
    if (P.speed > 0.03) {
      _q.x = P.x + P.vx * dt; _q.z = P.z + P.vz * dt;
      W.resolve(_q, 0.3, GM.colliders());
      let gy = GM.groundY(_q.x, _q.z);
      if (isNaN(gy)) { gy = GM.groundY(_q.x, P.z); if (!isNaN(gy)) _q.z = P.z; else { gy = GM.groundY(P.x, _q.z); if (!isNaN(gy)) _q.x = P.x; } }
      if (!isNaN(gy)) { P.x = _q.x; P.z = _q.z; }
      if (steer > 0.1) P.yawTarget = Math.atan2(P.vx, P.vz);
      P.stepD += P.speed * dt;
      const stride = run ? 1.2 : 0.82;
      if (P.stepD > stride) {
        P.stepD = 0;
        const surf = GM.indoor ? 'wood' : W.surfaceAt(P.x, P.z);
        snd('step', { surface: surf });
        if (P.speed > 4.2 && !GM.indoor) G.fx.burst('dust', P.x, P.y, P.z, 1, { color: surf === 'grass' ? 0xdfe8c0 : 0xf0e2c8 });
        if (!GM.indoor && W.heightAt(P.x, P.z) < W.WL + 0.02) G.fx.burst('splash', P.x, W.WL + 0.05, P.z, 3);
      }
    }
    if (P.yawTarget !== undefined) { P.yaw = G.dampAngle(P.yaw, P.yawTarget, 14, dt); if (Math.abs(G.angDiff(P.yaw, P.yawTarget)) < 0.01) P.yawTarget = undefined; }
    const gy0 = GM.groundY(P.x, P.z);
    if (!isNaN(gy0)) P.y = damp(P.y, gy0, 18, dt);
    P.actor.setMotion(P.speed > 4.3 ? 'run' : P.speed > 0.45 ? 'walk' : 'idle');
    P.actor.update(dt);
    P.root.position.set(P.x, P.y, P.z);
    P.root.rotation.y = P.yaw;
  }

  /* ------------------------------------------------------------ 손에 든 도구의 기울기 */
  const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
  const toolPose = { x: 0.45, anim: null, t: 0 };
  GM.toolAnim = (name) => { toolPose.anim = name; toolPose.t = 0; };
  function updateTool(dt) {
    const h = P.actor.handR, o = GM.toolObjs[GM.tool];
    if (!o || !h.parent) return;
    // 손 뼈가 어떻게 돌든 도구는 몸이 향한 쪽을 기준으로 선다
    h.parent.getWorldQuaternion(_q1); P.root.getWorldQuaternion(_q2);
    h.quaternion.copy(_q1).invert().multiply(_q2);
    let x = GM.tool === 3 ? 0.05 : 0.45;
    if (GM.tool === 2 && GM.fishing) x = GM.fishing.state === 'bite' ? 0.35 : 0.95;
    if (toolPose.anim) {
      toolPose.t += dt;
      const t = toolPose.t;
      if (toolPose.anim === 'swing') { x = lerp(-0.75, 1.75, G.smooth(0.1, 0.34, t)); if (t > 0.6) toolPose.anim = null; }
      else if (toolPose.anim === 'cast') { x = t < 0.3 ? lerp(0.45, -0.7, G.smooth(0, 0.3, t)) : lerp(-0.7, 1.2, G.smooth(0.3, 0.5, t)); if (t > 0.75) toolPose.anim = null; }
      else if (toolPose.anim === 'water') { x = 0.05 + 0.75 * G.smooth(0.1, 0.3, t) * (1 - G.smooth(0.9, 1.1, t)); if (t > 1.15) toolPose.anim = null; }
      else if (toolPose.anim === 'reel') { x = lerp(0.3, -0.5, G.smooth(0, 0.3, t)); if (t > 0.6) toolPose.anim = null; }
      toolPose.x = x;
    } else toolPose.x = damp(toolPose.x, x, 12, dt);
    o.rotation.x = toolPose.x;
  }

  /* ------------------------------------------------------------ 카메라 */
  const _t = new THREE.Vector3();
  function camTarget(out) {
    if (GM.indoor) return out.set(P.x * 0.35 - 0.3, 0.9, P.z * 0.35 - 0.3);
    if (cam.focus) return out.set((P.x + cam.focus.x) / 2, P.y + 0.95, (P.z + cam.focus.z) / 2);
    return out.set(P.x, P.y + 0.95, P.z);
  }
  function snapCamera() { camTarget(cam.t); cam.yaw = GM.indoor ? Math.PI / 4 : 0; nav.on = false; nav.tree = null; nav.hold = false; nav.follow = false; }
  function updateCamera(dt) {
    if (GM.state === 'title') {
      cam.orbit += dt * 0.06;
      const h = W.L.home;
      cam.t.set(h.x + 2.2, 1.9, h.z + 1.6);
      // 컨셉 그림처럼 박공벽과 현관이 함께 보이는 비스듬한 구도
      const d = 17.5, yaw = h.yaw - 0.62 + Math.sin(cam.orbit) * 0.2, pitch = 0.14 + 0.03 * Math.sin(cam.orbit * 1.7);
      G.camera.position.set(cam.t.x + Math.sin(yaw) * Math.cos(pitch) * d, cam.t.y + Math.sin(pitch) * d, cam.t.z + Math.cos(yaw) * Math.cos(pitch) * d);
      G.camera.lookAt(cam.t);
      W.updateShadow(cam.t, 26);
      return;
    }
    camTarget(_t);
    cam.t.x = damp(cam.t.x, _t.x, 6, dt); cam.t.y = damp(cam.t.y, _t.y, 6, dt); cam.t.z = damp(cam.t.z, _t.z, 6, dt);
    const zt = cam.look ? 0.5 : cam.focus ? 0.66 : cam.zoomT || 1;
    cam.zoom = damp(cam.zoom, zt, 5, dt);
    const yawT = GM.indoor ? Math.PI / 4 : (typeof cam.yawWant === 'number' ? cam.yawWant : 0);   // yawWant: 장면 연출용 방향 (js/beach.js 가 바닷가 쪽을 보게 한다)
    cam.yaw = damp(cam.yaw, yawT, 6, dt);
    const pitch = GM.indoor ? 0.62 : lerp(0.36, 0.74, G.sat((cam.zoom - 0.5) / 1.0));
    cam.pitch = damp(cam.pitch, pitch, 5, dt);
    const d = (GM.indoor ? 17 : 12.5) * cam.zoom;
    G.camera.position.set(cam.t.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * d, cam.t.y + Math.sin(cam.pitch) * d, cam.t.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * d);
    G.camera.lookAt(cam.t);
    if (!GM.indoor) W.updateShadow(cam.t, 13 * cam.zoom + 6);
  }

  /* ------------------------------------------------------------ 저장 */
  // 로컬 서버(http://localhost — tools/serve.js)로 열었을 때는 저장을 프로젝트 폴더의 파일(save/monggeul.save.json)로도 남긴다.
  // 앱에 딸린 브라우저는 창을 닫으면 저장소가 비워지는 일이 있어, 그때 이 파일에서 진행을 되살린다.
  // 시험용 주소(127.0.0.1)와 게시본에서는 쓰지 않는다 — 시험이 사용자의 저장 파일을 건드리지 않게.
  const FILE_SAVE = !window.G_SINGLE && location.protocol === 'http:' && location.hostname === 'localhost';
  const NEW_FLAG = 'monggeul.newgame';
  let pushT = 0, pushText = null;
  function flushSave(beacon) {
    clearTimeout(pushT);
    if (pushText === null) return;
    const text = pushText; pushText = null;
    try {
      if (beacon && navigator.sendBeacon) navigator.sendBeacon('__save', new Blob([text], { type: 'application/json' }));
      else fetch('__save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text, keepalive: text.length < 60000 }).catch(() => {});
    } catch (e) { /* 파일로 못 남겨도 게임은 계속된다 */ }
  }
  function pushSave(text) { if (!FILE_SAVE) return; pushText = text; clearTimeout(pushT); pushT = setTimeout(flushSave, 700); }
  if (FILE_SAVE) window.addEventListener('pagehide', () => flushSave(true));
  async function readFileSave() {
    try {
      const r = await Promise.race([fetch('__save', { cache: 'no-store' }), new Promise((res) => setTimeout(() => res(null), 2000))]);
      if (!r || !r.ok) return null;
      const d = await r.json();
      return d && d.v === 1 ? d : null;
    } catch (e) { return null; }
  }
  GM.save = function () {
    if (GM.state === 'title' || GM.state === 'boot') return;
    const d = {
      v: 1, t: Date.now(), coins: GM.coins, inv: GM.inv, book: GM.book, tool: GM.tool, flags: GM.flags, hour: G.env.hour, day: G.env.day,
      pos: GM.inside ? GM.inside.outPos() : GM.indoor ? null : [P.x, P.z, P.yaw], look: P.actor.getLook ? P.actor.getLook() : null,
      flowers: GM.flowers.map((f) => [+f.x.toFixed(2), +f.z.toFixed(2), f.sp, f.ci, f.stage]),
      room: ROOM.items.map((it) => [it.id, +it.x.toFixed(2), +it.z.toFixed(2), it.rot]),
      sys: {},
    };
    for (const s of GM.systems) if (s.save) d.sys[s.name] = s.save();
    const text = JSON.stringify(d);
    try { localStorage.setItem(SAVE_KEY, text); } catch (e) { /* 저장을 못 해도 게임은 계속된다 */ }
    pushSave(text);
  };
  function readSave() { try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function applySave(d) {
    GM.coins = d.coins || 0; GM.inv = (d.inv || []).filter((s) => IT.defs[s.id]); GM.book = d.book || {}; GM.flags = d.flags || {};
    G.env.hour = d.hour !== undefined ? d.hour : 10; G.env.day = d.day || 1;
    if (d.pos && !isNaN(W.groundY(d.pos[0], d.pos[1]))) { P.x = d.pos[0]; P.z = d.pos[1]; P.yaw = d.pos[2] || 0; }
    if (d.flowers) { for (const f of GM.flowers) G.scene.remove(f.mesh); GM.flowers.length = 0; for (const f of d.flowers) if (IT.flowerColors[f[2]]) { const nf = GM.addFlower(f[0], f[1], f[2], f[3], f[4]); if (f[4] < 2) nf.t = 50; } }
    for (const it of ROOM.items.slice()) removeRoomItem(it);
    for (const it of d.room || []) if (IT.furnSize[it[0]]) addRoomItem(it[0], it[1], it[2], it[3]);
    for (const s of GM.systems) if (s.load) s.load((d.sys || {})[s.name]);
    GM.tool = 0;
  }
  function newGame() {
    GM.coins = 300; GM.inv = []; GM.book = {}; GM.flags = { muted: G.audio.muted };
    G.env.hour = 9.5; G.env.day = 1;
    for (const it of ROOM.items.slice()) removeRoomItem(it);
    for (const s of GM.systems) if (s.load) s.load(null);
    GM.add('f_bed', 1); GM.add('seed', 2);
    for (const s of GM.systems) if (s.newGame) s.newGame();
    const o = PR.refs.homeOut;
    P.x = o.x; P.z = o.z; P.yaw = W.L.home.yaw;
  }
  GM.onNewDay = function () {
    for (const tr of GM.trees) tr.goodies = 1;
    if (!GM.indoor || true) spawnFinds();
    for (const s of GM.systems) if (s.newDay) s.newDay();
  };

  /* ------------------------------------------------------------ 시작 */
  GM.init = async function (step) {
    const tick = () => new Promise((r) => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 90); });
    let saved = readSave();
    // 파일로 남겨 둔 저장이 있으면: 브라우저 쪽이 비어 있거나 더 오래됐을 때 그 파일로 되살린다 ("처음부터 다시"를 고른 직후는 건너뛴다)
    let fresh = false;
    try { fresh = sessionStorage.getItem(NEW_FLAG) === '1'; sessionStorage.removeItem(NEW_FLAG); } catch (e) { /* 무시 */ }
    if (FILE_SAVE && !fresh) {
      const fromFile = await readFileSave();
      if (fromFile && (!saved || (fromFile.t || 0) > (saved.t || 0))) {
        saved = fromFile;
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch (e) { /* 무시 */ }
      } else if (saved) pushSave(JSON.stringify(saved));      // 브라우저 쪽이 더 새롭거나 파일이 아직 없다: 파일에도 남겨 둔다
    }
    P.actor = await CH.createPlayer(saved && saved.look);
    P.root = new THREE.Group(); P.root.add(P.actor.group); G.scene.add(P.root);
    GM.toolObjs = [null, IT.tool.net(), IT.tool.rod(), IT.tool.can()];
    GM.toolObjs.forEach((o) => { if (!o) return; o.visible = false; o.castShadow = true; P.actor.handR.add(o); });
    await IT.preload(); await F.preload();
    await step(76, '열매와 꽃을 달아 주는 중…');
    buildTrees(); buildFlowers();
    await buildRoom();
    for (const s of GM.systems) if (s.init) await s.init();
    W.scatterDetail(G.scene);
    spawnFinds();
    await step(86, '도감을 그리는 중…');
    await UI.makeIcons(IT.list.concat(['t_hand', 't_net', 't_rod', 't_can', 'coin']), tick);
    UI.init();
    GM.saved = saved;
    if (saved) applySave(saved); else newGame();
    G.audio.muted = !!GM.flags.muted; UI.setSound(!G.audio.muted);
    P.y = W.heightAt(P.x, P.z);
    GM.state = 'title';
    // 타이틀 동안에는 집 앞에 서 있는다
    const o = PR.refs.homeOut;
    GM._startPos = [P.x, P.z, P.yaw];
    P.x = o.x; P.z = o.z; P.yaw = W.L.home.yaw + 0.3; P.y = W.heightAt(P.x, P.z);
    UI.showTitle(!!saved);
    updateCamera(0.016);
  };
  let starting = false;
  GM.start = async function (cont) {
    if (starting || GM.state !== 'title') return;      // 시작 단추가 두 번 눌려도 한 번만
    starting = true;
    G.audio.init();
    snd('start');                                    // 게임을 시작하는 짧은 소리 (ElevenLabs)
    await UI.fade(true);
    UI.hideTitle();
    if (!cont && GM.saved) { try { localStorage.removeItem(SAVE_KEY); sessionStorage.setItem(NEW_FLAG, '1'); } catch (e) { /* 무시 */ } await new Promise((r) => setTimeout(r, 900)); location.reload(); return; }   // 시작 소리가 끝까지 들리게 조금 기다렸다가
    if (cont && GM._startPos) { P.x = GM._startPos[0]; P.z = GM._startPos[1]; P.yaw = GM._startPos[2]; }
    P.y = W.heightAt(P.x, P.z);
    GM.state = 'play';
    snapCamera(); cam.zoom = 1.25; cam.zoomT = 1;
    UI.showHud(true); UI.setCoins(GM.coins); UI.setTool(0);
    G.env.apply();
    await UI.fade(false);
    if (!cont) {
      P.actor.play('wave');
      UI.dialog.start({ lines: ['몽글마을에 온 걸 환영해요!', '나무를 흔들고, 꽃을 따고, 텃밭을 가꾸며 느긋하게 지내 보세요.', '가방(I)에 텃밭과 씨앗을 넣어 두었어요. 풀밭에서 텃밭을 놓고 씨앗을 심은 뒤 물을 주면 자란답니다.'] });
    }
    GM.save();
  };

  /* ------------------------------------------------------------ 매 프레임 */
  let hudT = 0, saveT = 0;
  GM.update = function (dt) {
    const t = G.U.uTime.value;
    for (let i = GM.tasks.length - 1; i >= 0; i--) { const k = GM.tasks[i]; k.t -= dt; if (k.t <= 0) { GM.tasks.splice(i, 1); k.fn(); } }
    if (P.lock > 0) P.lock -= dt;
    if (GM.state === 'play') G.env.update(dt); else G.env.apply();
    updateNav(dt);
    updatePlayer(dt);
    updateTool(dt);
    updateDrops(dt); updateTrees(dt); updateFlowers(dt);
    for (const s of GM.systems) if (s.update) s.update(dt, t);
    PR.update(dt, t);
    UI.dialog.update(dt);
    updateCamera(dt);
    // 상호작용 표시
    const free = GM.state === 'play' && P.lock <= 0 && !UI.dialog.open && !UI.modal && !GM.fishing;
    target = free ? pickTarget() : null;
    if (target) { const s = UI.project(target.x, (GM.indoor ? 0 : W.standY(target.x, target.z)) + (target.h || 1.2), target.z); UI.prompt(target.label, s.x, s.y); } else UI.prompt(null);
    UI.update(dt);
    hudT -= dt;
    if (hudT <= 0 && GM.state !== 'title') {
      hudT = 0.4;
      UI.setClock(G.env.timeText(), G.env.day, G.env.night > 0.5);
      let sp = null;
      for (const s of GM.systems) if (s.hint) { sp = s.hint(); if (sp) break; }
      UI.hint(target ? target.label : null, sp || (GM.tool === 1 ? '잠자리채 휘두르기' : GM.tool === 2 ? '낚싯대 던지기' : GM.tool === 3 ? '물 주기' : null), !!sp);   // sp(이벤트 안내 등)는 Space · 우클릭으로 하는 일이 아니라 키 표시를 숨긴다
    }
    // 실내 조명은 바깥 시간에 맞춘다
    if (GM.inside && GM.inside.light) GM.inside.light(G.env.night);
    else if (GM.indoor) {
      const n = G.env.night;
      ROOM.L = ROOM.L || { hemi: ROOM.hemi, sun: ROOM.sun, lamp: ROOM.lamp, hemiI: [1.95, 1.65], sunI: [1.35, 1.0], lampI: 6, sky: 0xfffaf4, gnd: 0xdcc8b4, sunC: 0xffe8c8 };
      GM.indoorLight(ROOM.L, n);
      ROOM.scene.background.setHex(0x9db9cc).lerp(_nb, n); ROOM.scene.fog.color.copy(ROOM.scene.background);
    }
    // 환경음
    const e = G.audio.env;
    e.night = G.env.night; e.indoor = GM.indoor ? 1 : 0;
    if (!GM.indoor) {
      let near = 9;
      for (let a = 0; a < 6; a++) for (const d of [2, 4, 6]) { const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d; if (W.heightAt(x, z) < W.WL - 0.05) { near = Math.min(near, d); break; } }
      e.water = damp(e.water, G.sat(1 - (near - 2) / 5), 2, dt);
      e.fire = G.sat(1 - GM.dist(W.L.camp.x + 1.3, W.L.camp.z + 0.8) / 7);
    } else { e.water = 0; e.fire = 0; }
    G.audio.update(dt);
    saveT += dt;
    if (saveT > 25 && GM.state === 'play') { saveT = 0; GM.save(); }
  };
  const _nb = new THREE.Color(0x1c2448);
  GM.buildHelpers = { snapCamera };
})();
