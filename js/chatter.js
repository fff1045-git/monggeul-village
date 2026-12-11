'use strict';
/* 몽글마을 · chatter — 머리 위 말풍선 대사
   마을 사람들: 다가가면 인사하고, 혼잣말을 하고, 주인공이 하는 일에 한마디 거들고, 말을 걸면 대답한다
   주인공: 물건을 얻거나 하루가 바뀔 때 혼잣말을 하고, 대화에서 고른 말을 직접 말하고,
           T 키(또는 말풍선 단추)로 하고 싶은 말을 골라서 · 직접 써서 말한다
   목소리: js/voice.js 가 있으면 대사를 실제 음성으로 말한다 (말풍선 · 대화 창 모두). 글자는 말하는 속도에 맞춰 나오고,
           대화에서는 주인공이 말을 마친 다음에 이웃이 대답한다. 목소리가 없는 줄은 예전처럼 글자 소리만 난다.
           대사를 고치거나 더하면 tools/voice/ 의 도구로 음성을 다시 만든다 (js/voice.js 머리말 참고).
   다른 파일에서 쓰려면:  G.chatter.me('안녕!')  ·  G.chatter.npc('moka', '어서 와!')  ·  G.chatter.speak('같이 놀자!') */
(function () {
  const THREE = window.THREE, G = window.G;
  const GM = G.game, UI = G.ui, CH = G.chars, IT = G.items;
  if (!GM || !UI || !CH) return;
  const P = GM.player, cam = GM.cam;
  const R = Math.random;
  const pick = (a) => a[Math.floor(R() * a.length)];
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const CT = (G.chatter = { list: [], quiet: 0, meCd: 0 });
  const timeIdx = () => { const h = G.env.hour; return h >= 5 && h < 11 ? 0 : h < 17 ? 1 : h < 20 ? 2 : 3; };

  /* ------------------------------------------------------------ 대사 */
  // 마을 사람들 (말투: 모카 다정한 반말 · 보리 먹보 · 루루 존댓말 · 퐁이 무뚝뚝)
  const LINES = {
    moka: {
      color: '#b9785a', pitch: 0.82,
      hello: ['어서 와!', '오, 왔구나! 반가워.', '오늘도 좋은 얼굴이네!', '천천히 구경하고 가~'],
      helloNight: ['이 밤에 산책이야? 어서 와.', '늦게까지 부지런하네!'],
      idle: ['싱싱한 씨앗 있어요~', '오늘은 손님이 좀 오려나…', '좌판 정리 끝! 뿌듯하다.', '버섯 수프가 생각나네.', '흠흠~ 장사 준비 완료!', '가구는 튼튼한 게 최고지.'],
      morning: ['아침 공기가 상쾌하네!', '오늘 첫 손님은 누굴까?'],
      night: ['슬슬 좌판을 덮을까…', '별 보면서 장사하는 것도 괜찮네.'],
      react: { fish: ['오, 저녁거리 잡았네!'], bug: ['와, 잽싸다!'], fruit: ['잘 익은 걸 골랐네!'], crop: ['텃밭 솜씨가 늘었는걸!'], flower: ['향기가 여기까지 나네.'], find: ['좋은 걸 주웠네!'], look: ['어머, 새로 꾸몄어? 잘 어울려!'] },
      reply: {
        hello: ['안녕! 오늘도 반가워.', '어서 와! 구경할래?'], bye: ['잘 가! 또 들러~', '조심히 가!'], thanks: ['별말씀을! 또 와.', '나야말로 고맙지!'], sorry: ['괜찮아, 괜찮아.', '에이, 그럴 수도 있지.'],
        sleepy: ['얼른 가서 푹 자!', '푹신한 침대도 팔고 있어~'], hungry: ['버섯 수프 끓여 줄까?', '텃밭 채소가 최고야!'], play: ['가게 끝나면 놀자!', '좌판 지키면서 수다나 떨까?'],
        laugh: ['하하, 너 참 재밌다!', '덕분에 나도 웃네.'], sad: ['무슨 일 있어? 힘내!', '따뜻한 수프 한 그릇 어때?'], help: ['모르는 건 뭐든 물어봐!', '말을 걸면 자세히 알려 줄게.'],
        like: ['어머, 기분 좋은 말이네!', '너도 정말 멋져!'], weather: ['이런 날은 장사가 잘돼!', '날씨 덕에 기분이 좋네.'], ask: ['음, 그건 나도 잘 모르겠네!', '글쎄… 같이 생각해 볼까?'],
        other: ['그렇구나!', '오호, 그래?', '응응, 듣고 있어.'],
      },
    },
    bori: {
      color: '#dd8a3c', pitch: 1.28,
      hello: ['안녕! 뭐 맛있는 거 있어?', '왔구나! 같이 놀자!', '어, 안녕! 배고프지 않아?'],
      helloNight: ['밤이다! 모닥불 쬐러 왔어?', '별 보러 왔구나?'],
      idle: ['배고프다… 꼬르륵.', '도토리가 어디 떨어졌나~', '모닥불은 언제 봐도 좋아.', '하암, 졸려.', '사과가 먹고 싶다…', '오늘 간식은 뭘까?'],
      morning: ['아침밥! 아침밥!', '하암… 좋은 아침.'],
      night: ['마시멜로 굽고 싶다.', '모닥불이 타닥타닥~'],
      react: { fish: ['우와, 물고기다! 구워 먹자!'], bug: ['오, 잡았다!'], fruit: ['맛있겠다… 한 입만!'], crop: ['와, 채소다! 수프 끓이자!'], flower: ['꽃은… 못 먹지?'], find: ['뭐 주웠어? 먹는 거야?'], look: ['우와, 멋있다! 나도 꾸미고 싶어!'] },
      reply: {
        hello: ['안녕 안녕!', '헤헤, 안녕!'], bye: ['또 놀자!', '잘 가~ 내일 봐!'], thanks: ['에헤헤, 뭘~', '천만에!'], sorry: ['괜찮아! 간식 주면 다 용서!', '에이, 신경 쓰지 마.'],
        sleepy: ['나도 졸려… 하암.', '잘 자! 좋은 꿈 꿔!'], hungry: ['나도 나도! 사과 따러 갈까?', '꼬르륵… 같이 먹자!'], play: ['좋아! 뭐 하고 놀까?', '술래잡기 하자!'],
        laugh: ['히히히!', '아하하, 재밌다!'], sad: ['맛있는 거 먹으면 나아져!', '토닥토닥, 힘내.'], help: ['내가 도와줄게! 뭐든 말해.', '나무를 흔들어 봐. 뭐든 나와!'],
        like: ['헤헤, 나도 네가 좋아!', '너 최고!'], weather: ['이런 날은 소풍 가야지!', '바람 냄새 좋다~'], ask: ['음… 모르겠다! 헤헤.', '먹는 거야? 아니면 몰라!'],
        other: ['오오, 그렇구나!', '응응!', '그래서 그래서?'],
      },
    },
    ruru: {
      color: '#e488ae', pitch: 1.55,
      hello: ['어머, 안녕하세요!', '오셨네요. 반가워요!', '안녕하세요, 좋은 하루예요.'],
      helloNight: ['밤 산책 나오셨어요?', '달빛이 참 곱지요?'],
      idle: ['꽃들아, 잘 잤니?', '오늘 바람이 참 좋아요.', '나비가 놀러 왔으면.', '물 줄 시간이에요~', '이 꽃잎 색 좀 보세요.', '랄라~ ♪'],
      morning: ['이슬이 반짝반짝해요.', '아침 햇살이 따뜻해요.'],
      night: ['반딧불이가 예뻐요.', '꽃들도 잠들 시간이에요.'],
      react: { fish: ['어머, 큰 물고기네요!'], bug: ['살살 다뤄 주세요~'], fruit: ['맛있게 익었네요!'], crop: ['정성껏 키우셨네요!'], flower: ['어머, 고운 꽃이에요!'], find: ['좋은 걸 찾으셨네요.'], look: ['어머, 정말 잘 어울려요!'] },
      reply: {
        hello: ['안녕하세요! 좋은 하루 보내세요.', '반가워요!'], bye: ['조심히 가세요!', '또 놀러 오세요~'], thanks: ['별말씀을요!', '제가 더 고맙지요.'], sorry: ['괜찮아요, 정말로요.', '마음 쓰지 마세요.'],
        sleepy: ['푹 쉬세요. 좋은 꿈 꾸세요.', '따뜻하게 주무세요.'], hungry: ['딸기 케이크 구워 드릴까요?', '꽃차 한 잔 어때요?'], play: ['좋아요! 꽃밭에서 놀아요.', '꽃다발 같이 만들어요!'],
        laugh: ['후훗, 재밌어요.', '웃는 얼굴이 꽃 같아요.'], sad: ['괜찮아질 거예요. 힘내세요.', '꽃을 보면 기분이 나아져요.'], help: ['제가 도울 수 있을까요?', '꽃은 물을 주면 더 빨리 피어요.'],
        like: ['어머, 고마워요!', '저도 좋아해요!'], weather: ['꽃들이 좋아하는 날씨예요.', '산책하기 딱 좋아요.'], ask: ['글쎄요… 잘 모르겠어요.', '음, 꽃들에게 물어볼까요?'],
        other: ['그렇군요!', '어머, 그래요?', '네, 듣고 있어요.'],
      },
    },
    pong: {
      color: '#5a98cc', pitch: 1.04,
      hello: ['어이, 왔어?', '쉿… 아, 너구나.', '오, 낚시하러 왔나?'],
      helloNight: ['밤낚시 하러 왔군.', '이 시간엔 메기가 나와.'],
      idle: ['…왔다! 아, 아니네.', '큰 놈은 기다림으로 낚는 거야.', '찌가 흔들린 것 같은데…', '오늘은 물때가 좋군.', '후우… 조용해서 좋다.', '미끼가 다 떨어졌네.'],
      morning: ['아침 물고기는 예민해.', '안개 낀 물가가 최고지.'],
      night: ['물소리만 들리는군.', '메기 수염이 보였어.'],
      react: { fish: ['오, 손맛 좋았겠다!', '제법인데?'], bug: ['미끼로 쓸 건 아니지?'], fruit: ['그건 못 낚지.'], crop: ['농사도 낚시처럼 기다림이지.'], flower: ['…예쁘군.'], find: ['조약돌이면 나 줘.'], look: ['흠, 나쁘지 않군.'] },
      reply: {
        hello: ['어, 안녕.', '그래, 왔구나.'], bye: ['그래, 또 보자.', '조심해서 가.'], thanks: ['뭘, 그 정도로.', '…별거 아니야.'], sorry: ['됐어, 괜찮아.', '물고기만 안 쫓으면 돼.'],
        sleepy: ['가서 자. 낚시는 내일도 있어.', '잘 자라.'], hungry: ['붕어 한 마리 구워 줄까.', '물가에선 뭐든 맛있지.'], play: ['낚시가 제일 재밌는 놀이야.', '같이 찌나 보자.'],
        laugh: ['…풉.', '하하, 물고기 놀란다.'], sad: ['물 보고 있으면 좀 나아져.', '…힘내라.'], help: ['찌가 쑥 들어갈 때 당겨.', '모르는 건 말 걸어서 물어봐.'],
        like: ['…고맙다.', '흠흠, 쑥스럽군.'], weather: ['이런 날 잘 물려.', '바람이 없어서 좋군.'], ask: ['글쎄. 물고기한테 물어봐.', '음… 모르겠다.'],
        other: ['그렇군.', '흠.', '…그래.'],
      },
    },
  };
  // 주인공
  const ME_LINES = {
    start: ['오늘도 느긋하게 지내 볼까!', '좋은 하루 시작!', '오늘은 뭘 하고 놀까?'],
    first: ['우와, 처음 보는 거야!', '새로운 발견이다!', '도감에 적어 둬야지!'],
    fruit: ['맛있겠다!', '잘 익었네~', '아삭아삭하겠다.'],
    crop: ['잘 자랐다!', '내가 키운 거야!', '싱싱하다~'],
    flower: ['향기 좋다~', '예쁘다!'],
    bug: ['잡았다!', '살금살금… 성공!'],
    fish: ['낚았다!', '손맛 좋다!'],
    find: ['이건 주워 가야지.', '오, 쓸 만한데?'],
    other: ['좋았어!', '챙겨 두자.'],
    full: ['가방이 꽉 찼네…', '더는 못 넣겠어.'],
    coins: ['와, 용돈 생겼다!', '부자가 된 기분이야!'],
    morning: ['새 아침이다!', '잘 잤다~', '오늘도 힘내자!'],
    evening: ['벌써 노을이 지네.', '하루가 금방 가네.'],
    night: ['별이 떴다… 예쁘다.', '밤공기가 시원해.'],
    home: ['집이 최고야.', '다녀왔습니다~'],
    visit: ['실례합니다~', '와, 아늑하다!'],                              // 이웃집 · 텐트에 들어갈 때 (js/interior.js)
    visitOut: ['또 놀러 올게!', '잘 놀다 갑니다~'],                       // 이웃집 · 텐트에서 나올 때
    out: ['다녀오겠습니다!', '바깥 공기 좋다!'],
    idle: ['뭐 하고 놀까?', '바람이 솔솔 분다.', '흥얼흥얼~ ♪', '오늘도 평화롭네.'],
    look: ['어때, 잘 어울려?', '새 모습, 마음에 들어!', '기분 전환 완료!'],
    hot: ['앗 뜨거!', '앗, 뜨거워!'],                                   // 모닥불에 너무 다가갔을 때 (js/game.js)
    hi: (name) => ['안녕, ' + name + '!', name + ', 안녕!', '좋은 하루야, ' + name + '!'],
  };
  // 대화 선택지 → 주인공이 실제로 하는 말
  const SPOKEN = { '물건 볼래': '물건 좀 볼게!', '부탁한 것 가져왔어!': '부탁한 것 가져왔어!', '부탁이 뭐였지?': '부탁이 뭐였더라?', '도울 일 있어?': '혹시 도울 일 있어?', '맡겨 줘!': '좋아, 나한테 맡겨!', '다음에…': '미안, 다음에 도울게.', '수다 떨기': '우리 수다 떨자!', '다음에 봐': '다음에 또 봐!', '집 구경 시켜 줘': '집 구경 시켜 줘!', '요즘 어때?': '요즘 어떻게 지내?', '다음에 또 올게': '다음에 또 올게!' };   // 뒤 셋: 이웃집 · 텐트 · 풍차 안 대화 (js/interior.js)
  // 말하기: 무슨 말인지 대강 알아듣는다
  const KINDS = [
    ['sleepy', /졸려|졸리|잘 ?자|굿나잇|자러|피곤/], ['bye', /잘 ?가|또 봐|다음에 봐|바이|bye|잘 있어|갈게/i], ['hello', /안녕|하이|반가|헬로|hello|좋은 아침/i],
    ['thanks', /고마|감사|땡큐|thank/i], ['sorry', /미안|죄송|sorry/i], ['hungry', /배고|맛있|먹고|먹자|밥|간식|냠/], ['play', /놀자|놀까|같이|함께|심심/],
    ['laugh', /ㅋ|ㅎㅎ|하하|히히|웃/], ['sad', /슬퍼|슬프|힘들|우울|ㅠ|ㅜ|속상|외로/], ['help', /도와|도움|help|모르겠|어떻게/i], ['like', /좋아|최고|멋|예쁘|이쁘|귀엽|사랑|대단|짱/],
    ['weather', /날씨|비가|해가|덥|춥|바람|맑/], ['ask', /\?|뭐 ?해|뭐야|어디|언제|왜|누구/],
  ];
  const classify = (t) => { for (const k of KINDS) if (k[1].test(t)) return k[0]; return 'other'; };
  const FACE_FOR = { hello: 'smile', bye: 'smile', thanks: 'happy', like: 'happy', laugh: 'happy', play: 'happy', sad: 'sad', sorry: 'sad', sleepy: 'sleepy', hungry: 'sad', ask: 'surprised' };
  const QUICK = ['안녕!', '고마워!', '좋아!', '미안해…', '배고파~', '같이 놀자!', '오늘 날씨 좋다!', '최고야!', '하하하!', '잘 자!'];

  /* ------------------------------------------------------------ 말풍선 */
  const css = document.createElement('style');
  css.textContent = `
#says { position: fixed; inset: 0; pointer-events: none; z-index: 6; }
.say { position: absolute; left: 0; top: 0; max-width: min(250px, 64vw); padding: 8px 14px 9px; border-radius: 18px; background: var(--white); border: 3px solid var(--ink); color: var(--ink); font-size: 17px; line-height: 1.32; text-align: center; word-break: keep-all; overflow-wrap: anywhere; box-shadow: 0 4px 0 rgba(90, 70, 54, .16); transform: translate(-50%, -100%); transform-origin: 50% 100%; animation: say-pop .26s cubic-bezier(.3, 1.5, .5, 1); }
.say::after { content: ''; position: absolute; left: 50%; bottom: -12px; margin-left: -9px; border: 9px solid transparent; border-top-color: var(--ink); border-bottom: none; }
.say::before { content: ''; position: absolute; left: 50%; bottom: -7px; margin-left: -6px; border: 6px solid transparent; border-top-color: var(--white); border-bottom: none; z-index: 1; }
.say.me { background: #fff6d6; }
.say.me::before { border-top-color: #fff6d6; }
.say.out { opacity: 0; transition: opacity .22s; }
.say b { position: absolute; left: 10px; top: -15px; padding: 0 9px; border-radius: 9px; background: var(--terra); color: #fff; font-weight: 400; font-size: 12.5px; line-height: 19px; border: 2px solid var(--ink); white-space: nowrap; }
.say .ghost { visibility: hidden; }
@keyframes say-pop { from { transform: translate(-50%, -100%) scale(.5); opacity: 0; } }
#p-say { width: min(560px, 100%); }
#p-say .tabs button { font-size: 17px; }
#p-say .say-row { display: flex; gap: 8px; }
#say-input { flex: 1; min-width: 0; font-family: var(--font); font-size: 19px; padding: 8px 14px; border-radius: 14px; border: 3px solid var(--ink); background: var(--white); color: var(--ink); user-select: text; -webkit-user-select: text; touch-action: auto; outline: none; }
#say-input:focus { box-shadow: 0 0 0 3px var(--sun); }
#say-voice { align-items: center; margin-top: 10px; }
#say-voice span { font-size: 16px; opacity: .75; margin-right: 2px; }
#say-voice button { font-size: 16px; padding: 4px 13px; }
#dlg-choices.picked { pointer-events: none; }
#dlg-choices.picked .btn:not(.sel) { opacity: .4; }`;
  document.head.appendChild(css);
  const layer = el('div'); layer.id = 'says';
  document.body.appendChild(layer);

  const _v = new THREE.Vector3();
  const meGender = () => { const a = P.actor, l = a && a.getLook ? a.getLook() : null; return l && l.gender === 'f' ? 'f' : 'm'; };
  const ME = { id: 'me', isMe: true, pitch: 1.18, vkey: () => 'me_' + meGender(), pos: (o) => o.set(P.x, P.y + ((P.actor && P.actor.height) || 1.3) + 0.36, P.z), actor: () => P.actor };
  const npcSpeaker = (n) => n._sp || (n._sp = { id: n.id, n, vkey: () => n.id, pitch: (LINES[n.id] || {}).pitch || 1, color: (LINES[n.id] || {}).color, name: CH.FOLK[n.id] ? CH.FOLK[n.id].name : '', pos: (o) => o.set(n.x, n.y + (n.actor.height || 1.28) + 0.44, n.z), actor: () => n.actor });
  function setTalking(sp, on) {
    const a = sp.actor();
    if (!a) return;
    if (a.kit && a.kit.setTalking) a.kit.setTalking(on);
    else if (on || !(UI.dialog.open && UI.dialog.speaker === a)) a.talking = on ? 1 : 0;     // 대화 창이 말하는 중이면 건드리지 않는다
  }
  /* 목소리 (js/voice.js) — 보이지 않을 말풍선은 소리도 내지 않는다. 멀리 있는 이웃의 말은 작게 들린다 */
  const nearVol = (n) => Math.max(0.3, Math.min(1, 1.25 - GM.dist(n.x, n.z) / 10));
  function voiceFor(sp, text, o) {
    const V = G.voice;
    if (!V || !sp.vkey || GM.state !== 'play' || UI.modal || (UI.dialog.open && !o.force)) return null;
    return V.say(sp.vkey(), text, { actor: sp.actor(), vol: sp.n ? nearVol(sp.n) : 1 });
  }
  // 말을 마친 뒤에 이어질 일: 목소리가 있으면 말이 끝난 뒤 gap 초, 없으면 plain 초 뒤
  function afterSaid(b, gap, fn, plain) { if (b && b.voice) b.after = { gap, fn }; else GM.after(plain, fn); }
  function said(b) { const a = b.after; if (!a) return; b.after = null; GM.after(a.gap, a.fn); }
  function kill(b, instant) {
    const i = CT.list.indexOf(b);
    if (i >= 0) CT.list.splice(i, 1);
    if (b.voice) { if (!b.voice.done) b.voice.stop(); } else if (b.shown < b.text.length) setTalking(b.sp, false);
    said(b);
    if (instant) b.e.remove(); else { b.e.classList.add('out'); setTimeout(() => b.e.remove(), 240); }
  }
  // 말풍선 하나 띄우기 (같은 사람이 다시 말하면 앞의 것은 바로 사라진다)
  CT.say = function (sp, text, o) {
    o = o || {};
    text = String(text || '');
    if (!text) return null;
    for (let i = CT.list.length - 1; i >= 0; i--) if (CT.list[i].sp === sp) kill(CT.list[i], true);
    const e = el('div', 'say' + (sp.isMe ? ' me' : ''));
    if (sp.name) { const tag = el('b'); tag.textContent = sp.name; if (sp.color) tag.style.background = sp.color; e.appendChild(tag); }
    const span = el('span'), ghost = el('span', 'ghost');
    ghost.textContent = text;
    e.appendChild(span); e.appendChild(ghost);
    e.style.display = 'none';
    layer.appendChild(e);
    const b = { sp, e, span, ghost, text, shown: 0, t: 0, hold: o.hold || Math.max(1.7, Math.min(4.6, 1.2 + text.length * 0.085)), force: !!o.force, w: 0, voice: null, after: null, heard: false };
    CT.list.push(b);
    b.voice = voiceFor(sp, text, o);
    if (!b.voice) setTalking(sp, true);                 // 목소리가 있으면 입은 소리에 맞춰 움직인다 (voice.js)
    return b;
  };
  function drawBubbles(dt) {
    if (!CT.list.length) return;
    const hideAll = GM.state !== 'play' || !!UI.modal, dlg = UI.dialog.open;
    const w = window.innerWidth, h = window.innerHeight;
    G.camera.updateMatrixWorld();
    for (let i = CT.list.length - 1; i >= 0; i--) {
      const b = CT.list[i];
      let v = b.voice;
      if (v && v.failed) { v = b.voice = null; if (b.shown < b.text.length) setTalking(b.sp, true); }   // 소리를 내지 못했다: 글자만
      if (v && v.started && !b.heard) {                 // 말을 시작했다: 말하는 동안은 다른 혼잣말이 끼어들지 않게
        b.heard = true; b.hold = Math.min(b.hold, 1.5);
        if (b.sp.isMe) { CT.meCd = Math.max(CT.meCd, v.dur + 1); CT.quiet = Math.max(CT.quiet, v.dur + 0.5); } else CT.quiet = Math.max(CT.quiet, v.dur + 1.2);
      }
      if (b.shown < b.text.length) {
        let n;
        if (v) n = v.chars();                           // 글자는 말하는 속도에 맞춰 나온다
        else { b.t += dt * 26; n = Math.min(b.text.length, Math.floor(b.t)); }
        if (n > b.shown) {
          if (!v && n % 3 === 0 && b.text[n - 1] !== ' ' && !hideAll && G.audio) G.audio.play('blip', { pitch: b.sp.pitch });
          b.shown = n; b.span.textContent = b.text.slice(0, n); b.ghost.textContent = b.text.slice(n);
          if (n >= b.text.length && !v) setTalking(b.sp, false);
        }
      } else if (!v || v.done) { said(b); b.hold -= dt; if (b.hold <= 0) { kill(b); continue; } }
      if (v && !v.done && b.sp.n) { b.sp.pos(_v); _v.project(G.camera); v.space(Math.max(-0.55, Math.min(0.55, _v.x * 0.55)), nearVol(b.sp.n)); }   // 화면 왼쪽 · 오른쪽, 멀고 가까움
      if (hideAll || (dlg && !b.force)) { b.e.style.display = 'none'; continue; }
      b.sp.pos(_v); _v.project(G.camera);
      if (_v.z > 1 || Math.abs(_v.x) > 1.12 || _v.y > 1.25 || _v.y < -1.05) { b.e.style.display = 'none'; continue; }
      b.e.style.display = '';
      if (!b.w) b.w = b.e.offsetWidth;
      const half = b.w / 2 + 8;
      b.e.style.left = Math.max(half, Math.min(w - half, (_v.x * 0.5 + 0.5) * w)) + 'px';
      b.e.style.top = Math.max(56, (-_v.y * 0.5 + 0.5) * h) + 'px';
    }
  }

  /* ------------------------------------------------------------ 마을 사람들 */
  function sayNpc(n, text, o) { CT.quiet = 3.5; return CT.say(npcSpeaker(n), text, o); }
  CT.npc = (id, text, o) => { const n = (GM.npcs || []).find((q) => q.id === id); return n ? sayNpc(n, text, o) : null; };
  const lookAtMe = (n) => { if (n.state === 'walk') n.state = 'idle'; n.t = Math.max(n.t || 0, 3.5); n.yawT = Math.atan2(P.x - n.x, P.z - n.z); };
  function npcTick(dt) {
    CT.quiet -= dt;
    if (GM.state !== 'play' || GM.indoor || UI.modal || UI.dialog.open) return;
    const ti = timeIdx();
    for (const n of GM.npcs || []) {
      const L = LINES[n.id];
      if (!L) continue;
      const c = n._ct || (n._ct = { greet: 0, away: true, mutter: 5 + R() * 9, last: '' });
      const d = GM.dist(n.x, n.z);
      c.greet -= dt;
      if (d > 6) c.away = true;
      if (n.state === 'talk') continue;
      if (d < 3.1 && c.away && c.greet <= 0 && CT.quiet <= 0.6) {        // 다가오면 인사
        c.away = false; c.greet = 40 + R() * 30; c.mutter = 10 + R() * 8;
        sayNpc(n, pick(ti === 3 && L.helloNight ? L.helloNight : L.hello));
        lookAtMe(n);
        n.actor.play('wave');
        continue;
      }
      if (d < 11) {                                                       // 근처에 있으면 가끔 혼잣말
        c.mutter -= dt;
        if (c.mutter <= 0 && CT.quiet <= 0 && d > 1.6) {
          c.mutter = 12 + R() * 12;
          const pool = ti === 3 && L.night ? L.night.concat(L.idle) : ti === 0 && L.morning ? L.morning.concat(L.idle) : L.idle;
          let line = pick(pool);
          if (line === c.last) line = pick(pool);
          c.last = line;
          sayNpc(n, line);
        }
      }
    }
  }
  const nearest = (range) => { let best = null, bd = range; if (!GM.indoor) for (const n of GM.npcs || []) { if (n.state === 'talk' || !LINES[n.id]) continue; const d = GM.dist(n.x, n.z); if (d < bd) { bd = d; best = n; } } return best; };
  // 주인공이 한 일에 가까운 이웃이 한마디 거든다
  function react(kind, delay) {
    const n = nearest(7.5);
    if (!n) return;
    const pool = LINES[n.id].react[kind];
    if (!pool) return;
    GM.after(delay || 1.2, () => { if (UI.dialog.open || UI.modal || n.state === 'talk' || GM.indoor) return; lookAtMe(n); sayNpc(n, pick(pool)); });
  }
  // 주인공이 한마디 한 뒤에 이웃이 거든다 (목소리가 있으면 말이 끝난 다음에)
  const reactAfter = (b, kind, plain) => { if (b && b.voice) b.after = { gap: 0.01, fn: () => react(kind, 0.4) }; else react(kind, plain); };

  /* ------------------------------------------------------------ 주인공 */
  function meSay(text, o) {
    o = o || {};
    if (GM.state !== 'play' || !text) return null;
    if (UI.dialog.open && !o.dlg) return null;                          // 대화 창이 말하는 동안에는 혼잣말을 하지 않는다 (o.dlg: 대화 속에서 주인공이 하는 말)
    if (!o.force && (CT.meCd > 0 || UI.modal || (G.voice && G.voice.busy()))) return null;   // 누가 말하는 중이면 지나가는 혼잣말은 넘어간다
    CT.meCd = o.cd !== undefined ? o.cd : 6;
    const a = P.actor;
    if (o.act && a && !a.busy && P.lock <= 0 && !GM.fishing) a.play(o.act);
    if (o.face && a && a.kit && a.kit.emote) a.kit.emote(o.face, 1.9);
    return CT.say(ME, text, o);
  }
  CT.me = (text, o) => meSay(text, Object.assign({ force: true, dlg: true }, o || {}));
  CT.ouch = () => meSay(pick(ME_LINES.hot), { force: true, cd: 2.5, face: 'surprised' });   // 모닥불: "앗 뜨거!"
  // 말하기: 주인공이 말하고, 가까운 이웃이 알아듣고 대답한다
  CT.speak = function (text) {
    text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!text || GM.state !== 'play') return;
    const kind = classify(text), n = nearest(6.5);
    if (n) GM.faceTo(n.x, n.z);
    const mine = meSay(text, { force: true, cd: 3, act: kind === 'hello' || kind === 'bye' ? 'wave' : 'talk', face: FACE_FOR[kind] });
    if (!n) return;
    const rp = LINES[n.id].reply, pool = rp[kind] || rp.other;
    lookAtMe(n);
    afterSaid(mine, 0.3, () => {                          // 주인공이 말을 마치면 대답한다
      if (UI.dialog.open || n.state === 'talk' || GM.indoor) return;
      lookAtMe(n);
      sayNpc(n, pick(pool));
      n.actor.play(kind === 'hello' || kind === 'bye' ? 'wave' : kind === 'like' || kind === 'thanks' || kind === 'laugh' || kind === 'play' ? 'cheer' : 'nod');
    }, 0.9 + text.length * 0.04);
  };

  // 물건을 얻었을 때 · 가방이 찼을 때
  const give0 = GM.give;
  GM.give = function (id) {
    const first = !GM.book[id];
    const ok = give0.apply(GM, arguments);
    try {
      const cat = (IT.defs[id] || {}).cat;
      if (!ok) meSay(pick(ME_LINES.full), { force: true, cd: 8, face: 'sad' });
      else if (cat === 'seed' || cat === 'plot' || cat === 'furn') { /* 산 물건에는 말하지 않는다 */ }
      else if (first) reactAfter(meSay(pick(ME_LINES.first), { force: true, face: 'surprised' }), cat, 1.7);
      else if (R() < 0.38) { const b = meSay(pick(ME_LINES[cat] || ME_LINES.other), { face: 'happy' }); if (R() < 0.5) reactAfter(b, cat, 1.5); }
    } catch (e) { /* 대사는 없어도 게임은 계속된다 */ }
    return ok;
  };
  const coins0 = GM.addCoins;
  GM.addCoins = function (n) { const r = coins0.apply(GM, arguments); if (n >= 300 && R() < 0.6) meSay(pick(ME_LINES.coins), { face: 'happy' }); return r; };
  const newDay0 = GM.onNewDay;
  GM.onNewDay = function () { const r = newDay0.apply(GM, arguments); GM.after(2.2, () => meSay(pick(ME_LINES.morning), { force: true })); return r; };
  /* ------------------------------------------------------------ 대화 창: 목소리와 주고받는 차례 */
  const D = UI.dialog;
  const npcOfActor = (a) => (GM.npcs || []).find((n) => n.actor === a);
  const meSpeaking = () => CT.list.some((b) => b.sp === ME && b.voice && !b.voice.done);
  function dlgHush() { const q = D._vq; D._vq = null; if (q && q.h && !q.h.done) q.h.stop(); }
  // 줄이 바뀔 때 그 줄의 목소리를 준비한다. 실제로 말을 시작하는 것은 D.update — 주인공이 하던 말을 마친 뒤
  const line0 = D.line;
  D.line = function () {
    dlgHush();
    for (const b of CT.list) if (!b.force && b.voice && !b.voice.done) b.voice.stop();      // 대화 창에 가려지는 말풍선의 목소리는 멈춘다
    line0.call(D);
    const V = G.voice;
    if (!V || !D.text || !V.on()) return;
    const n = D.speaker ? npcOfActor(D.speaker) : null;
    const key = n ? n.id : D.speaker ? (D.speaker.vkey || null) : 'guide';   // 말하는 이가 없는 줄 = 안내 · 마을 사람이 아닌 손님은 제 목소리 묶음(vkey, 예: 바닷가의 해랑 'bard')
    if (!key) return;
    D._vq = { key, text: D.text, actor: D.speaker, t: 0, h: null };
    if (D.speaker) D.speaker.talking = 0;                                 // 입은 소리가 날 때 움직인다
  };
  const dlgUpdate0 = D.update;
  D.update = function (dt) {
    const q = D._vq, V = G.voice;
    if (!q) return dlgUpdate0.call(D, dt);
    if (!V || !D.open || q.text !== D.text) { dlgHush(); return dlgUpdate0.call(D, dt); }
    if (D.shown >= D.text.length) return;                                 // 글은 다 나왔다 (목소리는 끝까지 이어진다)
    const plain = () => { D._vq = null; if (q.actor) q.actor.talking = 1; return dlgUpdate0.call(D, dt); };   // 목소리가 없는 줄: 예전처럼 글자만
    q.t += dt;
    if (!q.h) {
      if (q.t < 0.12 || (meSpeaking() && q.t < 4)) return;               // 주인공이 말을 마칠 때까지 기다린다
      if (V.packs[q.key] === undefined && q.t < 1.6) { V.load(q.key); return; }   // 목소리 묶음을 읽는 중이면 잠깐 기다린다
      q.h = V.say(q.key, q.text, { actor: q.actor, strict: q.key === 'guide' });
      if (!q.h) return plain();
    }
    if (q.h.failed) return plain();
    if (!q.h.started) return;
    D.t = Math.max(D.shown, q.h.chars());                                 // 글자는 말하는 속도에 맞춰 나온다
    V.hush = true;
    try { dlgUpdate0.call(D, 0); } finally { V.hush = false; }
  };
  const close0 = D.close;
  D.close = function (silent) { dlgHush(); CT.quiet = Math.max(CT.quiet, 3.5); return close0.call(D, silent); };   // 대화가 끝난 직후에는 혼잣말이 바로 끼어들지 않게
  // 대화에서 고른 말을 주인공이 직접 말하고, 말을 마친 다음에 이야기가 이어진다 (한 번 더 누르면 기다리지 않는다)
  const choose0 = D.choose, key0 = D.key;
  let picked = null;
  function pickNow(skip) {
    const p = picked;
    if (!p) return;
    picked = null;
    $('dlg-choices').classList.remove('picked');
    if (skip && p.b.voice && !p.b.voice.done) p.b.voice.stop();
    if (D.open) choose0.call(D, p.k);
  }
  D.choose = function (k) {
    if (picked) { pickNow(true); return; }
    const c = D.choices && D.choices[k];
    let b = null;
    if (c && D.speaker) { dlgHush(); b = meSay(SPOKEN[c.label] || c.label, { force: true, dlg: true, cd: 1.5, act: 'talk' }); }
    if (b && b.voice) { picked = { k, b, t: 0 }; D.sel = k; D.mark(); $('dlg-choices').classList.add('picked'); if (G.audio) G.audio.play('click'); return; }
    return choose0.call(D, k);
  };
  D.key = function (code) {
    if (picked && D.open) { if (code === 'KeyE' || code === 'Space' || code === 'Enter' || code === 'Escape') pickNow(true); return true; }
    return key0.call(D, code);
  };
  function pickTick(dt) {
    if (!picked) return;
    picked.t += dt;
    const v = picked.b.voice;
    if (!v || v.done || picked.t > 5 || !D.open) pickNow(false);
  }

  let started = false, prevIndoor = null, prevVisit = false, prevHour = null, prevFocus = null, wasLook = false, look0 = null, idleT = 0;
  const lookKey = () => (P.actor && P.actor.getLook ? JSON.stringify(P.actor.getLook()) : '');
  function meTick(dt) {
    if (CT.meCd > 0) CT.meCd -= dt;
    if (GM.state !== 'play') return;
    if (!started) {                                   // 첫 인사는 환영 대화가 끝난 뒤에
      if (UI.dialog.open || UI.modal) return;
      started = true; prevIndoor = GM.indoor; prevHour = G.env.hour;
      GM.after(1.3, () => {
        if (UI.dialog.open || UI.modal) { started = false; return; }      // 그 사이에 환영 안내가 떴다: 안내가 끝난 뒤에 다시 (목소리가 겹치지 않게)
        meSay(pick(ME_LINES.start), { force: true, act: 'wave', face: 'smile' });
      });
      return;
    }
    if (GM.indoor !== prevIndoor) {
      const home = GM.indoor, visit = !!GM.inside, was = prevVisit;          // 이웃집 · 텐트는 "실례합니다~" / "또 놀러 올게!"
      GM.after(visit ? 0.4 : 1.0, () => meSay(pick(home ? (visit ? ME_LINES.visit : ME_LINES.home) : (was ? ME_LINES.visitOut : ME_LINES.out)), { force: true }));
    }
    prevIndoor = GM.indoor; prevVisit = !!GM.inside;
    const h = G.env.hour;
    if (prevHour < 18 && h >= 18) meSay(pick(ME_LINES.evening)); else if (prevHour < 21 && h >= 21) meSay(pick(ME_LINES.night));
    prevHour = h;
    const f = cam.focus;                              // 말을 걸면 먼저 인사한다
    if (f && f !== prevFocus && f.id && CH.FOLK[f.id]) meSay(pick(ME_LINES.hi(CH.FOLK[f.id].name)), { force: true, dlg: true, cd: 2, face: 'smile' });
    prevFocus = f;
    if (cam.look && !wasLook) look0 = lookKey();      // 꾸미기를 마치고 모습이 바뀌었으면 자랑한다
    if (!cam.look && wasLook && look0 !== null && lookKey() !== look0) GM.after(0.6, () => reactAfter(meSay(pick(ME_LINES.look), { force: true, act: 'joy', face: 'happy' }), 'look', 1.9));
    wasLook = cam.look;
    const busy = P.speed > 0.2 || P.lock > 0 || UI.modal || UI.dialog.open || GM.fishing;
    idleT = busy ? Math.min(idleT, 0) : idleT + dt;   // 가만히 서 있으면 가끔 혼잣말
    if (idleT > 16) { idleT = -22 - R() * 22; if (R() < 0.7) meSay(pick(ME_LINES.idle)); }
  }

  /* ------------------------------------------------------------ 말하기 창 (T) */
  const sp = el('div', 'panel card'); sp.id = 'p-say'; sp.hidden = true;
  sp.innerHTML = '<h2>말하기 <small>고르거나 직접 써 보세요</small></h2><button class="x" data-close aria-label="닫기">✕</button><div class="tabs" id="say-quick"></div>' +
    '<div class="say-row"><input id="say-input" type="text" maxlength="40" placeholder="직접 쓰기 (40자까지)" autocomplete="off" enterkeyhint="send"><button class="btn" id="say-go">말하기</button></div>' +
    '<div class="tabs" id="say-voice" hidden><span>목소리</span><button data-vm="voice">말하기</button><button data-vm="babble">옹알이</button><button data-vm="off">끄기</button></div>';
  $('modal').appendChild(sp);
  // 목소리 고르기: 말하기(실제 음성) · 옹알이 · 끄기(글자 소리만)
  const vrow = sp.querySelector('#say-voice');
  const markVoice = () => { for (const b of vrow.querySelectorAll('button')) b.classList.toggle('on', !!G.voice && G.voice.mode === b.dataset.vm); };
  if (G.voice) {
    vrow.hidden = false;
    for (const b of vrow.querySelectorAll('button')) b.onclick = () => {
      G.voice.setMode(b.dataset.vm); markVoice();
      if (G.audio) G.audio.play('tick');
      if (b.dataset.vm !== 'off') { UI.closeModal(); GM.after(0.25, () => CT.me(b.dataset.vm === 'babble' ? '옹알옹알, 이렇게 말할게!' : '안녕!', { cd: 1 })); }   // 고른 목소리를 바로 들려준다
    };
  }
  const inp = sp.querySelector('#say-input');
  const send = (text) => { text = String(text || '').trim(); if (!text) { inp.focus(); return; } UI.closeModal(); CT.speak(text); };
  for (const q of QUICK) { const b = el('button'); b.textContent = q; b.onclick = () => send(q); sp.querySelector('#say-quick').appendChild(b); }
  sp.querySelector('#say-go').onclick = () => send(inp.value);
  inp.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;             // 한글 조합 중에는 보내지 않는다
    if (e.key === 'Enter') { e.preventDefault(); send(inp.value); } else if (e.key === 'Escape') { e.preventDefault(); UI.closeModal(); }
  });
  CT.openSay = function () {
    UI.openPanel('p-say');
    if (UI.modal !== 'p-say') return;
    inp.value = ''; markVoice();
    if (!(G.input && G.input.touch)) setTimeout(() => inp.focus(), 40);
  };
  const btn = el('button', 'rbtn'); btn.id = 'btn-say'; btn.title = '말하기 (T)'; btn.setAttribute('aria-label', '말하기');
  btn.innerHTML = '<svg viewBox="0 0 32 32"><path d="M6 7h20v14H16l-6 5v-5H6z"/><path d="M11 12h10M11 16h6"/></svg>';
  btn.onclick = () => CT.openSay();
  if ($('topright') && $('btn-sound')) $('topright').insertBefore(btn, $('btn-sound'));
  const help = document.querySelector('#p-help .help');
  if (help) help.insertAdjacentHTML('beforeend', '<div><kbd>T</kbd> <kbd>L</kbd></div><span>말하기 · 꾸미기 (성별 · 머리 · 표정 · 옷)</span>');

  /* ------------------------------------------------------------ 연결 */
  G.system({
    name: 'chatter',
    onKey(code) { if (code === 'KeyT') { CT.openSay(); return true; } return false; },
    update(dt) { npcTick(dt); meTick(dt); pickTick(dt); },
  });
  // 말풍선 위치는 게임 카메라가 자리를 잡은 뒤에 맞춘다
  const update = GM.update;
  GM.update = function (dt) { update.call(GM, dt); drawBubbles(dt); };
})();
