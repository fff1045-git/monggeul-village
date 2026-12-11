// 몽글마을 — 목소리를 붙일 대사 목록 뽑기
//   node tools/voice/lines.mjs        → tools/voice/lines.json
// 대사는 게임 코드에서 그대로 읽는다 (따로 적어 두지 않는다):
//   js/chatter.js  LINES(이웃 말풍선) · ME_LINES / SPOKEN / QUICK(주인공)
//   js/life.js     TALK(이웃과의 대화: 인사 · 수다 · 부탁) + talk() 안에서 이어 붙이는 문장 네 가지
//   js/game.js     처음 시작할 때의 환영 안내
//   js/beach.js    바닷가 손님 이벤트 (EVT — 이웃 넷 + 음유시인 해랑)
// 대사를 고친 뒤에는 이 파일 → voice.py gen → check → build 순서로 다시 돌린다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const cut = (src, a, b, what) => { const i = src.indexOf(a), j = src.indexOf(b, i + 1); if (i < 0 || j < 0) throw new Error(what + ' 를 찾지 못했습니다'); return src.slice(i, j); };
const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); if (c < 0xac00 || c > 0xd7a3) return w + b; return w + ((c - 0xac00) % 28 ? a : b); };   // game.js GM.josa 와 같다

const chat = read('js/chatter.js'), life = read('js/life.js'), game = read('js/game.js'), items = read('js/items.js'), farm = read('js/farm.js'), chars = read('js/characters.js');
const C = new Function(cut(chat, 'const LINES = {', '/* ------------------------------------------------------------ 말풍선', 'chatter.js 대사') + '\nreturn { LINES, ME_LINES, SPOKEN, QUICK };')();
const TALK = new Function(cut(life, 'const TALK = {', 'const timeIdx', 'life.js TALK') + '\nreturn TALK;')();

// 물건 이름 · 이웃 이름
const names = {};
for (const m of items.matchAll(/\bdef\('(\w+)',\s*'([^']+)'/g)) names[m[1]] = m[2];
for (const m of farm.matchAll(/\bcrop\('(\w+)',\s*'([^']+)'/g)) { names[m[1]] = m[2]; names['s_' + m[1]] = m[2] + ' 씨앗'; }
for (const m of farm.matchAll(/IT\.defs\.(\w+)\s*=\s*\{[^}]*?name:\s*'([^']+)'/g)) names[m[1]] = m[2];
const folk = {};
for (const m of cut(chars, 'CH.FOLK = {', '};', 'characters.js FOLK').matchAll(/(\w+):\s*\{\s*name:\s*'([^']+)'/g)) folk[m[1]] = m[2];
const need = (id) => { if (!names[id]) throw new Error('물건 이름을 찾지 못했습니다: ' + id); return names[id]; };

const out = {};
const add = (who, t) => { t = String(t || '').trim(); if (!t) return; (out[who] = out[who] || new Set()).add(t); };
const walk = (who, v) => { if (typeof v === 'string') add(who, v); else if (Array.isArray(v)) v.forEach((x) => walk(who, x)); else if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(who, x)); };

for (const id of Object.keys(C.LINES)) {
  const L = Object.assign({}, C.LINES[id]); delete L.color; delete L.pitch;
  walk(id, L);
}
for (const id of Object.keys(TALK)) {
  const T = TALK[id];
  walk(id, T.greet); walk(id, T.chat);
  add(id, '괜찮아. 언제든 생각나면 말해 줘.');
  for (const q of T.quests) {
    add(id, q.ask); add(id, q.thanks);
    add(id, '답례로 ' + q.coins + '코인' + (q.gift ? '이랑 ' + josa(need(q.gift[0]), '을', '를') : '을') + ' 줄게!');
    add(id, '고마워! ' + josa(need(q.need[0]), '을', '를') + ' ' + q.need[1] + '개 모으면 다시 와 줘.');
    for (let have = 0; have < q.need[1]; have++) add(id, '지금은 ' + have + '개 가지고 있네. ' + q.need[1] + '개가 모이면 다시 말 걸어 줘!');
  }
}
for (const [k, v] of Object.entries(C.ME_LINES)) {
  if (typeof v === 'function') for (const id of Object.keys(TALK)) walk('me', v(folk[id] || id));
  else walk('me', v);
}
walk('me', Object.values(C.SPOKEN));
walk('me', C.QUICK);
// 바닷가 손님 이벤트 (js/beach.js 의 EVT: 말하는 이 → 장면 → 줄). bard = 음유시인 해랑 (cast.json 의 bard)
if (fs.existsSync(path.join(root, 'js/beach.js'))) {
  const EVT = new Function(cut(read('js/beach.js'), 'const EVT = {', 'const WHO', 'beach.js EVT') + '\nreturn EVT;')();
  for (const who of Object.keys(EVT)) walk(who, EVT[who]);
}
// 이웃집 · 텐트 안 (js/interior.js 의 IN_LINES: 집주인 → 장면 → 줄)
if (fs.existsSync(path.join(root, 'js/interior.js'))) {
  const IN = new Function(cut(read('js/interior.js'), 'const IN_LINES = {', 'const WHO', 'interior.js IN_LINES') + '\nreturn IN_LINES;')();
  for (const who of Object.keys(IN)) walk(who, IN[who]);
}
// 환영 안내 (말하는 이가 없는 첫 대화) — 메뉴 안내문(씨앗 고르기 · 가구)은 여러 번 나오므로 목소리를 붙이지 않는다
const wm = game.match(/if \(!cont\) \{[\s\S]*?UI\.dialog\.start\(\{ lines: (\[[^\]]*\]) \}\)/);
if (wm) walk('guide', new Function('return ' + wm[1])());

const res = {};
let n = 0, ch = 0;
for (const who of Object.keys(out)) { res[who] = [...out[who]]; n += res[who].length; ch += res[who].reduce((s, t) => s + t.length, 0); }
fs.writeFileSync(path.join(here, 'lines.json'), JSON.stringify(res, null, 1));
console.log(Object.keys(res).map((k) => k + ' ' + res[k].length).join(' · '));
console.log('모두 ' + n + '줄 · ' + ch + '자  (주인공 줄은 남·여 두 목소리로 만든다)');
