'use strict';
/* 몽글마을 · marker — 이벤트가 있는 곳을 화살표로 안내한다
   G.marker.set(id, { x, z, h, label }) 로 목표를 걸고 G.marker.clear(id) 로 내린다. 여러 개가 걸려 있으면 가장 가까운 것을 가리킨다.
   1) 목표 위(높이 h)에 둥실둥실 떠 있는 3D 화살표 — 나무에 가려도 보이게 맨 앞에 그린다
   2) 목표가 화면 밖에 있으면 화면 가장자리에 그쪽을 가리키는 화살표 단추와 이름 · 거리
   대화 · 창 · 집 안에서는 숨긴다. 지금은 바닷가 손님 이벤트(js/beach.js)가 쓴다. */
(function () {
  const THREE = window.THREE, G = window.G;
  const GM = G && G.game, UI = G && G.ui;
  const hud = document.getElementById('hud');
  if (!GM || !UI || !THREE || !hud) return;
  const P = GM.player;
  const targets = new Map();
  const M = (G.marker = {
    set(id, o) { const t = targets.get(id) || {}; Object.assign(t, o); targets.set(id, t); },
    clear(id) { targets.delete(id); },
    has: (id) => targets.has(id),
  });

  /* ------------------------------------------------------------ 3D 화살표 (아래를 가리키는 통통한 화살표 + 테두리) */
  let arrow = null;
  function build() {
    const g = new THREE.Group();
    const shape = (r) => {
      const geo = [];
      const cone = new THREE.ConeGeometry(0.34 * r, 0.52 * r, 18).rotateX(Math.PI).translate(0, 0.26, 0);
      const shaft = new THREE.CylinderGeometry(0.13 * r, 0.13 * r, 0.46 * r, 14).translate(0, 0.52 + 0.2, 0);
      geo.push(cone, shaft);
      return geo;
    };
    const fill = new THREE.MeshBasicMaterial({ color: 0xffcf4a, depthTest: false, depthWrite: false, transparent: true, fog: false });
    const line = new THREE.MeshBasicMaterial({ color: 0x5a3a22, side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true, fog: false });
    for (const geo of shape(1)) { const m = new THREE.Mesh(geo, fill); m.renderOrder = 21; g.add(m); }
    for (const geo of shape(1.16)) { const m = new THREE.Mesh(geo, line); m.renderOrder = 20; m.position.y = -0.03; g.add(m); }
    g.userData.mats = [fill, line];
    g.visible = false;
    G.scene.add(g);
    return g;
  }

  /* ------------------------------------------------------------ 화면 가장자리 화살표 */
  const css = document.createElement('style');
  css.textContent = `
#hud > #evt-arrow { pointer-events: none; }
#evt-arrow { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0; visibility: hidden; transition: opacity .25s, visibility 0s .25s; z-index: 3; }
#evt-arrow.on { opacity: 1; visibility: visible; transition: opacity .25s, visibility 0s; }
#evt-arrow .ring { position: absolute; left: -29px; top: -29px; width: 58px; height: 58px; border-radius: 50%; background: rgba(251, 241, 226, .95); border: 3px solid var(--ink); box-shadow: 0 4px 0 rgba(90, 70, 54, .18); display: grid; place-items: center; }
#evt-arrow svg { width: 34px; height: 34px; fill: #ffcf4a; stroke: var(--ink); stroke-width: 2.4; stroke-linejoin: round; }
#evt-arrow .lab { position: absolute; left: 0; top: 34px; transform: translateX(-50%); white-space: nowrap; font-size: 13.5px; line-height: 1.3; padding: 1px 9px 2px; border-radius: 10px; background: var(--white); border: 2px solid var(--ink); }
@media (prefers-reduced-motion: reduce) { #evt-arrow, #evt-arrow.on { transition: none; } }`;
  document.head.appendChild(css);
  const el = document.createElement('div');
  el.id = 'evt-arrow'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="ring"><svg viewBox="0 0 40 40"><path d="M20 4 L34 21 L25 21 L25 35 L15 35 L15 21 L6 21 Z"/></svg></div><span class="lab"></span>';
  hud.appendChild(el);
  const svg = el.querySelector('svg'), lab = el.querySelector('.lab');
  let shown = false;
  const show = (on) => { if (on !== shown) { shown = on; el.classList.toggle('on', on); } };

  const _v = new THREE.Vector3();
  G.system({
    name: 'marker',
    update(dt) {
      if (!arrow && G.scene) arrow = build();
      // 가장 가까운 목표
      let best = null, bd = 1e9;
      for (const t of targets.values()) { const d = Math.hypot(t.x - P.x, t.z - P.z); if (d < bd) { bd = d; best = t; } }
      const hidden = !best || GM.state !== 'play' || GM.indoor || UI.dialog.open || !!UI.modal || !G.camera;
      if (arrow) arrow.visible = !!best && !hidden;
      if (hidden) { show(false); return; }
      // 3D 화살표: 목표 위에서 둥실둥실, 천천히 돈다
      const t = G.U.uTime.value, gy = G.world && G.world.standY ? G.world.standY(best.x, best.z) : 0, h = best.h || 2.4;
      // 화면 안에 있는지는 목표의 몸(높이의 절반쯤)으로 본다 — 화살표 끝만 화면 밖이어도 목표가 보이면 가장자리 단추는 숨긴다
      _v.set(best.x, gy + h * 0.45, best.z).project(G.camera);
      const behind = _v.z > 1;
      let sx = _v.x, sy = _v.y;
      if (behind) { sx = -sx; sy = -sy; }
      const onScreen = !behind && Math.abs(sx) < 0.92 && Math.abs(sy) < 0.9;
      // 화살표가 화면 위로 넘어가면 조금 낮춰 화면 안에 둔다 (목표 머리 위는 비워 둔다)
      let ah = h;
      if (onScreen) for (let i = 0; i < 6; i++) { _v.set(best.x, gy + ah + 0.25, best.z).project(G.camera); if (_v.y < 0.86 || ah <= h * 0.62) break; ah -= h * 0.07; }
      arrow.position.set(best.x, gy + ah + 0.22 * Math.sin(t * 2.6), best.z);
      arrow.rotation.y = t * 1.2;
      const near = bd < 3.5;                       // 아주 가까우면 흐리게
      for (const m of arrow.userData.mats) m.opacity = near ? 0.35 : 1;
      if (onScreen) { show(false); return; }
      // 화면 밖이면 가장자리 화살표
      const r = G.renderer.domElement.getBoundingClientRect();
      const half = { w: r.width / 2, h: r.height / 2 };
      let dx = sx * half.w, dy = -sy * half.h;
      if (Math.hypot(dx, dy) < 1) { dx = 0; dy = half.h; }
      // 화면 가운데에서 그 방향으로 나가다 안쪽 상자에 닿는 곳 (위쪽 시계 · 단추, 아래쪽 도구 칸을 피한다)
      const L = 58, R = r.width - 58, T = 100, B = r.height - 178;
      let k = 1e9;
      if (dx > 0) k = Math.min(k, (R - half.w) / dx); else if (dx < 0) k = Math.min(k, (L - half.w) / dx);
      if (dy > 0) k = Math.min(k, (B - half.h) / dy); else if (dy < 0) k = Math.min(k, (T - half.h) / dy);
      const px = half.w + dx * k, py = half.h + dy * k;
      el.style.transform = 'translate(' + Math.round(px) + 'px,' + Math.round(py) + 'px)';
      svg.style.transform = 'rotate(' + (Math.atan2(dx, -dy) * 180 / Math.PI).toFixed(1) + 'deg)';
      const text = (best.label ? best.label + ' ' : '') + Math.round(bd) + 'm';
      if (lab.textContent !== text) lab.textContent = text;
      show(true);
    },
  });
})();
