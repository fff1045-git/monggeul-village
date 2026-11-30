'use strict';
/* 몽글마을 · core
   수학/노이즈, 정점 색 지오메트리 빌더, 캔버스 텍스처, 소프트 툰 머티리얼, 파티클 */
(function () {
  const THREE = window.THREE;
  const AD = window.ADDONS;
  const BGU = AD.BufferGeometryUtils;
  const G = (window.G = window.G || {});
  const TAU = (G.TAU = Math.PI * 2);

  /* ------------------------------------------------------------ math */
  const clamp = (G.clamp = (v, a, b) => (v < a ? a : v > b ? b : v));
  const sat = (G.sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v));
  const lerp = (G.lerp = (a, b, t) => a + (b - a) * t);
  G.smooth = (a, b, x) => {
    const t = sat((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  G.damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  G.angDiff = (a, b) => {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    else if (d < -Math.PI) d += TAU;
    return d;
  };
  G.dampAngle = (a, b, k, dt) => a + G.angDiff(a, b) * (1 - Math.exp(-k * dt));
  G.rng = function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  G.pick = (r, arr) => arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))];
  G.ease = {
    outCubic: (t) => 1 - Math.pow(1 - sat(t), 3),
    inOut: (t) => ((t = sat(t)) < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    outBack: (t) => {
      t = sat(t);
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    outElastic: (t) => {
      t = sat(t);
      if (t === 0 || t === 1) return t;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1;
    },
    bell: (t) => Math.sin(Math.PI * sat(t)),
  };

  /* ------------------------------------------------------------ noise */
  function ihash(x, y, z) {
    let h = (Math.imul(x, 0x27d4eb2d) + Math.imul(y, 0x165667b1) + Math.imul(z, 0x9e3779b1)) | 0;
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  G.hash = ihash;
  G.noise2 = function (x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = ihash(ix, iy, 0), b = ihash(ix + 1, iy, 0), c = ihash(ix, iy + 1, 0), d = ihash(ix + 1, iy + 1, 0);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  G.fbm2 = function (x, y, oct) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < (oct || 4); i++) { s += a * G.noise2(x * f, y * f); n += a; a *= 0.5; f *= 2.03; }
    return s / n;
  };
  G.noise3 = function (x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const n = (a, b, c) => ihash(ix + a, iy + b, iz + c);
    const x00 = lerp(n(0, 0, 0), n(1, 0, 0), u), x10 = lerp(n(0, 1, 0), n(1, 1, 0), u);
    const x01 = lerp(n(0, 0, 1), n(1, 0, 1), u), x11 = lerp(n(0, 1, 1), n(1, 1, 1), u);
    return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
  };
  // period-wrapped value noise (타일링 텍스처용)
  function pnoise(x, y, per, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const w = (i) => ((i % per) + per) % per;
    const a = ihash(w(ix), w(iy), seed), b = ihash(w(ix + 1), w(iy), seed);
    const c = ihash(w(ix), w(iy + 1), seed), d = ihash(w(ix + 1), w(iy + 1), seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* ------------------------------------------------------------ color */
  const toColor = (v) => (v && v.isColor ? v : new THREE.Color(v));
  G.color = (v) => new THREE.Color(v);
  G.mixc = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t);
  G.hsl = (hex, dh, ds, dl) => new THREE.Color(hex).offsetHSL(dh || 0, ds || 0, dl || 0);

  /* ------------------------------------------------------------ matrix helper */
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
  G.m4 = function (p, r, s) {
    _p.set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : 0);
    _e.set(r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0, (r && r[3]) || 'XYZ');
    _q.setFromEuler(_e);
    if (typeof s === 'number') _s.set(s, s, s);
    else if (s) _s.set(s[0], s[1], s[2]);
    else _s.set(1, 1, 1);
    return new THREE.Matrix4().compose(_p, _q, _s);
  };

  /* ------------------------------------------------------------ primitives */
  const P = (G.P = {});
  const icoCache = {};
  P.ico = function (r, detail) {
    detail = detail === undefined ? 2 : detail;
    if (!icoCache[detail]) {
      let g = new THREE.IcosahedronGeometry(1, detail);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      g = BGU.mergeVertices(g, 1e-4);
      g.setAttribute('normal', g.attributes.position.clone());
      icoCache[detail] = g;
    }
    const g = icoCache[detail].clone();
    if (r !== undefined && r !== 1) g.scale(r, r, r);
    return g;
  };
  P.sphere = (r, ws, hs) => new THREE.SphereGeometry(r, ws || 18, hs || 12);
  P.dome = (r, ws, hs, ang) => new THREE.SphereGeometry(r, ws || 20, hs || 8, 0, TAU, 0, ang || Math.PI / 2);
  P.cyl = (rt, rb, h, seg, open) => new THREE.CylinderGeometry(rt, rb, h, seg || 14, 1, !!open);
  P.cylB = (rt, rb, h, seg, open) => new THREE.CylinderGeometry(rt, rb, h, seg || 14, 1, !!open).translate(0, h / 2, 0);
  P.cone = (r, h, seg) => new THREE.ConeGeometry(r, h, seg || 14);
  P.capsule = (r, len, cap, rad) => new THREE.CapsuleGeometry(r, len, cap || 6, rad || 12);
  P.box = (w, h, d, rad, seg) => new AD.RoundedBoxGeometry(w, h, d, seg || 3, rad === undefined ? Math.min(w, h, d) * 0.18 : rad);
  P.torus = (R, r, rs, ts, arc) => new THREE.TorusGeometry(R, r, rs || 8, ts || 20, arc || TAU);
  P.disc = (r, seg) => new THREE.CircleGeometry(r, seg || 20).rotateX(-Math.PI / 2);
  P.plane = (w, d, ws, ds) => new THREE.PlaneGeometry(w, d, ws || 1, ds || 1).rotateX(-Math.PI / 2);
  P.lathe = (pts, seg) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(Math.max(0, p[0]), p[1])), seg || 16);
  // 스플라인으로 부드럽게 만든 회전체
  P.latheS = function (ctrl, seg, div) {
    const sc = new THREE.SplineCurve(ctrl.map((p) => new THREE.Vector2(p[0], p[1])));
    const pts = sc.getPoints(div || ctrl.length * 4).map((v) => new THREE.Vector2(Math.max(0, v.x), v.y));
    return new THREE.LatheGeometry(pts, seg || 16);
  };
  // 모서리가 둥근 원기둥 (바닥 y=0)
  P.rcyl = function (r, h, bev, seg, rTop) {
    bev = Math.min(bev === undefined ? 0.06 : bev, h / 2, r);
    const rt = rTop === undefined ? r : rTop;
    const pts = [[0, 0]];
    const n = 4;
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push([r - bev + Math.sin(a) * bev, bev - Math.cos(a) * bev]); }
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; pts.push([rt - bev + Math.cos(a) * bev, h - bev + Math.sin(a) * bev]); }
    pts.push([0, h]);
    return P.lathe(pts, seg || 16);
  };
  P.tube = function (pts, r, tub, rad, closed) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])), !!closed, 'catmullrom', 0.5);
    return new THREE.TubeGeometry(curve, tub || 12, r, rad || 6, !!closed);
  };
  P.extrude = (shape, o) => new THREE.ExtrudeGeometry(shape, o);
  // 노이즈로 울퉁불퉁하게 만든 구 (반지름 1)
  P.blob = function (seed, detail, amp, freq) {
    const g = P.ico(1, detail === undefined ? 2 : detail);
    const pos = g.attributes.position;
    amp = amp === undefined ? 0.16 : amp;
    freq = freq || 1.4;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n = G.noise3(x * freq + seed * 7.13, y * freq + seed * 3.71, z * freq + seed * 5.29);
      const s = 1 + (n - 0.5) * 2 * amp;
      pos.setXYZ(i, x * s, y * s, z * s);
    }
    g.computeVertexNormals();
    return g;
  };
  // 정점 변형 후 노멀 재계산
  G.deform = function (g, fn, keepNormals) {
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      fn(v, i);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    if (!keepNormals) {
      if (!g.index) { const w = BGU.mergeVertices(stripTo(g, ['position']), 1e-4); w.computeVertexNormals(); return w; }
      g.computeVertexNormals();
    }
    return g;
  };
  function stripTo(g, keep) {
    for (const k of Object.keys(g.attributes)) if (keep.indexOf(k) < 0) g.deleteAttribute(k);
    return g;
  }
  // 면 단위 색칠 (줄무늬 등) → 빌더에 color 없이 넘기면 유지된다
  G.faceColor = function (geo, fn) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position, n = pos.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
      const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
      const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
      const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
      const c = toColor(fn(cx, cy, cz, i / 3));
      for (let k = 0; k < 3; k++) { col[(i + k) * 3] = c.r; col[(i + k) * 3 + 1] = c.g; col[(i + k) * 3 + 2] = c.b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  };

  // 가장 긴 변을 반복해서 반으로 나눈다 → 각진 붓 자국 같은 면 분할
  function tessellate(g, maxEdge) {
    const names = Object.keys(g.attributes).filter((n) => n !== 'normal');
    const sizes = names.map((n) => g.attributes[n].itemSize);
    const stride = sizes.reduce((a, b) => a + b, 0);
    let po = 0;
    for (let i = 0; i < names.length; i++) { if (names[i] === 'position') break; po += sizes[i]; }
    const n = g.attributes.position.count;
    const read = (i) => { const v = new Array(stride); let k = 0; for (let a = 0; a < names.length; a++) { const arr = g.attributes[names[a]].array, sz = sizes[a]; for (let c = 0; c < sz; c++) v[k++] = arr[i * sz + c]; } return v; };
    const stack = [], out = [];
    for (let i = 0; i < n; i += 3) stack.push([read(i), read(i + 1), read(i + 2)]);
    const m2 = maxEdge * maxEdge;
    let seed = n;
    while (stack.length) {
      const t = stack.pop();
      let best = -1, bl = m2;
      for (let e = 0; e < 3; e++) {
        const a = t[e], b = t[(e + 1) % 3];
        const d = (a[po] - b[po]) ** 2 + (a[po + 1] - b[po + 1]) ** 2 + (a[po + 2] - b[po + 2]) ** 2;
        if (d > bl) { bl = d; best = e; }
      }
      if (best < 0 || out.length + stack.length > 40000) { out.push(t); continue; }
      const a = t[best], b = t[(best + 1) % 3], c = t[(best + 2) % 3];
      seed = (seed + 1) | 0;
      const k = 0.38 + ihash(seed, 3, 11) * 0.24;   // 정확히 가운데가 아니라 조금 비뚤게
      const m = a.map((v, i) => v + (b[i] - v) * k);
      stack.push([a, m, c], [m, b, c]);
    }
    const ng = new THREE.BufferGeometry();
    let off = 0;
    for (let a = 0; a < names.length; a++) {
      const sz = sizes[a], arr = new Float32Array(out.length * 3 * sz);
      for (let t = 0; t < out.length; t++) for (let v = 0; v < 3; v++) for (let c = 0; c < sz; c++) arr[(t * 3 + v) * sz + c] = out[t][v][off + c];
      ng.setAttribute(names[a], new THREE.BufferAttribute(arr, sz));
      off += sz;
    }
    return ng;
  }

  /* ------------------------------------------------------------ builder */
  const _c = new THREE.Color();
  // 페인터리 기본값: 각진 면 + 면마다 살짝 다른 색(붓 자국)
  G.STYLE = { flat: true, facet: 0.075, hue: 0.012, jit: 0 };
  let faceSeed = 1;
  class Builder {
    constructor() { this.parts = []; this.hasSway = false; }
    /* o: p, r, s | m, top(색), topPow, grad[b,t], fn(c,x,y,z,nx,ny,nz,t), sway, swayTop,
          smooth(부드러운 노멀), flat, jit(정점 흔들기), facet(면별 명도 차), hue(면별 색상 차) */
    add(geo, color, o) {
      o = o || {};
      let g = geo;
      const pre = color === null || color === undefined;
      stripTo(g, pre ? ['position', 'normal', 'color'] : ['position', 'normal']);
      g.morphAttributes = {};
      if (!g.index) g = BGU.mergeVertices(g, 1e-4);
      const flat = o.smooth ? false : o.flat !== undefined ? o.flat : G.STYLE.flat;
      const jit = o.jit !== undefined ? o.jit : G.STYLE.jit;
      if (jit) { // 같은 위치의 정점은 같은 만큼 움직여 틈이 생기지 않게
        const pp = g.attributes.position;
        for (let i = 0; i < pp.count; i++) {
          const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i);
          const kx = Math.round(x * 997), ky = Math.round(y * 997), kz = Math.round(z * 997);
          pp.setXYZ(i, x + (ihash(kx, ky, kz) - 0.5) * 2 * jit, y + (ihash(ky, kz, kx + 7) - 0.5) * 2 * jit, z + (ihash(kz, kx, ky + 13) - 0.5) * 2 * jit);
        }
      }
      const pos = g.attributes.position, nrm = g.attributes.normal, n = pos.count;
      g.computeBoundingBox();
      const y0 = g.boundingBox.min.y, dy = g.boundingBox.max.y - y0 || 1;
      const col = pre && g.attributes.color ? g.attributes.color.array : new Float32Array(n * 3);
      const base = pre ? null : toColor(color);
      const top = o.top !== undefined ? toColor(o.top) : null;
      const tp = o.topPow || 1;
      let sw = null;
      if (o.sway !== undefined || o.swayTop !== undefined) { sw = new Float32Array(n); this.hasSway = true; }
      for (let i = 0; i < n; i++) {
        const y = pos.getY(i), t = (y - y0) / dy;
        if (base) _c.copy(base); else _c.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]);
        if (top) _c.lerp(top, Math.pow(t, tp));
        if (o.grad) _c.multiplyScalar(o.grad[0] + (o.grad[1] - o.grad[0]) * t);
        if (o.fn) o.fn(_c, pos.getX(i), y, pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), t);
        col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
        if (sw) sw[i] = lerp(o.sway || 0, o.swayTop !== undefined ? o.swayTop : o.sway || 0, t);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      if (sw) g.setAttribute('aSway', new THREE.BufferAttribute(sw, 1));
      if (flat) {
        g = g.toNonIndexed();
        if (o.tess) g = tessellate(g, o.tess);
        g.computeVertexNormals();
        const facet = o.facet !== undefined ? o.facet : G.STYLE.facet, hue = o.hue !== undefined ? o.hue : G.STYLE.hue;
        if (facet || hue) {
          const ca = g.attributes.color, nf = ca.count / 3;
          for (let f = 0; f < nf; f++) {
            faceSeed = (faceSeed + 1) | 0;
            const k = 1 + (ihash(faceSeed, 17, 3) - 0.5) * 2 * facet, dh = (ihash(faceSeed, 5, 29) - 0.5) * 2 * hue;
            for (let c = 0; c < 3; c++) {
              _c.setRGB(ca.getX(f * 3 + c), ca.getY(f * 3 + c), ca.getZ(f * 3 + c));
              if (dh) _c.offsetHSL(dh, 0, 0);
              _c.multiplyScalar(k);
              ca.setXYZ(f * 3 + c, _c.r, _c.g, _c.b);
            }
          }
        }
        g.setIndex([...Array(g.attributes.position.count).keys()]);
      }
      g.applyMatrix4(o.m || G.m4(o.p, o.r, o.s));
      this.parts.push(g);
      return this;
    }
    // 다른 빌더의 파트를 변환해서 합친다
    merge(other, o) {
      const m = o && o.m ? o.m : G.m4(o && o.p, o && o.r, o && o.s);
      for (const part of other.parts) { const g = part.clone(); g.applyMatrix4(m); this.parts.push(g); }
      if (other.hasSway) this.hasSway = true;
      return this;
    }
    get empty() { return this.parts.length === 0; }
    build() {
      const parts = this.parts;
      if (!parts.length) return new THREE.BufferGeometry();
      for (const g of parts) {
        if (this.hasSway && !g.attributes.aSway) g.setAttribute('aSway', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
        if (!this.hasSway && g.attributes.aSway) g.deleteAttribute('aSway');
      }
      const merged = parts.length === 1 ? parts[0] : BGU.mergeGeometries(parts, false);
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      return merged;
    }
    mesh(mat, o) { return G.mesh(this.build(), mat, o); }
  }
  G.Builder = Builder;
  G.B = () => new Builder();
  G.mesh = function (geo, mat, o) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = !(o && o.cast === false);
    m.receiveShadow = !(o && o.receive === false);
    return m;
  };
  /* 여러 머티리얼로 나뉘는 모델용: mb.add('wood', geo, color, opts) → group() */
  class MultiBuilder {
    constructor() { this.b = {}; }
    add(mat, geo, color, o) { (this.b[mat] || (this.b[mat] = new Builder())).add(geo, color, o); return this; }
    merge(other, o) {
      for (const k of Object.keys(other.b)) (this.b[k] || (this.b[k] = new Builder())).merge(other.b[k], o);
      return this;
    }
    geos() { const out = {}; for (const k of Object.keys(this.b)) out[k] = this.b[k].build(); return out; }
    group(o) { return G.groupFrom(this.geos(), o); }
  }
  G.MB = () => new MultiBuilder();
  G.groupFrom = function (geos, o) {
    const grp = new THREE.Group();
    for (const k of Object.keys(geos)) grp.add(G.mesh(geos[k], G.M[k] || G.M.std, o));
    return grp;
  };

  /* 풀잎 다발 지오메트리 */
  G.bladeGeo = function (blades, baseHex, tipHex) {
    const pos = [], nrm = [], col = [], sway = [], idx = [];
    const cb = toColor(baseHex), ct = toColor(tipHex);
    const ROWS = 3;
    let vi = 0;
    for (const b of blades) {
      const dx = Math.cos(b.a), dz = Math.sin(b.a);
      const px = -dz, pz = dx;
      for (let j = 0; j <= ROWS; j++) {
        const t = j / ROWS;
        const cx = b.x + dx * b.lean * t * t * b.h;
        const cz = b.z + dz * b.lean * t * t * b.h;
        const cy = b.h * t * (1 - 0.18 * b.lean * t);
        const hw = b.w * (1 - t * 0.88) * 0.5;
        _c.copy(cb).lerp(ct, Math.pow(t, 0.8));
        for (let s = -1; s <= 1; s += 2) {
          pos.push(cx + px * hw * s, cy, cz + pz * hw * s);
          const nx = dx * 0.25 + px * 0.15 * s, nz = dz * 0.25 + pz * 0.15 * s, nl = Math.hypot(nx, 1, nz);
          nrm.push(nx / nl, 1 / nl, nz / nl);
          col.push(_c.r, _c.g, _c.b);
          sway.push(t * t);
        }
        if (j < ROWS) { const a = vi + j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      }
      vi += (ROWS + 1) * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  };

  /* ------------------------------------------------------------ canvas textures */
  function mkCanvas(S) { const c = document.createElement('canvas'); c.width = c.height = S; return c; }
  function texFrom(c, o) {
    o = o || {};
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = o.data ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = o.aniso || 4;
    if (o.mip === false) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    return t;
  }
  // 경계에서 이어지도록 감싸서 그리기 (fn 안에서 난수를 쓰지 말 것)
  function wrap(x, S, px, py, rad, fn) {
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const qx = px + ox * S, qy = py + oy * S;
      if (qx < -rad || qx > S + rad || qy < -rad || qy > S + rad) continue;
      x.save(); x.translate(qx, qy); fn(); x.restore();
    }
  }
  function mottle(x, S, r, n, cols, rmin, rmax, alpha) {
    for (let i = 0; i < n; i++) {
      const px = r() * S, py = r() * S, rad = rmin + r() * (rmax - rmin), c = cols[Math.floor(r() * cols.length)];
      wrap(x, S, px, py, rad, () => {
        const g = x.createRadialGradient(0, 0, 0, 0, 0, rad);
        g.addColorStop(0, `rgba(${c},${alpha})`); g.addColorStop(1, `rgba(${c},0)`);
        x.fillStyle = g; x.beginPath(); x.arc(0, 0, rad, 0, TAU); x.fill();
      });
    }
  }
  // 각진 붓 자국(평행사변형)을 겹쳐 칠한다
  function strokes(x, S, r, n, o) {
    for (let i = 0; i < n; i++) {
      const px = r() * S, py = r() * S, len = o.len[0] + r() * (o.len[1] - o.len[0]), wid = o.wid[0] + r() * (o.wid[1] - o.wid[0]);
      const rot = o.ang + (r() - 0.5) * 2 * o.angVar, col = o.cols[Math.floor(r() * o.cols.length)], a = (o.alpha[0] + r() * (o.alpha[1] - o.alpha[0])).toFixed(2);
      const sk = (r() - 0.5) * 0.7, e1 = r() * 0.3, e2 = r() * 0.3;
      wrap(x, S, px, py, len, () => {
        x.rotate(rot); x.fillStyle = `rgba(${col},${a})`;
        x.beginPath();
        x.moveTo(-len / 2 + wid * sk, -wid / 2); x.lineTo(len / 2 + wid * sk - len * e1 * 0.25, -wid / 2);
        x.lineTo(len / 2 - wid * sk, wid / 2 - wid * e2 * 0.5); x.lineTo(-len / 2 - wid * sk + len * e2 * 0.2, wid / 2);
        x.closePath(); x.fill();
      });
    }
  }
  function grayTile(S, per, oct, seed, lo, hi) {
    const c = mkCanvas(S), x = c.getContext('2d'), im = x.createImageData(S, S), d = im.data;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      let s = 0, a = 0.5, f = 1, n = 0;
      for (let o = 0; o < oct; o++) { s += a * pnoise((i / S) * per * f, (j / S) * per * f, per * f, seed + o); n += a; a *= 0.5; f *= 2; }
      const v = Math.round(255 * clamp(lo + (hi - lo) * G.smooth(0.18, 0.82, s / n), 0, 1));
      const k = (j * S + i) * 4;
      d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    return c;
  }

  const T = (G.T = {});
  G.initTextures = function () {
    let c, x, r, S;

    /* --- 잔디: 팔레트 나이프 붓터치 --- */
    S = 512; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(7);
    x.fillStyle = '#86b955'; x.fillRect(0, 0, S, S);
    strokes(x, S, r, 150, { len: [70, 170], wid: [26, 60], ang: -0.5, angVar: 0.5, cols: ['150,196,92', '126,178,84', '108,164,84', '168,206,98'], alpha: [0.75, 1] });
    strokes(x, S, r, 170, { len: [40, 110], wid: [12, 34], ang: -0.5, angVar: 0.7, cols: ['176,210,100', '138,188,88', '98,156,86', '190,216,110', '116,170,80'], alpha: [0.6, 0.95] });
    strokes(x, S, r, 46, { len: [30, 80], wid: [8, 20], ang: -0.4, angVar: 0.8, cols: ['86,150,96', '204,222,120', '74,140,104'], alpha: [0.5, 0.85] });
    T.grass = texFrom(c, { aniso: 8 });

    /* --- 연한 흙·자갈 물가 --- */
    S = 512; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(21);
    x.fillStyle = '#ecd2b4'; x.fillRect(0, 0, S, S);
    strokes(x, S, r, 140, { len: [70, 170], wid: [26, 58], ang: -0.35, angVar: 0.5, cols: ['240,214,184', '230,198,170', '246,226,198', '224,192,172'], alpha: [0.75, 1] });
    strokes(x, S, r, 130, { len: [36, 100], wid: [12, 30], ang: -0.35, angVar: 0.7, cols: ['250,232,206', '216,184,168', '236,206,178', '206,180,186'], alpha: [0.55, 0.9] });
    strokes(x, S, r, 30, { len: [20, 46], wid: [10, 22], ang: 0, angVar: 3.2, cols: ['198,172,180', '255,240,216'], alpha: [0.5, 0.85] });
    T.sand = texFrom(c, { aniso: 8 });

    /* --- 흙길 --- */
    S = 512; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(33);
    x.fillStyle = '#d9b48c'; x.fillRect(0, 0, S, S);
    strokes(x, S, r, 140, { len: [60, 150], wid: [22, 52], ang: -0.4, angVar: 0.6, cols: ['224,188,146', '208,170,132', '232,198,158', '198,160,130'], alpha: [0.75, 1] });
    strokes(x, S, r, 120, { len: [30, 90], wid: [10, 26], ang: -0.4, angVar: 0.8, cols: ['238,206,166', '192,152,124', '214,178,140', '186,150,140'], alpha: [0.55, 0.9] });
    T.dirt = texFrom(c, { aniso: 8 });

    /* --- 넓적돌 포장 (그림의 디딤돌 느낌) --- */
    S = 512; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(45);
    x.fillStyle = '#a999a8'; x.fillRect(0, 0, S, S);
    {
      const N = 5, cell = S / N, cols = ['#ecd0bc', '#e4c4b2', '#f2dcc8', '#dcbcae', '#e8cab2'];
      for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
        const px = (gx + 0.5 + (r() - 0.5) * 0.2 + (gy % 2) * 0.5) * cell, py = (gy + 0.5 + (r() - 0.5) * 0.2) * cell;
        const col = cols[Math.floor(r() * cols.length)], rot = r() * TAU, nv = 5 + Math.floor(r() * 3);
        const rad = []; for (let k = 0; k < nv; k++) rad.push(cell * (0.42 + r() * 0.1));
        const hi = [r() * TAU, 0.2 + r() * 0.3];
        wrap(x, S, px, py, cell, () => {
          x.rotate(rot);
          const path = (sc, ox, oy) => { x.beginPath(); for (let k = 0; k < nv; k++) { const a = (k / nv) * TAU; x.lineTo(Math.cos(a) * rad[k] * sc + ox, Math.sin(a) * rad[k] * sc + oy); } x.closePath(); };
          x.fillStyle = 'rgba(128,108,136,0.7)'; path(1.04, 2, 4); x.fill();
          x.fillStyle = col; path(1, 0, 0); x.fill();
          x.save(); path(1, 0, 0); x.clip();
          x.rotate(hi[0]); x.fillStyle = 'rgba(255,244,228,0.5)'; x.fillRect(-cell, -cell * hi[1], cell * 2, cell * 0.3);
          x.fillStyle = 'rgba(204,170,176,0.4)'; x.fillRect(-cell, cell * 0.12, cell * 2, cell * 0.22);
          x.restore();
        });
      }
    }
    T.stone = texFrom(c, { aniso: 8 });

    /* --- 디테일(회색, 0.5 = 중립) --- */
    const gray = (v, a) => `rgba(${v},${v},${v},${a})`;
    // 나뭇잎
    S = 256; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(51);
    x.fillStyle = gray(124, 1); x.fillRect(0, 0, S, S);
    for (let i = 0; i < 150; i++) {
      const px = r() * S, py = r() * S, L = 8 + r() * 9, Wd = 3.4 + r() * 3, rot = r() * TAU;
      const light = r() < 0.62, v = light ? 168 + Math.floor(r() * 50) : 84 + Math.floor(r() * 26), a = (0.55 + r() * 0.4).toFixed(2);
      wrap(x, S, px, py, 20, () => {
        x.rotate(rot); x.fillStyle = gray(v, a);
        x.beginPath(); x.moveTo(-L, 0); x.quadraticCurveTo(0, -Wd * 1.7, L, 0); x.quadraticCurveTo(0, Wd * 1.7, -L, 0); x.fill();
      });
    }
    T.dLeaf = texFrom(c, { data: true });
    // 나뭇결
    S = 256; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(53);
    x.fillStyle = gray(128, 1); x.fillRect(0, 0, S, S);
    for (let i = 0; i < 64; i++) {
      const px = r() * S, wdt = 1 + r() * 3.5, v = r() < 0.5 ? 92 + Math.floor(r() * 24) : 148 + Math.floor(r() * 30), a = (0.3 + r() * 0.4).toFixed(2), b1 = (r() - 0.5) * 14, b2 = (r() - 0.5) * 14;
      for (let ox = -1; ox <= 1; ox++) {
        x.strokeStyle = gray(v, a); x.lineWidth = wdt; x.beginPath();
        x.moveTo(px + ox * S, 0); x.bezierCurveTo(px + ox * S + b1, S * 0.33, px + ox * S + b2, S * 0.66, px + ox * S, S); x.stroke();
      }
    }
    T.dWood = texFrom(c, { data: true });
    // 짚/이엉
    S = 256; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(55);
    x.fillStyle = gray(128, 1); x.fillRect(0, 0, S, S);
    for (let i = 0; i < 520; i++) {
      const px = r() * S, py = r() * S, len = 10 + r() * 22, rot = (r() - 0.5) * 0.5, v = r() < 0.5 ? 88 + Math.floor(r() * 28) : 152 + Math.floor(r() * 40), a = (0.3 + r() * 0.4).toFixed(2), wdt = 1 + r() * 1.6;
      wrap(x, S, px, py, 36, () => { x.rotate(rot); x.strokeStyle = gray(v, a); x.lineWidth = wdt; x.lineCap = 'round'; x.beginPath(); x.moveTo(0, -len / 2); x.lineTo(0, len / 2); x.stroke(); });
    }
    T.dThatch = texFrom(c, { data: true });
    // 돌 얼룩
    T.dStone = texFrom(grayTile(256, 5, 4, 60, 0.3, 0.72), { data: true });
    // 직물
    S = 128; c = mkCanvas(S); x = c.getContext('2d');
    x.fillStyle = gray(128, 1); x.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 8) {
      x.fillStyle = gray(150, 0.5); x.fillRect(i, 0, 3, S); x.fillRect(0, i, S, 3);
      x.fillStyle = gray(104, 0.5); x.fillRect(i + 4, 0, 2, S); x.fillRect(0, i + 4, S, 2);
    }
    T.dFabric = texFrom(c, { data: true });
    // 보송한 털
    S = 256; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(57);
    x.fillStyle = gray(128, 1); x.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      const px = r() * S, py = r() * S, len = 4 + r() * 7, rot = r() * TAU, v = r() < 0.5 ? 96 + Math.floor(r() * 20) : 150 + Math.floor(r() * 30), a = (0.25 + r() * 0.35).toFixed(2);
      wrap(x, S, px, py, 12, () => { x.rotate(rot); x.strokeStyle = gray(v, a); x.lineWidth = 1.6; x.lineCap = 'round'; x.beginPath(); x.moveTo(-len / 2, 0); x.lineTo(len / 2, 0); x.stroke(); });
    }
    T.dFur = texFrom(c, { data: true });
    // 붓 자국 (모든 배경 재질에 겹치는 회색 디테일)
    S = 512; c = mkCanvas(S); x = c.getContext('2d'); r = G.rng(91);
    x.fillStyle = gray(128, 1); x.fillRect(0, 0, S, S);
    strokes(x, S, r, 170, { len: [70, 180], wid: [24, 60], ang: -0.55, angVar: 0.55, cols: ['150,150,150', '108,108,108', '138,138,138', '120,120,120', '164,164,164', '96,96,96'], alpha: [0.8, 1] });
    strokes(x, S, r, 150, { len: [36, 100], wid: [10, 30], ang: -0.55, angVar: 0.8, cols: ['172,172,172', '90,90,90', '146,146,146', '112,112,112'], alpha: [0.55, 0.9] });
    T.dStroke = texFrom(c, { data: true, aniso: 8 });
    // 캔버스 결 (후처리 오버레이)
    {
      S = 256; c = mkCanvas(S); x = c.getContext('2d');
      const im = x.createImageData(S, S), d = im.data;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        const weave = 0.5 + 0.22 * Math.sin((i * TAU) / 4) * Math.sin((j * TAU) / 4);
        const v = Math.round(255 * clamp(0.5 + (weave - 0.5) * 0.5 + (pnoise(i / 6, j / 6, 43, 5) - 0.5) * 0.35 + (ihash(i, j, 9) - 0.5) * 0.22, 0, 1));
        const k = (j * S + i) * 4; d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255;
      }
      x.putImageData(im, 0, 0);
      T.grain = texFrom(c, { data: true });
    }
    // 하늘 (R: 붓결, G: 구름 덮임, B: 구름 밝기) — 가로 360°, 세로 지평선→천정
    {
      const SW = 2048, SH = 512;
      const mk = () => { const cc = document.createElement('canvas'); cc.width = SW; cc.height = SH; return cc; };
      const cr = mk(), cg = mk(), cb = mk();
      const xr = cr.getContext('2d'), xg = cg.getContext('2d'), xb = cb.getContext('2d');
      const rr = G.rng(303);
      xr.fillStyle = gray(128, 1); xr.fillRect(0, 0, SW, SH);
      xg.fillStyle = '#000'; xg.fillRect(0, 0, SW, SH);
      xb.fillStyle = gray(128, 1); xb.fillRect(0, 0, SW, SH);
      const slab = (ctx, px, py, len, wid, rot, sk, style) => {
        for (let ox = -1; ox <= 1; ox++) {
          ctx.save(); ctx.translate(px + ox * SW, py); ctx.rotate(rot); ctx.fillStyle = style;
          ctx.beginPath(); ctx.moveTo(-len / 2 + wid * sk, -wid / 2); ctx.lineTo(len / 2 + wid * sk, -wid / 2); ctx.lineTo(len / 2 - wid * sk, wid / 2); ctx.lineTo(-len / 2 - wid * sk, wid / 2); ctx.closePath(); ctx.fill();
          ctx.restore();
        }
      };
      for (let i = 0; i < 520; i++) {   // 하늘 바탕 붓결
        const v = 96 + Math.floor(rr() * 64);
        slab(xr, rr() * SW, rr() * SH, 90 + rr() * 220, 26 + rr() * 60, -0.35 + (rr() - 0.5) * 0.9, (rr() - 0.5) * 0.8, gray(v, (0.5 + rr() * 0.45).toFixed(2)));
      }
      for (let cI = 0; cI < 17; cI++) { // 구름: 각진 판을 겹쳐 쌓는다
        const cx = rr() * SW, cy = SH * (0.58 + rr() * 0.33), cw = 150 + rr() * 260, ch = 40 + rr() * 60;
        const n = 16 + Math.floor(rr() * 18);
        for (let k = 0; k < n; k++) {
          const u = (rr() - 0.5) * 2, w = (rr() - 0.5) * 2;
          const px = cx + u * cw * 0.5, py = cy + w * ch * 0.5 * (1 - 0.5 * Math.abs(u));
          const len = 50 + rr() * 150, wid = 18 + rr() * 42, rot = (rr() - 0.5) * 0.7, sk = (rr() - 0.5) * 0.9;
          slab(xg, px, py, len, wid, rot, sk, 'rgba(255,255,255,' + (0.75 + rr() * 0.25).toFixed(2) + ')');
          const lit = clamp(0.62 - w * 0.42 + (rr() - 0.5) * 0.3, 0, 1);
          slab(xb, px, py, len, wid, rot, sk, gray(Math.round(lit * 255), 1));
        }
      }
      const out = mk(), xo = out.getContext('2d');
      const dr = xr.getImageData(0, 0, SW, SH).data, dg = xg.getImageData(0, 0, SW, SH).data, db = xb.getImageData(0, 0, SW, SH).data;
      const im = xo.createImageData(SW, SH), d = im.data;
      for (let k = 0; k < d.length; k += 4) { d[k] = dr[k]; d[k + 1] = dg[k]; d[k + 2] = db[k]; d[k + 3] = 255; }
      xo.putImageData(im, 0, 0);
      const t = new THREE.CanvasTexture(out);
      t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
      T.sky = t;
    }
    // 범용 노이즈 (구름 그림자·지면 변화·물결)
    T.noise = texFrom(grayTile(256, 4, 5, 70, 0.0, 1.0), { data: true });

    /* --- 스프라이트 --- */
    const sprite = (S2, draw) => { const cc = mkCanvas(S2), xx = cc.getContext('2d'); xx.translate(S2 / 2, S2 / 2); draw(xx, S2 / 2); return texFrom(cc, { repeat: false }); };
    T.dot = sprite(64, (xx, h) => { const g = xx.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); xx.fillStyle = g; xx.fillRect(-h, -h, h * 2, h * 2); });
    T.puff = sprite(64, (xx, h) => { const g = xx.createRadialGradient(0, 0, h * 0.2, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.7, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)'); xx.fillStyle = g; xx.fillRect(-h, -h, h * 2, h * 2); });
    T.spark = sprite(64, (xx, h) => {
      xx.fillStyle = '#fff'; xx.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, rr = i % 2 ? h * 0.2 : h * 0.95; xx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      xx.closePath(); xx.fill();
      const g = xx.createRadialGradient(0, 0, 0, 0, 0, h * 0.6); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); xx.fillStyle = g; xx.fillRect(-h, -h, h * 2, h * 2);
    });
    T.leaf = sprite(64, (xx, h) => {
      xx.rotate(0.5); xx.fillStyle = '#fff'; xx.beginPath(); xx.moveTo(-h * 0.85, 0); xx.quadraticCurveTo(0, -h * 0.75, h * 0.85, 0); xx.quadraticCurveTo(0, h * 0.75, -h * 0.85, 0); xx.fill();
      xx.strokeStyle = 'rgba(0,0,0,0.16)'; xx.lineWidth = 3; xx.beginPath(); xx.moveTo(-h * 0.7, 0); xx.lineTo(h * 0.7, 0); xx.stroke();
    });
    T.petal = sprite(64, (xx, h) => { xx.fillStyle = '#fff'; xx.beginPath(); xx.moveTo(0, h * 0.85); xx.bezierCurveTo(-h * 0.9, h * 0.1, -h * 0.45, -h * 0.95, 0, -h * 0.5); xx.bezierCurveTo(h * 0.45, -h * 0.95, h * 0.9, h * 0.1, 0, h * 0.85); xx.fill(); });
    T.ring = sprite(128, (xx, h) => { xx.strokeStyle = 'rgba(255,255,255,0.95)'; xx.lineWidth = h * 0.1; xx.beginPath(); xx.arc(0, 0, h * 0.82, 0, TAU); xx.stroke(); });
    T.shadow = sprite(128, (xx, h) => { const g = xx.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.62)'); g.addColorStop(1, 'rgba(255,255,255,0)'); xx.fillStyle = g; xx.fillRect(-h, -h, h * 2, h * 2); });
    T.fishShadow = sprite(128, (xx, h) => {
      const g = xx.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      xx.save(); xx.scale(1, 0.42); xx.fillStyle = g; xx.beginPath(); xx.arc(-h * 0.12, 0, h * 0.72, 0, TAU); xx.fill(); xx.restore();
      xx.fillStyle = 'rgba(255,255,255,0.85)'; xx.beginPath(); xx.moveTo(h * 0.42, 0); xx.lineTo(h * 0.92, -h * 0.3); xx.lineTo(h * 0.8, 0); xx.lineTo(h * 0.92, h * 0.3); xx.closePath(); xx.fill();
    });
  };

  /* ------------------------------------------------------------ soft toon material */
  G.U = {
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector4(0.86, 0.5, 0.055, 1.0) },
    uRimColor: { value: new THREE.Color(1, 1, 1) },
    uCloud: { value: null },
    uCloudP: { value: new THREE.Vector4(0.011, 0.004, 0.2, 0) },
    uVeil: { value: new THREE.Color(0.03, 0.035, 0.085) },
  };

  const VS_PARS = `
uniform float uTime;
uniform vec4 uWind;
uniform float uWindAmp;
varying vec3 gWPos;
varying vec3 gLPos;
varying vec3 gLNrm;
#ifdef G_WIND
attribute float aSway;
#endif`;
  const VS_BEGIN = `
gLPos = position;
gLNrm = normal;
#ifdef G_WIND
{
  vec4 gw = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    gw = instanceMatrix * gw;
  #endif
  gw = modelMatrix * gw;
  float gph = gw.x * 0.31 + gw.z * 0.23;
  float gt = uTime * uWind.w;
  float gs = sin( gt * 1.7 + gph ) * 0.6 + sin( gt * 3.1 + gph * 1.9 + gw.y * 1.3 ) * 0.25 + sin( gt * 0.47 + gph * 0.3 ) * 0.5;
  float ga = gs * uWind.z * uWindAmp * aSway;
  transformed.x += uWind.x * ga;
  transformed.z += uWind.y * ga;
  transformed.y -= abs( ga ) * 0.2;
}
#endif`;
  const VS_PROJECT = `
{
  vec4 gw2 = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    gw2 = instanceMatrix * gw2;
  #endif
  gWPos = ( modelMatrix * gw2 ).xyz;
}`;
  const FS_PARS = `
uniform float uTime;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uSpec;
uniform float uShine;
uniform sampler2D uCloud;
uniform vec4 uCloudP;
uniform vec3 uVeil;
uniform float uBrushRamp;
uniform float uPaintA;
varying vec3 gWPos;
varying vec3 gLPos;
varying vec3 gLNrm;
float gBrush = 0.5;
#ifdef G_DETAIL
uniform sampler2D uDetail;
uniform vec2 uDetailP;
#endif
#ifdef G_GROUND
uniform sampler2D uGrass;
uniform sampler2D uSand;
uniform sampler2D uDirt;
uniform sampler2D uStone;
uniform sampler2D uMask;
uniform vec4 uWorld;
uniform float uWaterY;
uniform vec3 uRock;
#endif`;
  // 2단 램프: 붓 자국에 따라 명암 경계가 들쭉날쭉해진다 + 경계의 따뜻한 번짐
  const FS_RAMP = `
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float d = dot( normal, lightDirection ) + ( gBrush - 0.5 ) * uBrushRamp;
  float a = smoothstep( -0.10, 0.46, d );
  float b = smoothstep( 0.30, 1.0, d );
  float l = a * 0.82 + b * 0.18;
  vec3 warm = mix( vec3( 1.0, 0.60, 0.48 ), vec3( 1.0 ), smoothstep( 0.0, 0.75, a ) );
  return l * warm;
}`;
  const FS_COLOR = `
#ifdef G_DETAIL
{
  vec3 bw = abs( gLNrm );
  bw = bw * bw * bw * bw;
  bw /= ( bw.x + bw.y + bw.z + 1e-5 );
  vec3 q = gLPos * uDetailP.x;
  float dt = texture2D( uDetail, q.zy ).r * bw.x + texture2D( uDetail, q.xz ).r * bw.y + texture2D( uDetail, q.xy ).r * bw.z;
  gBrush = dt;
  diffuseColor.rgb *= ( 1.0 + ( dt - 0.5 ) * 2.0 * uDetailP.y ) * mix( vec3( 0.95, 0.985, 1.06 ), vec3( 1.05, 1.015, 0.93 ), smoothstep( 0.3, 0.7, dt ) );
}
#endif
#ifdef G_GROUND
{
  vec2 gxz = gWPos.xz;
  vec2 muv = ( gxz - uWorld.xy ) * uWorld.zw;
  vec4 mk = texture2D( uMask, muv );
  float big = texture2D( uCloud, gxz * 0.011 ).r;
  float big2 = texture2D( uCloud, gxz * 0.037 + 0.37 ).r;
  float nz = texture2D( uCloud, gxz * 0.33 ).r - 0.5;
  vec3 gcol = texture2D( uGrass, gxz * 0.2 ).rgb;
  gcol *= 0.90 + 0.20 * big;
  gcol = mix( gcol, gcol * vec3( 1.12, 1.05, 0.78 ), smoothstep( 0.5, 0.85, big2 ) * 0.42 );
  vec3 scol = texture2D( uSand, gxz * 0.16 ).rgb;
  vec3 dcol = texture2D( uDirt, gxz * 0.21 ).rgb;
  vec3 pcol = texture2D( uStone, gxz * 0.26 ).rgb;
  float es = mk.g + nz * 0.25;
  float ed = mk.r + nz * 0.32;
  float ep = mk.b + nz * 0.08;
  float ms = smoothstep( 0.46, 0.54, es );
  float md = smoothstep( 0.44, 0.54, ed );
  float mp = smoothstep( 0.47, 0.53, ep );
  float lip = max( smoothstep( 0.28, 0.46, es ) * ( 1.0 - ms ), smoothstep( 0.26, 0.44, ed ) * ( 1.0 - md ) );
  lip = max( lip, smoothstep( 0.32, 0.47, ep ) * ( 1.0 - mp ) );
  gcol *= 1.0 - 0.20 * lip;
  vec3 gc = mix( gcol, dcol, md );
  gc = mix( gc, pcol, mp );
  gc = mix( gc, scol, ms );
  vec3 gwn = inverseTransformDirection( normalize( vNormal ), viewMatrix );
  float rk = smoothstep( 0.80, 0.62, gwn.y ) * step( 0.25, gWPos.y );
  float strata = 0.90 + 0.10 * sin( gWPos.y * 7.0 + nz * 6.0 );
  gc = mix( gc, uRock * strata * ( 0.90 + 0.2 * big2 ), rk );
  float wet = smoothstep( uWaterY + 0.20, uWaterY + 0.02, gWPos.y );
  gc *= mix( vec3( 1.0 ), vec3( 0.80, 0.81, 0.80 ), wet );
  gBrush = nz + 0.5;
  diffuseColor.rgb = gc;
}
#endif`;
  const FS_LIGHT = `
{
  vec3 gN = normalize( normal );
  vec3 gV = normalize( vViewPosition );
  float gFr = 1.0 - saturate( dot( gN, gV ) );
  vec3 gUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
  float gUpF = saturate( dot( gN, gUp ) * 0.5 + 0.62 );
  float gRim = pow( gFr, 2.4 ) * gUpF * uRim;
  float gCl = 1.0 - uCloudP.z * smoothstep( 0.46, 0.72, texture2D( uCloud, gWPos.xz * uCloudP.x + uTime * uCloudP.y * vec2( 1.0, 0.35 ) ).r );
  reflectedLight.directDiffuse *= gCl;
  float gLit = saturate( dot( reflectedLight.directDiffuse, vec3( 0.45 ) ) / max( dot( diffuseColor.rgb, vec3( 0.15 ) ), 0.02 ) );
  reflectedLight.indirectDiffuse += uVeil * ( 1.0 - gLit );
  reflectedLight.indirectDiffuse += gRim * uRimColor * mix( vec3( 1.0 ), diffuseColor.rgb, 0.6 );
  #ifdef G_SPEC
  #if NUM_DIR_LIGHTS > 0
    vec3 gH = normalize( directionalLights[ 0 ].direction + gV );
    float gSp = smoothstep( 0.5, 0.85, pow( saturate( dot( gN, gH ) ), uShine ) );
    reflectedLight.directDiffuse += gSp * uSpec * directionalLights[ 0 ].color * 0.14;
  #endif
  #endif
}`;
  function inject(src, token, code, mode) {
    if (src.indexOf(token) < 0) { console.warn('[몽글마을] shader anchor missing: ' + token); return src; }
    return src.replace(token, mode === 'replace' ? code : token + '\n' + code);
  }
  function patchShader(shader) {
    let vs = shader.vertexShader, fs = shader.fragmentShader;
    vs = inject(vs, '#include <common>', VS_PARS);
    vs = inject(vs, '#include <begin_vertex>', VS_BEGIN);
    vs = inject(vs, '#include <project_vertex>', VS_PROJECT);
    fs = inject(fs, '#include <common>', FS_PARS);
    fs = inject(fs, '#include <gradientmap_pars_fragment>', FS_RAMP, 'replace');
    fs = inject(fs, '#include <color_fragment>', FS_COLOR);
    fs = inject(fs, '#include <lights_fragment_end>', FS_LIGHT);
    fs = inject(fs, '#include <dithering_fragment>', '#ifdef G_PAINT_A\n  gl_FragColor.a = uPaintA;\n#endif');
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  }
  /* o: color, vertexColors, map, side, transparent, opacity, rim, spec, shine, detail, detailScale, detailStrength, wind, ground, uniforms, fog */
  G.makeMat = function (o) {
    o = o || {};
    const m = new THREE.MeshToonMaterial({
      color: o.color !== undefined ? o.color : 0xffffff,
      vertexColors: o.vertexColors !== false,
      side: o.side || THREE.FrontSide,
      transparent: !!o.transparent,
      opacity: o.opacity !== undefined ? o.opacity : 1,
      map: o.map || null,
    });
    if (o.fog === false) m.fog = false;
    if (o.emissive !== undefined) m.emissive = new THREE.Color(o.emissive);
    if (o.detail) m.defines.G_DETAIL = '';
    if (o.wind) m.defines.G_WIND = '';
    if (o.spec) m.defines.G_SPEC = '';
    if (o.ground) m.defines.G_GROUND = '';
    if (!o.transparent) m.defines.G_PAINT_A = '';
    if (o.flatShading) m.flatShading = true;
    const u = (m.userData.u = Object.assign({
      uTime: G.U.uTime, uWind: G.U.uWind, uRimColor: G.U.uRimColor, uCloud: G.U.uCloud, uCloudP: G.U.uCloudP,
      uRim: { value: o.rim !== undefined ? o.rim : 0.3 },
      uSpec: { value: o.spec || 0 },
      uShine: { value: o.shine || 48 },
      uDetail: { value: o.detail || null },
      uDetailP: { value: new THREE.Vector2(o.detailScale || 1, o.detailStrength !== undefined ? o.detailStrength : 0.15) },
      uWindAmp: { value: o.wind || 0 },
      uVeil: G.U.uVeil,
      uBrushRamp: { value: o.brush !== undefined ? o.brush : 0.45 },
      uPaintA: { value: o.paint !== undefined ? o.paint : 1 },
    }, o.uniforms || {}));
    m.onBeforeCompile = function (shader) { Object.assign(shader.uniforms, u); patchShader(shader); };
    return m;
  };

  G.initMaterials = function () {
    G.U.uCloud.value = T.noise;
    const M = (G.M = {});
    const st = T.dStroke;
    M.std = G.makeMat({ rim: 0.16, detail: st, detailScale: 1.05, detailStrength: 0.15 });
    M.wood = G.makeMat({ rim: 0.14, detail: st, detailScale: 1.5, detailStrength: 0.17 });
    M.stone = G.makeMat({ rim: 0.14, detail: st, detailScale: 0.8, detailStrength: 0.17 });
    M.leaf = G.makeMat({ rim: 0.2, detail: st, detailScale: 0.62, detailStrength: 0.2, wind: 1 });
    M.plant = G.makeMat({ rim: 0.2, detail: st, detailScale: 2.2, detailStrength: 0.12, wind: 1 });
    M.blade = G.makeMat({ rim: 0.12, wind: 1, brush: 0 });
    M.char = G.makeMat({ rim: 0.3, detail: st, detailScale: 2.4, detailStrength: 0.11, brush: 0.25, paint: 0.45 });
    M.gloss = G.makeMat({ rim: 0.3, spec: 1.0, shine: 56, brush: 0.1, paint: 0.6 });
    M.far = G.makeMat({ rim: 0.0, brush: 0.2 });
    M.soft = G.makeMat({ rim: 0.14, detail: st, detailScale: 0.9, detailStrength: 0.045, brush: 0.12, paint: 0.7 });
    M.stdBack = G.makeMat({ rim: 0.16, side: THREE.DoubleSide, detail: st, detailScale: 1.05, detailStrength: 0.1 });
    // 발밑 블롭 그림자
    M.blob = new THREE.MeshBasicMaterial({ map: T.shadow, color: 0x1c2b3a, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    M.glow = (hex) => new THREE.MeshBasicMaterial({ color: hex, fog: false });
  };
  // Meshy 등 외부 GLB: 텍스처는 그대로 두고 같은 조명·붓결 필터 규칙만 입힌다
  G.mapMat = function (map, o) {
    o = o || {};
    return G.makeMat({ map, vertexColors: false, rim: o.rim !== undefined ? o.rim : 0.22, brush: o.brush !== undefined ? o.brush : 0.12, paint: o.paint !== undefined ? o.paint : 0.4, side: o.side });
  };
  const blobGeo = () => G._blobGeo || (G._blobGeo = P.plane(1, 1));
  G.blobShadow = function (size, opacity) {
    let mat = G.M.blob;
    if (opacity !== undefined && opacity !== 0.3) { mat = G.M.blob.clone(); mat.opacity = opacity; }
    const m = new THREE.Mesh(blobGeo(), mat);
    m.scale.set(size, 1, size);
    m.position.y = 0.025;
    m.renderOrder = 2;
    return m;
  };

  /* ------------------------------------------------------------ particles */
  const FX = (G.fx = {
    pool: [], live: [], scene: null,
    init(scene) { this.scene = scene; },
    /* o: tex,x,y,z,vx,vy,vz,g,drag,life,size,size2,color,rot,vrot,alpha,add,sway,fadeIn */
    spawn(o) {
      if (!this.scene) return null;
      if (this.live.length > 220) return null;
      let s = this.pool.pop();
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.dot, transparent: true, depthWrite: false }));
        s.renderOrder = 5;
      }
      const m = s.material;
      m.map = T[o.tex || 'dot'];
      m.color.set(o.color !== undefined ? o.color : 0xffffff);
      m.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending;
      m.rotation = o.rot || 0;
      m.opacity = 0;
      s.position.set(o.x, o.y, o.z);
      s.userData.p = {
        vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0, g: o.g || 0, drag: o.drag || 0, t: 0, life: o.life || 1,
        s0: o.size || 0.2, s1: o.size2 !== undefined ? o.size2 : o.size || 0.2, vrot: o.vrot || 0,
        a: o.alpha !== undefined ? o.alpha : 1, sway: o.sway || 0, ph: Math.random() * TAU, fadeIn: o.fadeIn || 0.08, floor: o.floor,
      };
      s.scale.setScalar(o.size || 0.2);
      this.scene.add(s);
      this.live.push(s);
      return s;
    },
    update(dt) {
      const L = this.live;
      for (let i = L.length - 1; i >= 0; i--) {
        const s = L[i], p = s.userData.p;
        p.t += dt;
        const k = p.t / p.life;
        if (k >= 1) { this.scene.remove(s); L.splice(i, 1); this.pool.push(s); continue; }
        p.vy -= p.g * dt;
        if (p.drag) { const d = Math.exp(-p.drag * dt); p.vx *= d; p.vy *= d; p.vz *= d; }
        s.position.x += (p.vx + Math.sin(p.t * 3.1 + p.ph) * p.sway) * dt;
        s.position.y += p.vy * dt;
        s.position.z += (p.vz + Math.cos(p.t * 2.3 + p.ph) * p.sway) * dt;
        if (p.floor !== undefined && s.position.y < p.floor) { s.position.y = p.floor; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; p.vrot *= 0.9; }
        s.material.rotation += p.vrot * dt;
        s.scale.setScalar(lerp(p.s0, p.s1, k));
        const fin = Math.min(1, p.t / p.fadeIn), fout = Math.min(1, (1 - k) * 3.2);
        s.material.opacity = p.a * fin * fout;
      }
    },
    burst(kind, x, y, z, n, opt) {
      opt = opt || {};
      const R = Math.random;
      const amb = G.env ? G.env.spriteTint : 1;
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, sp = R();
        if (kind === 'leaf') {
          const c = new THREE.Color(opt.color || 0x7fd060).offsetHSL((R() - 0.5) * 0.04, 0, (R() - 0.5) * 0.12).multiplyScalar(amb);
          this.spawn({ tex: 'leaf', x: x + Math.cos(a) * sp * 1.2, y: y + (R() - 0.3) * 1.0, z: z + Math.sin(a) * sp * 1.2, vx: Math.cos(a) * 0.6, vy: 0.4 + R() * 0.8, vz: Math.sin(a) * 0.6, g: 1.9, drag: 1.2, sway: 0.7, life: 1.8 + R() * 1.2, size: 0.16 + R() * 0.1, color: c, rot: R() * TAU, vrot: (R() - 0.5) * 7, floor: opt.floor });
        } else if (kind === 'petal') {
          const c = new THREE.Color(opt.color || 0xffc1d8).multiplyScalar(amb);
          this.spawn({ tex: 'petal', x: x + Math.cos(a) * sp * 1.5, y: y + (R() - 0.5) * 0.9, z: z + Math.sin(a) * sp * 1.5, vx: 0.25, vy: -0.25 - R() * 0.2, vz: 0.12, g: 0.1, sway: 0.5, life: 3.5 + R() * 2, size: 0.1 + R() * 0.06, color: c, rot: R() * TAU, vrot: (R() - 0.5) * 4 });
        } else if (kind === 'spark') {
          this.spawn({ tex: 'spark', x, y, z, vx: Math.cos(a) * (0.8 + sp * 1.4), vy: 1.2 + R() * 1.8, vz: Math.sin(a) * (0.8 + sp * 1.4), g: 3.5, drag: 1.5, life: 0.55 + R() * 0.4, size: 0.2 + R() * 0.14, size2: 0.02, color: opt.color || 0xfff2a8, rot: R() * TAU, vrot: (R() - 0.5) * 6, add: true });
        } else if (kind === 'dust') {
          const c = new THREE.Color(opt.color || 0xf3ead2).multiplyScalar(amb);
          this.spawn({ tex: 'puff', x: x + (R() - 0.5) * 0.2, y: y + 0.06, z: z + (R() - 0.5) * 0.2, vx: Math.cos(a) * 0.3, vy: 0.3 + R() * 0.25, vz: Math.sin(a) * 0.3, drag: 2.5, life: 0.45 + R() * 0.25, size: 0.12, size2: 0.4, color: c, alpha: 0.55 });
        } else if (kind === 'splash') {
          const c = new THREE.Color(opt.color || 0xe8fbff).multiplyScalar(Math.max(0.6, amb));
          this.spawn({ tex: 'dot', x, y, z, vx: Math.cos(a) * (0.5 + sp * 1.3), vy: 1.6 + R() * 2.0, vz: Math.sin(a) * (0.5 + sp * 1.3), g: 8, life: 0.5 + R() * 0.3, size: 0.09 + R() * 0.08, size2: 0.03, color: c });
        } else if (kind === 'drop') {
          this.spawn({ tex: 'dot', x: x + (R() - 0.5) * 0.25, y, z: z + (R() - 0.5) * 0.25, vx: (opt.vx || 0) + (R() - 0.5) * 0.5, vy: 0.6 + R() * 0.5, vz: (opt.vz || 0) + (R() - 0.5) * 0.5, g: 6, life: 0.55, size: 0.07, size2: 0.04, color: 0xbfeeff });
        } else if (kind === 'smoke') {
          const c = new THREE.Color(0xffffff).multiplyScalar(Math.max(0.5, amb));
          this.spawn({ tex: 'puff', x, y, z, vx: 0.18 + (R() - 0.5) * 0.1, vy: 0.5 + R() * 0.2, vz: (R() - 0.5) * 0.1, drag: 0.2, life: 3.2 + R(), size: 0.22, size2: 0.9, color: c, alpha: 0.5, fadeIn: 0.5 });
        } else if (kind === 'ember') {
          this.spawn({ tex: 'dot', x: x + (R() - 0.5) * 0.3, y, z: z + (R() - 0.5) * 0.3, vx: (R() - 0.5) * 0.3, vy: 0.8 + R() * 0.9, vz: (R() - 0.5) * 0.3, sway: 0.3, life: 0.9 + R() * 0.7, size: 0.07, size2: 0.01, color: 0xffc060, add: true });
        } else if (kind === 'confetti') {
          const cols = [0xff8a6b, 0xffd257, 0x7fd1ff, 0x9be37a, 0xffa6d0, 0xb89cff];
          this.spawn({ tex: 'leaf', x, y, z, vx: Math.cos(a) * (1 + sp * 1.6), vy: 2.4 + R() * 2.2, vz: Math.sin(a) * (1 + sp * 1.6), g: 5, drag: 1.6, sway: 0.5, life: 1.4 + R() * 0.8, size: 0.13 + R() * 0.07, color: cols[Math.floor(R() * cols.length)], rot: R() * TAU, vrot: (R() - 0.5) * 12 });
        } else if (kind === 'ring') {
          const c = new THREE.Color(0xffffff).multiplyScalar(Math.max(0.6, amb));
          this.spawn({ tex: 'ring', x, y, z, life: 0.9 + i * 0.25, size: 0.2, size2: 1.3 + i * 0.4, color: c, alpha: 0.7, fadeIn: 0.05 + i * 0.2 });
        }
      }
    },
  });
})();
