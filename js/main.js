'use strict';
/* 몽글마을 · main — 렌더러, 붓터치 후처리, 에셋 로더, 메인 루프 */
(function () {
  const THREE = window.THREE, AD = window.ADDONS, G = window.G;

  /* ------------------------------------------------------------ GLB 에셋 */
  G.assets = {
    async glb(key) {
      const man = window.G_MANIFEST || {};
      const file = key.indexOf('assets/') === 0 ? key.slice(7) : man[key] || (man.furniture && man.furniture[key]);
      if (!file) return null;
      try {
        let buf;
        let emb = window.G_EMBED && window.G_EMBED[file];
        if (!emb && (location.protocol === 'file:' || window.G_SINGLE) && (man.embedded || []).indexOf(file) >= 0) {   // 파일을 직접 열었거나 게시본일 때: 스크립트로 읽는다
          await new Promise((res) => { const s = document.createElement('script'); s.src = 'assets/' + file + '.js'; s.onload = res; s.onerror = res; document.head.appendChild(s); });
          emb = window.G_EMBED && window.G_EMBED[file];
        }
        if (emb) {
          const bin = atob(emb);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          buf = u8.buffer;
        } else {
          if (location.protocol === 'file:') return null;
          const r = await fetch('assets/' + file + '.glb');
          if (!r.ok) return null;
          buf = await r.arrayBuffer();
        }
        return await new Promise((res, rej) => new AD.GLTFLoader().parse(buf, '', res, rej));
      } catch (e) {
        console.warn('[몽글마을] ' + key + ' 모델을 읽지 못해 기본 모델을 씁니다.', e);
        return null;
      }
    },
    // GLB 메시에 게임의 조명·붓결 규칙을 입힌다 (텍스처는 그대로)
    restyle(root, o) {
      root.traverse((m) => {
        if (!m.isMesh) return;
        const src = Array.isArray(m.material) ? m.material[0] : m.material;
        const map = src && src.map ? src.map : null;
        if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; }
        const mat = map ? G.mapMat(map, o) : G.makeMat(Object.assign({ color: src && src.color ? src.color.getHex() : 0xffffff, vertexColors: !!m.geometry.attributes.color }, o || {}));
        if (src && src.side === THREE.DoubleSide && mat.side !== THREE.DoubleSide) { mat.side = THREE.DoubleSide; mat.needsUpdate = true; }   // 얇은 면이 뒤에서 뚫려 보이지 않게
        m.material = mat;
        m.castShadow = true; m.receiveShadow = true;
        m.frustumCulled = !m.isSkinnedMesh;
      });
      return root;
    },
  };

  /* ------------------------------------------------------------ 후처리 셰이더 */
  // 8방향 쿠와하라: 주변을 부채꼴로 나눠 가장 고른 쪽의 평균색을 쓰면 붓으로 찍은 듯한 면이 생긴다.
  function paintShader() {
    const N = 8;
    let body = '';
    for (let k = 0; k < N; k++) {
      body += '  { vec3 m = c0; vec3 s = c0 * c0; vec3 c;\n';
      for (const rr of [0.42, 0.9]) for (const da of [-0.3, 0, 0.3]) {
        const a = (k / N) * Math.PI * 2 + da;
        body += '    c = texture2D( tDiffuse, vUv + vec2( ' + (Math.cos(a) * rr).toFixed(4) + ', ' + (Math.sin(a) * rr).toFixed(4) + ' ) * rad ).rgb; m += c; s += c * c;\n';
      }
      body += '    m /= 7.0; s = abs( s / 7.0 - m * m ); float w = 1.0 / ( 1.0 + pow( 255.0 * ( s.r + s.g + s.b ), 4.0 ) ); acc += m * w; ws += w; }\n';
    }
    return {
      uniforms: { tDiffuse: { value: null }, uPx: { value: new THREE.Vector2(1 / 1280, 1 / 720) }, uRadius: { value: 5 }, uMix: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform vec2 uPx; uniform float uRadius; uniform float uMix; varying vec2 vUv;\nvoid main() {\n  vec4 src = texture2D( tDiffuse, vUv );\n  vec3 c0 = src.rgb;\n  float st = clamp( src.a, 0.0, 1.0 ) * uMix;\n  vec2 rad = uPx * uRadius * ( 0.35 + 0.65 * st );\n  vec3 acc = vec3( 0.0 ); float ws = 0.0;\n' + body + '  vec3 outc = mix( c0, acc / max( ws, 1e-4 ), st );\n  gl_FragColor = vec4( outc, 1.0 );\n}',
    };
  }
  const GradeShader = {
    uniforms: { tDiffuse: { value: null }, tGrain: { value: null }, uRes: { value: new THREE.Vector2(1280, 720) }, uGrain: { value: 0.07 }, uVig: { value: 0.18 }, uSat: { value: 1.0 }, uFade: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform sampler2D tGrain; uniform vec2 uRes; uniform float uGrain; uniform float uVig; uniform float uSat; uniform float uFade;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D( tDiffuse, vUv ).rgb;
        vec3 x = max( c - 0.8, 0.0 );
        c = min( c, 0.8 ) + x / ( 1.0 + x * 2.4 );
        float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
        c = mix( vec3( l ), c, uSat );
        c *= vec3( 1.025, 1.0, 0.965 );
        float g = texture2D( tGrain, vUv * uRes / 256.0 ).r;
        c *= 1.0 + ( g - 0.5 ) * uGrain;
        float v = smoothstep( 0.98, 0.36, length( ( vUv - 0.5 ) * vec2( 1.0, 0.86 ) ) );
        c *= mix( 1.0 - uVig, 1.0, v );
        c = mix( c, vec3( 0.03, 0.02, 0.05 ), uFade );
        gl_FragColor = vec4( c, 1.0 );
      }`,
  };

  /* ------------------------------------------------------------ 부팅 */
  const $ = (id) => document.getElementById(id);
  // 탭이 가려져 있어도 멈추지 않도록 rAF 와 타이머 중 먼저 오는 쪽을 쓴다
  const nextFrame = () => new Promise((r) => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(f); setTimeout(f, 90); });
  async function step(pct, msg) {
    const bar = document.querySelector('#bar i');
    if (bar) bar.style.width = pct + '%';
    if (msg && $('load-msg')) $('load-msg').textContent = msg;
    await nextFrame(); await nextFrame();
  }

  G.boot = async function () {
    const canvas = $('c');
    // 사용자의 컨셉 그림을 로딩 배경으로 (있을 때만)
    const lo = $('loading');
    if (lo && !window.G_SINGLE) { const im = new Image(); im.onload = () => { lo.style.backgroundImage = 'url("' + im.src + '")'; }; im.src = encodeURI('집.png'); }

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.VSMShadowMap;   // 가장자리가 부드럽게 번지는 그림자
    renderer.setClearColor(0x000000, 0);
    G.renderer = renderer;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.5, 2200);
    camera.position.set(0, 12, 22);
    G.scene = scene; G.camera = camera; G.activeScene = scene;

    await step(8, '물감을 짜는 중…');
    G.initTextures();
    G.initMaterials();
    await step(22, '땅과 호수를 칠하는 중…');
    G.world.build(scene);
    G.fx.init(scene);

    // 후처리
    let pr = Math.min(window.devicePixelRatio || 1, 2);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new AD.EffectComposer(renderer, rt);
    const renderPass = new AD.RenderPass(scene, camera);
    renderPass.clearAlpha = 1;
    const paint = new AD.ShaderPass(paintShader());
    const grade = new AD.ShaderPass(GradeShader);
    grade.uniforms.tGrain.value = G.T.grain;
    composer.addPass(renderPass); composer.addPass(paint); composer.addPass(grade); composer.addPass(new AD.OutputPass());
    G.post = { composer, paint, grade, renderPass };
    G.setScene = (s) => { G.activeScene = s; renderPass.scene = s; G.fx.scene = s; };

    function resize() {
      const w = window.innerWidth, h = window.innerHeight;
      if (w < 2 || h < 2) return;          // 화면이 접혀 크기가 0 이면 그대로 둔다 (0 으로 나눈 값이 카메라·셰이더에 들어가지 않게)
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      paint.uniforms.uPx.value.set(1 / (w * pr), 1 / (h * pr));
      paint.uniforms.uRadius.value = Math.max(2.5, (h * pr) / 190);
      grade.uniforms.uRes.value.set(w * pr, h * pr);
    }
    window.addEventListener('resize', resize);
    resize();
    G.resize = resize;

    await step(40, '나무와 집을 세우는 중…');
    if (G.props && G.props.buildWorld) await G.props.buildWorld(scene, step);
    await step(70, '마을 친구들을 깨우는 중…');
    if (G.game && G.game.init) await G.game.init(step);
    else await debugView(scene, camera);
    if (G.audio && G.audio.preload) { await step(90, '소리를 고르는 중…'); await Promise.race([G.audio.preload(), new Promise((r) => setTimeout(r, 6000))]); }
    await step(100, '');

    // 로딩 화면 걷기
    if (lo) { lo.style.opacity = '0'; setTimeout(() => lo.remove(), 700); }

    // 메인 루프 (프레임이 느리면 해상도를 한 단계씩 낮춘다)
    let last = performance.now(), slow = 0, fast = 0, acc = 0, frames = 0;
    G.fps = 60;
    renderer.setAnimationLoop((now) => {
      let dt = (now - last) / 1000;
      last = now;
      if (window.innerWidth < 2 || window.innerHeight < 2) return;   // 보이지 않는 동안(크기 0)은 쉰다: 화면 좌표 계산이 깨지고 그릴 곳도 없다
      if (dt > 0.1) dt = 0.1;
      acc += dt; frames++;
      if (acc >= 1) {
        G.fps = frames / acc; acc = 0; frames = 0;
        if (G.fps < 40) { slow++; fast = 0; } else if (G.fps > 57) { fast++; slow = 0; } else { slow = 0; fast = 0; }
        if (slow >= 3 && pr > 0.75) { pr = Math.max(0.75, pr - 0.25); slow = 0; resize(); }
      }
      G.U.uTime.value += dt;
      if (G.game && G.game.update) G.game.update(dt); else if (G._debugUpdate) G._debugUpdate(dt);
      if (G.activeScene === scene) G.world.update(dt, camera);
      G.fx.update(dt);
      composer.render(dt);
    });
  };

  /* 게임 모듈이 없을 때의 확인용 화면 */
  async function debugView(scene, camera) {
    const gltf = await G.assets.glb('player');
    let model = null;
    if (gltf) {
      model = G.assets.restyle(gltf.scene);
      model.scale.setScalar(0.72);
      const p = G.world.homeDoor(5);
      model.position.set(p.x, G.world.heightAt(p.x, p.z), p.z);
      scene.add(model);
    }
    G.world.scatterDetail(scene);
    const q = new URLSearchParams(location.search);
    let t = 0;
    const tgt = new THREE.Vector3(G.world.L.home.x + 3, 0.8, G.world.L.home.z + 5);
    G._debugUpdate = (dt) => {
      t += dt;
      G.env.hour = q.has('h') ? +q.get('h') : 10;
      G.env.apply();
      const zoom = q.has('z') ? +q.get('z') : 1, yaw = q.has('yaw') ? +q.get('yaw') : 0, pitch = ((q.has('p') ? +q.get('p') : 34) * Math.PI) / 180;
      if (q.has('x')) tgt.set(+q.get('x'), 0.8, +q.get('zz') || 0);
      const d = 17 * zoom;
      camera.position.set(tgt.x + Math.sin(yaw) * Math.cos(pitch) * d, tgt.y + Math.sin(pitch) * d, tgt.z + Math.cos(yaw) * Math.cos(pitch) * d);
      camera.lookAt(tgt);
      G.world.updateShadow(tgt, 24 * zoom);
    };
  }
})();
