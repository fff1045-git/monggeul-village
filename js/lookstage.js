'use strict';
/* 몽글마을 · lookstage — 꾸미기 화면
   · 꾸미기 창을 화면 옆(세로로 긴 화면에서는 아래)에 붙이고, 남는 자리 한가운데에 주인공을 크게 비춘다
     → 얼굴·표정·옷을 고르는 동안 바뀌는 모습이 늘 보인다
   · 빈 자리를 끌거나 ◀ ▶ 를 누르면 주인공이 돌아가서 옆·뒷모습(머리 모양)을 볼 수 있다
   · 성별(남자·여자)을 고르면 그 성별의 머리 모양과 옷만 나온다 (목록은 주인공 키트의 카탈로그에서 가져온다)
   ui.js 의 UI.openLook 을 이 파일의 것으로 바꾼다. 이 파일이 없어도 게임은 예전 꾸미기 창으로 돌아간다. */
(function () {
  const THREE = window.THREE, G = window.G;
  const GM = G.game, UI = G.ui;
  if (!GM || !UI) return;
  const P = GM.player, cam = GM.cam;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const snd = (n) => { if (G.audio) G.audio.play(n); };
  const LS = (G.lookStage = { k: 0, tab: 'hair', yaw: 0, camYaw: 0, active: false, open: false });

  /* ------------------------------------------------------------ 모양 */
  const css = document.createElement('style');
  css.textContent = `
body.look-open #modal { background: transparent; pointer-events: none; display: block; padding: 0; }
body.look-open #p-look { pointer-events: auto; position: absolute; right: 14px; top: 14px; bottom: 14px; width: min(440px, 46vw); max-height: none; gap: 10px; }
body.look-open.look-tall #p-look { left: 8px; right: 8px; top: auto; bottom: 8px; width: auto; height: 52%; padding: 14px 14px 12px; gap: 8px; }
body.look-open.look-tall #p-look h2 { font-size: 22px; }
body.look-open #hud, body.look-open #touch, body.look-open #toasts { visibility: hidden; }
#p-look .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
#p-look .seg button { padding: 7px 0; border-radius: 14px; background: var(--paper-2); font-size: 20px; border: 3px solid transparent; }
#p-look .seg button.on { background: var(--sage); color: #fff; border-color: var(--ink); text-shadow: 0 2px 0 rgba(60, 90, 50, .5); }
#p-look .tabs button { flex: 1; padding: 6px 4px; font-size: 17px; }
#p-look .lk-row { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px 10px; border-radius: 16px; background: var(--paper-2); }
#p-look .lk-row > b { font-weight: 400; font-size: 15px; color: var(--ink-soft); }
#p-look .chips { display: flex; flex-wrap: wrap; gap: 6px; }
#p-look .chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px; border-radius: 999px; background: var(--white); font-size: 15px; border: 3px solid transparent; }
#p-look .chip.on { border-color: var(--ink); background: var(--sun); }
#p-look .chip i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--ink); flex: none; }
#look-hint { position: fixed; z-index: 21; display: none; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 999px; background: rgba(255, 253, 247, .92); border: 3px solid var(--ink); font-size: 15px; transform: translateX(-50%); white-space: nowrap; }
body.look-open #look-hint { display: flex; }
#look-hint button { width: 34px; height: 34px; border-radius: 50%; background: var(--paper-2); border: 3px solid var(--ink); font-size: 15px; line-height: 1; }
#look-hint button:active { transform: translateY(2px); }
body.look-open #c { cursor: grab; }
body.look-open.look-drag #c { cursor: grabbing; }`;
  document.head.appendChild(css);
  const hint = el('div', '', '<button id="look-l" aria-label="왼쪽으로 돌리기">◀</button><span>끌어서 돌려 보기</span><button id="look-r" aria-label="오른쪽으로 돌리기">▶</button>');
  hint.id = 'look-hint';
  document.body.appendChild(hint);

  /* ------------------------------------------------------------ 꾸미기 창 */
  const TABS = [
    ['hair', '헤어', [['hair', '머리 모양'], ['hairColor', '머리색']]],
    ['face', '표정', [['face', '표정']]],
    ['wear', '의상', [['top', '윗옷'], ['bottom', '아래옷'], ['shoes', '신발']]],
    ['acc', '소품', [['hat', '모자'], ['glasses', '안경']]],
  ];
  const BASE_COL = { top: '#7a9d68', bottom: '#d98a3d', shoes: '#ead7b8' };     // 원래 옷 색 (색을 바꾸지 않는 '기본' 항목용)
  const swatch = (key, item) => {
    if (key !== 'hairColor' && key !== 'top' && key !== 'bottom' && key !== 'shoes') return '';
    const a = item.a || BASE_COL[key] || '#ccc';
    const bg = item.b ? 'linear-gradient(135deg,' + a + ' 50%,' + item.b + ' 50%)' : a;
    return '<i style="background:' + bg + '"></i>';
  };
  const actor = () => GM.player.actor;
  function options(key, g) {
    const kit = G.PlayerKit;
    if (kit.options) return kit.options(key, g);
    return kit.catalog[key] || [];
  }
  function draw() {
    const kit = G.PlayerKit, L = actor().getLook();
    const hasGender = !!(kit.catalog.gender && L.gender);
    const seg = $('look-gender');
    seg.style.display = hasGender ? '' : 'none';
    if (hasGender) [...seg.children].forEach((b) => b.classList.toggle('on', b.dataset.g === L.gender));
    [...$('look-tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.t === LS.tab));
    const rows = $('look-rows');
    const keep = rows.scrollTop;
    rows.innerHTML = '';
    const tab = TABS.find((t) => t[0] === LS.tab) || TABS[0];
    for (const [key, label] of tab[2]) {
      const list = options(key, L.gender);
      if (!list.length) continue;
      const r = el('div', 'lk-row');
      r.appendChild(el('b', '', key === 'bottom' && L.gender === 'f' ? '치마' : key === 'bottom' ? '바지' : label));
      const chips = el('div', 'chips');
      for (const item of list) {
        const b = el('button', 'chip' + (L[key] === item.id ? ' on' : ''), swatch(key, item) + item.name);
        b.onclick = () => { actor().setLook({ [key]: item.id }); snd('tick'); GM.save(); draw(); };
        chips.appendChild(b);
      }
      r.appendChild(chips); rows.appendChild(r);
    }
    rows.scrollTop = keep;
  }
  function buildPanel() {
    const p = $('p-look');
    if (!p || p.dataset.stage) return p;
    p.dataset.stage = '1';
    p.innerHTML = '<h2>꾸미기</h2><button class="x" data-close aria-label="닫기">✕</button>' +
      '<div class="seg" id="look-gender"><button data-g="m">남자</button><button data-g="f">여자</button></div>' +
      '<div class="tabs" id="look-tabs">' + TABS.map((t) => '<button data-t="' + t[0] + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="rows" id="look-rows"></div>';
    for (const b of $('look-gender').children) b.onclick = () => {
      if (actor().getLook().gender === b.dataset.g) return;
      actor().setLook({ gender: b.dataset.g });          // 그 성별의 머리·옷으로 함께 바뀐다
      snd('pop'); actor().play('joy'); GM.save(); draw();
    };
    for (const b of $('look-tabs').children) b.onclick = () => { LS.tab = b.dataset.t; snd('tick'); $('look-rows').scrollTop = 0; draw(); };
    return p;
  }
  const oldOpen = UI.openLook;
  UI.openLook = function () {
    const kit = G.PlayerKit, a = GM.player.actor;
    if (!a || !a.setLook || !kit || !kit.catalog) { if (oldOpen) return oldOpen(); UI.toast('지금은 옷을 갈아입을 수 없어요.'); return; }
    if (!buildPanel()) { if (oldOpen) return oldOpen(); return; }
    UI.openPanel('p-look'); if (UI.modal !== 'p-look') return;
    GM.lookMode(true);
    LS.open = true;
    layout();
    LS.camYaw = pickYaw();
    LS.yaw = LS.camYaw + 0.22;                               // 살짝 비스듬히 카메라를 본다
    P.yawTarget = LS.yaw;
    document.body.classList.add('look-open');
    draw();
  };

  /* ------------------------------------------------------------ 돌려 보기 */
  const turn = (d) => { LS.yaw += d; P.yawTarget = LS.yaw; };
  $('look-l').onclick = () => { turn(-Math.PI / 4); snd('tick'); };
  $('look-r').onclick = () => { turn(Math.PI / 4); snd('tick'); };
  let drag = null;
  window.addEventListener('pointerdown', (e) => { if (LS.open && e.target && e.target.id === 'c') { drag = { x: e.clientX, id: e.pointerId }; document.body.classList.add('look-drag'); } });
  window.addEventListener('pointermove', (e) => { if (!drag || e.pointerId !== drag.id) return; turn((e.clientX - drag.x) * 0.012); drag.x = e.clientX; });
  const endDrag = (e) => { if (drag && (!e || e.pointerId === drag.id)) { drag = null; document.body.classList.remove('look-drag'); } };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('keydown', (e) => {
    if (!LS.open || (e.target && e.target.tagName === 'INPUT')) return;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') turn(-0.5); else if (e.code === 'ArrowRight' || e.code === 'KeyD') turn(0.5);
  });

  /* ------------------------------------------------------------ 주인공을 비추는 카메라 */
  const free = { x: 0, y: 0, w: 1, h: 1 };
  function layout() {
    const w = window.innerWidth, h = window.innerHeight;
    const tall = w < 760 || w / h < 0.95;
    document.body.classList.toggle('look-tall', tall);
    const panelW = Math.min(440, w * 0.46) + 14, panelH = h * 0.52 + 8;
    if (tall) { free.x = 0; free.y = 0; free.w = w; free.h = h - panelH; } else { free.x = 0; free.y = 0; free.w = w - panelW; free.h = h; }
    hint.style.left = (free.x + free.w / 2) + 'px';
    hint.style.top = Math.max(8, free.y + free.h - 58) + 'px';
    return tall;
  }
  // 주인공과 카메라 사이를 가리는 것(나무·집·이웃)이 없는 방향을 고른다
  function pickYaw() {
    const base = GM.indoor ? Math.PI / 4 : 0;
    const W = G.world, cols = GM.colliders ? GM.colliders() : null;
    if (!W || !W.blocked || !cols) return base;
    const clear = (yaw) => { for (let d = 0.8; d <= 6.6; d += 0.4) { if (W.blocked(P.x + Math.sin(yaw) * d, P.z + Math.cos(yaw) * d, 0.35, cols)) return false; } return true; };
    for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0, 2.6, -2.6, Math.PI]) if (clear(base + off)) return base + off;
    return base;
  }
  const _c = new THREE.Vector3(), _t = new THREE.Vector3(), _lt = new THREE.Vector3();
  function stage(dt) {
    const open = UI.modal === 'p-look' && cam.look;
    if (LS.open && !open) { LS.open = false; endDrag(); document.body.classList.remove('look-open', 'look-tall'); }
    LS.k += ((open ? 1 : 0) - LS.k) * (1 - Math.exp(-9 * dt));
    if (open && LS.k > 0.995) LS.k = 1;
    const gc = G.camera;
    if (!open && LS.k < 0.004) {
      if (LS.active) { LS.active = false; LS.k = 0; gc.clearViewOffset(); }
      return;
    }
    LS.active = true;
    const w = window.innerWidth, h = window.innerHeight;
    if (open) layout();
    const k = LS.k * LS.k * (3 - 2 * LS.k);
    const H = (P.actor && P.actor.height) || 1.3;
    // 남는 자리 높이의 2/3 쯤(좁으면 너비에 맞춰) 차도록 거리를 정한다
    const px = Math.max(80, Math.min(free.h * 0.64, free.w * 0.9));
    const dist = (H * h / px) / (2 * Math.tan((gc.fov * Math.PI) / 360));
    const pitch = 0.13, yaw = LS.camYaw;
    _t.set(P.x, P.y + H * 0.56, P.z);
    _c.set(_t.x + Math.sin(yaw) * Math.cos(pitch) * dist, _t.y + Math.sin(pitch) * dist, _t.z + Math.cos(yaw) * Math.cos(pitch) * dist);
    if (!GM.indoor && G.world && G.world.heightAt) { const gy = G.world.heightAt(_c.x, _c.z); if (!isNaN(gy) && _c.y < gy + 0.45) _c.y = gy + 0.45; }
    gc.position.lerp(_c, k);
    _lt.copy(cam.t).lerp(_t, k);
    gc.lookAt(_lt);
    // 화면 한가운데가 아니라 남는 자리 한가운데에 주인공이 오도록 화면을 민다
    gc.setViewOffset(w, h, (w / 2 - (free.x + free.w / 2)) * k, (h / 2 - (free.y + free.h / 2)) * k, w, h);
  }
  // 게임 갱신이 끝난 뒤(게임 카메라가 자리를 잡은 뒤)에 덮어쓴다
  const update = GM.update;
  GM.update = function (dt) { update.call(GM, dt); stage(dt); };
})();
