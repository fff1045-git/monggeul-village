'use strict';
/* 몽글마을 · ui — HUD, 대화, 가방·도감·상점·꾸미기 패널, 아이콘 렌더, 입력 */
(function () {
  const THREE = window.THREE, G = window.G, IT = G.items;
  const UI = (G.ui = { icons: {}, modal: null, emotes: [] });
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const snd = (n, o) => { if (G.audio) G.audio.play(n, o); };

  /* ------------------------------------------------------------ 입력 */
  const input = (G.input = { keys: {}, joy: { x: 0, y: 0 }, touch: false });
  const GAME_KEYS = { ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1, Space: 1, Tab: 1 };
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (GAME_KEYS[e.code]) e.preventDefault();
    if (e.repeat) return;
    input.keys[e.code] = true;
    if (G.game && G.game.onKey) G.game.onKey(e.code);
  });
  window.addEventListener('keyup', (e) => { input.keys[e.code] = false; });
  // 마우스: 왼쪽 버튼 = 누른 곳으로 걷기, 오른쪽 버튼 = 도구 쓰기(Space), 대화 중이면 어느 버튼이든 다음 대사 (js/game.js 의 GM.onMouse 가 처리)
  // 게임 화면(캔버스)을 눌렀을 때만 받는다 — 버튼 · 창 · 대화 상자는 각자 처리하고, 꾸미기 화면은 끌어서 돌리는 데 쓰므로 뺀다.
  // 두 버튼을 함께 누르는 경우도 있어서(왼쪽으로 걷다가 오른쪽으로 휘두르기) 눌린 버튼 묶음(buttons)이 바뀐 것을 본다
  let mouseHeld = 0;
  function onMouseButtons(e) {
    if (e.pointerType !== 'mouse') return;
    const now = e.buttons & 3, g = G.game, onCanvas = !!(e.target && e.target.id === 'c');
    if (g && g.onMouse && !(G.lookStage && G.lookStage.open)) {
      if ((now & 1) && !(mouseHeld & 1) && onCanvas) g.onMouse(0, e.clientX, e.clientY, 'down');
      if ((now & 2) && !(mouseHeld & 2) && onCanvas) g.onMouse(2, e.clientX, e.clientY, 'down');
      if (!(now & 1) && (mouseHeld & 1)) g.onMouse(0, e.clientX, e.clientY, 'up');
      if (!(now & 2) && (mouseHeld & 2)) g.onMouse(2, e.clientX, e.clientY, 'up');
      if (e.type === 'pointermove') g.onMouse(-1, e.clientX, e.clientY, 'move');
    }
    mouseHeld = now;
  }
  window.addEventListener('pointerdown', onMouseButtons);
  // 단추를 누르는 소리 (사용자: "버튼 누르는 소리 등 빠진 효과음도 일레븐 랩스로", 2026-12-11) — 누르는 순간 바로 난다.
  // 그 단추가 따로 내던 딸깍 · 똑 소리는 audio.js 가 겹치지 않게 거른다. 화면의 E · 도구 단추는 그 행동의 소리를 낸다.
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!b || b.disabled || b.closest('#touch')) return;
    if (G.audio && !G.audio.ctx) G.audio.init();                        // 첫 화면의 단추(새로 시작 · 조작법)도 소리가 나게 — 누르는 순간이 소리를 켤 수 있는 때다
    snd('press');
  }, true);
  window.addEventListener('pointermove', onMouseButtons);
  window.addEventListener('pointerup', onMouseButtons);
  window.addEventListener('contextmenu', (e) => { if (e.target && e.target.id === 'c') e.preventDefault(); });   // 오른쪽 버튼은 도구에 쓴다 (메뉴가 뜨지 않게)
  window.addEventListener('blur', () => { input.keys = {}; });
  window.addEventListener('wheel', (e) => { if (!UI.modal && G.game && G.game.onWheel) G.game.onWheel(Math.sign(e.deltaY)); }, { passive: true });

  /* ------------------------------------------------------------ 아이콘: 3D 모델을 작은 그림으로 굽는다 */
  UI.makeIcons = async function (ids, tick) {
    const renderer = G.renderer, S = 192, OUT = 112;
    const pr = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(S, S, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xe6e2f4, 0xb8a090, 1.15));
    const sun = new THREE.DirectionalLight(0xfff0d8, 1.3); sun.position.set(2.5, 5, 4); scene.add(sun);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    const out = document.createElement('canvas'); out.width = out.height = OUT;
    const ctx = out.getContext('2d');
    const box = new THREE.Box3(), size = new THREE.Vector3(), cen = new THREE.Vector3();
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    let n = 0;
    for (const id of ids) {
      if (!IT.model[id]) continue;
      let obj;
      try { obj = IT.model[id](); } catch (e) { console.warn('[몽글마을] 아이콘 모델 오류: ' + id, e); continue; }
      const holder = new THREE.Group(); holder.add(obj); scene.add(holder);
      holder.updateMatrixWorld(true);
      box.setFromObject(holder); box.getSize(size); box.getCenter(cen);
      const d = Math.max(size.x, size.y, size.z, 0.05) * 0.66;
      cam.left = -d; cam.right = d; cam.top = d; cam.bottom = -d; cam.updateProjectionMatrix();
      cam.position.set(cen.x + 4.5, cen.y + 4.2, cen.z + 9); cam.lookAt(cen);
      // 굽는 도중에 창 크기가 바뀌면(resize) 캔버스가 화면 크기로 돌아가, 그 뒤에 굽는 아이콘(맨 끝의 도구들)이 빈 그림이 된다 → 구울 때마다 크기를 확인한다
      if (renderer.domElement.width !== S || renderer.domElement.height !== S) { renderer.setPixelRatio(1); renderer.setSize(S, S, false); }
      renderer.clear();
      renderer.render(scene, cam);
      ctx.clearRect(0, 0, OUT, OUT);
      ctx.drawImage(renderer.domElement, 0, 0, S, S, 0, 0, OUT, OUT);
      UI.icons[id] = out.toDataURL('image/png');
      scene.remove(holder);
      if (++n % 12 === 0 && tick) await tick();
    }
    renderer.setPixelRatio(pr);
    if (G.resize) G.resize();
  };
  const icon = (id) => UI.icons[id] || '';

  /* ------------------------------------------------------------ HUD */
  UI.TOOLS = [['t_hand', '맨손'], ['t_net', '잠자리채'], ['t_rod', '낚싯대'], ['t_can', '물뿌리개']];
  UI.init = function () {
    const tb = $('toolbar');
    tb.innerHTML = '';
    UI.TOOLS.forEach((t, i) => {
      const b = el('button', 'tool');
      b.innerHTML = '<kbd>' + (i + 1) + '</kbd><img alt="" src="' + icon(t[0]) + '"><span>' + t[1] + '</span>';
      b.title = t[1];
      b.onclick = () => { G.game.setTool(i); $('c').focus(); };
      tb.appendChild(b);
    });
    $('btn-bag').onclick = () => UI.openBag();
    $('btn-book').onclick = () => UI.openBook();
    $('btn-help').onclick = () => UI.openPanel('p-help');
    $('btn-sound').onclick = () => G.game.toggleSound();
    $('modal').addEventListener('click', (e) => { if (e.target.id === 'modal' || e.target.hasAttribute('data-close')) UI.closeModal(); });
    // 꾸미기 패널은 주인공 키트가 있을 때만 만든다
    const lookBtn = el('button', 'rbtn'); lookBtn.id = 'btn-look'; lookBtn.title = '꾸미기 (L)'; lookBtn.setAttribute('aria-label', '꾸미기');
    lookBtn.innerHTML = '<svg viewBox="0 0 32 32"><path d="M11 5l-6 4 3 5 3-2v15h10V12l3 2 3-5-6-4c-1 2-3 3-5 3s-4-1-5-3z"/></svg>';
    lookBtn.onclick = () => UI.openLook();
    $('topright').insertBefore(lookBtn, $('btn-sound'));
    const lp = el('div', 'panel card'); lp.id = 'p-look'; lp.hidden = true;
    lp.innerHTML = '<h2>꾸미기 <small>옷과 머리 모양을 바꿔 보세요</small></h2><button class="x" data-close aria-label="닫기">✕</button><div class="rows" id="look-rows"></div>';
    $('modal').appendChild(lp);
    // 터치
    window.addEventListener('touchstart', function first() { window.removeEventListener('touchstart', first); setupTouch(); if (G.game && G.game.state === 'play') $('touch').hidden = false; }, { passive: true });
  };
  UI.showHud = (on) => { $('hud').hidden = !on; if (input.touch) $('touch').hidden = !on; };
  UI.setTool = (i) => { [...$('toolbar').children].forEach((b, k) => b.classList.toggle('on', k === i)); };
  UI.setClock = (text, day, night) => { $('clk-time').textContent = text; $('clk-day').textContent = day + '일째'; $('clock').classList.toggle('night', !!night); };
  UI.setCoins = (n) => { $('coin-n').textContent = n.toLocaleString('ko-KR'); };
  UI.setSound = (on) => { $('btn-sound').classList.toggle('off', !on); };
  // e: E 로 하는 일, s: Space · 마우스 오른쪽 버튼으로 하는 일, plain: s 가 키로 하는 일이 아닌 안내(이벤트 길 안내 등)면 키 표시를 숨긴다
  UI.hint = (e, s, plain) => {
    $('hint-e').style.visibility = e ? 'visible' : 'hidden'; if (e) $('hint-e').lastElementChild.textContent = e;
    $('hint-s').style.visibility = s ? 'visible' : 'hidden'; if (s) $('hint-s').lastElementChild.textContent = s;
    $('hint-s').classList.toggle('plain', !!plain);
  };
  UI.prompt = (text, x, y, key) => {
    const p = $('prompt');
    if (!text) { p.hidden = true; return; }
    p.hidden = false;
    p.firstElementChild.textContent = key || 'E';
    p.lastElementChild.textContent = text;
    p.style.left = x + 'px'; p.style.top = y + 'px';
  };
  UI.toast = (text, iconId, big) => {
    const t = el('div', 'toast card' + (big ? ' big' : ''));
    if (iconId && icon(iconId)) { const im = el('img'); im.src = icon(iconId); im.alt = ''; t.appendChild(im); }
    t.appendChild(document.createTextNode(text));
    const box = $('toasts');
    box.appendChild(t);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 420); }, big ? 3200 : 2300);
  };
  // 머리 위 말풍선 기호 (!, ♪, … 등)
  UI.emote = (getPos, text, dur) => {
    const e = el('div', 'emote', text);
    $('emotes').appendChild(e);
    const it = { e, getPos, t: dur || 1.6 };
    UI.emotes.push(it);
    return it;
  };
  const _v = new THREE.Vector3();
  UI.project = (x, y, z) => { _v.set(x, y, z).project(G.camera); return { x: (_v.x * 0.5 + 0.5) * window.innerWidth, y: (-_v.y * 0.5 + 0.5) * window.innerHeight, ok: _v.z < 1 }; };
  UI.update = (dt) => {
    for (let i = UI.emotes.length - 1; i >= 0; i--) {
      const it = UI.emotes[i];
      it.t -= dt;
      if (it.t <= 0) { it.e.remove(); UI.emotes.splice(i, 1); continue; }
      const p = it.getPos(), s = UI.project(p.x, p.y, p.z);
      it.e.style.left = s.x + 'px'; it.e.style.top = s.y + 'px';
    }
  };
  UI.fade = (on) => new Promise((res) => { $('fade').classList.toggle('on', on); setTimeout(res, 480); });

  /* ------------------------------------------------------------ 대화 */
  const D = (UI.dialog = { open: false, lines: [], i: 0, shown: 0, text: '', choices: null, sel: 0, t: 0, done: null, pitch: 1 });
  D.start = function (o) {
    D.open = true; D.lines = o.lines.slice(); D.i = 0; D.choices = o.choices || null; D.done = o.onDone || null; D.pitch = o.pitch || 1; D.sel = 0; D.speaker = o.speaker || null;
    $('dialog').hidden = false; document.body.classList.add('talking');
    $('dlg-name').textContent = o.name || ''; $('dlg-name').style.display = o.name ? '' : 'none';
    $('dlg-name').style.background = o.color || '';
    $('dlg-hearts').style.display = o.hearts !== undefined ? '' : 'none';
    if (o.hearts !== undefined) $('dlg-hearts').textContent = '♥'.repeat(o.hearts) + '♡'.repeat(Math.max(0, 5 - o.hearts));
    $('dlg-choices').innerHTML = '';
    D.line();
  };
  D.line = function () { D.text = D.lines[D.i]; D.shown = 0; D.t = 0; D.at = performance.now(); $('dlg-text').textContent = ''; $('dlg-next').style.visibility = 'hidden'; $('dlg-choices').innerHTML = ''; if (D.speaker) D.speaker.talking = 1; };
  D.update = function (dt) {
    if (!D.open || D.shown >= D.text.length) return;
    D.t += dt * 34;
    const n = Math.min(D.text.length, Math.floor(D.t));
    if (n > D.shown) {
      if (n % 2 === 0 && D.text[n - 1] !== ' ') snd('blip', { pitch: D.pitch });
      D.shown = n; $('dlg-text').textContent = D.text.slice(0, n);
      if (n >= D.text.length) D.lineDone();
    }
  };
  D.lineDone = function () {
    if (D.speaker) D.speaker.talking = 0;
    const last = D.i >= D.lines.length - 1;
    if (last && D.choices) {
      const box = $('dlg-choices');
      D.choices.forEach((c, k) => { const b = el('button', 'btn' + (k === D.sel ? ' sel' : '')); b.textContent = c.label; b.onclick = () => D.choose(k); b.onmouseenter = () => { if (D.sel !== k) { D.sel = k; D.mark(); snd('tick'); } }; box.appendChild(b); });
    } else $('dlg-next').style.visibility = 'visible';
  };
  D.mark = () => { [...$('dlg-choices').children].forEach((b, k) => b.classList.toggle('sel', k === D.sel)); };
  D.choose = function (k) { const c = D.choices[k]; snd('click'); D.close(true); if (c.fn) c.fn(); };
  D.close = function (silent) { D.open = false; $('dialog').hidden = true; document.body.classList.remove('talking'); if (D.speaker) D.speaker.talking = 0; const f = D.done; D.done = null; if (!silent && f) f(); else if (silent && f && D._always) f(); };
  D.key = function (code) {
    if (!D.open) return false;
    const typing = D.shown < D.text.length, last = D.i >= D.lines.length - 1;
    if (!typing && last && D.choices) {
      if (code === 'ArrowUp' || code === 'KeyW') { D.sel = (D.sel + D.choices.length - 1) % D.choices.length; D.mark(); snd('tick'); }
      else if (code === 'ArrowDown' || code === 'KeyS') { D.sel = (D.sel + 1) % D.choices.length; D.mark(); snd('tick'); }
      else if (code === 'KeyE' || code === 'Space' || code === 'Enter') D.choose(D.sel);
      else if (code === 'Escape') D.choose(D.choices.length - 1);
      return true;
    }
    if (code === 'KeyE' || code === 'Space' || code === 'Enter' || code === 'Escape') {
      // 한 번 누르면 바로 다음 대사로 넘어간다 (글자가 다 나오기를 기다리지 않는다, 목소리도 다음 줄로).
      // 다만 고를 말이 남은 마지막 줄이거나, 줄이 바뀐 지 0.35초 안에 또 눌린 경우(두 번 눌림)는 글만 마저 보여 준다
      const fresh = performance.now() - (D.at || 0) < 350;
      if (typing && ((last && D.choices) || fresh)) { D.shown = D.text.length; $('dlg-text').textContent = D.text; D.lineDone(); }
      else if (!last) { D.i++; snd('click'); D.line(); }
      else { snd('click'); D.close(false); }
    }
    return true;
  };
  $('dialog').addEventListener('click', (e) => { if (e.target.closest('#dlg-choices')) return; D.key('KeyE'); });

  /* ------------------------------------------------------------ 패널 공통 */
  UI.openPanel = function (id) {
    if (G.game && !G.game.canOpenMenu()) return;
    for (const p of document.querySelectorAll('#modal .panel')) p.hidden = p.id !== id;
    $('modal').hidden = false; UI.modal = id; snd('open');
  };
  UI.closeModal = function () { if (!UI.modal) return; $('modal').hidden = true; UI.modal = null; snd('close'); $('c').focus(); if (G.game) G.game.onMenuClosed(); };
  const priceTag = (n) => '<span class="price"><i class="coin"></i>' + n.toLocaleString('ko-KR') + '</span>';

  /* 가방 */
  let bagSel = 0;
  UI.openBag = function () { UI.openPanel('p-bag'); if (UI.modal === 'p-bag') UI.drawBag(); };
  UI.drawBag = function () {
    const gm = G.game, grid = $('bag-grid'); grid.innerHTML = '';
    $('bag-count').textContent = gm.inv.length + ' / ' + gm.BAG_MAX + '칸';
    if (bagSel >= gm.inv.length) bagSel = Math.max(0, gm.inv.length - 1);
    for (let i = 0; i < gm.BAG_MAX; i++) {
      const s = gm.inv[i], b = el('button', 'slot' + (i === bagSel && s ? ' sel' : ''));
      if (s) { b.innerHTML = '<img alt="" src="' + icon(s.id) + '">' + (s.n > 1 ? '<span class="n">' + s.n + '</span>' : ''); b.title = IT.defs[s.id].name; b.onclick = () => { bagSel = i; snd('tick'); UI.drawBag(); }; }
      else b.disabled = true;
      grid.appendChild(b);
    }
    const det = $('bag-detail'); det.innerHTML = '';
    const s = gm.inv[bagSel];
    if (!s) { det.innerHTML = '<p>가방이 비어 있어요.<br>나무를 흔들거나 꽃을 따서 채워 보세요.</p>'; return; }
    const d = IT.defs[s.id];
    det.innerHTML = '<img alt="" src="' + icon(s.id) + '"><b>' + d.name + (s.n > 1 ? ' ×' + s.n : '') + '</b><p>' + d.desc + '</p><div class="price"><i class="coin"></i>' + gm.sellPrice(s.id) + ' <small style="color:var(--ink-soft)">에 팔 수 있어요</small></div>';
    const act = gm.itemAction(s.id);
    if (act) { const b = el('button', 'btn'); b.textContent = act.label; b.disabled = !!act.disabled; if (act.why) b.title = act.why; b.onclick = () => { UI.closeModal(); act.fn(); }; det.appendChild(b); if (act.disabled && act.why) det.appendChild(el('p', '', act.why)); }
  };

  /* 도감 */
  let bookTab = 'fruit', bookSel = null;
  UI.openBook = function () { UI.openPanel('p-book'); if (UI.modal === 'p-book') UI.drawBook(); };
  UI.drawBook = function () {
    const gm = G.game, tabs = $('book-tabs'); tabs.innerHTML = '';
    const cats = IT.cats.filter((c) => c[0] !== 'furn');
    let total = 0, got = 0;
    for (const id of IT.list) { const c = IT.defs[id].cat; if (cats.some((k) => k[0] === c)) { total++; if (gm.book[id]) got++; } }
    $('book-count').textContent = got + ' / ' + total + ' 발견';
    for (const c of cats) { const b = el('button', bookTab === c[0] ? 'on' : ''); b.textContent = c[1]; b.onclick = () => { bookTab = c[0]; bookSel = null; snd('tick'); UI.drawBook(); }; tabs.appendChild(b); }
    const grid = $('book-grid'); grid.innerHTML = '';
    const ids = IT.list.filter((id) => IT.defs[id].cat === bookTab);
    if (!bookSel || ids.indexOf(bookSel) < 0) bookSel = ids.find((id) => gm.book[id]) || ids[0];
    for (const id of ids) {
      const known = !!gm.book[id], b = el('button', 'slot' + (known ? '' : ' locked') + (id === bookSel ? ' sel' : ''));
      b.innerHTML = '<img alt="" src="' + icon(id) + '">';
      b.title = known ? IT.defs[id].name : '아직 발견하지 못했어요';
      b.onclick = () => { bookSel = id; snd('tick'); UI.drawBook(); };
      grid.appendChild(b);
    }
    const det = $('book-detail'), d = IT.defs[bookSel];
    if (gm.book[bookSel]) det.innerHTML = '<img alt="" src="' + icon(bookSel) + '"><b>' + d.name + '</b><p>' + d.desc + '</p>' + priceTag(d.price);
    else det.innerHTML = '<img alt="" src="' + icon(bookSel) + '" style="filter:brightness(0);opacity:.22"><b>？？？</b><p>아직 만나지 못했어요. 마을 곳곳을 살펴보세요.</p>';
  };

  /* 상점 */
  let shopTab = 'buy', shopDef = null;
  UI.openShop = function (def) { shopDef = def; shopTab = 'buy'; UI.openPanel('p-shop'); if (UI.modal === 'p-shop') UI.drawShop(); };
  UI.drawShop = function () {
    const gm = G.game;
    $('shop-title').innerHTML = shopDef.title + ' <span class="price" style="font-size:19px;margin-left:10px"><i class="coin"></i>' + gm.coins.toLocaleString('ko-KR') + '</span>';
    [...$('shop-tabs').children].forEach((b) => { b.classList.toggle('on', b.dataset.t === shopTab); b.onclick = () => { shopTab = b.dataset.t; snd('tick'); UI.drawShop(); }; });
    const rows = $('shop-rows'); rows.innerHTML = '';
    if (shopTab === 'buy') {
      for (const id of shopDef.stock) {
        const d = IT.defs[id], price = gm.buyPrice(id), r = el('div', 'row');
        r.innerHTML = '<img alt="" src="' + icon(id) + '"><div class="grow">' + d.name + '<small>' + d.desc + '</small></div>' + priceTag(price);
        const b = el('button', 'btn'); b.textContent = '사기'; b.disabled = gm.coins < price;
        b.onclick = () => { if (gm.buy(id)) UI.drawShop(); };
        r.appendChild(b); rows.appendChild(r);
      }
    } else {
      if (!gm.inv.length) rows.appendChild(el('p', '', '팔 물건이 없어요.'));
      gm.inv.forEach((s) => {
        const d = IT.defs[s.id], r = el('div', 'row');
        r.innerHTML = '<img alt="" src="' + icon(s.id) + '"><div class="grow">' + d.name + ' ×' + s.n + '</div>' + priceTag(gm.sellPrice(s.id));
        const b1 = el('button', 'btn'); b1.textContent = '1개 팔기'; b1.onclick = () => { gm.sell(s.id, 1); UI.drawShop(); };
        r.appendChild(b1);
        if (s.n > 1) { const b2 = el('button', 'btn alt'); b2.textContent = '모두'; b2.onclick = () => { gm.sell(s.id, s.n); UI.drawShop(); }; r.appendChild(b2); }
        rows.appendChild(r);
      });
    }
  };

  /* 꾸미기 (주인공 키트의 카탈로그를 그대로 보여 준다) */
  UI.openLook = function () {
    const gm = G.game, kit = G.PlayerKit;
    if (!gm.player.actor.setLook || !kit || !kit.catalog) { UI.toast('지금은 옷을 갈아입을 수 없어요.'); return; }
    UI.openPanel('p-look'); if (UI.modal !== 'p-look') return;
    gm.lookMode(true);
    const LABEL = { hat: '모자', glasses: '안경', hair: '머리 모양', hairColor: '머리색', top: '윗옷', bottom: '바지', shoes: '신발', face: '표정' };
    const rows = $('look-rows');
    const draw = () => {
      rows.innerHTML = '';
      const L = gm.player.actor.getLook();
      for (const key in LABEL) {
        if (!kit.catalog[key]) continue;
        const r = el('div', 'row'); r.style.flexWrap = 'wrap';
        r.appendChild(el('b', '', LABEL[key])); r.firstChild.style.cssText = 'font-weight:400;min-width:84px';
        const t = el('div', 'tabs'); t.style.flex = '1';
        for (const item of kit.catalog[key]) { const b = el('button', L[key] === item.id ? 'on' : ''); b.textContent = item.name; b.style.fontSize = '15px'; b.onclick = () => { gm.player.actor.setLook({ [key]: item.id }); snd('tick'); gm.save(); draw(); }; t.appendChild(b); }
        r.appendChild(t); rows.appendChild(r);
      }
    };
    draw();
  };

  /* ------------------------------------------------------------ 타이틀 */
  UI.showTitle = function (hasSave) {
    $('title').hidden = false;
    $('btn-continue').hidden = !hasSave;
    $('btn-new').textContent = hasSave ? '처음부터 다시' : '시작하기';
    $('btn-continue').onclick = () => G.game.start(true);
    let sure = !hasSave;
    $('btn-new').onclick = () => { if (!sure) { sure = true; $('btn-new').textContent = '정말요? 한 번 더 누르면 지워져요'; return; } G.game.start(false); };
    $('btn-howto').onclick = () => { $('modal').hidden = false; for (const p of document.querySelectorAll('#modal .panel')) p.hidden = p.id !== 'p-help'; UI.modal = 'p-help'; };
  };
  // 누른 단추에 초점이 남아 있으면 Space · Enter 가 그 단추를 또 누르게 되므로 초점을 뗀다
  UI.hideTitle = () => { $('title').hidden = true; const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); };

  /* ------------------------------------------------------------ 터치 조작 */
  function setupTouch() {
    input.touch = true;
    document.body.classList.add('touch');
    const joy = $('joy'), knob = joy.firstElementChild;
    let id = null;
    const move = (t) => {
      const r = joy.getBoundingClientRect();
      let x = (t.clientX - (r.left + r.width / 2)) / (r.width / 2), y = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
      input.joy.x = x; input.joy.y = y;
      knob.style.transform = 'translate(' + x * 38 + 'px,' + y * 38 + 'px)';
    };
    joy.addEventListener('touchstart', (e) => { id = e.changedTouches[0].identifier; move(e.changedTouches[0]); e.preventDefault(); }, { passive: false });
    joy.addEventListener('touchmove', (e) => { for (const t of e.changedTouches) if (t.identifier === id) move(t); e.preventDefault(); }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === id) { id = null; input.joy.x = input.joy.y = 0; knob.style.transform = ''; } };
    joy.addEventListener('touchend', end); joy.addEventListener('touchcancel', end);
    $('tA').addEventListener('touchstart', (e) => { e.preventDefault(); G.game.onKey('KeyE'); }, { passive: false });
    $('tB').addEventListener('touchstart', (e) => { e.preventDefault(); G.game.onKey('Space'); }, { passive: false });
    $('tA').onclick = () => G.game.onKey('KeyE');
    // 대사가 나오는 동안에는 E 단추가 숨으므로 화면 아무 데나 톡 치면 다음 대사로 (고를 말이 떠 있을 때는 그 단추를 누른다)
    let tap = null;
    const cv = $('c');
    cv.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; tap = UI.dialog.open && e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: performance.now() } : null; }, { passive: true });
    cv.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0], q = tap; tap = null;
      if (!q || !UI.dialog.open || UI.modal || $('dlg-choices').children.length) return;
      if (Math.hypot(t.clientX - q.x, t.clientY - q.y) > 14 || performance.now() - q.at > 450) return;
      e.preventDefault(); UI.dialog.key('KeyE');
    }, { passive: false });
    $('tB').onclick = () => G.game.onKey('Space');
  }
})();
