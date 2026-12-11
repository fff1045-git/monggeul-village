// 몽글마을 — 게시용 단일 파일 만들기
//   node tools/build.mjs
// index.html + js/*.js + 주인공 데이터를 한 파일(dist/artifact.html)로 합친다.
// 결과물은 <html>/<head>/<body> 태그 없이 본문만 담는다(아티팩트 게시 형식).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');

const pick = (re, what) => { const m = html.match(re); if (!m) throw new Error(what + ' 를 index.html 에서 찾지 못했습니다'); return m[1]; };
const style = pick(/<style>([\s\S]*?)<\/style>/, 'style');
const body = pick(/<body>([\s\S]*?)<script type="importmap">/, 'body');
const importmap = pick(/<script type="importmap">([\s\S]*?)<\/script>/, 'importmap');
const moduleSrc = pick(/<script type="module">([\s\S]*?)<\/script>/, 'module');
const files = JSON.parse(pick(/const FILES = (\[[^\]]*\]);/, 'FILES').replace(/'/g, '"'));

const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
let mods = 'window.__mods = [];\n';
for (const f of files) {
  const p = 'js/' + f + '.js';
  if (!fs.existsSync(path.join(root, p))) { console.log('  (건너뜀) ' + p); continue; }
  mods += 'window.__mods.push(function () {\n' + safe(read(p)) + '\n});\n';
}
// 주인공 데이터(부모 세션의 player_data.js)는 있으면 함께 담는다
let data = '';
if (fs.existsSync(path.join(root, 'assets/player_data.js'))) data = safe(read('assets/player_data.js'));
// 효과음·환경음 묶음(ElevenLabs 음원)
let audioPack = '';
if (fs.existsSync(path.join(root, 'assets/audio/pack.js'))) audioPack = safe(read('assets/audio/pack.js'));
// 3D 모델은 페이지 옆에 스크립트(assets/<이름>.js, base64 로 담은 GLB)로 따로 둔다: 게시 서비스가 .glb 형식을 받지 않기 때문.
// 매니페스트는 그대로 쓰되 예비 주인공은 빼고, embedded 에는 함께 올리는 모델 이름을 적는다
// 게시 환경(샌드박스)에서는 blob: 주소를 fetch 로 읽는 것이 막힐 수 있어, 텍스처를 <img> 방식으로 읽도록 createImageBitmap 을 가린다
let man = { player: null, house: null, interior: null, furniture: {}, crops: {}, embedded: [] };
if (fs.existsSync(path.join(root, 'assets/manifest.js'))) {
  const t = read('assets/manifest.js');
  man = Object.assign(man, JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)), { player: null, embedded: [] });
}
const glbs = [man.house, man.interior, man.bard, man.boat, ...Object.keys(man).filter((k) => /^in_/.test(k)).map((k) => man[k]), ...Object.values(man.furniture || {}), ...Object.values(man.crops || {})]   // in_*: 이웃집 · 텐트 안 (js/interior.js).filter((n) => n && fs.existsSync(path.join(root, 'assets', n + '.js')));
man.embedded = glbs;
const manifest = 'window.G_MANIFEST = ' + JSON.stringify(man) + '; window.G_SINGLE = true; try { window.createImageBitmap = undefined; } catch (e) {}';

const out = [
  '<title>몽글마을</title>',
  // 아티팩트 검색용 설명 (게시 규칙: 페이지를 고칠 때마다 있어야 한다)
  '<meta name="claude:search" content="몽글마을은 브라우저에서 바로 하는 아기자기한 3D 생활 게임입니다. 마을을 걸으며 나무를 흔들고 곤충을 잡고 낚시하고, 텃밭을 가꾸고 집을 꾸미며, 목소리로 말하는 동물 이웃들과 이야기를 나눕니다. 따뜻한 파스텔 색의 숲과 집, 낮과 밤이 바뀌는 작은 마을이 펼쳐집니다. 코지 게임, 힐링 게임, 생활 시뮬레이션이라고도 부릅니다.">',
  '<link rel="preconnect" href="https://fonts.googleapis.com">',
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Jua&family=Gowun+Dodum&display=swap">',
  '<style>' + style + '</style>',
  body.trim(),
  '<script>' + manifest + '</script>',
  data ? '<script>' + data + '</script>' : '',
  audioPack ? '<script>' + audioPack + '</script>' : '',
  '<script>' + mods + '</script>',
  '<script type="importmap">' + importmap + '</script>',
  '<script type="module">' + moduleSrc + '</script>',
].join('\n');

fs.mkdirSync(path.join(root, 'dist/assets'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/artifact.html'), out);
console.log('dist/artifact.html  ' + (out.length / 1e6).toFixed(2) + ' MB  (모듈 ' + files.length + '개)');
// 음악은 페이지 옆에 따로 둔다 (게시할 때 assets/audio/bgm_*.mp3 경로 그대로 함께 올린다)
const music = fs.existsSync(path.join(root, 'assets/audio')) ? fs.readdirSync(path.join(root, 'assets/audio')).filter((f) => /^bgm_.*\.mp3$/.test(f)) : [];
if (music.length) {
  fs.mkdirSync(path.join(root, 'dist/assets/audio'), { recursive: true });
  for (const f of music) fs.copyFileSync(path.join(root, 'assets/audio', f), path.join(root, 'dist/assets/audio', f));
  console.log('dist/assets/audio/  ' + music.join(', '));
}
// 캐릭터 목소리 묶음도 페이지 옆에 따로 둔다 (게시할 때 assets/voice/<캐릭터>.js 경로 그대로 함께 올린다 — js/voice.js 가 필요할 때 읽는다)
const voiceDir = path.join(root, 'assets/voice');
const voices = fs.existsSync(voiceDir) ? fs.readdirSync(voiceDir).filter((f) => /\.js$/.test(f)) : [];
fs.rmSync(path.join(root, 'dist/assets/voice'), { recursive: true, force: true });
if (voices.length) {
  fs.mkdirSync(path.join(root, 'dist/assets/voice'), { recursive: true });
  let bytes = 0;
  for (const f of voices) { fs.copyFileSync(path.join(voiceDir, f), path.join(root, 'dist/assets/voice', f)); bytes += fs.statSync(path.join(voiceDir, f)).size; }
  console.log('dist/assets/voice/  목소리 ' + voices.length + '개 (' + (bytes / 1e6).toFixed(1) + ' MB): ' + voices.join(', '));
}
// 3D 모델도 같은 경로(assets/<이름>.js)로 함께 올린다
for (const f of fs.readdirSync(path.join(root, 'dist/assets'))) if (/\.(glb|js)$/.test(f)) fs.unlinkSync(path.join(root, 'dist/assets', f));
for (const n of glbs) fs.copyFileSync(path.join(root, 'assets', n + '.js'), path.join(root, 'dist/assets', n + '.js'));
if (glbs.length) console.log('dist/assets/  모델 ' + glbs.length + '개: ' + glbs.join(', '));
