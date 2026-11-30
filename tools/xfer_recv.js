// tools/xfer.html 이 주소 뒤(#xfer=이름;형식;base64|이름;형식;base64…)에 실어 보낸 이미지를
// 같은 사이트의 IndexedDB('claude_xfer' / 'files')에 넣어 둔다. 스크립트가 없는 가벼운 페이지(예: /robots.txt)에서 실행한다.
// 꺼내 쓸 때: store.get(이름) → new File([rec.bytes], rec.name, {type: rec.type}) → input.files 에 넣고 change 이벤트.
(async () => {
  if (!location.hash.startsWith('#xfer=')) throw new Error('no payload at ' + location.href.slice(0, 80));
  const items = location.hash.slice(6).split('|').map((p) => { const i = p.indexOf(';'), j = p.indexOf(';', i + 1); return [decodeURIComponent(p.slice(0, i)), decodeURIComponent(p.slice(i + 1, j)), p.slice(j + 1)]; });
  history.replaceState(null, '', location.pathname);
  const db = await new Promise((res, rej) => { const r = indexedDB.open('claude_xfer', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const out = [];
  await new Promise((res, rej) => {
    const tx = db.transaction('files', 'readwrite'), st = tx.objectStore('files');
    for (const [name, type, b64] of items) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); st.put({ name, type, bytes: u.buffer }, name); out.push(name + ' ' + u.length); }
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
  db.close();
  return out.join(', ');
})();
