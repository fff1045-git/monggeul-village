'use strict';
/* 몽글마을 · guide — 가만히 있으면 조작 안내를 띄운다
   IDLE 초 동안 아무 조작이 없으면 화면 왼쪽(시계 아래)에 조작 안내 카드가 나타나고,
   다시 움직이거나 무엇이든 하면(글쇠 · 마우스 단추 · 휠 · 터치) 바로 사라진다. 마우스를 움직이기만 하는 것은 조작으로 치지 않는다.
   대화 · 창 · 낚시 · 꾸미기 중에는 나타나지 않는다. 터치 기기에서는 조이스틱 · 단추 안내로 바뀐다.
   조작이 바뀌면 아래 줄 목록과 index.html 의 조작법 창(#p-help)을 함께 고친다. */
(function () {
  const G = window.G;
  const GM = G && G.game, UI = G && G.ui;
  const hud = document.getElementById('hud');
  if (!GM || !UI || !hud) return;
  const IDLE = 6;                                   // 이만큼(초) 조작이 없으면 보인다

  const css = document.createElement('style');
  css.textContent = `
#hud > #idle-guide { pointer-events: none; }
#idle-guide { position: absolute; left: calc(14px + var(--sal)); top: calc(86px + var(--sat)); width: min(300px, 64vw); padding: 11px 14px 13px; border-radius: 20px; background: rgba(251, 241, 226, .94); border: 3px solid var(--ink); box-shadow: 0 5px 0 rgba(90, 70, 54, .18); opacity: 0; visibility: hidden; transform: translateX(-12px); transition: opacity .18s, transform .18s, visibility 0s .18s; }
#idle-guide.on { opacity: 1; visibility: visible; transform: none; transition: opacity .4s, transform .4s cubic-bezier(.3, 1.4, .5, 1), visibility 0s; }
#idle-guide h3 { margin: 0 0 9px; font-size: 18px; font-weight: 400; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
#idle-guide h3 small { font-size: 12.5px; color: var(--ink-soft); font-family: 'Gowun Dodum', var(--font); }
#idle-guide ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
#idle-guide li { display: grid; grid-template-columns: 98px 1fr; align-items: center; gap: 10px; font-size: 15.5px; line-height: 1.25; word-break: keep-all; }
#idle-guide .k { display: flex; align-items: center; justify-content: flex-end; gap: 3px; white-space: nowrap; }
#idle-guide .k i { font-style: normal; font-size: 13.5px; color: var(--ink-soft); margin-left: 2px; }
#idle-guide .d small { display: block; font-size: 12px; color: var(--ink-soft); font-family: 'Gowun Dodum', var(--font); }
#idle-guide kbd { font-size: 12px; min-width: 1.65em; padding: .04em .36em; border-bottom-width: 3px; }
#idle-guide .ms { width: 19px; height: 26px; flex: none; fill: var(--white); stroke: var(--ink); stroke-width: 2.2; stroke-linejoin: round; }
#idle-guide .ms .f { fill: var(--terra); stroke: none; }
#idle-guide .tag { padding: 1px 8px; border-radius: 9px; background: var(--white); border: 2px solid var(--ink); font-size: 12.5px; }
@media (max-width: 720px) {
  #idle-guide { top: calc(70px + var(--sat)); width: min(252px, 66vw); padding: 9px 11px 10px; }
  #idle-guide h3 { font-size: 16px; margin-bottom: 7px; }
  #idle-guide ul { gap: 5px; }
  #idle-guide li { grid-template-columns: 86px 1fr; gap: 8px; font-size: 14px; }
  #idle-guide kbd { font-size: 11px; }
}
@media (max-height: 520px) { #idle-guide li.opt { display: none; } }
@media (prefers-reduced-motion: reduce) { #idle-guide, #idle-guide.on { transform: none; transition: opacity .2s, visibility 0s; } }`;
  document.head.appendChild(css);

  const K = (s) => '<kbd>' + s + '</kbd>';
  // 마우스 그림: L 왼쪽 단추 · R 오른쪽 단추 · W 휠 에 색을 칠한다
  const M = (part) => '<svg class="ms" viewBox="0 0 24 32" aria-hidden="true"><rect x="3" y="2" width="18" height="28" rx="9"/>' +
    (part === 'L' ? '<path class="f" d="M12 3.3A7.8 7.8 0 0 0 4.2 11v2H12z"/>' : part === 'R' ? '<path class="f" d="M12 3.3A7.8 7.8 0 0 1 19.8 11v2H12z"/>' : '<rect class="f" x="10.3" y="5.6" width="3.4" height="7" rx="1.7"/>') +
    '<path d="M12 2v11M3 13h18" fill="none"/></svg>';
  // [글쇠 · 단추, 하는 일, 화면이 낮을 때 빼도 되는 줄인지]
  function rows(touch) {
    if (touch) return [
      ['<span class="tag">조이스틱</span>', '걷기'],
      ['<span class="tag">E</span>', '말 걸기 · 줍기 · 흔들기'],
      ['<span class="tag">도구</span>', '들고 있는 도구 쓰기'],
      ['<span class="tag">아래 칸</span>', '도구 바꾸기'],
      ['<span class="tag">위쪽 단추</span>', '가방 · 도감 · ' + (G.chatter ? '말하기 · ' : '') + '꾸미기', 1],
    ];
    const r = [
      [M('L') + '<i>왼쪽</i>', '누른 곳으로 걷기 · 대사 넘기기'],
      [M('R') + '<i>오른쪽</i>', '도구 쓰기 (누른 쪽으로)'],
      [K('←') + K('↑') + K('↓') + K('→'), '걷기<small>WASD도 돼요 · Shift 달리기</small>'],
      [K('E'), '말 걸기 · 줍기 · 흔들기'],
      [K('Space'), '도구 쓰기'],
      [K('1') + '~' + K('4'), '도구 바꾸기'],
      [K('I') + K('C'), '가방 · 도감', 1],
    ];
    if (G.chatter) r.push([K('T') + K('L'), '말하기 · 꾸미기', 1]); else r.push([K('L'), '꾸미기', 1]);
    r.push([M('W') + '<i>휠</i>', '가까이 · 멀리 보기', 1]);
    return r;
  }

  const box = document.createElement('div');
  box.id = 'idle-guide'; box.setAttribute('role', 'note'); box.setAttribute('aria-hidden', 'true');
  hud.appendChild(box);
  let drawn = null;
  function draw() {
    const touch = !!(G.input && G.input.touch);
    if (drawn === touch) return;
    drawn = touch;
    box.innerHTML = '<h3>조작 안내 <small>움직이면 사라져요</small></h3><ul>' +
      rows(touch).map((r) => '<li' + (r[2] ? ' class="opt"' : '') + '><span class="k">' + r[0] + '</span><span class="d">' + r[1] + '</span></li>').join('') + '</ul>';
  }

  const GD = (G.guide = { shown: false, idle: 0, wait: IDLE });
  function hide() {
    GD.idle = 0;
    if (!GD.shown) return;
    GD.shown = false;
    box.classList.remove('on'); box.setAttribute('aria-hidden', 'true');
  }
  function show() {
    draw();
    GD.shown = true;
    box.classList.add('on'); box.setAttribute('aria-hidden', 'false');
  }
  // 조작: 글쇠 · 마우스 단추 · 휠 · 터치 (마우스를 움직이기만 하는 것은 치지 않는다 — 안내를 읽는 동안 커서는 움직여도 된다)
  window.addEventListener('keydown', hide, true);
  window.addEventListener('pointerdown', hide, true);
  window.addEventListener('wheel', hide, { passive: true, capture: true });
  window.addEventListener('touchstart', hide, { passive: true, capture: true });

  G.system({
    name: 'guide',
    update(dt) {
      const P = GM.player, nav = GM.nav, cam = GM.cam;
      const busy = GM.state !== 'play' || hud.hidden || UI.dialog.open || !!UI.modal || !!GM.fishing ||
        (nav && (nav.on || nav.hold)) || (P && (P.speed > 0.2 || P.lock > 0)) || (cam && cam.look) || (G.lookStage && G.lookStage.open);
      if (busy) { hide(); return; }
      GD.idle += dt;
      if (!GD.shown && GD.idle >= GD.wait) show();
    },
  });
})();
