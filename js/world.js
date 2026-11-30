'use strict';
/* 몽글마을 · world — 호숫가 풀밭 지형, 지면 마스크, 물, 그려진 하늘, 산, 조명, 낮밤 */
(function () {
  const THREE = window.THREE, G = window.G, P = G.P;
  const HALF = 64, SIZE = 128, HN = 513;
  const W = (G.world = { HALF, SIZE, HN, WL: -0.38, colliders: [], decks: [] });
  const smooth = G.smooth, lerp = G.lerp;

  /* 주요 지점 */
  const L = (W.L = {
    plaza: { x: -2.5, z: 0.5, r: 4.2 },
    home: { x: -12.5, z: -11.5, yaw: 0.62 },
    shop: { x: 17, z: -8.8 },
    cabin: { x: 23.5, z: -15.2, yaw: -0.5 },
    camp: { x: -19, z: 5.2 },
    mill: { x: 27, z: -3 },
    pond: { x: 13.5, z: 8.8, r: 4.4 },
    pool: { x: 8.1, z: -20.3, r: 2.3 },
    fall: { x: 8.1, z: -21.9 },
    pier: { x: -6, z: 27.6 },
  });
  const homeDoor = (d) => ({ x: L.home.x + Math.sin(L.home.yaw) * d, z: L.home.z + Math.cos(L.home.yaw) * d });
  W.homeDoor = homeDoor;
  // 디딤돌 길이 시작하는 곳: 집 모델이 등록돼 있으면 그 모델의 문 앞(manifest 의 houseFit.doorX), 아니면 집 가운데 앞.
  // 3.8 이면 첫 디딤돌(가운데 4.15, 반지름 0.62)이 현관 발판 끝(3.5)에 딱 닿아, 발판에서 돌로 바로 건너간다
  const HF = (window.G_MANIFEST && window.G_MANIFEST.house && window.G_MANIFEST.houseFit) || null;
  const hd = HF && HF.doorX !== undefined
    ? { x: L.home.x + Math.cos(L.home.yaw) * HF.doorX + Math.sin(L.home.yaw) * 3.8, z: L.home.z - Math.sin(L.home.yaw) * HF.doorX + Math.cos(L.home.yaw) * 3.8 }
    : homeDoor(3.4);
  W.paths = [
    { w: 1.0, stones: true, pts: [[hd.x, hd.z], [hd.x + 1.6, hd.z + 2.6], [-7.6, -3.6], [-5.6, -1.4]] },
    { w: 1.5, pts: [[1.2, -0.8], [3.6, -4.2], [5.9, -6.5]] },
    { w: 1.5, pts: [[10.4, -6.7], [13, -7.2], [16.4, -6.4]] },
    { w: 1.2, pts: [[18.6, -6.6], [21.2, -8.8], [22.6, -12.0]] },
    { w: 1.4, pts: [[-2.6, 4.6], [-3.6, 9], [-5.4, 13], [-6, 17]] },
    { w: 1.3, pts: [[-6.6, 1.2], [-11, 2.4], [-15.6, 4.2]] },
    { w: 1.2, pts: [[17.4, -4.8], [19.6, -1.0], [22.6, 0.6], [25.4, -0.6]] },
    { w: 1.1, pts: [[19.8, -0.4], [19.9, 4.4], [19.2, 8.2]] },
    { w: 1.2, pts: [[-5.4, 17.2], [2, 18.0], [9, 17.4], [13.4, 16.9]] },
    { w: 1.2, pts: [[18.8, 16.9], [22, 15.2], [24, 11], [22.4, 4]] },
  ];
  // 다리·부두 (걸을 수 있는 데크)
  const deck = (x, z, ang, len, wid, rise, y, kind) => ({ x, z, ang, len, wid, rise, y, kind, c: Math.cos(ang), s: Math.sin(ang) });
  W.decks.push(deck(8.15, -6.6, 0, 5.2, 2.0, 0.5, 0.04, 'arch'));
  W.decks.push(deck(16.1, 16.9, 0.1, 5.4, 1.9, 0.14, 0.04, 'log'));
  W.decks.push(deck(L.pier.x, L.pier.z, Math.PI / 2, 7.4, 2.0, 0, -0.04, 'pier'));
  W.decks.push(deck(16.9, 8.9, 0, 3.6, 1.7, 0, 0.0, 'pier'));

  /* ---------------------------------------------------------- 지형 높이 */
  W.coastD = function (x, z) {
    const ax = 35, az = z < 0 ? 37 : 27.5;
    const th = Math.atan2(z, x);
    const R = 1 + 0.055 * Math.sin(3 * th + 1.3) + 0.04 * Math.sin(5 * th + 0.4) + 0.025 * Math.sin(8 * th + 2.1) + 0.018 * Math.sin(13 * th);
    const rn = Math.sqrt((x / ax) * (x / ax) + (z / az) * (z / az));
    return (R - rn) * 31;
  };
  const streamCtrl = [[8, -21.6], [8.2, -18.6], [9.6, -15], [7.6, -9.5], [8.6, -4], [11.5, 2.5], [13.5, 8.5], [15.4, 14.2], [16.8, 19.2], [18.4, 24], [20, 31]];
  const SP = new THREE.CatmullRomCurve3(streamCtrl.map((p) => new THREE.Vector3(p[0], 0, p[1])), false, 'catmullrom', 0.5).getPoints(120);
  W.streamPts = SP;
  W.streamDist = function (x, z) {
    if (x < 1 || x > 27) return 99;
    let best = 1e9;
    for (let i = 0; i < SP.length - 1; i++) {
      const ax = SP[i].x, az = SP[i].z, bx = SP[i + 1].x - ax, bz = SP[i + 1].z - az;
      let t = ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - ax - bx * t, dz = z - az - bz * t, d = dx * dx + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };
  function rawHeight(x, z) {
    const d = W.coastD(x, z);
    let h;
    if (d >= 6.5) h = 0;
    else if (d > 0) h = -0.45 * Math.pow(1 - d / 6.5, 1.3);
    else h = -0.45 + d * 0.25;
    if (h < -3) h = -3;
    // 완만하게 굽이치는 풀밭
    if (d > 6.5) h += (G.fbm2(x * 0.07 + 3.1, z * 0.07 + 7.7, 3) - 0.5) * 0.34 * smooth(6.5, 13, d);
    // 북쪽 언덕 (배경)
    const hz = z + 1.6 * Math.sin(x * 0.13 + 0.5) + 1.0 * Math.sin(x * 0.31 + 2.0);
    if (hz < -18.2) {
      let hill = smooth(-18.4, -23.2, hz) * 2.3 + smooth(-25.0, -30.0, hz) * 2.8 + smooth(-20, -32, hz) * 2.4 * G.noise2(x * 0.11 + 9, z * 0.11 + 4);
      hill *= smooth(-1.0, 4.5, d);
      h += hill;
    }
    // 풍차 둔덕
    const md = Math.hypot(x - L.mill.x, z - L.mill.z);
    if (md < 6.5) h += 0.34 * smooth(6.2, 2.4, md) * smooth(4, 7.5, d);
    // 집터는 평평하게
    const hm = Math.hypot(x - L.home.x, z - L.home.z);
    if (hm < 7) h = lerp(h, 0.02, smooth(7, 4, hm));
    // 개울
    const sd = W.streamDist(x, z);
    if (sd < 3) { const k = 1 - smooth(0.55, 1.55, sd); h = h - k * (h + 1.05); }
    // 연못
    let pd = Math.hypot(x - L.pond.x, z - L.pond.z);
    if (pd < 8) {
      const th = Math.atan2(z - L.pond.z, x - L.pond.x);
      const rp = L.pond.r * (1 + 0.12 * Math.sin(2 * th + 1) + 0.07 * Math.sin(3 * th + 0.3));
      const k = 1 - smooth(rp * 0.7, rp * 1.04, pd);
      h = h - k * (h + 1.25);
    }
    // 폭포 웅덩이
    pd = Math.hypot(x - L.pool.x, z - L.pool.z);
    if (pd < 5) { const k = 1 - smooth(L.pool.r * 0.6, L.pool.r * 1.08, pd); h = h - k * (h + 1.1); }
    return h;
  }
  const hmap = new Float32Array(HN * HN);
  W.hmap = hmap;
  W.heightAt = function (x, z) {
    let fx = ((x + HALF) / SIZE) * (HN - 1), fz = ((z + HALF) / SIZE) * (HN - 1);
    fx = fx < 0 ? 0 : fx > HN - 1.001 ? HN - 1.001 : fx;
    fz = fz < 0 ? 0 : fz > HN - 1.001 ? HN - 1.001 : fz;
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * HN + ix;
    const a = hmap[k], b = hmap[k + 1], c = hmap[k + HN], d = hmap[k + HN + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };
  // 걸을 수 있으면 발 높이, 아니면 NaN
  W.groundY = function (x, z) {
    for (const b of W.decks) {
      const dx = x - b.x, dz = z - b.z;
      const u = dx * b.c + dz * b.s, v = -dx * b.s + dz * b.c;
      if (Math.abs(u) <= b.len / 2 && Math.abs(v) <= b.wid / 2 - 0.2) return b.y + b.rise * (1 - Math.pow((2 * u) / b.len, 2));
    }
    const h = W.heightAt(x, z);
    if (h < W.WL - 0.05 || h > 0.62) return NaN;
    return W.onTop(x, z, h);
  };
  // 디딤돌·현관 디딤판처럼 땅 위로 솟은 것: 그 위에 서면 윗면 높이를 돌려준다
  W.platforms = [];
  W.addPlatform = (p) => { if (p.ang !== undefined) { p.c = Math.cos(p.ang); p.s = Math.sin(p.ang); } W.platforms.push(p); return p; };
  W.onTop = function (x, z, h) {
    let y = h;
    for (const p of W.platforms) {
      const dx = x - p.x, dz = z - p.z;
      if (p.r !== undefined) { if (dx * dx + dz * dz < p.r * p.r && p.y > y) y = p.y; }
      else { const u = dx * p.c + dz * p.s, v = -dx * p.s + dz * p.c; if (Math.abs(u) < p.hw && Math.abs(v) < p.hd && p.y > y) y = p.y; }
    }
    return y;
  };
  // 서 있는 높이 (걸을 수 없는 곳이면 땅 높이)
  W.standY = function (x, z) { const g = W.groundY(x, z); return isNaN(g) ? W.heightAt(x, z) : g; };
  W.onDeck = function (x, z) {
    for (const b of W.decks) {
      const dx = x - b.x, dz = z - b.z;
      const u = dx * b.c + dz * b.s, v = -dx * b.s + dz * b.c;
      if (Math.abs(u) <= b.len / 2 && Math.abs(v) <= b.wid / 2 - 0.2) return true;
    }
    return false;
  };
  W.isWater = (x, z) => W.heightAt(x, z) < W.WL - 0.08;

  /* ---------------------------------------------------------- 충돌체 */
  W.addCircle = (x, z, r, tag) => { const c = { t: 0, x, z, r, tag }; W.colliders.push(c); return c; };
  W.addBox = (x, z, hw, hd2, ang, tag) => { const c = { t: 1, x, z, hw, hd: hd2, c: Math.cos(ang || 0), s: Math.sin(ang || 0), tag }; W.colliders.push(c); return c; };
  W.removeCollider = (c) => { const i = W.colliders.indexOf(c); if (i >= 0) W.colliders.splice(i, 1); };
  W.blocked = function (x, z, r, list) {
    for (const c of list || W.colliders) {
      if (c.t === 0) { const dx = x - c.x, dz = z - c.z, rr = r + c.r; if (dx * dx + dz * dz < rr * rr) return true; }
      else {
        const dx = x - c.x, dz = z - c.z, u = dx * c.c + dz * c.s, v = -dx * c.s + dz * c.c;
        if (Math.abs(u) < c.hw + r && Math.abs(v) < c.hd + r) return true;
      }
    }
    return false;
  };
  // 원을 충돌체 밖으로 밀어낸다
  W.resolve = function (p, r, list) {
    const cols = list || W.colliders;
    for (let it = 0; it < 2; it++) for (const c of cols) {
      if (c.t === 0) {
        const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r, d2 = dx * dx + dz * dz;
        if (d2 < rr * rr && d2 > 1e-8) { const d = Math.sqrt(d2), k = (rr - d) / d; p.x += dx * k; p.z += dz * k; }
      } else {
        const dx = p.x - c.x, dz = p.z - c.z;
        let u = dx * c.c + dz * c.s, v = -dx * c.s + dz * c.c;
        const qu = G.clamp(u, -c.hw, c.hw), qv = G.clamp(v, -c.hd, c.hd);
        const eu = u - qu, ev = v - qv;
        const d2 = eu * eu + ev * ev;
        if (d2 >= r * r) continue;
        if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (r - d) / d; u += eu * k; v += ev * k; }
        else {
          const pu = c.hw - Math.abs(u), pv = c.hd - Math.abs(v);
          if (pu < pv) u = (u < 0 ? -1 : 1) * (c.hw + r); else v = (v < 0 ? -1 : 1) * (c.hd + r);
        }
        p.x = c.x + u * c.c - v * c.s; p.z = c.z + u * c.s + v * c.c;
      }
    }
  };

  /* ---------------------------------------------------------- 지면 마스크 (R 흙길, G 물가 흙, B 돌) */
  const MS = 1024, PPU = MS / SIZE;
  function buildMask() {
    const c = document.createElement('canvas'); c.width = c.height = MS;
    const x = c.getContext('2d', { willReadFrequently: true });
    const px = (v) => (v + HALF) * PPU;
    x.fillStyle = '#000'; x.fillRect(0, 0, MS, MS);
    x.globalCompositeOperation = 'lighter';
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (const p of W.paths) {
      const sp = new THREE.CatmullRomCurve3(p.pts.map((q) => new THREE.Vector3(q[0], 0, q[1]))).getPoints(p.pts.length * 12);
      p.samples = sp;
      const core = p.stones ? 0.45 : 1;
      for (const st of [[11, 0.2 * core], [5, 0.4 * core], [0, core]]) {
        x.globalAlpha = st[1]; x.lineWidth = p.w * PPU + st[0]; x.strokeStyle = 'rgb(255,0,0)';
        x.beginPath(); sp.forEach((q, i) => (i ? x.lineTo(px(q.x), px(q.z)) : x.moveTo(px(q.x), px(q.z)))); x.stroke();
      }
    }
    const blobAt = (cx, cz, r, style) => {
      for (const st of [[1.5, 0.2], [0.7, 0.4], [0, 1]]) { x.globalAlpha = st[1]; x.fillStyle = style; x.beginPath(); x.arc(px(cx), px(cz), r * PPU + st[0] * PPU * 0.5, 0, Math.PI * 2); x.fill(); }
    };
    blobAt(L.plaza.x, L.plaza.z, L.plaza.r, 'rgb(0,0,255)');
    blobAt(L.shop.x, L.shop.z + 2.4, 1.9, 'rgb(255,0,0)');
    blobAt(L.camp.x + 1.2, L.camp.z + 0.6, 2.3, 'rgb(255,0,0)');
    blobAt(L.mill.x, L.mill.z + 2.2, 1.3, 'rgb(255,0,0)');
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    const im = x.getImageData(0, 0, MS, MS), d = im.data;
    for (let j = 0; j < MS; j++) {
      const wz = -HALF + (j + 0.5) / PPU;
      for (let i = 0; i < MS; i++) {
        const wx = -HALF + (i + 0.5) / PPU, k = (j * MS + i) * 4;
        const cd = W.coastD(wx, wz), h = W.heightAt(wx, wz);
        let sand = smooth(6.4, 5.2, cd + (G.fbm2(wx * 0.35, wz * 0.35, 3) - 0.5) * 1.8);
        if (h > 0.3) sand *= 1 - smooth(0.3, 0.7, h);
        if (cd > 8 && h < W.WL + 0.36) d[k] = Math.max(d[k], 255 * smooth(W.WL + 0.36, W.WL + 0.14, h));
        if (h > 0.7) { d[k] = 0; d[k + 2] = 0; }
        d[k + 1] = Math.round(255 * sand);
        d[k + 3] = 255;
      }
    }
    x.putImageData(im, 0, 0);
    W.maskData = d;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4;
    return t;
  }
  W.maskAt = function (x, z, ch) {
    const i = G.clamp(Math.floor((x + HALF) * PPU), 0, MS - 1), j = G.clamp(Math.floor((z + HALF) * PPU), 0, MS - 1);
    return W.maskData[(j * MS + i) * 4 + ch] / 255;
  };
  W.surfaceAt = function (x, z) {
    if (W.onDeck(x, z)) return 'wood';
    if (W.maskAt(x, z, 1) > 0.5) return 'sand';
    if (W.maskAt(x, z, 2) > 0.5) return 'stone';
    if (W.maskAt(x, z, 0) > 0.5) return 'dirt';
    return 'grass';
  };
  // 풀·꽃 등을 둘 수 있는 잔디인가
  W.isMeadow = function (x, z) {
    const h = W.heightAt(x, z);
    return h > -0.2 && h < 0.6 && W.maskAt(x, z, 1) < 0.25 && W.maskAt(x, z, 0) < 0.22 && W.maskAt(x, z, 2) < 0.2;
  };

  /* ---------------------------------------------------------- 빌드 */
  W.build = function (scene) {
    W.scene = scene;
    const T = G.T;
    for (let j = 0; j < HN; j++) {
      const z = -HALF + (j / (HN - 1)) * SIZE;
      for (let i = 0; i < HN; i++) hmap[j * HN + i] = rawHeight(-HALF + (i / (HN - 1)) * SIZE, z);
    }
    const maskTex = buildMask();

    // 지형
    const SEG = 256;
    const tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2);
    const tp = tg.attributes.position;
    for (let i = 0; i < tp.count; i++) tp.setY(i, W.heightAt(tp.getX(i), tp.getZ(i)));
    tg.computeVertexNormals();
    const groundMat = G.makeMat({
      ground: true, vertexColors: false, rim: 0.0, brush: 0.5,
      uniforms: {
        uGrass: { value: T.grass }, uSand: { value: T.sand }, uDirt: { value: T.dirt }, uStone: { value: T.stone }, uMask: { value: maskTex },
        uWorld: { value: new THREE.Vector4(-HALF, -HALF, 1 / SIZE, 1 / SIZE) }, uWaterY: { value: W.WL }, uRock: { value: new THREE.Color('#d2b3a4') },
      },
    });
    const terrain = new THREE.Mesh(tg, groundMat);
    terrain.receiveShadow = true; terrain.castShadow = false;
    scene.add(terrain);
    W.terrain = terrain;

    // 물 (붓 자국 하이라이트 + 물가 거품)
    const hf = new Uint16Array(HN * HN);
    for (let i = 0; i < hf.length; i++) hf[i] = THREE.DataUtils.toHalfFloat(hmap[i]);
    const hTex = new THREE.DataTexture(hf, HN, HN, THREE.RedFormat, THREE.HalfFloatType);
    hTex.minFilter = hTex.magFilter = THREE.LinearFilter; hTex.needsUpdate = true;
    const waterMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uH: { value: null }, uNoise: { value: null }, uStroke: { value: null }, uWorld: { value: new THREE.Vector4(-HALF, -HALF, 1 / SIZE, 1 / SIZE) },
        uTime: { value: 0 }, uWL: { value: W.WL },
        uShallow: { value: new THREE.Color('#74d4cc') }, uDeep: { value: new THREE.Color('#4f9fd6') }, uFoam: { value: new THREE.Color('#fff6ea') },
        uLight: { value: new THREE.Color(1, 1, 1) }, uSkyC: { value: new THREE.Color('#bcd0f4') },
      }]),
      vertexShader: `
        varying vec3 vW;
        #include <common>
        #include <fog_pars_vertex>
        void main() {
          vec4 wp = modelMatrix * vec4( position, 1.0 );
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uH; uniform sampler2D uNoise; uniform sampler2D uStroke; uniform vec4 uWorld; uniform float uTime; uniform float uWL;
        uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFoam; uniform vec3 uLight; uniform vec3 uSkyC;
        varying vec3 vW;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec2 uv = ( vW.xz - uWorld.xy ) * uWorld.zw;
          float inside = step( 0.0, uv.x ) * step( uv.x, 1.0 ) * step( 0.0, uv.y ) * step( uv.y, 1.0 );
          float h = texture2D( uH, clamp( uv, 0.0, 1.0 ) ).r;
          float depth = mix( 3.0, uWL - h, inside );
          vec2 p = vW.xz;
          float n1 = texture2D( uNoise, p * 0.045 + vec2( uTime * 0.011, uTime * 0.007 ) ).r;
          float n3 = texture2D( uNoise, p * 0.19 + vec2( -uTime * 0.018, uTime * 0.013 ) ).r;
          float s1 = texture2D( uStroke, p * 0.085 + vec2( uTime * 0.006, -uTime * 0.004 ) ).r;
          float s2 = texture2D( uStroke, p * 0.052 - vec2( uTime * 0.004, uTime * 0.005 ) + 0.31 ).r;
          float dk = smoothstep( 0.0, 1.6, depth );
          vec3 col = mix( uShallow, uDeep, dk );
          col = mix( col, uSkyC, 0.16 + 0.14 * dk );
          col *= 0.93 + 0.14 * s2;
          col += smoothstep( 0.60, 0.66, s1 ) * 0.11 * vec3( 1.0, 0.98, 0.9 );
          col -= smoothstep( 0.42, 0.36, s1 ) * 0.05;
          float tw = smoothstep( 0.80, 0.86, n3 * 0.6 + n1 * 0.4 + 0.12 * sin( uTime * 2.0 + p.x * 3.0 ) );
          col += tw * 0.16;
          float wob = ( n3 - 0.5 ) * 0.10;
          float edge = 1.0 - smoothstep( 0.02, 0.085, depth + wob );
          float band = sin( depth * 15.0 - uTime * 1.5 + n1 * 6.0 );
          float foamBand = smoothstep( 0.5, 0.9, band ) * ( 1.0 - smoothstep( 0.08, 0.5, depth ) ) * smoothstep( 0.02, 0.08, depth );
          float foam = clamp( edge + foamBand * 0.38, 0.0, 1.0 );
          col = mix( col, uFoam, foam );
          float alpha = mix( 0.72, 0.97, smoothstep( 0.0, 0.9, depth ) );
          alpha = max( alpha, foam );
          col *= uLight;
          gl_FragColor = vec4( col, alpha );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    waterMat.uniforms.uH.value = hTex;
    waterMat.uniforms.uNoise.value = T.noise;
    waterMat.uniforms.uStroke.value = T.dStroke;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), waterMat);
    water.position.y = W.WL; water.renderOrder = 1;
    scene.add(water);
    W.water = water; W.waterMat = waterMat;

    // 하늘: 붓으로 칠한 돔
    T.sky.generateMipmaps = false; T.sky.minFilter = THREE.LinearFilter;
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      uniforms: {
        uSky: { value: T.sky }, uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
        uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uStars: { value: 0 }, uTime: { value: 0 }, uRot: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: `
        uniform sampler2D uSky; uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunCol; uniform vec3 uCloudLit; uniform vec3 uCloudShade;
        uniform vec3 uSunDir; uniform float uStars; uniform float uTime; uniform float uRot;
        varying vec3 vDir;
        float hash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
        void main() {
          vec3 d = normalize( vDir );
          float el = asin( clamp( d.y, -1.0, 1.0 ) ) / 1.5708;
          float u = atan( d.z, d.x ) / 6.2831853 + 0.5 + uRot;
          vec3 tx = texture2D( uSky, vec2( u, clamp( el, 0.004, 0.996 ) ) ).rgb;
          float h = max( el, 0.0 );
          vec3 col = mix( uHor, uTop, pow( h, 0.6 ) );
          col *= 1.0 + ( tx.r - 0.5 ) * 0.22;
          col = mix( col, mix( col, uHor, 0.5 ), smoothstep( 0.55, 0.75, tx.r ) * 0.35 );
          float cl = tx.g * smoothstep( 0.0, 0.06, el );
          col = mix( col, mix( uCloudShade, uCloudLit, tx.b ), cl );
          float sd = max( dot( d, uSunDir ), 0.0 );
          col += uSunCol * ( smoothstep( 0.9990, 0.9996, sd ) * 1.0 + pow( sd, 24.0 ) * 0.14 + pow( sd, 4.0 ) * 0.05 ) * ( 1.0 - cl * 0.7 );
          if ( uStars > 0.01 ) {
            vec3 q = floor( d * 170.0 );
            float s = hash( q );
            float tw = 0.6 + 0.4 * sin( uTime * 2.2 + s * 60.0 );
            col += step( 0.9972, s ) * uStars * tw * smoothstep( 0.03, 0.25, d.y ) * ( 1.0 - cl );
          }
          gl_FragColor = vec4( col, 1.0 );
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMat);
    sky.renderOrder = -10; sky.frustumCulled = false;
    scene.add(sky);
    W.sky = sky; W.skyMat = skyMat;

    // 먼 산과 호수 건너편 언덕 (각진 면, 대기 원근)
    const far = G.B();
    const r = G.rng(404);
    const peak = (cx, cz, R, H, base, top, snow) => {
      const n = 7 + Math.floor(r() * 3);
      const g = new THREE.ConeGeometry(1, 1, n, 3, true).translate(0, 0.5, 0);
      const seed = Math.floor(r() * 1000);
      G.deform(g, (v) => {
        const k = 1 + (G.hash(Math.round(v.x * 50) + seed, Math.round(v.y * 50), Math.round(v.z * 50)) - 0.5) * (v.y > 0.99 ? 0 : 0.5);
        v.x *= k; v.z *= k;
        if (v.y > 0.05 && v.y < 0.99) v.y += (G.hash(Math.round(v.z * 40), seed, Math.round(v.x * 40)) - 0.5) * 0.14;
      }, true);
      const cb = new THREE.Color(base), ct = new THREE.Color(top), cs = new THREE.Color(snow || top);
      far.add(g, 0xffffff, {
        p: [cx, -2, cz], s: [R, H, R], r: [0, r() * 6.28, 0], facet: 0.06, hue: 0.008,
        fn: (c, x, y, z) => { c.copy(cb).lerp(ct, G.sat(y * 1.1)); if (snow && y > 0.6 + (G.hash(Math.round(x * 9), 3, Math.round(z * 9)) - 0.5) * 0.2) c.copy(cs); },
      });
    };
    for (let i = 0; i < 26; i++) {           // 뒤쪽 높은 산
      const a = (i / 26) * Math.PI * 2 + r() * 0.2, north = Math.max(0, -Math.sin(a));
      const d = 300 + r() * 90;
      peak(Math.cos(a) * d, Math.sin(a) * d, 70 + r() * 60, 70 + r() * 60 + north * 70, '#8f97d8', '#c9bfee', r() < 0.75 ? '#fbeeee' : null);
    }
    for (let i = 0; i < 30; i++) {           // 앞쪽 낮은 산
      const a = (i / 30) * Math.PI * 2 + r() * 0.2, north = Math.max(0, -Math.sin(a));
      const d = 205 + r() * 60;
      peak(Math.cos(a) * d, Math.sin(a) * d, 46 + r() * 40, 34 + r() * 34 + north * 30, '#6f86c4', '#9fb0e2', null);
    }
    for (let i = 0; i < 34; i++) {           // 호수 건너편 풀 언덕
      const a = (i / 34) * Math.PI * 2 + r() * 0.2;
      const d = 125 + r() * 50, s = 18 + r() * 22;
      far.add(P.ico(1, 1), '#6fa870', { p: [Math.cos(a) * d, -3, Math.sin(a) * d], s: [s * 1.5, s * (0.35 + r() * 0.3), s * 1.2], r: [0, r() * 6.28, 0], top: '#a9cf7a', jit: 0.12, facet: 0.07 });
    }
    const farMesh = far.mesh(G.M.far, { cast: false, receive: false });
    scene.add(farMesh);
    W.farMesh = farMesh;

    // 조명
    const hemi = new THREE.HemisphereLight(0xffffff, 0x88aa77, 1.3);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 5.5;
    sun.shadow.blurSamples = 12;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 160;
    scene.add(sun); scene.add(sun.target);
    W.hemi = hemi; W.sun = sun;
    scene.fog = new THREE.Fog(0xc4d8f4, 80, 520);

    G.env.apply();
  };

  /* 그림자 카메라가 시점을 따라가도록 (텍셀 스냅) */
  const _r = new THREE.Vector3(), _u = new THREE.Vector3(), _t = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  W.updateShadow = function (target, range, sun) {
    sun = sun || W.sun;
    const cam = sun.shadow.camera, dir = G.env.sunDir;
    if (cam.right !== range) { cam.left = -range; cam.right = range; cam.top = range; cam.bottom = -range; cam.updateProjectionMatrix(); }
    _r.crossVectors(UP, dir).normalize();
    _u.crossVectors(dir, _r).normalize();
    const texel = (range * 2) / sun.shadow.mapSize.x;
    const tx = target.dot(_r), ty = target.dot(_u);
    _t.copy(target).addScaledVector(_r, Math.round(tx / texel) * texel - tx).addScaledVector(_u, Math.round(ty / texel) * texel - ty);
    sun.position.copy(_t).addScaledVector(dir, 70);
    sun.target.position.copy(_t);
    sun.target.updateMatrixWorld();
  };

  /* ---------------------------------------------------------- 낮밤 (따뜻한 빛 · 보랏빛 그늘) */
  const C = (h) => new THREE.Color(h);
  const K = (h, sun, sunI, sky, gnd, hemiI, top, hor, star, lamp, water, rim, cl, veil, cLit, cShade) => ({
    h, sun: C(sun), sunI, sky: C(sky), gnd: C(gnd), hemiI, top: C(top), hor: C(hor), star, lamp, water: C(water), rim: C(rim), cl,
    veil: C(veil), cLit: C(cLit), cShade: C(cShade),
  });
  const NIGHT = ['#a3b8ff', 0.6, '#8f9cf4', '#3e4878', 1.25, '#0f1a48', '#2d4682', 1.0, 1.0, '#6a84cc', '#8ea8ff', 0.0, '#0a0d2c', '#51619e', '#252e60'];
  const KEYS = [
    K(0.0, ...NIGHT),
    K(4.6, '#a3b8ff', 0.6, '#8f9cf4', '#3e4878', 1.25, '#131f50', '#3a548e', 1.0, 1.0, '#6a84cc', '#8ea8ff', 0.0, '#0a0d2c', '#5a6aa4', '#2a3366'),
    K(5.9, '#ffb088', 1.0, '#b8a8e6', '#6a6088', 1.2, '#5a78c6', '#f8b89c', 0.15, 0.7, '#c2b0cc', '#ffc9a8', 0.05, '#18142c', '#ffc8a8', '#8a78b0'),
    K(7.5, '#ffd9a6', 1.6, '#d2c8f4', '#a8949c', 1.42, '#7fa8ea', '#f2dccc', 0.0, 0.0, '#ffffff', '#fff2dc', 0.1, '#241c30', '#fff0e0', '#c2bce4'),
    K(11.0, '#ffe4ba', 1.78, '#cfc8f6', '#ae9aa0', 1.5, '#7ea6e8', '#cfdff6', 0.0, 0.0, '#ffffff', '#fff6e8', 0.12, '#261e32', '#fff7ee', '#c9c6ea'),
    K(15.0, '#ffdfae', 1.78, '#cfc8f6', '#ae9aa0', 1.5, '#7ea6e8', '#d4e0f4', 0.0, 0.0, '#ffffff', '#fff6e8', 0.12, '#261e32', '#fff4e4', '#c6c0e6'),
    K(17.2, '#ffbe78', 1.75, '#d6b8e4', '#a08890', 1.3, '#7c8fd8', '#ffd2a2', 0.0, 0.0, '#ffe6cc', '#ffd9a8', 0.12, '#221838', '#ffdcb4', '#b89ccc'),
    K(18.5, '#ff8f5c', 1.35, '#b496d6', '#705e86', 1.1, '#5c5cb8', '#ff9c7c', 0.1, 0.7, '#e8a8a8', '#ffac88', 0.05, '#1e1434', '#ffb48c', '#8c6cac'),
    K(19.7, '#a6b6ff', 0.62, '#929cec', '#444e7c', 1.2, '#1c2a68', '#5c5690', 0.7, 1.0, '#7a8ccc', '#93a4ff', 0.0, '#0c0e2e', '#6a70aa', '#2e346a'),
    K(21.0, ...NIGHT),
    K(24.0, ...NIGHT),
  ];
  const cur = K(0, '#fff', 1, '#fff', '#fff', 1, '#fff', '#fff', 0, 0, '#fff', '#fff', 0, '#000', '#fff', '#fff');
  const env = (G.env = {
    hour: 10.0, day: 1, rate: 1 / 42, // 게임 1시간 = 실제 42초
    sunDir: new THREE.Vector3(0.4, 0.8, 0.45).normalize(),
    lamp: 0, night: 0, spriteTint: 1, cur, enabled: true,
    sample(h) {
      let i = 0;
      while (i < KEYS.length - 2 && h >= KEYS[i + 1].h) i++;
      const a = KEYS[i], b = KEYS[i + 1];
      const t = smooth(0, 1, G.sat((h - a.h) / (b.h - a.h)));
      for (const k of ['sun', 'sky', 'gnd', 'top', 'hor', 'water', 'rim', 'veil', 'cLit', 'cShade']) cur[k].lerpColors(a[k], b[k], t);
      for (const k of ['sunI', 'hemiI', 'star', 'lamp', 'cl']) cur[k] = lerp(a[k], b[k], t);
    },
    apply() {
      const h = this.hour;
      this.sample(h);
      const d = this.sunDir;
      let fac;
      if (h >= 5.5 && h <= 19.4) {
        const u = (h - 5.5) / 13.9, el = ((10 + Math.sin(Math.PI * u) * 46) * Math.PI) / 180, az = Math.PI * u;
        d.set(Math.cos(az) * Math.cos(el), Math.sin(el), 0.42 * Math.cos(el) + 0.25).normalize();
        fac = Math.min(smooth(5.5, 6.1, h), 1 - smooth(18.8, 19.4, h));
      } else {
        d.set(-0.42, 0.78, 0.46).normalize();
        fac = h > 19.4 ? smooth(19.4, 20.0, h) : 1 - smooth(4.9, 5.5, h);
      }
      this.fac = fac;
      this.lamp = cur.lamp;
      this.night = cur.star;
      this.spriteTint = lerp(1, 0.5, cur.star);
      if (!W.sun || !this.enabled) return;
      W.sun.color.copy(cur.sun); W.sun.intensity = cur.sunI * fac;
      W.hemi.color.copy(cur.sky); W.hemi.groundColor.copy(cur.gnd); W.hemi.intensity = cur.hemiI;
      W.scene.fog.color.copy(cur.hor);
      const su = W.skyMat.uniforms;
      su.uTop.value.copy(cur.top); su.uHor.value.copy(cur.hor); su.uStars.value = cur.star;
      su.uCloudLit.value.copy(cur.cLit); su.uCloudShade.value.copy(cur.cShade);
      su.uSunDir.value.copy(d); su.uSunCol.value.copy(cur.sun).multiplyScalar(h >= 5.5 && h <= 19.4 ? 1 : 0.55);
      W.waterMat.uniforms.uLight.value.copy(cur.water);
      W.waterMat.uniforms.uSkyC.value.copy(cur.hor).lerp(cur.top, 0.4);
      G.U.uRimColor.value.copy(cur.rim).multiplyScalar(lerp(1, 0.7, cur.star));
      G.U.uCloudP.value.z = cur.cl;
      G.U.uVeil.value.copy(cur.veil);
    },
    update(dt) {
      this.hour += dt * this.rate;
      if (this.hour >= 24) { this.hour -= 24; this.day++; if (G.game && G.game.onNewDay) G.game.onNewDay(); }
      this.apply();
    },
    timeText() {
      const h = Math.floor(this.hour), m = Math.floor((this.hour - h) * 6) * 10;
      const ap = h < 12 ? '오전' : '오후', h12 = h % 12 === 0 ? 12 : h % 12;
      return ap + ' ' + h12 + ':' + (m < 10 ? '0' + m : m);
    },
  });

  W.update = function (dt, camera) {
    const t = G.U.uTime.value;
    W.waterMat.uniforms.uTime.value = t;
    W.skyMat.uniforms.uTime.value = t;
    W.skyMat.uniforms.uRot.value = t * 0.00035;
    W.sky.position.copy(camera.position);
  };

  /* ---------------------------------------------------------- 풀 포기·들꽃 흩뿌리기 */
  W.scatterDetail = function (scene) {
    const r = G.rng(2024);
    // 굵직한 풀잎 다발 3종 (그림의 각진 풀)
    const variants = [];
    const pal = [[0x6fa658, 0xbcd666], [0x7fb45a, 0xd2e070], [0x5c9a62, 0xa6cc62]];
    for (let v = 0; v < 3; v++) {
      const blades = [];
      const n = 3 + v;
      for (let i = 0; i < n; i++) blades.push({ x: (r() - 0.5) * 0.16, z: (r() - 0.5) * 0.16, a: (i / n) * Math.PI * 2 + r(), h: 0.24 + r() * 0.22, w: 0.11 + r() * 0.06, lean: 0.4 + r() * 0.7 });
      variants.push(G.bladeGeo(blades, pal[v][0], pal[v][1]));
    }
    const dummy = new THREE.Object3D();
    const lists = [[], [], []];
    let tries = 0;
    while (lists[0].length + lists[1].length + lists[2].length < 2400 && tries < 30000) {
      tries++;
      const x = (r() - 0.5) * 76, z = (r() - 0.5) * 62 - 1;
      if (!W.isMeadow(x, z)) continue;
      if (G.noise2(x * 0.16 + 5, z * 0.16) < 0.4 && r() < 0.82) continue;
      if (W.blocked(x, z, 0.1)) continue;
      lists[Math.floor(r() * 3)].push([x, z, r() * Math.PI * 2, 0.8 + r() * 0.8]);
    }
    lists.forEach((list, v) => {
      const im = new THREE.InstancedMesh(variants[v], G.M.blade, list.length);
      list.forEach((it, i) => {
        dummy.position.set(it[0], W.heightAt(it[0], it[1]) - 0.01, it[1]);
        dummy.rotation.set(0, it[2], 0); dummy.scale.setScalar(it[3]); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.castShadow = false; im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    });
    // 작은 들꽃 (장식)
    const fb = G.B();
    fb.add(P.cylB(0.01, 0.012, 0.11, 4), 0x5f9f58, { sway: 0, swayTop: 0.5 });
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; fb.add(P.ico(0.034, 0), 0xffffff, { p: [Math.cos(a) * 0.036, 0.115, Math.sin(a) * 0.036], s: [1, 0.4, 0.75], r: [0, -a, 0], sway: 0.5, facet: 0.04 }); }
    fb.add(P.ico(0.024, 0), 0xffd24a, { p: [0, 0.122, 0], s: [1, 0.6, 1], sway: 0.5 });
    const fg = fb.build();
    const flist = [];
    tries = 0;
    while (flist.length < 380 && tries < 9000) {
      tries++;
      const x = (r() - 0.5) * 74, z = (r() - 0.5) * 60 - 1;
      if (!W.isMeadow(x, z) || W.blocked(x, z, 0.1)) continue;
      if (G.noise2(x * 0.12 + 40, z * 0.12 + 11) < 0.52) continue;
      flist.push([x, z, r() * Math.PI * 2, 0.9 + r() * 0.8]);
    }
    const fim = new THREE.InstancedMesh(fg, G.M.plant, flist.length);
    const tints = [0xffffff, 0xffffff, 0xfff0a8, 0xffcfe0, 0xd9e2ff];
    const tc = new THREE.Color();
    flist.forEach((it, i) => {
      dummy.position.set(it[0], W.heightAt(it[0], it[1]), it[1]);
      dummy.rotation.set(0, it[2], 0); dummy.scale.setScalar(it[3]); dummy.updateMatrix();
      fim.setMatrixAt(i, dummy.matrix);
      fim.setColorAt(i, tc.set(tints[Math.floor(r() * tints.length)]));
    });
    fim.castShadow = false; fim.receiveShadow = true;
    scene.add(fim);
  };
})();
