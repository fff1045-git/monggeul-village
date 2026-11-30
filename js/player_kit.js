'use strict';
/* 주인공 키트 (새싹머리 캐릭터)
   - assets/player_data.js 에 내장된 리깅 모델을 불러와 주인공으로 쓴다 (file:// 에서도 동작)
   - 절차적 모션(대기/걷기/달리기 + 1회성 동작), 눈 깜빡임
   - 꾸미기: 모자 / 안경 / 헤어 / 옷 / 바지 / 신발 / 표정

   사용법
     const kit = await G.PlayerKit.load({ height: 1.15 });
     scene.add(kit.group);                 // 발밑 피벗, 정면 +Z
     kit.setMotion('walk');  kit.update(dt);
     kit.play('pickup');                   // 팔은 몸과 분리된 파츠라 자유롭게 움직인다
     kit.setHold('R');                     // 도구를 든 손 (kit.handR 에 도구 메시를 붙인다)
     kit.setLook({ hat: 'straw', top: 'navyStripe', face: 'smile' });
     save.look = kit.getLook();
     kit.emote('happy', 1.5);              // 잠깐 짓는 표정 (고른 표정은 그대로)
     kit.setTalking(true);                 // 말하는 동안 입이 움직인다
*/
(function () {
  const THREE = window.THREE;
  const G = (window.G = window.G || {});
  const Kit = (G.PlayerKit = G.PlayerKit || {});
  Kit.version = 3;
  Kit.assetBase = Kit.assetBase || 'assets/';

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const sat = (v) => clamp(v, 0, 1);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
  const bell = (t) => Math.sin(Math.PI * sat(t));
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------------------------------------------ catalog */
  // 성별: 머리 모양과 옷은 성별마다 따로 있다 (g: 'm' 남자 전용, 'f' 여자 전용, 없으면 함께 쓴다)
  const GENDERS = [
    { id: 'm', name: '남자' },
    { id: 'f', name: '여자' },
  ];
  // pat: 0 단색, 1 가로 줄무늬, 2 세로 줄무늬, 3 땡땡이, 4 체크
  const TOPS = [
    { id: 'default', name: '초록 민소매', a: null, g: 'm' },
    { id: 'red', name: '빨강', a: '#d9534a', g: 'm' },
    { id: 'yellow', name: '노랑', a: '#f0c64a', g: 'm' },
    { id: 'blue', name: '파랑', a: '#4f8fd9', g: 'm' },
    { id: 'white', name: '하양', a: '#f6f1e4', g: 'm' },
    { id: 'black', name: '검정', a: '#42414d', g: 'm' },
    { id: 'navyStripe', name: '네이비 줄무늬', a: '#f6f1e4', b: '#2f4b7c', pat: 1, g: 'm' },
    { id: 'check', name: '체크', a: '#d9534a', b: '#8c2f2a', pat: 4, g: 'm' },
    { id: 'cream', name: '크림', a: '#f7e7c6', g: 'f' },
    { id: 'pink', name: '분홍', a: '#f29ac0', g: 'f' },
    { id: 'purple', name: '보라', a: '#9b72cf', g: 'f' },
    { id: 'sky', name: '하늘', a: '#8ec5ea', g: 'f' },
    { id: 'mint', name: '민트', a: '#8fd4b8', g: 'f' },
    { id: 'redStripe', name: '빨강 줄무늬', a: '#f6f1e4', b: '#d9534a', pat: 1, g: 'f' },
    { id: 'dots', name: '분홍 땡땡이', a: '#f29ac0', b: '#fff6e6', pat: 3, g: 'f' },
    { id: 'lemonDots', name: '레몬 땡땡이', a: '#f4d35e', b: '#fff8e1', pat: 3, g: 'f' },
    { id: 'pinkCheck', name: '분홍 체크', a: '#f6b6cc', b: '#e07a9e', pat: 4, g: 'f' },
  ];
  // skirt: 치마 (엉덩이 뼈에 붙는 메시를 따로 만든다)
  const BOTTOMS = [
    { id: 'default', name: '주황 반바지', a: null, g: 'm' },
    { id: 'denim', name: '청바지', a: '#4a6fa5', g: 'm' },
    { id: 'khaki', name: '카키', a: '#a89f68', g: 'm' },
    { id: 'black', name: '검정', a: '#3b3b46', g: 'm' },
    { id: 'white', name: '하양', a: '#f2eee2', g: 'm' },
    { id: 'red', name: '빨강', a: '#d2574c', g: 'm' },
    { id: 'green', name: '초록', a: '#5c9a5c', g: 'm' },
    { id: 'stripe', name: '세로 줄무늬', a: '#f2eee2', b: '#4a6fa5', pat: 2, g: 'm' },
    { id: 'check', name: '체크', a: '#a8703f', b: '#6e4526', pat: 4, g: 'm' },
    { id: 'sk_red', name: '빨강 치마', a: '#d9534a', skirt: true, g: 'f' },
    { id: 'sk_pink', name: '분홍 치마', a: '#f29ac0', skirt: true, g: 'f' },
    { id: 'sk_navy', name: '남색 치마', a: '#34497a', skirt: true, g: 'f' },
    { id: 'sk_denim', name: '청치마', a: '#5b7fb5', skirt: true, g: 'f' },
    { id: 'sk_yellow', name: '노랑 치마', a: '#f0c64a', skirt: true, g: 'f' },
    { id: 'sk_white', name: '하양 치마', a: '#f6f1e4', skirt: true, g: 'f' },
    { id: 'sk_check', name: '체크 치마', a: '#c9584e', b: '#8c2f2a', pat: 4, skirt: true, g: 'f' },
    { id: 'sk_dots', name: '땡땡이 치마', a: '#4f6fb0', b: '#f3f0e6', pat: 3, skirt: true, g: 'f' },
    { id: 'sk_stripe', name: '줄무늬 치마', a: '#f6f1e4', b: '#e58aa8', pat: 2, skirt: true, g: 'f' },
  ];
  const SHOES = [
    { id: 'default', name: '크림 부츠', a: null },
    { id: 'brown', name: '갈색', a: '#8b5a3c', g: 'm' },
    { id: 'blue', name: '파랑', a: '#4f8fd9', g: 'm' },
    { id: 'black', name: '검정', a: '#3b3b46', g: 'm' },
    { id: 'yellow', name: '노랑', a: '#f0c64a' },
    { id: 'red', name: '빨강', a: '#d2574c', g: 'f' },
    { id: 'pink', name: '분홍', a: '#f4a6c0', g: 'f' },
    { id: 'mint', name: '민트', a: '#7fd1b9', g: 'f' },
  ];
  const HAIR_COLORS = [
    { id: 'brown', name: '갈색', a: '#5a3520' },
    { id: 'black', name: '검정', a: '#2b2330' },
    { id: 'chestnut', name: '밤색', a: '#8a4f2a' },
    { id: 'blonde', name: '금발', a: '#e3b955' },
    { id: 'red', name: '빨강', a: '#c8452c' },
    { id: 'pink', name: '분홍', a: '#ef8fb0' },
    { id: 'blue', name: '파랑', a: '#5a8fd8' },
    { id: 'mint', name: '민트', a: '#7fd1b9' },
    { id: 'white', name: '하양', a: '#f2efe6' },
  ];
  // 헤어캡 파라미터: front/side/back = 헤어라인 고도(rad), wave = 앞머리 들쭉날쭉, thick = 두께
  const HAIRS = [
    { g: 'm', id: 'none', name: '민머리(새싹)' },
    { g: 'm', id: 'short', name: '짧은 머리', front: 0.70, side: 0.30, back: -0.50, wave: 0.05, freq: 7, thick: 0.030 },
    { g: 'm', id: 'bowl', name: '바가지 머리', front: 0.47, side: 0.10, back: -0.30, wave: 0.0, freq: 0, thick: 0.046 },
    { g: 'm', id: 'spiky', name: '뾰족 머리', front: 0.62, side: 0.26, back: -0.45, wave: 0.16, freq: 9, thick: 0.034, parts: ['spikes'] },
    { g: 'f', id: 'pigtails', name: '양갈래', front: 0.52, side: 0.10, back: -0.42, wave: 0.05, freq: 5, thick: 0.038, parts: ['pigtails'] },
    { g: 'f', id: 'bun', name: '똥머리', front: 0.60, side: 0.16, back: -0.48, wave: 0.03, freq: 6, thick: 0.034, parts: ['bun'] },
    { g: 'f', id: 'long', name: '긴 머리', front: 0.50, side: 0.06, back: -0.95, wave: 0.04, freq: 5, thick: 0.042, parts: ['backhair'] },
    { g: 'm', id: 'curly', name: '뽀글 머리', front: 0.58, side: 0.14, back: -0.50, wave: 0.10, freq: 13, thick: 0.050, parts: ['curls'] },
    // 「캐릭터」 폴더의 얼굴·헤어 스케치 6종
    //   fringe: 앞머리 끝 모양 (0 물결 · 1 둥근 물결 · 2 뾰족 가닥 · 3 일자), front = 앞머리가 가장 낮게 내려오는 높이
    //   slope: 한쪽으로 쓸어 넘김, notchAt/notch: 가르마 위치·깊이, edge: 가장자리 두께, noSprout: 새싹을 머리카락 속에 감춘다
    { g: 'm', id: 'cloud', name: '뭉게 머리', front: 0.16, side: 0.10, back: -0.55, wave: 0.12, freq: 5.61, phase: 0, fringe: 1, thick: 0.070, edge: 0.14, noSprout: true, parts: ['cloud'] },
    { g: 'm', id: 'sproutcut', name: '새싹 숏컷', front: -0.10, side: 0.08, back: -0.60, wave: 0.34, freq: 5.61, phase: 0, fringe: 2, thick: 0.040, edge: 0.10, parts: ['ducktail'] },
    { g: 'f', id: 'flipbob', name: '삐침 단발', front: -0.08, side: 0.04, back: -0.85, wave: 0.30, freq: 4.6, phase: 0.5, fringe: 2, thick: 0.046, edge: 0.10, noSprout: true, parts: ['bobback', 'flips'] },
    { g: 'f', id: 'longstraight', name: '긴 생머리', front: 0.02, side: 0.04, back: -1.0, fringe: 3, notchAt: 0.40, notch: 0.5, thick: 0.046, edge: 0.12, noSprout: true, parts: ['longback'] },
    { g: 'f', id: 'babybob', name: '일자 앞머리 단발', front: 0.30, side: 0.0, back: -0.85, fringe: 3, notchAt: -0.32, notch: 0.09, thick: 0.052, edge: 0.14, noSprout: true, parts: ['bobback', 'topknot'] },
    { g: 'f', id: 'ponytail', name: '포니테일', front: 0.40, side: 0.12, back: -0.42, wave: 0.04, freq: 6, slope: 0.25, thick: 0.040, edge: 0.10, noSprout: true, parts: ['ponytail', 'sweep'] },
  ];
  // 머리를 덮는 모자를 써도 밖으로 보이는 머리카락 파츠
  const UNDER_HAT = { pigtails: 1, backhair: 1, longback: 1, bobback: 1, flips: 1, ducktail: 1 };
  const HATS = [
    { id: 'none', name: '없음' },
    { id: 'straw', name: '밀짚모자', cover: true },
    { id: 'cap', name: '야구모자', cover: true },
    { id: 'beanie', name: '비니', cover: true },
    { id: 'crown', name: '왕관' },
    { id: 'flower', name: '꽃핀', g: 'f' },
    { id: 'ribbon', name: '리본', g: 'f' },
  ];
  const GLASSES = [
    { id: 'none', name: '없음' },
    { id: 'round', name: '동그란 안경' },
    { id: 'square', name: '네모 안경' },
    { id: 'sun', name: '선글라스' },
    { id: 'star', name: '별 안경' },
  ];
  const FACES = [
    { id: 'default', name: '기본' },
    { id: 'smile', name: '미소' },
    { id: 'happy', name: '활짝' },
    { id: 'surprised', name: '깜짝' },
    { id: 'angry', name: '화남' },
    { id: 'sad', name: '시무룩' },
    { id: 'sleepy', name: '졸림' },
    { id: 'wink', name: '윙크' },
    // 「캐릭터」 폴더의 표정 스케치 5종
    { id: 'beam', name: '함박웃음' },
    { id: 'deadpan', name: '시큰둥' },
    { id: 'stern', name: '근엄' },
    { id: 'smug', name: '능글' },
    { id: 'sparkle', name: '초롱초롱' },
  ];
  Kit.catalog = { gender: GENDERS, hat: HATS, glasses: GLASSES, hair: HAIRS, hairColor: HAIR_COLORS, top: TOPS, bottom: BOTTOMS, shoes: SHOES, face: FACES };
  Kit.defaultLook = { gender: 'm', hat: 'none', glasses: 'none', hair: 'none', hairColor: 'brown', top: 'default', bottom: 'default', shoes: 'default', face: 'default' };
  // 성별을 바꾸면 그 성별에 없는 머리·옷은 그 성별의 기본으로 (전에 입었던 것이 있으면 그것으로) 바뀐다
  const GENDERED = ['hair', 'top', 'bottom', 'shoes', 'hat'];
  const GENDER_DEFAULT = {
    m: { hair: 'none', top: 'default', bottom: 'default', shoes: 'default', hat: 'none' },
    f: { hair: 'babybob', top: 'cream', bottom: 'sk_red', shoes: 'default', hat: 'none' },
  };
  const byId = (list, id) => list.find((o) => o.id === id) || list[0];
  // 그 성별이 고를 수 있는 것만: Kit.options('hair', 'f') → 여자 머리 목록
  Kit.options = (key, gender) => (Kit.catalog[key] || []).filter((o) => !o.g || o.g === gender);
  Kit.allowed = (key, id, gender) => { const list = Kit.catalog[key]; if (!list) return true; const it = list.find((o) => o.id === id); return !!it && (!it.g || it.g === gender); };

  /* ------------------------------------------------------------------ loading */
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => res();
      s.onerror = () => rej(new Error('스크립트를 불러오지 못했습니다: ' + src));
      document.head.appendChild(s);
    });
  }
  async function ensureData(base) {
    if (!(window.G_ASSET_DATA && window.G_ASSET_DATA.player)) await loadScript(base + 'player_data.js');
    const d = window.G_ASSET_DATA && window.G_ASSET_DATA.player;
    if (!d) throw new Error('player_data.js 에 주인공 데이터가 없습니다');
    return d;
  }
  async function getGLTFLoader() {
    const AD = window.ADDONS || {};
    if (AD.GLTFLoader) return AD.GLTFLoader;
    const m = await import('three/addons/loaders/GLTFLoader.js');
    return m.GLTFLoader;
  }
  function b64ToBuffer(b64) {
    const bin = atob(b64);
    const n = bin.length;
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function loadImage(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('이미지를 불러오지 못했습니다'));
      im.src = src;
    });
  }
  // 임의의 glb 를 내장 데이터(window.G_ASSET_DATA[name].glb)에서 파싱 — 집 등 다른 에셋에도 사용
  Kit.parseEmbeddedGLB = async function (name, base) {
    base = base || Kit.assetBase;
    if (!(window.G_ASSET_DATA && window.G_ASSET_DATA[name])) await loadScript(base + name + '_data.js');
    const d = window.G_ASSET_DATA[name];
    const Loader = await getGLTFLoader();
    const gltf = await new Promise((res, rej) => new Loader().parse(b64ToBuffer(d.glb), '', res, rej));
    return { gltf, meta: d.meta || {} };
  };

  /* ------------------------------------------------------------------ body recolour shader */
  const BODY_PARS = /* glsl */ `
uniform sampler2D kitMask;
uniform vec4 kitTopA; uniform vec4 kitTopB;
uniform vec4 kitBotA; uniform vec4 kitBotB;
uniform vec4 kitShoe;
uniform vec3 kitTopMean; uniform vec3 kitBotMean; uniform vec3 kitShoeMean;
varying vec3 vKitRest;
float kitPattern(float id, vec3 p) {
  if (id < 0.5) return 0.0;
  vec2 q = vec2(atan(p.x, p.z) * 0.27, p.y);
  if (id < 1.5) { float s = fract(q.y * 10.0 + 0.2); return smoothstep(0.40, 0.48, s) - smoothstep(0.90, 0.98, s); }
  if (id < 2.5) { float s = fract(q.x * 9.0); return smoothstep(0.40, 0.48, s) - smoothstep(0.90, 0.98, s); }
  if (id < 3.5) {
    vec2 g = q * 8.5;
    g.x += 0.5 * mod(floor(g.y), 2.0);
    return 1.0 - smoothstep(0.20, 0.27, length(fract(g) - 0.5));
  }
  vec2 c = floor(q * 7.0);
  return mod(c.x + c.y, 2.0);
}
vec3 kitTint(vec3 base, vec3 mean, vec3 target) {
  vec3 r = clamp(base / max(mean, vec3(0.02)), 0.35, 2.2);
  return target * r;
}`;
  const BODY_MAIN = /* glsl */ `
#ifdef USE_MAP
{
  vec3 kMask = texture2D(kitMask, vMapUv).rgb;
  vec3 kBase = diffuseColor.rgb;
  if (kitTopA.a > 0.5) {
    vec3 tc = mix(kitTopA.rgb, kitTopB.rgb, kitPattern(kitTopB.a, vKitRest));
    diffuseColor.rgb = mix(diffuseColor.rgb, kitTint(kBase, kitTopMean, tc), kMask.r);
  }
  if (kitBotA.a > 0.5) {
    vec3 bc = mix(kitBotA.rgb, kitBotB.rgb, kitPattern(kitBotB.a, vKitRest));
    diffuseColor.rgb = mix(diffuseColor.rgb, kitTint(kBase, kitBotMean, bc), kMask.g);
  }
  if (kitShoe.a > 0.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, kitTint(kBase, kitShoeMean, kitShoe.rgb), kMask.b);
  }
}
#endif`;

  function patchBody(mat, maskTex, meta) {
    const R = meta.regions;
    const U = {
      kitMask: { value: maskTex },
      kitTopA: { value: new THREE.Vector4(0, 0, 0, 0) }, kitTopB: { value: new THREE.Vector4(0, 0, 0, 0) },
      kitBotA: { value: new THREE.Vector4(0, 0, 0, 0) }, kitBotB: { value: new THREE.Vector4(0, 0, 0, 0) },
      kitShoe: { value: new THREE.Vector4(0, 0, 0, 0) },
      kitTopMean: { value: new THREE.Vector3().fromArray(R.shirt.meanLinear) },
      kitBotMean: { value: new THREE.Vector3().fromArray(R.shorts.meanLinear) },
      kitShoeMean: { value: new THREE.Vector3().fromArray(R.boots.meanLinear) },
    };
    const prev = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
    mat.onBeforeCompile = function (shader, renderer) {
      if (prev) prev.call(this, shader, renderer);
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vKitRest;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvKitRest = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + BODY_PARS)
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + BODY_MAIN);
    };
    mat.customProgramCacheKey = () => 'kitBody|' + (prevKey ? prevKey() : '');
    mat.needsUpdate = true;
    return U;
  }

  /* ------------------------------------------------------------------ hair cap shader */
  const HAIR_FN = /* glsl */ `
uniform vec4 kitHairP0;   // front, side, back hairline elevation, fringe amount
uniform vec4 kitHairP1;   // fringe frequency, thickness, fringe phase, fringe type (0 wave, 1 scallop, 2 pointed, 3 blunt)
uniform vec4 kitHairP2;   // side sweep, parting position (rad), parting depth, rim lift
float kitHairLine(float az) {
  float w = atan(sin(az), cos(az));
  float a = abs(w);
  float f = smoothstep(0.25, 1.30, a);
  float b = smoothstep(1.55, 2.75, a);
  float line = mix(kitHairP0.x, kitHairP0.y, f);
  line = mix(line, kitHairP0.z, b);
  float fr = 1.0 - f;
  float s = sin(w * kitHairP1.x + kitHairP1.z);
  float wv = 0.5 + 0.5 * s;
  if (kitHairP1.w > 2.5) wv = 0.0;
  else if (kitHairP1.w > 1.5) wv = abs(s);
  else if (kitHairP1.w > 0.5) wv = 1.0 - abs(s);
  line += kitHairP0.w * wv * fr;
  line += kitHairP2.x * w * fr;
  line += kitHairP2.z * (1.0 - smoothstep(0.0, 0.17, abs(w - kitHairP2.y))) * fr;
  return line;
}`;
  function makeHairMaterial(color) {
    const mat = new THREE.MeshStandardMaterial({ color: color, roughness: 1, metalness: 0 });
    const U = {
      kitHairP0: { value: new THREE.Vector4(0.6, 0.2, -0.5, 0.05) },
      kitHairP1: { value: new THREE.Vector4(7, 0.03, 0, 0) },
      kitHairP2: { value: new THREE.Vector4(0, 0, 0, 0.03) },
    };
    mat.onBeforeCompile = function (shader) {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vKitHair;\n' + HAIR_FN)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    float kEl = (0.5 - uv.y) * PI;          // glTF 는 v 가 뒤집혀 있다
    float kAz = (uv.x - 0.5) * 2.0 * PI;
    float kM = kEl - kitHairLine(kAz);
    transformed += normal * (kitHairP1.y * smoothstep(-kitHairP2.w, 0.30, kM));
    vKitHair = vec2(kAz, kEl);
  }`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vKitHair;\n' + HAIR_FN)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    float kM = vKitHair.y - kitHairLine(vKitHair.x);
    if (kM < 0.0) discard;
    float streak = 0.5 + 0.5 * sin(vKitHair.x * 44.0 + vKitHair.y * 9.0);
    diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(0.0, 0.20, kM)) * (0.95 + 0.09 * streak);
  }`);
    };
    mat.customProgramCacheKey = () => 'kitHair3';
    mat.userData.kitU = U;
    return mat;
  }

  /* ------------------------------------------------------------------ face canvas */
  const FACE_PX = 512;
  function rgbStr(a, k) { k = k || 1; return 'rgb(' + Math.round(a[0] * k) + ',' + Math.round(a[1] * k) + ',' + Math.round(a[2] * k) + ')'; }

  function FacePainter(meta, defaultImg) {
    this.meta = meta;
    this.img = defaultImg;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = FACE_PX;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.expr = 'default';
    this.blink = false;
    this.talk = 0;                 // 말하는 입: 0 다묾, 1 조금, 2 크게
    this.lashes = false;           // 속눈썹 (여자)
    const F = meta.features;
    this.browCol = rgbStr(F.browA.rgb);
    this.eyeCol = rgbStr(F.eyeA.rgb);
    this.mouthCol = rgbStr(F.mouth.rgb);
    this.draw();
  }
  FacePainter.prototype._brow = function (f, o) {
    const ctx = this.ctx, S = FACE_PX;
    o = o || {};
    ctx.save();
    ctx.translate((f.cx + (o.dx || 0)) * S, (f.cy + (o.dy || 0)) * S);
    ctx.rotate(((f.angle + (o.rot || 0)) * Math.PI) / 180);
    const L = f.len * S * 0.5 * (o.len || 1), T = f.thick * S * 0.5 * (o.thick || 1), arch = (o.arch || 0) * S;
    ctx.fillStyle = this.browCol;
    ctx.beginPath();
    ctx.moveTo(-L, T * 0.1);
    ctx.bezierCurveTo(-L * 1.02, -T * 1.5 - arch, L * 1.02, -T * 1.5 - arch, L, T * 0.1);
    ctx.bezierCurveTo(L * 0.96, T * 1.25 - arch * 0.5, -L * 0.96, T * 1.25 - arch * 0.5, -L, T * 0.1);
    ctx.fill();
    ctx.restore();
  };
  FacePainter.prototype._eye = function (f, kind, o) {
    const ctx = this.ctx, S = FACE_PX;
    o = o || {};
    const cx = (f.cx + (o.dx || 0)) * S, cy = (f.cy + (o.dy || 0)) * S;
    const rx = Math.max(f.thick * S * 0.5, 7) * (o.w || 1), ry = f.len * S * 0.5 * (o.h || 1);
    ctx.fillStyle = this.eyeCol;
    ctx.strokeStyle = this.eyeCol;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(rx * 0.85, 7);
    if (kind === 'open') {
      ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); ctx.fill();
    } else if (kind === 'wide') {
      ctx.beginPath(); ctx.ellipse(cx, cy, ry * 0.62, ry * 0.78, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath(); ctx.ellipse(cx - ry * 0.16, cy - ry * 0.26, ry * 0.17, ry * 0.2, 0, 0, TAU); ctx.fill();
    } else if (kind === 'closed') {            // ︶
      ctx.beginPath(); ctx.moveTo(cx - ry * 0.55, cy + ry * 0.05);
      ctx.quadraticCurveTo(cx, cy + ry * 0.42, cx + ry * 0.55, cy + ry * 0.05); ctx.stroke();
    } else if (kind === 'happy') {             // ︵
      ctx.beginPath(); ctx.moveTo(cx - ry * 0.6, cy + ry * 0.28);
      ctx.quadraticCurveTo(cx, cy - ry * 0.55, cx + ry * 0.6, cy + ry * 0.28); ctx.stroke();
    } else if (kind === 'half') {
      ctx.save(); ctx.beginPath(); ctx.rect(cx - ry, cy, ry * 2, ry * 1.2); ctx.clip();
      ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.15, ry * 0.8, 0, 0, TAU); ctx.fill(); ctx.restore();
      ctx.beginPath(); ctx.moveTo(cx - ry * 0.55, cy); ctx.lineTo(cx + ry * 0.55, cy); ctx.stroke();
    }
  };
  FacePainter.prototype._mouth = function (f, kind) {
    const ctx = this.ctx, S = FACE_PX;
    const cx = f.cx * S, cy = f.cy * S, w = Math.max(f.len * S, 26);
    ctx.fillStyle = this.mouthCol;
    ctx.strokeStyle = this.mouthCol;
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    if (kind === 'line') {
      ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.5, 5, 0, 0, TAU); ctx.fill();
    } else if (kind === 'smile') {
      ctx.beginPath(); ctx.moveTo(cx - w * 0.9, cy - 4); ctx.quadraticCurveTo(cx, cy + w * 0.7, cx + w * 0.9, cy - 4); ctx.stroke();
    } else if (kind === 'open') {
      ctx.beginPath(); ctx.moveTo(cx - w * 1.0, cy - 6);
      ctx.quadraticCurveTo(cx, cy - 12, cx + w * 1.0, cy - 6);
      ctx.quadraticCurveTo(cx + w * 0.8, cy + w * 1.25, cx, cy + w * 1.3);
      ctx.quadraticCurveTo(cx - w * 0.8, cy + w * 1.25, cx - w * 1.0, cy - 6); ctx.fill();
      ctx.fillStyle = '#e8837a';
      ctx.beginPath(); ctx.ellipse(cx, cy + w * 0.92, w * 0.5, w * 0.3, 0, 0, TAU); ctx.fill();
    } else if (kind === 'o') {
      ctx.beginPath(); ctx.ellipse(cx, cy + 4, w * 0.42, w * 0.55, 0, 0, TAU); ctx.fill();
    } else if (kind === 'frown') {
      ctx.beginPath(); ctx.moveTo(cx - w * 0.8, cy + 8); ctx.quadraticCurveTo(cx, cy - w * 0.45, cx + w * 0.8, cy + 8); ctx.stroke();
    } else if (kind === 'tiny') {
      ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.3, 4.5, 0, 0, TAU); ctx.fill();
    }
  };
  /* --- 스케치 표정(함박웃음·시큰둥·근엄·능글·초롱초롱)에 쓰는 붓 --- */
  FacePainter.prototype._ink = function (w, col) {
    const ctx = this.ctx;
    ctx.strokeStyle = col || this.eyeCol; ctx.fillStyle = col || this.eyeCol;
    ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  };
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  FacePainter.prototype._sketch = function (e, bl) {
    const ctx = this.ctx, F = this.meta.features, S = FACE_PX;
    const sides = [[F.eyeA, -1], [F.eyeB, 1]];           // sx: 화면에서 왼쪽 눈 -1, 오른쪽 눈 +1
    const mx = F.mouth.cx * S, my = F.mouth.cy * S;
    if (e === 'beam') {                                   // 함박웃음: 크게 휜 눈, 높이 뜬 눈썹, 넓은 미소
      for (const [f, sx] of sides) {
        const cx = f.cx * S, cy = f.cy * S;
        this._ink(6.5, this.browCol);
        ctx.beginPath(); ctx.moveTo(cx - 21, cy - 120); ctx.quadraticCurveTo(cx + sx * 2, cy - 140, cx + 22, cy - 122); ctx.stroke();
        this._ink(9);
        ctx.beginPath(); ctx.moveTo(cx - 40, cy + 44); ctx.bezierCurveTo(cx - 42, cy - 64, cx + 42, cy - 64, cx + 40, cy + 44); ctx.stroke();
      }
      this._ink(8, this.mouthCol);
      ctx.beginPath(); ctx.moveTo(mx - 64, my - 28); ctx.quadraticCurveTo(mx - 2, my + 14, mx + 62, my - 34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(mx + 55, my - 43); ctx.quadraticCurveTo(mx + 67, my - 36, mx + 66, my - 25); ctx.stroke();
    } else if (e === 'deadpan') {                         // 시큰둥: 반쯤 감은 눈, 오므린 입
      for (const [f, sx] of sides) {
        const cx = f.cx * S, cy = f.cy * S, ly = cy - 6;
        this._ink(14, this.browCol);
        ctx.beginPath(); ctx.moveTo(cx - 30, cy - 62 + sx * 3); ctx.quadraticCurveTo(cx, cy - 69, cx + 30, cy - 62 - sx * 3); ctx.stroke();
        this._ink(7);
        if (!bl) {
          ctx.save(); ctx.beginPath(); ctx.rect(cx - 60, ly, 120, 60); ctx.clip();
          ctx.beginPath(); ctx.ellipse(cx + 6, ly - 2, 25, 25, 0, 0, TAU); ctx.fill(); ctx.restore();
        }
        ctx.beginPath(); ctx.moveTo(cx - 46, ly + 1); ctx.quadraticCurveTo(cx, ly - 5, cx + 46, ly); ctx.stroke();
        ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(cx + sx * 44, ly); ctx.lineTo(cx + sx * 55, ly - 7); ctx.stroke();
      }
      this._ink(6, this.mouthCol);
      ctx.beginPath(); ctx.ellipse(mx - 2, my - 13, 8, 5.5, 0, 0, TAU); ctx.fill();
    } else if (e === 'stern') {                           // 근엄: 두꺼운 일자 눈썹, 지그시 감은 눈
      for (const [f, sx] of sides) {
        const cx = f.cx * S, cy = f.cy * S;
        ctx.save(); ctx.translate(cx + sx * 4, cy - 60); ctx.rotate(sx * -0.035);
        ctx.fillStyle = this.browCol; roundRect(ctx, -52, -15, 104, 30, 7); ctx.fill(); ctx.restore();
        this._ink(6.5);
        ctx.beginPath(); ctx.moveTo(cx - 42, cy + 2); ctx.quadraticCurveTo(cx, cy - 2, cx + 42, cy + 3); ctx.stroke();
      }
      this._ink(6.5, this.mouthCol);
      ctx.beginPath(); ctx.moveTo(mx - 34, my - 12); ctx.quadraticCurveTo(mx - 4, my - 9, mx + 24, my - 13); ctx.stroke();
    } else if (e === 'smug') {                            // 능글: 가늘게 뜬 눈, 고양이 입
      for (const [f] of sides) {
        const cx = f.cx * S, cy = f.cy * S;
        this._ink(7, this.browCol);
        ctx.beginPath(); ctx.moveTo(cx - 24, cy - 108); ctx.bezierCurveTo(cx - 20, cy - 128, cx + 16, cy - 130, cx + 24, cy - 110); ctx.stroke();
        this._ink(5.5);
        if (bl) { ctx.lineWidth = 6.5; ctx.beginPath(); ctx.moveTo(cx - 44, cy); ctx.quadraticCurveTo(cx, cy + 5, cx + 44, cy - 1); ctx.stroke(); continue; }
        ctx.beginPath(); ctx.moveTo(cx - 46, cy); ctx.quadraticCurveTo(cx, cy - 15, cx + 46, cy - 2); ctx.quadraticCurveTo(cx, cy + 13, cx - 46, cy); ctx.closePath();
        ctx.fillStyle = 'rgba(255,252,246,0.95)'; ctx.fill();
        ctx.stroke();
        ctx.fillStyle = this.eyeCol;
        ctx.beginPath(); ctx.ellipse(cx - 10, cy - 1, 9.5, 6, 0, 0, TAU); ctx.fill();
      }
      this._ink(7.5, this.mouthCol);
      ctx.beginPath(); ctx.moveTo(mx - 56, my - 26); ctx.quadraticCurveTo(mx - 30, my + 6, mx - 2, my - 16); ctx.quadraticCurveTo(mx + 26, my + 6, mx + 54, my - 28); ctx.stroke();
    } else if (e === 'sparkle') {                         // 초롱초롱: 반짝이는 큰 눈망울
      for (const [f, sx] of sides) {
        const cx = f.cx * S, cy = f.cy * S + 2;
        ctx.save(); ctx.translate(cx + sx * 2, cy - 94); ctx.rotate(sx * -0.06);
        ctx.fillStyle = this.browCol; ctx.beginPath(); ctx.ellipse(0, 0, 30, 11, 0, 0, TAU); ctx.fill(); ctx.restore();
        this._ink(6);
        if (bl) { ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(cx - 28, cy + 4); ctx.quadraticCurveTo(cx, cy + 18, cx + 28, cy + 4); ctx.stroke(); continue; }
        ctx.beginPath(); ctx.ellipse(cx, cy, 30, 36, 0, 0, TAU);
        ctx.fillStyle = 'rgba(255,252,246,0.97)'; ctx.fill();
        ctx.stroke();
        ctx.fillStyle = this.eyeCol;
        ctx.beginPath(); ctx.ellipse(cx + 1, cy + 2, 24, 30, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.beginPath(); ctx.ellipse(cx - 8, cy - 11, 9.5, 11, 0, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx + 10, cy + 15, 4.5, 5, 0, 0, TAU); ctx.fill();
        this._ink(5);
        ctx.beginPath(); ctx.moveTo(cx - 25, cy - 27); ctx.lineTo(cx - 36, cy - 35); ctx.stroke();
      }
      this._ink(7, this.mouthCol);
      ctx.beginPath(); ctx.moveTo(mx - 24, my - 16); ctx.quadraticCurveTo(mx - 2, my + 4, mx + 22, my - 18); ctx.stroke();
    }
  };
  // 말하는 입: 원래 입 자리를 비우고 벌린 입을 그린다 (n: 1 조금, 2 크게)
  FacePainter.prototype._talkMouth = function (n) {
    const ctx = this.ctx, F = this.meta.features, S = FACE_PX;
    const mx = F.mouth.cx * S, my = F.mouth.cy * S;
    ctx.clearRect(mx - 78, my - 46, 156, 86);
    ctx.fillStyle = this.mouthCol;
    ctx.beginPath(); ctx.ellipse(mx, my - 6 + (n > 1 ? 3 : 0), n > 1 ? 15 : 11, n > 1 ? 14 : 7, 0, 0, TAU); ctx.fill();
    if (n > 1) { ctx.fillStyle = '#e8837a'; ctx.beginPath(); ctx.ellipse(mx, my + 3, 8.5, 5, 0, 0, TAU); ctx.fill(); }
  };
  FacePainter.prototype._grain = function () {
    // 붓결: 그려진 부분 위에만 옅은 결을 올린다
    const ctx = this.ctx, r = rng(77);
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      const x = r() * FACE_PX, y = r() * FACE_PX, l = 14 + r() * 30, a = (r() - 0.5) * 0.6;
      ctx.strokeStyle = r() < 0.5 ? 'rgba(255,220,180,0.10)' : 'rgba(20,6,0,0.12)';
      ctx.lineWidth = 2 + r() * 4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
    }
    ctx.restore();
  };
  FacePainter.prototype.draw = function () {
    const ctx = this.ctx, F = this.meta.features, S = FACE_PX, e = this.expr, bl = this.blink;
    ctx.clearRect(0, 0, S, S);
    if (e === 'default') {
      ctx.drawImage(this.img, 0, 0, S, S);
      if (bl) {
        for (const k of ['eyeA', 'eyeB']) {
          const f = F[k];
          ctx.clearRect((f.x0 - 0.03) * S, (f.y0 - 0.03) * S, (f.x1 - f.x0 + 0.06) * S, (f.y1 - f.y0 + 0.06) * S);
          this._eye(f, 'closed');
        }
      }
    } else {
      const eyes = (a, b) => { this._eye(F.eyeA, bl ? 'closed' : a); this._eye(F.eyeB, bl ? 'closed' : (b || a)); };
      if (e === 'smile') {
        this._brow(F.browA, { rot: 9, dy: -0.012, arch: 0.012, thick: 0.9 }); this._brow(F.browB, { rot: -6, dy: -0.012, arch: 0.012, thick: 0.9 });
        eyes('open'); this._mouth(F.mouth, 'smile');
      } else if (e === 'happy') {
        this._brow(F.browA, { rot: 12, dy: -0.03, arch: 0.02, thick: 0.85 }); this._brow(F.browB, { rot: -8, dy: -0.03, arch: 0.02, thick: 0.85 });
        this._eye(F.eyeA, 'happy'); this._eye(F.eyeB, 'happy'); this._mouth(F.mouth, 'open');
      } else if (e === 'surprised') {
        this._brow(F.browA, { rot: 12, dy: -0.055, arch: 0.03, thick: 0.8 }); this._brow(F.browB, { rot: -8, dy: -0.055, arch: 0.03, thick: 0.8 });
        eyes('wide'); this._mouth(F.mouth, 'o');
      } else if (e === 'angry') {
        this._brow(F.browA, { rot: 12, dy: 0.03, dx: 0.012, thick: 1.05 }); this._brow(F.browB, { rot: -14, dy: 0.03, dx: -0.012, thick: 1.05 });
        eyes('open'); this._mouth(F.mouth, 'frown');
      } else if (e === 'sad') {
        this._brow(F.browA, { rot: -4, dy: -0.01, thick: 0.8 }); this._brow(F.browB, { rot: 6, dy: -0.01, thick: 0.8 });
        this.ctx.save();
        // 처진 눈썹: 바깥쪽이 아래로
        this.ctx.restore();
        eyes('half'); this._mouth(F.mouth, 'frown');
        ctx.fillStyle = 'rgba(120,180,235,0.9)';
        ctx.beginPath();
        const tx = F.eyeB.cx * S + 16, ty = F.eyeB.cy * S + 44;
        ctx.moveTo(tx, ty - 14); ctx.quadraticCurveTo(tx + 12, ty + 6, tx, ty + 12); ctx.quadraticCurveTo(tx - 12, ty + 6, tx, ty - 14); ctx.fill();
      } else if (e === 'sleepy') {
        this._brow(F.browA, { rot: 14, dy: 0.0, thick: 0.75 }); this._brow(F.browB, { rot: -9, dy: 0.0, thick: 0.75 });
        this._eye(F.eyeA, 'closed'); this._eye(F.eyeB, 'closed'); this._mouth(F.mouth, 'tiny');
      } else if (e === 'wink') {
        this._brow(F.browA, { rot: 10, dy: -0.02, arch: 0.015, thick: 0.9 }); this._brow(F.browB, { rot: -6, dy: 0.0, thick: 0.9 });
        this._eye(F.eyeA, bl ? 'closed' : 'open'); this._eye(F.eyeB, 'happy'); this._mouth(F.mouth, 'smile');
      } else this._sketch(e, bl);
      this._grain();
    }
    if (this.lashes) this._lashes(e, bl);
    if (this.talk) this._talkMouth(this.talk);
    this.texture.needsUpdate = true;
  };
  // 속눈썹: 눈 바깥쪽에 짧은 두 가닥 (표정마다 눈 너비가 달라 자리를 맞춘다)
  const EYE_HALF = { default: 11, smile: 11, happy: 18, surprised: 20, angry: 11, sad: 18, sleepy: 18, wink: 11, beam: 42, stern: 44, smug: 48 };
  FacePainter.prototype._lashes = function (e, bl) {
    if (e === 'deadpan' || e === 'sparkle') return;        // 이미 속눈썹이 그려진 표정
    const ctx = this.ctx, F = this.meta.features, S = FACE_PX;
    this._ink(4.5);
    for (const [f, sx] of [[F.eyeA, -1], [F.eyeB, 1]]) {
      let hw = EYE_HALF[e] || 11;
      if (e === 'wink' && sx > 0) hw = 19;
      if (bl && hw < 18) hw = 18;
      const tall = hw < 14 && !bl;                           // 세로로 긴 눈은 위쪽 바깥에 단다
      const x = f.cx * S + sx * (hw + 1), y = f.cy * S + (tall ? -17 : e === 'beam' ? 6 : -2);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + sx * 11, y - 9); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + sx * 1, y + 7); ctx.lineTo(x + sx * 13, y + 3); ctx.stroke();
    }
  };
  FacePainter.prototype.set = function (expr, blink, talk) {
    if (talk === undefined) talk = this.talk;
    if (expr === this.expr && !!blink === this.blink && talk === this.talk) return;
    this.expr = expr; this.blink = !!blink; this.talk = talk; this.draw();
  };

  /* ------------------------------------------------------------------ accessories (모델 좌표, 머리 본 기준) */
  const HEAD_C = new THREE.Vector3(0, 1.22, -0.04);     // 머리 중심
  const HEAD_R = new THREE.Vector3(0.385, 0.36, 0.34);  // 반지름
  const std = (color, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: color, roughness: 1, metalness: 0 }, extra || {}));
  function mesh(geo, mat, p, r, s) {
    const m = new THREE.Mesh(geo, mat);
    if (p) m.position.set(p[0], p[1], p[2]);
    if (r) m.rotation.set(r[0], r[1], r[2]);
    if (s) { if (typeof s === 'number') m.scale.setScalar(s); else m.scale.set(s[0], s[1], s[2]); }
    m.castShadow = true;
    return m;
  }

  function buildHat(id) {
    const g = new THREE.Group();
    const cx = HEAD_C.x, cz = HEAD_C.z;
    if (id === 'straw') {
      const straw = std('#e9c877'), dark = std('#c9a455'), band = std('#d9534a');
      g.add(mesh(new THREE.SphereGeometry(1, 28, 14, 0, TAU, 0, Math.PI * 0.5), straw, [cx, 1.40, cz], null, [0.43, 0.27, 0.39]));
      const brim = mesh(new THREE.CylinderGeometry(0.70, 0.72, 0.028, 40), straw, [cx, 1.405, cz], [0.06, 0, 0]);
      g.add(brim);
      g.add(mesh(new THREE.TorusGeometry(0.71, 0.016, 8, 40), dark, [cx, 1.405, cz], [Math.PI / 2 + 0.06, 0, 0]));
      g.add(mesh(new THREE.CylinderGeometry(0.435, 0.44, 0.07, 32), band, [cx, 1.455, cz], null, [1, 1, 0.905]));
    } else if (id === 'cap') {
      const body = std('#4f8fd9'), visor = std('#3b6fb0'), btn = std('#f6f1e4');
      g.add(mesh(new THREE.SphereGeometry(1, 28, 14, 0, TAU, 0, Math.PI * 0.5), body, [cx, 1.385, cz], null, [0.425, 0.31, 0.385]));
      const vg = new THREE.CylinderGeometry(0.36, 0.36, 0.03, 28, 1, false, -Math.PI * 0.5, Math.PI);
      g.add(mesh(vg, visor, [cx, 1.395, cz + 0.30], [0.16, 0, 0], [1, 1, 0.85]));
      g.add(mesh(new THREE.SphereGeometry(0.035, 12, 8), btn, [cx, 1.695, cz]));
    } else if (id === 'beanie') {
      const knit = std('#d9534a'), cuff = std('#b8423a'), pom = std('#f6f1e4');
      g.add(mesh(new THREE.SphereGeometry(1, 28, 16, 0, TAU, 0, Math.PI * 0.56), knit, [cx, 1.345, cz], null, [0.43, 0.40, 0.39]));
      g.add(mesh(new THREE.TorusGeometry(0.42, 0.055, 10, 36), cuff, [cx, 1.325, cz], [Math.PI / 2, 0, 0], [1, 0.905, 1]));
      g.add(mesh(new THREE.SphereGeometry(0.085, 14, 10), pom, [cx, 1.775, cz]));
    } else if (id === 'crown') {
      const gold = std('#f2c64a', { roughness: 0.55, metalness: 0.25 }), gem = std('#d9534a', { roughness: 0.4 });
      const base = mesh(new THREE.CylinderGeometry(0.17, 0.155, 0.07, 20, 1, true), gold, [cx - 0.10, 1.585, cz + 0.02], [0.05, 0, 0.22]);
      base.material.side = THREE.DoubleSide;
      g.add(base);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        const sp = mesh(new THREE.ConeGeometry(0.045, 0.10, 8), gold, [Math.cos(a) * 0.16, 0.08, Math.sin(a) * 0.16]);
        base.add(sp);
        base.add(mesh(new THREE.SphereGeometry(0.02, 8, 6), gem, [Math.cos(a) * 0.165, 0.0, Math.sin(a) * 0.165]));
      }
    } else if (id === 'flower') {
      const petal = std('#f6a8c8'), core = std('#f2c64a'), leaf = std('#7cb86a');
      const f = new THREE.Group();
      f.position.set(cx - 0.27, 1.47, cz + 0.20);
      f.rotation.set(-0.5, 0.35, 0.55);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU;
        f.add(mesh(new THREE.SphereGeometry(0.055, 12, 8), petal, [Math.cos(a) * 0.065, 0.0, Math.sin(a) * 0.065], null, [1, 0.45, 1]));
      }
      f.add(mesh(new THREE.SphereGeometry(0.04, 12, 8), core, [0, 0.018, 0], null, [1, 0.6, 1]));
      f.add(mesh(new THREE.SphereGeometry(0.05, 10, 6), leaf, [0.10, -0.02, 0.05], null, [1.3, 0.3, 0.7]));
      g.add(f);
    } else if (id === 'ribbon') {
      const rb = std('#e0556a'), knot = std('#c2405a');
      const r = new THREE.Group();
      r.position.set(cx + 0.22, 1.50, cz + 0.16);
      r.rotation.set(-0.35, -0.3, -0.45);
      r.add(mesh(new THREE.SphereGeometry(0.085, 14, 10), rb, [-0.085, 0, 0], [0, 0, 0.3], [1, 0.72, 0.42]));
      r.add(mesh(new THREE.SphereGeometry(0.085, 14, 10), rb, [0.085, 0, 0], [0, 0, -0.3], [1, 0.72, 0.42]));
      r.add(mesh(new THREE.SphereGeometry(0.038, 10, 8), knot, [0, 0, 0.01]));
      g.add(r);
    }
    return g;
  }

  function buildGlasses(id, meta) {
    const g = new THREE.Group();
    const F = meta.features, R = meta.faceRect;
    const ex = (f) => R.x0 + f.cx * (R.x1 - R.x0);
    const ey = (f) => R.y1 - f.cy * (R.y1 - R.y0);
    const xa = ex(F.eyeA), xb = ex(F.eyeB), y = (ey(F.eyeA) + ey(F.eyeB)) / 2 - 0.004;
    const z = 0.318, r = 0.078;
    const frame = std(id === 'round' ? '#3a2a22' : id === 'star' ? '#f0a23c' : '#26232c', { roughness: 0.6 });
    const addTemples = () => {
      for (const sx of [-1, 1]) {
        const x0 = (sx < 0 ? xa : xb) + sx * (r + 0.008);
        const t = mesh(new THREE.BoxGeometry(0.012, 0.014, 0.36), frame, [x0 + sx * 0.03, y + 0.012, z - 0.19], [0.03, sx * -0.17, 0]);
        g.add(t);
      }
      g.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, xb - xa - 2 * r + 0.02, 8), frame, [(xa + xb) / 2, y + 0.012, z + 0.004], [0, 0, Math.PI / 2]));
    };
    if (id === 'round') {
      for (const x of [xa, xb]) g.add(mesh(new THREE.TorusGeometry(r, 0.011, 10, 28), frame, [x, y, z]));
      addTemples();
    } else if (id === 'square') {
      for (const x of [xa, xb]) g.add(mesh(new THREE.TorusGeometry(r * 1.12, 0.012, 8, 4), frame, [x, y, z], [0, 0, Math.PI / 4], [1.0, 1.0, 1]));
      addTemples();
    } else if (id === 'sun') {
      const lens = std('#1b1a22', { roughness: 0.25, metalness: 0.2 });
      for (const x of [xa, xb]) {
        g.add(mesh(new THREE.CircleGeometry(r * 1.02, 24), lens, [x, y, z + 0.002], null, [1.08, 0.9, 1]));
        g.add(mesh(new THREE.TorusGeometry(r * 1.02, 0.012, 8, 24), frame, [x, y, z], null, [1.08, 0.9, 1]));
      }
      addTemples();
    } else if (id === 'star') {
      const shape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + Math.PI / 2, rr = i % 2 === 0 ? r * 1.25 : r * 0.62;
        if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      shape.closePath();
      const hole = new THREE.Path();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + Math.PI / 2, rr = (i % 2 === 0 ? r * 1.25 : r * 0.62) * 0.74;
        if (i === 0) hole.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else hole.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      hole.closePath();
      shape.holes.push(hole);
      const sg = new THREE.ExtrudeGeometry(shape, { depth: 0.016, bevelEnabled: false });
      for (const x of [xa, xb]) g.add(mesh(sg, frame, [x, y, z - 0.008]));
      addTemples();
    }
    return g;
  }

  // 머리카락 파츠는 귀를 피해서 단다. 귀(모델 좌표): 왼쪽 x -0.39..-0.48 · y 1.00..1.23 · z -0.16..-0.02,
  // 오른쪽 x 0.39..0.46 · y 0.95..1.17 · z 0.00..0.13 — 머리 옆으로는 귀 위(y > 1.25)나 귀 뒤(z < -0.2)로만 지나가고,
  // 모든 조각은 머리나 다른 머리카락에 뿌리가 묻히게 해서 허공에 뜨지 않게 한다.
  // 머리 표면 위의 점 (az: 정면 0, 모델 +X 쪽이 +, 뒤통수 π · el: 높이각 · out: 표면에서 바깥으로 나오는 비율)
  function onHead(az, el, out) {
    const ce = Math.cos(el), k = 1 + (out || 0);
    return [HEAD_C.x + Math.sin(az) * ce * HEAD_R.x * k, HEAD_C.y + Math.sin(el) * HEAD_R.y * k, HEAD_C.z + Math.cos(az) * ce * HEAD_R.z * k];
  }
  // 밑면 중심이 base, 끝이 dir 쪽을 향하는 뿔 (삐친 머리카락 끝)
  const _up = new THREE.Vector3(0, 1, 0), _dir = new THREE.Vector3();
  function tuft(mat, base, dir, r, h) {
    const geo = new THREE.ConeGeometry(r, h, 9);
    geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(base[0], base[1], base[2]);
    m.quaternion.setFromUnitVectors(_up, _dir.set(dir[0], dir[1], dir[2]).normalize());
    m.castShadow = true;
    return m;
  }
  // 머리 뒤를 감싸며 아래로 내려오는 머리카락 자락 (prof: [반지름, 높이] 목록)
  function drape(mat, prof, halfAngle, zScale) {
    const pts = prof.map((q) => new THREE.Vector2(q[0], q[1]));
    const geo = new THREE.LatheGeometry(pts, 30, Math.PI - halfAngle, halfAngle * 2);
    mat.side = THREE.DoubleSide;
    return mesh(geo, mat, [0, 0, HEAD_C.z - 0.02], null, [1, 1, zScale]);
  }

  function buildHairParts(parts, mat) {
    const g = new THREE.Group();
    const c = HEAD_C;
    for (const p of parts || []) {
      if (p === 'cloud') {
        // 뭉게 머리: 정수리와 옆·뒤를 감싸는 큰 방울들, 왼쪽으로 늘어진 뭉치, 꼭대기의 작은 방울
        const puffs = [
          [0.00, 1.585, 0.02, 0.215, 1.15, 0.80, 1.0], [-0.20, 1.555, 0.06, 0.185, 1, 0.9, 1], [0.21, 1.56, 0.00, 0.19, 1, 0.9, 1],
          [-0.37, 1.44, 0.10, 0.19, 1.05, 0.85, 0.9], [-0.45, 1.385, 0.03, 0.125, 1, 0.9, 0.9],
          [0.38, 1.42, -0.04, 0.165, 0.9, 1, 1], [0.40, 1.33, -0.16, 0.115, 0.85, 1, 1],
          [0.00, 1.47, -0.34, 0.21, 1.2, 1, 0.9], [-0.25, 1.38, -0.28, 0.17, 1, 1, 1], [0.25, 1.38, -0.28, 0.17, 1, 1, 1],
          [0.00, 1.24, -0.37, 0.16, 1.3, 1, 0.8], [-0.31, 1.33, -0.24, 0.115, 0.9, 1, 1],
          [0.22, 1.70, -0.06, 0.075, 1, 1, 1],
        ];
        for (const q of puffs) g.add(mesh(new THREE.SphereGeometry(q[3], 16, 12), mat, [q[0], q[1], c.z + q[2]], null, [q[4], q[5], q[6]]));
        // 이마 위로 둥글게 내려오는 앞머리 세 덩이 (눈은 가리지 않는다)
        for (const q of [[-0.40, 0.36, 0.125], [0.0, 0.40, 0.135], [0.42, 0.36, 0.12]]) g.add(mesh(new THREE.SphereGeometry(q[2], 18, 12), mat, onHead(q[0], q[1], 0.04), [0, q[0], 0], [1.02, 0.86, 0.42]));
        continue;
      }
      if (p === 'ducktail') {
        // 새싹 숏컷: 뒤통수 아래 머리카락 끝에서 살짝 삐친 꽁지 (뿌리는 머리카락 속에 묻힌다)
        g.add(tuft(mat, onHead(Math.PI - 0.30, -0.50, -0.05), [0.22, -0.72, -0.66], 0.075, 0.19));
        g.add(tuft(mat, onHead(Math.PI + 0.05, -0.50, -0.05), [-0.05, -0.80, -0.60], 0.06, 0.14));
        continue;
      }
      if (p === 'flips') {
        // 삐침 단발: 귀보다 아래·뒤쪽의 뒷머리 끝에서 양옆으로 뻗친 머리끝
        for (const sx of [-1, 1]) {
          g.add(tuft(mat, [sx * 0.315, 0.975, -0.270], [sx * 1, -0.12, -0.30], 0.07, 0.27));
          g.add(tuft(mat, [sx * 0.240, 0.955, -0.325], [sx * 0.8, -0.45, -0.55], 0.068, 0.24));
          g.add(tuft(mat, [sx * 0.130, 0.940, -0.365], [sx * 0.42, -0.65, -0.9], 0.065, 0.21));
        }
        continue;
      }
      if (p === 'bobback') {
        // 단발: 귀 뒤에서 턱 높이까지 내려오는 풍성한 뒷머리
        g.add(drape(mat, [[0.30, 1.40], [0.405, 1.26], [0.435, 1.12], [0.42, 1.00], [0.36, 0.93], [0.26, 0.91]], Math.PI * 0.38, 0.92));
        continue;
      }
      if (p === 'longback') {
        // 긴 생머리: 귀 뒤에서 엉덩이까지 내려오는 뒷머리
        g.add(drape(mat, [[0.30, 1.42], [0.405, 1.26], [0.43, 1.08], [0.425, 0.86], [0.40, 0.62], [0.36, 0.46], [0.30, 0.40], [0.22, 0.385]], Math.PI * 0.37, 0.88));
        continue;
      }
      if (p === 'topknot') {
        // 일자 앞머리 단발: 오른쪽 위에 볼록 솟은 작은 매듭
        g.add(mesh(new THREE.SphereGeometry(0.078, 14, 10), mat, [0.215, 1.635, c.z - 0.02]));
        g.add(mesh(new THREE.SphereGeometry(0.06, 12, 10), mat, [0.295, 1.59, c.z - 0.035]));
        continue;
      }
      if (p === 'ponytail') {
        // 포니테일: 정수리 뒤로 높이 묶은 뭉치가 옆으로 휘어 내려가다 끝이 삐친다 (촘촘히 겹친 방울로 매끈하게)
        g.add(mesh(new THREE.SphereGeometry(0.06, 12, 8), std('#e0556a'), [0.10, 1.60, c.z - 0.11], [0, 0, -0.5], [1.5, 0.7, 1.5]));
        const A = [0.13, 1.69, -0.14], B = [0.42, 1.90, -0.20], C = [0.61, 1.57, -0.27];
        const N = 11;
        for (let i = 0; i < N; i++) {
          const t = i / (N - 1), u = 1 - t;
          const x = u * u * A[0] + 2 * u * t * B[0] + t * t * C[0], y = u * u * A[1] + 2 * u * t * B[1] + t * t * C[1], z = u * u * A[2] + 2 * u * t * B[2] + t * t * C[2];
          g.add(mesh(new THREE.SphereGeometry(lerp(0.165, 0.066, Math.pow(t, 0.85)), 16, 12), mat, [x, y, c.z + z]));
        }
        g.add(tuft(mat, [0.60, 1.585, c.z - 0.27], [0.62, -0.75, 0.05], 0.06, 0.16));
        continue;
      }
      if (p === 'sweep') {
        // 포니테일의 앞머리: 가르마에서 왼쪽 이마로 쓸어 넘긴 큰 가닥 + 오른쪽 관자놀이의 작은 가닥
        g.add(mesh(new THREE.SphereGeometry(0.17, 20, 14), mat, onHead(-0.22, 0.50, 0.02), [0, -0.2, 0.45], [1.15, 0.5, 0.34]));
        g.add(mesh(new THREE.SphereGeometry(0.075, 14, 10), mat, onHead(0.30, 0.58, 0.03), [0, 0.3, -0.3], [1.2, 0.75, 0.45]));
        continue;
      }
      if (p === 'pigtails') {
        for (const sx of [-1, 1]) {
          g.add(mesh(new THREE.SphereGeometry(0.15, 16, 12), mat, [sx * 0.47, 1.02, c.z - 0.06], [0, 0, sx * 0.25], [0.85, 1.25, 0.85]));
          g.add(mesh(new THREE.SphereGeometry(0.06, 10, 8), mat, [sx * 0.42, 1.22, c.z - 0.05]));
        }
      } else if (p === 'bun') {
        g.add(mesh(new THREE.SphereGeometry(0.16, 18, 12), mat, [0, 1.60, c.z - 0.20], null, [1.1, 0.95, 1.05]));
      } else if (p === 'spikes') {
        const pts = [[0.0, 1.62, 0.10, -0.5, 0], [-0.17, 1.60, 0.04, -0.35, 0.45], [0.17, 1.60, 0.04, -0.35, -0.45],
                     [-0.10, 1.63, -0.14, 0.35, 0.25], [0.11, 1.63, -0.14, 0.35, -0.25], [0.0, 1.60, -0.28, 0.75, 0]];
        for (const q of pts) g.add(mesh(new THREE.ConeGeometry(0.085, 0.24, 8), mat, [q[0], q[1], c.z + q[2]], [-q[3], 0, q[4]]));
      } else if (p === 'backhair') {
        const geo = new THREE.SphereGeometry(1, 28, 16, Math.PI * 1.0, Math.PI * 1.0);   // 뒤쪽 반구
        g.add(mesh(geo, mat, [0, 1.02, c.z - 0.02], null, [0.43, 0.52, 0.40]));
        mat.side = THREE.DoubleSide;
      } else if (p === 'curls') {
        const r = rng(5);
        for (let i = 0; i < 22; i++) {
          const az = (i / 22) * TAU + r() * 0.2, el = 0.25 + r() * 1.15;
          if (Math.abs(Math.atan2(Math.sin(az), Math.cos(az))) < 0.7 && el < 0.75) continue;   // 얼굴 앞은 비운다
          const x = Math.sin(az) * Math.cos(el) * (HEAD_R.x + 0.03), y = Math.sin(el) * (HEAD_R.y + 0.03), z = Math.cos(az) * Math.cos(el) * (HEAD_R.z + 0.03);
          g.add(mesh(new THREE.SphereGeometry(0.085 + r() * 0.03, 10, 8), mat, [c.x + x, c.y + y, c.z + z]));
        }
      }
    }
    return g;
  }

  /* ------------------------------------------------------------------ skirt (여자 아래옷, 엉덩이 뼈에 붙는다) */
  function patternTexture(item) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = item.a; g.fillRect(0, 0, 256, 128);
    g.fillStyle = item.b || item.a;
    if (item.pat === 2) { for (let i = 0; i < 16; i++) g.fillRect(i * 16 + 5, 0, 6, 128); }
    else if (item.pat === 3) { for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(i * 32 + (j % 2 ? 24 : 8), j * 32 + 16, 6.5, 0, TAU); g.fill(); } }
    else if (item.pat === 4) { g.globalAlpha = 0.55; for (let i = 0; i < 8; i++) g.fillRect(i * 32, 0, 16, 128); for (let j = 0; j < 4; j++) g.fillRect(0, j * 32, 256, 16); g.globalAlpha = 1; }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1); t.anisotropy = 4;
    return t;
  }
  function buildSkirt(item) {
    const g = new THREE.Group();
    // 허리에서는 몸에 붙고, 주먹 아래(y < 0.43)부터 퍼져서 반바지를 다 덮는다
    const prof = [[0.236, 0.548], [0.246, 0.50], [0.262, 0.45], [0.292, 0.39], [0.330, 0.32], [0.362, 0.265], [0.378, 0.232]];
    const geo = new THREE.LatheGeometry(prof.map((q) => new THREE.Vector2(q[0], q[1])), 56);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = smooth(0.47, 0.24, y), w = Math.cos(Math.atan2(x, z) * 14);      // 주름: 아래로 갈수록 깊어진다
      const k = 1 + 0.05 * t * w;
      pos.setXYZ(i, x * k, y - 0.01 * t * Math.max(0, w), z * k);
    }
    geo.computeVertexNormals();
    const mat = std(item.pat ? '#ffffff' : item.a, { side: THREE.DoubleSide });
    if (item.pat) mat.map = patternTexture(item);
    g.add(mesh(geo, mat, [0, 0, -0.008], [0, Math.PI, 0], [1, 1, 0.86]));         // 이음매는 등 뒤로
    const band = std(new THREE.Color(item.a).multiplyScalar(0.8));
    g.add(mesh(new THREE.TorusGeometry(0.238, 0.017, 8, 44), band, [0, 0.545, -0.008], [Math.PI / 2, 0, 0], [1, 0.86, 1]));
    return g;
  }

  /* ------------------------------------------------------------------ one-shot actions */
  // 각 동작은 0..1 진행도 u 를 받아 자세 오프셋을 채운다
  // 팔은 몸에서 분리된 독립 파츠라 어깨를 축으로 자유롭게 돈다.
  //   armLX/armRX: 음수 = 앞으로 들기 (약 -1.7 까지; 그 이상은 큰 머리에 닿는다)
  //   armLZ: 양수 = 왼팔을 옆으로 들기, armRZ: 음수 = 오른팔을 옆으로 들기 (약 1.2 까지)
  const ACTIONS = {
    pickup: { dur: 0.62, f(u, o) { const k = bell(u); o.chestX += 0.75 * k; o.headX += 0.25 * k; o.armLX -= 1.15 * k; o.armRX -= 1.15 * k; o.rootY -= 0.10 * k; } },
    shake: { dur: 0.95, f(u, o) { const k = smooth(0, 0.15, u) * (1 - smooth(0.85, 1, u)), w = Math.sin(u * 46); o.chestX += 0.2 * k; o.armLX -= (1.3 + 0.22 * w) * k; o.armRX -= (1.3 - 0.22 * w) * k; o.headX += 0.06 * k; o.rootY += 0.012 * Math.abs(w) * k; o.twist += 0.05 * w * k; } },
    swing: { dur: 0.55, f(u, o) { const k = smooth(0, 0.18, u) * (1 - smooth(0.82, 1, u)); const sw = smooth(0.15, 0.6, u); o.twist += lerp(-0.6, 0.55, sw) * k; o.armRX += lerp(0.5, -1.55, sw) * k; o.armRZ -= lerp(0.9, 0.2, sw) * k; o.armLX -= 0.3 * k; o.chestX += 0.14 * sw * k; o.headY -= lerp(-0.25, 0.2, sw) * k; } },
    cast: { dur: 0.7, f(u, o) { const back = u < 0.45 ? bell(u / 0.45) : 0, fwd = smooth(0.4, 0.62, u) * (1 - smooth(0.85, 1, u)); o.chestX += -0.2 * back + 0.24 * fwd; o.armRX += 0.95 * back - 1.5 * fwd; o.armRZ -= 0.25 * back; o.headX += -0.1 * back + 0.08 * fwd; o.rootY += 0.03 * fwd; } },
    reel: { dur: 0.5, f(u, o) { const k = bell(u), w = Math.sin(u * 40); o.chestX -= 0.14 * k; o.armRX -= (1.05 + 0.18 * w) * k; o.armLX -= (0.95 - 0.1 * w) * k; o.headX -= 0.06 * k; } },
    joy: { dur: 1.05, f(u, o) { const hop = Math.abs(Math.sin(u * Math.PI * 2)), k = smooth(0, 0.1, u) * (1 - smooth(0.88, 1, u)); o.rootY += 0.22 * hop * k; o.squash += (0.06 - 0.12 * hop) * k; o.armLZ += (1.0 + 0.15 * hop) * k; o.armRZ -= (1.0 + 0.15 * hop) * k; o.armLX -= 0.35 * k; o.armRX -= 0.35 * k; o.headX -= 0.16 * k; o.sprout += 0.5 * Math.sin(u * 30) * k; } },
    wave: { dur: 1.3, f(u, o) { const k = smooth(0, 0.15, u) * (1 - smooth(0.85, 1, u)); o.armRZ -= (1.0 + 0.2 * Math.sin(u * 30)) * k; o.armRX -= 0.4 * k; o.headZ -= 0.08 * k; o.chestZ += 0.04 * k; } },
    talk: { dur: 0.6, f(u, o) { const k = bell(u); o.headX += 0.07 * Math.sin(u * Math.PI * 4) * k; o.armLX -= 0.3 * k; o.armRX -= (0.45 + 0.15 * Math.sin(u * 14)) * k; } },
    nod: { dur: 0.5, f(u, o) { o.headX += 0.2 * bell(u); } },
  };
  Kit.actions = Object.keys(ACTIONS);

  /* ------------------------------------------------------------------ the kit */
  function PlayerKit(gltf, data, opts) {
    const meta = (this.meta = data.meta);
    this.group = new THREE.Group();
    this.group.name = 'PlayerKit';
    this.model = gltf.scene;                 // 애니메이션용 내부 루트
    this.group.add(this.model);
    const h = opts.height || meta.height;
    this.scale = h / meta.height;
    this.group.scale.setScalar(this.scale);
    this.height = h;

    const B = (this.bones = {});
    for (const n of ['Hips', 'Chest', 'Head', 'Sprout', 'ArmL', 'ArmR', 'LegL', 'LegR', 'HandL', 'HandR', 'HatTop', 'FaceFront', 'HeadCenter']) {
      B[n] = this.model.getObjectByName(n);
      if (!B[n]) throw new Error('본이 없습니다: ' + n);
      B[n].userData.restPos = B[n].position.clone();
    }
    this.handL = B.HandL;
    this.handR = B.HandR;

    this.body = this.model.getObjectByName('Sproutling');
    this.faceMesh = this.model.getObjectByName('Face');
    this.hairMesh = this.model.getObjectByName('HairCap');
    for (const m of [this.body, this.faceMesh, this.hairMesh]) m.frustumCulled = false;

    // body
    if (opts.makeMaterial) {
      const src = this.body.material;
      this.body.material = opts.makeMaterial({ map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap }) || src;
    }
    this.body.castShadow = true;
    this.body.receiveShadow = true;
    this.maskTex = new THREE.Texture(data._masksImg);
    this.maskTex.flipY = false;
    this.maskTex.colorSpace = THREE.NoColorSpace;
    this.maskTex.needsUpdate = true;
    this.U = patchBody(this.body.material, this.maskTex, meta);

    // face
    this.face = new FacePainter(meta, data._faceImg);
    this.faceMesh.material = new THREE.MeshStandardMaterial({
      map: this.face.texture, transparent: true, roughness: 1, metalness: 0, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, alphaTest: 0.02,
    });
    this.faceMesh.renderOrder = 2;
    this.faceMesh.receiveShadow = true;

    // hair
    this.hairMat = makeHairMaterial('#5a3520');
    this.hairPartMat = std('#5a3520');
    this.hairMesh.material = this.hairMat;
    this.hairMesh.visible = false;
    this.hairMesh.renderOrder = 1;

    // accessory mounts live on the head bone (model coordinates = bone-local + bone rest position)
    this.headMount = new THREE.Group();
    const hp = new THREE.Vector3();
    B.Head.updateWorldMatrix(true, false);
    this.model.updateWorldMatrix(true, false);
    hp.setFromMatrixPosition(B.Head.matrixWorld);
    this.model.worldToLocal(hp);
    this.headMount.position.copy(hp).multiplyScalar(-1);
    B.Head.add(this.headMount);
    this.hatObj = null; this.glassesObj = null; this.hairParts = null;
    // 치마는 엉덩이 뼈를 따라 움직인다
    this.hipMount = new THREE.Group();
    hp.setFromMatrixPosition(B.Hips.matrixWorld);
    this.model.worldToLocal(hp);
    this.hipMount.position.copy(hp).multiplyScalar(-1);
    B.Hips.add(this.hipMount);
    this.skirtObj = null;

    this.look = Object.assign({}, Kit.defaultLook);
    this.state = { t: 0, phase: 0, wWalk: 0, wRun: 0, motion: 'idle', speed: 1, blinkT: 2.5, blinkOn: 0, action: null, actT: 0,
      spA: 0, spV: 0, spB: 0, spBV: 0, prevBob: 0, look: 0, lookTarget: 0, lookT: 2 };
    this._o = {};
    this.setLook(opts.look || {});
  }

  PlayerKit.prototype._tint = function (uA, uB, item) {
    if (!item || !item.a) { uA.value.w = 0; return; }
    const a = new THREE.Color(item.a), b = new THREE.Color(item.b || item.a);
    uA.value.set(a.r, a.g, a.b, 1);
    if (uB) uB.value.set(b.r, b.g, b.b, item.pat || 0);
  };

  PlayerKit.prototype.setLook = function (patch) {
    const L = this.look, U = this.U;
    const changed = {};
    const first = !this._lookInit;
    this._lookInit = true;
    patch = Object.assign({}, patch);
    // 예전 저장에는 성별이 없다: 머리 모양으로 짐작한다
    if (first && !patch.gender && patch.hair) { const h = HAIRS.find((o) => o.id === patch.hair); if (h && h.g) patch.gender = h.g; }
    if (patch.gender && patch.gender !== L.gender && GENDERS.some((o) => o.id === patch.gender)) {
      const worn = (this._worn = this._worn || {});
      worn[L.gender] = Object.assign({}, L);
      L.gender = patch.gender; changed.gender = true;
      const prev = worn[L.gender] || {};
      for (const k of GENDERED) {
        if (k in patch && Kit.allowed(k, patch[k], L.gender)) continue;
        const cur = k in patch ? patch[k] : L[k];
        if (!Kit.allowed(k, cur, L.gender)) patch[k] = Kit.allowed(k, prev[k], L.gender) ? prev[k] : GENDER_DEFAULT[L.gender][k];
      }
    }
    for (const k in patch) {
      if (k === 'gender' || !(k in L) || patch[k] == null || patch[k] === L[k]) continue;
      if (!Kit.allowed(k, patch[k], L.gender)) continue;                  // 다른 성별의 머리·옷은 받지 않는다
      L[k] = patch[k]; changed[k] = true;
    }
    if (first) for (const k of GENDERED) if (!Kit.allowed(k, L[k], L.gender)) L[k] = GENDER_DEFAULT[L.gender][k];
    if (first || changed.gender) { this.face.lashes = L.gender === 'f'; this.face.draw(); }
    if (first || changed.top) this._tint(U.kitTopA, U.kitTopB, byId(TOPS, L.top));
    if (first || changed.bottom) {
      const bt = byId(BOTTOMS, L.bottom);
      this._tint(U.kitBotA, U.kitBotB, bt.skirt ? { a: bt.a } : bt);         // 치마 속 반바지는 치마 색으로
      if (this.skirtObj) { this.hipMount.remove(this.skirtObj); this.skirtObj.traverse((o) => { if (o.material && o.material.map) o.material.map.dispose(); }); disposeTree(this.skirtObj); this.skirtObj = null; }
      if (bt.skirt) { this.skirtObj = buildSkirt(bt); this.hipMount.add(this.skirtObj); }
    }
    if (first || changed.shoes) this._tint(U.kitShoe, null, byId(SHOES, L.shoes));
    if (first || changed.face) { this.state.tmpFace = null; this.face.set(byId(FACES, L.face).id, this.face.blink); }
    if (first || changed.hairColor) {
      const c = byId(HAIR_COLORS, L.hairColor).a;
      this.hairMat.color.set(c);
      this.hairPartMat.color.set(c);
    }
    if (first || changed.hat) {
      if (this.hatObj) { this.headMount.remove(this.hatObj); disposeTree(this.hatObj); this.hatObj = null; }
      const hat = byId(HATS, L.hat);
      if (hat.id !== 'none') { this.hatObj = buildHat(hat.id); this.headMount.add(this.hatObj); }
      this._hatCover = !!hat.cover;
    }
    if (first || changed.hair || changed.hat) {
      if (this.hairParts) { this.headMount.remove(this.hairParts); disposeTree(this.hairParts, this.hairPartMat); this.hairParts = null; }
      const hs = byId(HAIRS, L.hair);
      if (hs.id === 'none') {
        this.hairMesh.visible = false;
      } else {
        this.hairMesh.visible = true;
        const u = this.hairMat.userData.kitU;
        const flat = this._hatCover ? 0.45 : 1;
        u.kitHairP0.value.set(hs.front, hs.side, hs.back, hs.wave || 0);
        u.kitHairP1.value.set(hs.freq || 0, hs.thick * flat, hs.phase !== undefined ? hs.phase : 0.6, hs.fringe || 0);
        u.kitHairP2.value.set(hs.slope || 0, hs.notchAt || 0, hs.notch || 0, hs.edge || 0.03);
        this.hairPartMat.side = THREE.FrontSide;
        let parts = hs.parts || [];
        if (this._hatCover) parts = parts.filter((p) => UNDER_HAT[p]);
        if (parts.length) { this.hairParts = buildHairParts(parts, this.hairPartMat); this.headMount.add(this.hairParts); }
        this.hairPartMat.needsUpdate = true;
      }
      // 머리를 덮는 모자를 쓰거나 새싹이 없는 머리 모양이면 새싹은 숨긴다
      this.bones.Sprout.scale.setScalar(this._hatCover || hs.noSprout ? 0.001 : 1);
    }
    if (first || changed.glasses) {
      if (this.glassesObj) { this.headMount.remove(this.glassesObj); disposeTree(this.glassesObj); this.glassesObj = null; }
      const gl = byId(GLASSES, L.glasses);
      if (gl.id !== 'none') { this.glassesObj = buildGlasses(gl.id, this.meta); this.headMount.add(this.glassesObj); }
    }
    return this;
  };
  PlayerKit.prototype.getLook = function () { return Object.assign({}, this.look); };
  PlayerKit.prototype.setExpression = function (id) { return this.setLook({ face: id }); };
  // 잠깐 다른 표정 짓기 — 꾸미기에서 고른 표정(look.face)은 그대로 두고 seconds 뒤에 되돌아온다
  PlayerKit.prototype.emote = function (id, seconds) {
    if (!FACES.some((f) => f.id === id)) return this;
    this.state.tmpFace = id; this.state.tmpFaceT = seconds || 1.5;
    this.face.set(id, this.face.blink);
    return this;
  };
  // 말하는 동안 입을 움직인다
  PlayerKit.prototype.setTalking = function (on) {
    this.state.talking = !!on; this.state.talkT = 0;
    if (!on) this.face.set(this.face.expr, this.face.blink, 0);
    return this;
  };
  PlayerKit.prototype.setMotion = function (name, speed) {
    this.state.motion = name === 'walk' || name === 'run' ? name : 'idle';
    if (speed != null) this.state.speed = speed;
    return this;
  };
  PlayerKit.prototype.play = function (action) {
    const a = ACTIONS[action];
    if (!a) return 0;
    this.state.action = action;
    this.state.actT = 0;
    return a.dur;
  };
  PlayerKit.prototype.isPlaying = function () { return !!this.state.action; };
  // 도구를 들고 있을 때: 'R' | 'L' | null  (든 손을 앞으로 내민 자세가 된다)
  PlayerKit.prototype.setHold = function (side) { this.state.hold = side || null; return this; };

  PlayerKit.prototype.update = function (dt) {
    dt = Math.min(dt, 0.05);
    const s = this.state, B = this.bones, o = this._o;
    s.t += dt;
    s.wWalk = damp(s.wWalk, s.motion === 'walk' ? 1 : 0, 9, dt);
    s.wRun = damp(s.wRun, s.motion === 'run' ? 1 : 0, 9, dt);
    const mv = Math.min(1, s.wWalk + s.wRun), idle = 1 - mv;
    s.phase += dt * (s.wWalk * 9.6 + s.wRun * 14.5) * (s.speed || 1);
    const sn = Math.sin(s.phase), cs = Math.cos(s.phase), t = s.t;

    // one-shot action offsets
    o.chestX = o.chestZ = o.headX = o.headY = o.headZ = o.armLX = o.armRX = o.armLZ = o.armRZ = o.rootY = o.squash = o.twist = o.sprout = o.legX = 0;
    if (s.action) {
      const a = ACTIONS[s.action];
      s.actT += dt;
      const u = s.actT / a.dur;
      if (u >= 1) s.action = null; else a.f(u, o);
    }

    const aLeg = 0.55 * s.wWalk + 0.85 * s.wRun, aArm = 0.62 * s.wWalk + 1.0 * s.wRun;
    // 도구를 든 손은 앞으로 내밀고 덜 흔든다
    s.holdW = damp(s.holdW || 0, s.hold ? 1 : 0, 10, dt);
    const holdR = s.hold === 'R' || s.hold === true ? s.holdW : 0, holdL = s.hold === 'L' ? s.holdW : 0;
    const bobAmp = 0.022 * s.wWalk + 0.05 * s.wRun;
    const bob = bobAmp * (0.5 - 0.5 * Math.cos(s.phase * 2)) + 0.006 * Math.sin(t * 2.2) * idle;
    const lift = 0.03 * s.wWalk + 0.06 * s.wRun;

    // idle head look-around
    s.lookT -= dt;
    if (s.lookT <= 0) { s.lookT = 2.5 + Math.random() * 3.5; s.lookTarget = (Math.random() - 0.5) * 0.5; }
    s.look = damp(s.look, s.lookTarget * idle, 3, dt);

    this.model.position.y = o.rootY;
    this.model.rotation.y = o.twist;
    this.model.scale.set(1 - o.squash * 0.5, 1 + o.squash, 1 - o.squash * 0.5);

    B.Hips.position.y = B.Hips.userData.restPos.y + bob;
    B.Hips.rotation.set(0, 0.10 * sn * mv, 0.035 * cs * mv);
    B.Chest.rotation.set(0.04 * s.wWalk + 0.17 * s.wRun + 0.012 * Math.sin(t * 2.2) * idle + o.chestX, -0.16 * sn * mv, o.chestZ);
    B.Head.rotation.set(
      -0.03 * s.wWalk - 0.09 * s.wRun + 0.02 * Math.sin(s.phase * 2) * mv + o.headX,
      0.07 * sn * mv + s.look + o.headY,
      0.03 * cs * mv + 0.022 * Math.sin(t * 0.9) * idle + o.headZ);
    B.LegL.rotation.x = -aLeg * sn + o.legX;
    B.LegR.rotation.x = aLeg * sn + o.legX;
    B.LegL.position.y = B.LegL.userData.restPos.y + Math.max(0, cs) * lift - bob * 0.9;
    B.LegR.position.y = B.LegR.userData.restPos.y + Math.max(0, -cs) * lift - bob * 0.9;
    const breath = 0.03 * Math.sin(t * 2.2) * idle;
    const runOut = 0.12 * s.wRun;        // 달릴 때는 팔을 살짝 벌린다
    B.ArmL.rotation.set(aArm * sn * (1 - 0.7 * holdL) - 0.8 * holdL + o.armLX, 0, breath + runOut + o.armLZ);
    B.ArmR.rotation.set(-aArm * sn * (1 - 0.7 * holdR) - 0.8 * holdR + o.armRX, 0, -breath - runOut + o.armRZ);

    // sprout: a small spring that lags behind the body motion
    const bobV = (bob - s.prevBob) / Math.max(dt, 1e-4);
    s.prevBob = bob;
    const fA = -bobV * 3.2 - (0.04 * s.wWalk + 0.17 * s.wRun) * 6 + o.sprout * 40;
    s.spV += (-90 * s.spA - 9 * s.spV + fA) * dt; s.spA += s.spV * dt;
    const fB = -0.6 * sn * mv * 8;
    s.spBV += (-90 * s.spB - 9 * s.spBV + fB) * dt; s.spB += s.spBV * dt;
    B.Sprout.rotation.set(clamp(s.spA, -0.7, 0.7) + 0.03 * Math.sin(t * 1.7), 0, clamp(s.spB, -0.6, 0.6) + 0.04 * Math.sin(t * 1.3 + 1));

    // blink
    s.blinkT -= dt;
    if (s.blinkT <= 0) {
      if (s.blinkOn) { s.blinkOn = 0; s.blinkT = 2.2 + Math.random() * 3.6; } else { s.blinkOn = 1; s.blinkT = 0.12; }
      this.face.set(this.face.expr, !!s.blinkOn);
    }
    // 잠깐 짓는 표정은 시간이 지나면 고른 표정으로 돌아간다
    if (s.tmpFace) { s.tmpFaceT -= dt; if (s.tmpFaceT <= 0) { s.tmpFace = null; this.face.set(byId(FACES, this.look.face).id, this.face.blink); } }
    // 말하는 입
    if (s.talking) { s.talkT += dt; const n = [1, 2, 1, 0][Math.floor(s.talkT * 9) % 4]; if (n !== this.face.talk) this.face.set(this.face.expr, this.face.blink, n); }
  };

  function disposeTree(root, keepMat) {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && o.material !== keepMat) o.material.dispose();
    });
  }
  PlayerKit.prototype.dispose = function () {
    disposeTree(this.group);
    this.face.texture.dispose();
    this.maskTex.dispose();
  };

  /* ------------------------------------------------------------------ public loader */
  Kit.load = async function (opts) {
    opts = opts || {};
    const base = opts.base || Kit.assetBase;
    const data = await ensureData(base);
    if (!data._faceImg) data._faceImg = await loadImage(data.faceDefault);
    if (!data._masksImg) data._masksImg = await loadImage(data.masks);
    const Loader = await getGLTFLoader();
    const gltf = await new Promise((res, rej) => new Loader().parse(b64ToBuffer(data.glb), '', res, rej));
    return new PlayerKit(gltf, data, opts);
  };
})();
