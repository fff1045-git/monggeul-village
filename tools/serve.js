// 몽글마을 로컬 서버 — 의존성 없는 정적 파일 서버 (127.0.0.1 전용)
//   node tools/serve.js [포트]
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const port = +process.argv[2] || 5173;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
};
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Cache-Control': 'no-store',
};

/* 게임 저장을 파일로도 남기기: 브라우저 저장소가 비워져도 진행이 사라지지 않게 한다.
     GET  /__save   save/monggeul.save.json 내용 (없으면 404)
     POST /__save   본문(JSON)을 그 파일에 쓴다. 진행 날짜가 더 앞선 저장(새 게임)이 덮으려 하면 앞의 것은 날짜가 붙은 이름으로 남긴다.
   이 서버로 연 게임 페이지만 쓸 수 있다: 다른 사이트에서 온 요청(Origin · Sec-Fetch-Site)과 다른 이름으로 들어온 요청(Host)은 거절하고,
   save/ 폴더는 일반 파일 주소로는 열리지 않는다. */
// 포트마다 파일을 따로 둔다: 기본 포트(5173)가 사용자의 게임이고, 다른 포트로 띄운 시험용 서버는 그 파일을 건드리지 않는다
const SAVE_DIR = path.join(root, 'save'), SAVE_NAME = 'monggeul.save' + (port === 5173 ? '' : '.' + port);
const SAVE_FILE = path.join(SAVE_DIR, SAVE_NAME + '.json');
const JSON_HEAD = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
function sameSite(req) {
  const names = ['localhost:' + port, '127.0.0.1:' + port];
  const origin = req.headers.origin, site = req.headers['sec-fetch-site'];
  if (names.indexOf(String(req.headers.host || '')) < 0) return false;
  if (origin && names.map((n) => 'http://' + n).indexOf(origin) < 0) return false;
  if (site && site !== 'same-origin' && site !== 'none') return false;
  return true;
}
function saveApi(req, res) {
  const end = (code, body) => { res.writeHead(code, JSON_HEAD); res.end(body || '{"ok":' + (code === 200) + '}'); };
  if (!sameSite(req)) return end(403);
  if (req.method === 'GET') { fs.readFile(SAVE_FILE, (err, data) => (err ? end(404) : end(200, data))); return; }
  if (req.method !== 'POST') return end(405);
  const chunks = []; let size = 0, over = false;
  req.on('data', (c) => { size += c.length; if (size > 512 * 1024) over = true; else chunks.push(c); });
  req.on('end', () => {
    if (over) return end(413);
    const text = Buffer.concat(chunks).toString('utf8');
    let d = null;
    try { d = JSON.parse(text); } catch (e) { d = null; }
    if (!d || typeof d !== 'object' || d.v !== 1) return end(400);
    try {
      fs.mkdirSync(SAVE_DIR, { recursive: true });
      if (fs.existsSync(SAVE_FILE)) {
        let old = null;
        try { old = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')); } catch (e) { old = null; }
        if (old && (old.day || 1) > (d.day || 1)) {
          const t = new Date(), z = (n) => String(n).padStart(2, '0');
          fs.copyFileSync(SAVE_FILE, path.join(SAVE_DIR, SAVE_NAME + '.' + t.getFullYear() + z(t.getMonth() + 1) + z(t.getDate()) + '-' + z(t.getHours()) + z(t.getMinutes()) + z(t.getSeconds()) + '.day' + (old.day || 1) + '.json'));
        }
      }
      fs.writeFileSync(SAVE_FILE + '.tmp', text);
      fs.renameSync(SAVE_FILE + '.tmp', SAVE_FILE);
      end(200);
    } catch (e) { end(500); }
  });
}

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch (e) { p = '/'; }
  if (p === '/__save') { saveApi(req, res); return; }
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }
  if (p === '/' || p === '') p = '/index.html';
  if (/^\/save(\/|$)/i.test(p.replace(/\\/g, '/'))) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('forbidden'); return; }
  const file = path.join(root, p);
  if (!file.startsWith(root)) { res.writeHead(403, CORS); res.end('forbidden'); return; }
  if (path.relative(root, file).split(path.sep)[0].toLowerCase() === 'save') { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('forbidden'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, CORS)); res.end('not found'); return; }
    const head = Object.assign({ 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' }, CORS);
    // 음악 파일을 건너뛰어 재생할 수 있도록 부분 요청(Range)을 받는다
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let a = m[1] ? +m[1] : Math.max(0, data.length - +m[2]);
      let b = m[1] && m[2] ? Math.min(+m[2], data.length - 1) : data.length - 1;
      if (a > b || a >= data.length) { res.writeHead(416, Object.assign({ 'Content-Range': 'bytes */' + data.length }, CORS)); res.end(); return; }
      head['Content-Range'] = 'bytes ' + a + '-' + b + '/' + data.length;
      head['Content-Length'] = b - a + 1;
      res.writeHead(206, head); res.end(data.subarray(a, b + 1)); return;
    }
    head['Content-Length'] = data.length;
    res.writeHead(200, head);
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log('몽글마을: http://127.0.0.1:' + port + '/'));
