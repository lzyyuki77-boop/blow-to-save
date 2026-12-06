// BLOW TO SAVE - main web page
// The NLS reading room (LiDAR point cloud) is on fire. Eight real broadsides are burning in it.
// Turn the knob to aim at one, blow into the tube to put its fire out. 40 seconds, you can't save all.
//
// Files this page reads:
//   data/room.js          the reading room point cloud (room.ply packed by ply_to_js.py). If missing, a stand-in room is drawn.
//   data/fires.js         optional: 8 fire positions picked in CloudCompare (same coordinates as room.ply)
//   data/cards.js         the 1,687 cleaned broadsides + topic shares (made by make_data_js.py)
//   images/<id>.jpg       card thumbnails

// Works by double-clicking index.html: three.js and all data are loaded as plain <script> files.
(async function () {

// ===================== 1. Settings: change these after play-testing =====================
const CFG = {
  roundSeconds: 40,
  fires: 8,
  igniteWithin: 3,         // all fires catch within the first 3 s, so the visitor has to choose
  startHeat: [0.3, 0.5],   // how big a fire is when it lights up (0..1)
  growPerSec: 0.02,        // how fast an unattended fire grows (unattended fires burn out near the end of the round)
  blowPerSec: 0.6,         // how fast blowing shrinks the aimed fire (at full strength)
  burnSeconds: 6,          // how long a card survives once its fire is at full size
  pointSize: 1.25,         // splat size: bigger = more solid surfaces, smaller = finer detail
  edlStrength: 0.4,        // depth shading: higher = stronger outlines and shadows
  view: 'dollhouse',       // 'dollhouse' = roof cut away, camera above at an angle (see all 8 fires)
                           // 'inside'    = camera standing inside the room
  paperHeight: 2.6,       // height of each floating broadside, in metres
  bloom: 1.0,              // strength of the glow around fire
  roofCut: 0.6,            // dollhouse only: hide every point above 72% of the room height
  musicVolume: 0.55,       // background music (data/music.ogg or .mp3), 0..1
  resultSeconds: 12.5,     // act II: your future broadside burns away, then the next act (blow / Enter to skip after 3 s)
  twistSeconds: 14,        // act III: the archive you never saw
  collectiveSeconds: 16,   // act IV: the history we chose to keep — each of its two pages
  finale: false,           // true = the whole room burns down before the results (switched off after tutor feedback)
  finaleSeconds: 8.5,
};

CFG.view = new URLSearchParams(location.search).get('view') || CFG.view;   // index.html?view=inside to compare

// ===================== 2. Basic three.js setup =====================
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050302);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 2000);

// ===================== 3. Load the data =====================
const cards = window.CARDS, share = window.TOPIC_SHARE;
if (!cards) { document.getElementById('overlayBody').innerHTML = '<h2>data/cards.js is missing</h2>'; return; }
const TEX = window.PAPER_TEX || {};
const playable = cards.filter(c => TEX[c.id]);                 // broadsides whose image is embedded for 3D
const byTopic = {};
for (const c of (playable.length >= 8 ? playable : cards)) (byTopic[c.topic] ||= []).push(c);

const room = loadRoom();          // { geometry, size, toWorld }
const H = room.size.y;                  // room height, used to scale everything else
{ const b = Number(new URLSearchParams(location.search).get('blow')); if (b > 0) CFG.blowPerSec = b; }   // ?blow=0.3 slower blowing (testing)
const firePositions = loadFirePositions();

// ===================== 4. The point cloud, lit and charred by the fires =====================
// All the fire light is done on the graphics card: each point checks its distance to the 8 fires.
const pointUniforms = {
  uFirePos: { value: firePositions },
  uHeat: { value: new Array(CFG.fires).fill(0) },
  uChar: { value: new Array(CFG.fires).fill(0) },
  uRadius: { value: 9.0 },
  uSize: { value: (room.geometry.userData.splat || H * (CFG.view === 'dollhouse' ? 0.0058 : 0.0045)) * CFG.pointSize },
  uBase: { value: 0.27 },   // how bright the room is without fire
  uScale: { value: 500 },
  uTime: { value: 0 },
  uFogFar: { value: Math.max(room.size.x, room.size.z) * (CFG.view === 'dollhouse' ? 2.4 : 1.1) },
  uCutY: { value: CFG.view === 'dollhouse' ? H * CFG.roofCut : 1e9 },
  // the finale: fire spreads out from every lost sheet and takes the whole room, except around the saved ones
  uSrc: { value: new Array(CFG.fires).fill(0) },     // 1 = this fire spreads in the finale
  uSafe: { value: new Array(CFG.fires).fill(0) },    // 1 = saved: the fire stops short of it
  uInferno: { value: 0 },                            // 0..1 how far the fire front has travelled
  uFront: { value: 0 },                              // brightness of the moving fire front
  uSmoulder: { value: 0 },                           // glowing embers left in the burnt room
  uSpread: { value: Math.hypot(room.size.x, room.size.z) },
};
const pointMaterial = new THREE.ShaderMaterial({
  uniforms: pointUniforms,
  vertexShader: `
    uniform vec3 uFirePos[${CFG.fires}];
    uniform float uHeat[${CFG.fires}];
    uniform float uChar[${CFG.fires}];
    uniform float uRadius, uSize, uScale, uTime, uFogFar, uCutY, uBase;
    uniform float uSrc[${CFG.fires}];
    uniform float uSafe[${CFG.fires}];
    uniform float uInferno, uFront, uSmoulder, uSpread;
    attribute vec3 color;
    varying vec3 vColor;
    void main() {
      float lum = dot(color, vec3(0.299, 0.587, 0.114));
      vec3 c = mix(vec3(lum) * vec3(0.62, 0.70, 0.82), color, 0.22) * uBase;   // cold, moonlit, almost monochrome
      float glow = 0.0, burnt = 0.0, dSrc = 1e4, dSafe = 1e4;
      for (int i = 0; i < ${CFG.fires}; i++) {
        float d = distance(position, uFirePos[i]);
        dSrc = min(dSrc, mix(1e4, d, uSrc[i]));
        dSafe = min(dSafe, mix(1e4, d, uSafe[i]));
        float near = 1.0 - smoothstep(0.0, uRadius, d);
        glow += uHeat[i] * near * near;
        burnt = max(burnt, uChar[i] * (1.0 - smoothstep(0.0, uRadius * 0.8, d)));
      }
      float flicker = 0.85 + 0.15 * sin(uTime * 13.0 + position.x * 4.0 + position.z * 3.0);
      vec3 warm = color * vec3(1.6, 0.95, 0.55) + vec3(0.25, 0.08, 0.0);          // what firelight does to a surface
      c = mix(c, warm, clamp(glow * 1.1, 0.0, 1.0)) + vec3(1.0, 0.42, 0.12) * glow * glow * 0.9 * flicker;
      c = mix(c, vec3(0.035, 0.028, 0.024), clamp(burnt, 0.0, 1.0) * 0.92);   // charred
      if (uInferno > 0.0) {                                                     // the finale
        float R = uInferno * uSpread;
        float wobble = 0.8 * sin(position.x * 1.3 + uTime * 2.0) + 0.6 * sin(position.z * 1.7 - uTime * 1.6) + 0.5 * sin(position.y * 3.0);
        float dm = dSrc + wobble;
        float safe = 1.0 - smoothstep(2.2, 3.6, dSafe);                         // a pocket of air around each saved sheet
        float behind = (1.0 - smoothstep(R - 2.5, R, dm)) * (1.0 - safe);
        float front = exp(-pow((dm - R) / 1.1, 2.0)) * uFront * (1.0 - safe);
        float hot = (1.0 - smoothstep(0.0, 4.0, R - dm)) * behind * uFront;     // just behind the front: still burning
        c = mix(c, vec3(0.045, 0.034, 0.028) + color * 0.035, behind * 0.93);    // black, scorched, but still readable
        c += vec3(0.12, 0.03, 0.006) * behind * uSmoulder * (0.75 + 0.25 * sin(uTime * 0.9 + position.x * 0.4));   // dull red heat left in the ruins
        c += vec3(1.8, 0.55, 0.12) * hot * flicker + vec3(3.2, 1.25, 0.35) * front * flicker;
        float s = fract(sin(dot(floor(position * 5.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        c += vec3(1.3, 0.28, 0.04) * step(0.982, s) * behind * uSmoulder * (0.35 + 0.65 * sin(uTime * (1.2 + s * 2.0) + s * 60.0));   // embers in the ash
        c += vec3(0.06, 0.12, 0.26) * safe * (1.0 - safe) * 4.0 * uInferno;    // faint cold rim where the fire stopped
      }
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      if (position.y > uCutY) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }   // roof cut away
      gl_PointSize = clamp(uSize * uScale / -mv.z, 1.0, 10.0);
      float fog = 1.0 - smoothstep(uFogFar * 0.3, uFogFar, -mv.z);      // far points fade into the dark
      vColor = c * (0.2 + 0.8 * fog);
    }`,
  fragmentShader: `
    varying vec3 vColor;
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;           // round, slightly soft splats instead of square dots
      float r2 = dot(p, p);
      if (r2 > 1.0) discard;
      gl_FragColor = vec4(vColor * (1.0 - 0.18 * r2), 1.0);
    }`,
});
const roomPts = new THREE.Points(room.geometry, pointMaterial); scene.add(roomPts);
window.__bts_roomVis = v => { roomPts.visible = v; };   // recording hook
const fxScene = new THREE.Scene();      // flames are drawn after the lighting pass

// ===================== 4b. Eye-Dome Lighting: shades the cloud by depth so it reads as surfaces =====================
// The point cloud is drawn into an off-screen image with a depth buffer; a second pass darkens pixels
// that sit behind their neighbours. Edges, corners and shelves get outlines, like CloudCompare's EDL view.
const rt = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4) });
const edlMat = new THREE.ShaderMaterial({
  uniforms: { tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uTexel: { value: new THREE.Vector2() },
              uNear: { value: camera.near }, uFar: { value: camera.far }, uStrength: { value: CFG.edlStrength }, uRadius: { value: 1.2 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tColor, tDepth; uniform vec2 uTexel; uniform float uNear, uFar, uStrength, uRadius;
    varying vec2 vUv;
    float lin(float d) { float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
    void main() {
      float d0 = texture2D(tDepth, vUv).r;
      if (d0 >= 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      float l0 = log2(lin(d0)), sum = 0.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7853982;
        vec2 o = vec2(cos(a), sin(a)) * uRadius * uTexel;
        float d = texture2D(tDepth, vUv + o).r;
        float l = d >= 1.0 ? l0 + 4.0 : log2(lin(d));
        sum += max(0.0, l0 - l);
      }
      float shade = exp(-sum * 300.0 * uStrength / 8.0 * 0.01 * 40.0);
      gl_FragColor = vec4(texture2D(tColor, vUv).rgb * shade, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});
// ===================== 4c. Film look: HDR buffer -> bloom -> grade, vignette, grain, letterbox =====================
const HDR = { type: THREE.HalfFloatType };
const rtA = new THREE.WebGLRenderTarget(4, 4, HDR);                     // EDL result + paper + flames
const rtB = [new THREE.WebGLRenderTarget(4, 4, HDR), new THREE.WebGLRenderTarget(4, 4, HDR)];   // 1/2 res bloom
const rtC = [new THREE.WebGLRenderTarget(4, 4, HDR), new THREE.WebGLRenderTarget(4, 4, HDR)];   // 1/4 res bloom
const quadVS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const brightMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
  fragmentShader: `uniform sampler2D t; varying vec2 vUv;
    void main() { vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.55, 1.4, l), 1.0); }` });
const blurMat = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, d: { value: new THREE.Vector2() } }, vertexShader: quadVS, depthTest: false, depthWrite: false,
  fragmentShader: `uniform sampler2D t; uniform vec2 d; varying vec2 vUv;
    void main() { vec3 s = texture2D(t, vUv).rgb * 0.227;
      s += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316;
      s += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.070;
      gl_FragColor = vec4(s, 1.0); }` });
// Smoke: big woodcut silhouettes drawn on a small 2D canvas, rising slowly; the final pass shows them
// only where the room is black, and keeps them away from the text panels.
const smokeCanvas = document.createElement('canvas'), sctx = smokeCanvas.getContext('2d');
smokeCanvas.width = 480; smokeCanvas.height = 270;
const smokeTex = new THREE.CanvasTexture(smokeCanvas);
smokeTex.minFilter = THREE.LinearFilter; smokeTex.magFilter = THREE.LinearFilter;
const smokeImg = {};
for (const [k, src] of Object.entries(window.SILHOUETTE_PNG || {})) { const im = new Image(); im.src = src; smokeImg[k] = im; }
const wisps = [];
function smokeKeywords() {
  const k = fires.filter(f => f.status === 'burning' || f.status === 'waiting').map(f => f.card.keyword);
  return k.length ? k : ['SONG', 'MURDER', 'SHIPWRECK', 'ROYALTY', 'EXECUTION', 'FIRE', 'WAR', 'LOVE'];
}
let smokeFocus = null;                     // silhouette of the sheet being aimed at, during a round
function newWisp(w, first) {
  const ks = smokeKeywords(), name = smokeFocus || (window.silhouetteName ? silhouetteName(ks[Math.floor(Math.random() * ks.length)]) : 'bell');
  w.old = null; w.mix = 1;
  const H = smokeCanvas.height, W = smokeCanvas.width, size = H * (0.32 + Math.random() * 0.22);
  Object.assign(w, { img: smokeImg[name], size, x: Math.random() * W, y0: H + size * 0.6, dur: 26 + Math.random() * 16,
    t: first ? Math.random() * 30 : 0, rot: (Math.random() - .5) * 0.5, spin: (Math.random() - .5) * 0.25, sway: (Math.random() - .5) * W * 0.12, ph: Math.random() * 6 });
}
function drawSmoke(dt) {
  if (!wisps.length) for (let i = 0; i < 7; i++) { const w = {}; newWisp(w, true); wisps.push(w); }
  const aimed = state === 'play' && fires[hudInput.aim] ? silhouetteName(fires[hudInput.aim].card.keyword) : null;
  if (aimed !== smokeFocus) {                // switch every wisp to the new sheet's silhouette, cross-fading
    smokeFocus = aimed;
    for (const w of wisps) {
      const name = smokeFocus || silhouetteName(smokeKeywords()[Math.floor(Math.random() * smokeKeywords().length)]);
      if (smokeImg[name] !== w.img) { w.old = w.img; w.img = smokeImg[name]; w.mix = 0; }
    }
  }
  const W = smokeCanvas.width, H = smokeCanvas.height;
  sctx.clearRect(0, 0, W, H);
  for (const w of wisps) {
    w.t += dt;
    const k = w.t / w.dur;
    if (k >= 1) { newWisp(w, false); continue; }
    if (!w.img || !w.img.complete) continue;
    const y = w.y0 - k * (H + w.size * 1.4), x = w.x + Math.sin(w.t * 0.25 + w.ph) * w.sway * 0.5 + w.sway * k;
    sctx.save();
    sctx.globalAlpha = Math.sin(Math.PI * k) * 0.9;
    sctx.filter = `blur(${(1 + 5 * k).toFixed(1)}px)`;
    sctx.translate(x, y); sctx.rotate(w.rot + w.spin * k); const sc = 1 + 0.35 * k; sctx.scale(sc, sc);
    w.mix = Math.min(1, (w.mix ?? 1) + dt * 1.6);
    const base = sctx.globalAlpha;
    if (w.old && w.mix < 1) { sctx.globalAlpha = base * (1 - w.mix); sctx.drawImage(w.old, -w.size / 2, -w.size / 2, w.size, w.size); }
    sctx.globalAlpha = base * w.mix;
    sctx.drawImage(w.img, -w.size / 2, -w.size / 2, w.size, w.size);
    sctx.restore();
  }
  smokeTex.needsUpdate = true;
}
const finalMat = new THREE.ShaderMaterial({
  uniforms: { tScene: { value: rtA.texture }, tB1: { value: rtB[0].texture }, tB2: { value: rtC[0].texture },
              uTime: { value: 0 }, uBloom: { value: CFG.bloom }, uRes: { value: new THREE.Vector2() }, uBar: { value: 0.085 }, uFlash: { value: 0 },
              tSmoke: { value: smokeTex }, uSmoke: { value: 0.16 }, uRightCut: { value: 0 }, uCenterCut: { value: 1 } },
  vertexShader: quadVS, depthTest: false, depthWrite: false,
  fragmentShader: `uniform sampler2D tScene, tB1, tB2, tSmoke; uniform float uTime, uBloom, uBar, uFlash, uSmoke, uRightCut, uCenterCut; uniform vec2 uRes; varying vec2 vUv;
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tScene, vUv).rgb + (texture2D(tB1, vUv).rgb * 0.8 + texture2D(tB2, vUv).rgb * 1.1) * uBloom;
      // smoke only where the frame is (nearly) black, clear of the detail column and the centre text
      float dark = 1.0 - smoothstep(0.004, 0.05, dot(c, vec3(0.299, 0.587, 0.114)));
      float ui = 1.0 - uRightCut * smoothstep(0.56, 0.63, vUv.x);
      ui *= mix(1.0, smoothstep(0.22, 0.48, length((vUv - 0.5) * vec2(1.5, 1.0))), uCenterCut);
      float smoke = texture2D(tSmoke, vUv).a * dark * ui * uSmoke;
      c = aces(c * (1.15 + uFlash * 2.5) + vec3(0.9, 0.38, 0.1) * uFlash * 0.35);   // flashover
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c += vec3(-0.01, 0.006, 0.018) * (1.0 - l) * (1.0 - l);                 // teal in the shadows
      c *= vec3(1.03, 1.0, 0.96);                                              // warm highlights
      vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
      c *= smoothstep(1.25, 0.25, length(q));                                  // vignette
      c += vec3(0.86, 0.76, 0.64) * smoke;                                     // drifting silhouettes
      c += (hash(vUv * uRes + fract(uTime) * 91.0) - 0.5) * 0.035;            // film grain
      if (vUv.y < uBar || vUv.y > 1.0 - uBar) c = vec3(0.0);                  // cinema bars
      gl_FragColor = vec4(c, 1.0);
    }` });
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMat);
const quadScene = new THREE.Scene(); quadScene.add(quad);
function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, edlCam); }
const edlScene = new THREE.Scene();
edlScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edlMat));
const edlCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

// ===================== 5. Flames: small glowing particles rising from each fire =====================
const PER_FIRE = 160;
const flameGeo = new THREE.BufferGeometry();
const flamePos = new Float32Array(CFG.fires * PER_FIRE * 3);
const flameCol = new Float32Array(CFG.fires * PER_FIRE * 3);
flameGeo.setAttribute('position', new THREE.BufferAttribute(flamePos, 3));
flameGeo.setAttribute('color', new THREE.BufferAttribute(flameCol, 3));
const particles = [];
for (let i = 0; i < CFG.fires * PER_FIRE; i++) particles.push({ fire: Math.floor(i / PER_FIRE), life: Math.random(), x: 0, y: 0, z: 0, vx: 0, vz: 0 });
const flameMat = new THREE.PointsMaterial({
  size: 0.9, map: makeGlowTexture(), vertexColors: true, transparent: true,
  depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
});
fxScene.add(new THREE.Points(flameGeo, flameMat));

function updateFlames(dt) {
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i], heat = pointUniforms.uHeat.value[p.fire];
    p.life += dt * (0.9 + Math.random() * 0.6);
    if (p.life >= 1) {                                    // respawn at the base of the fire
      const base = firePositions[p.fire], spread = 0.5 * (0.4 + heat);
      p.life = 0; p.x = base.x + (Math.random() - .5) * spread; p.y = base.y; p.z = base.z + (Math.random() - .5) * spread;
      p.vx = (Math.random() - .5) * 0.25; p.vz = (Math.random() - .5) * 0.25;
    }
    p.y += dt * (1.2 + 2.2 * heat) * (1.0 - p.life * 0.5); p.x += p.vx * dt - (p.x - firePositions[p.fire].x) * dt * 1.5; p.z += p.vz * dt - (p.z - firePositions[p.fire].z) * dt * 1.5;
    const visible = Math.random() < heat * 1.4 ? 1 : 0;   // bigger fire = more particles
    const a = (1 - p.life) * heat * visible;
    flamePos.set([p.x, p.y, p.z], i * 3);
    flameCol.set([1.7 * a, (0.75 - p.life * 0.55) * a, 0.18 * (1 - p.life) * (1 - p.life) * a], i * 3);   // > 1 = glows
  }
  flameGeo.attributes.position.needsUpdate = true;
  flameGeo.attributes.color.needsUpdate = true;
}

// ===================== 5b. The broadsides themselves, floating above their fires =====================
// Each one is a sheet of paper in the room. As its fire grows it chars and burns away from the bottom,
// with a glowing edge. The one you aim at gets a gold frame and comes forward.
const paperMat = (tex) => new THREE.ShaderMaterial({
  uniforms: { map: { value: tex }, uBurn: { value: 0 }, uHeat: { value: 0 }, uSel: { value: 0 }, uSaved: { value: 0 },
              uLit: { value: 0 }, uTime: { value: 0 }, uSeed: { value: Math.random() * 10 } },
  transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D map; uniform float uBurn, uHeat, uSel, uSaved, uLit, uTime, uSeed; varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
    void main() {
      float field = 0.55 * fbm(vUv * vec2(3.0, 5.0) + uSeed) + 0.45 * vUv.y;           // bottom burns first
      float t = uBurn * 1.15 - 0.08;
      if (field < t) discard;                                                          // burnt away
      vec3 ink = texture2D(map, vUv).rgb;
      float l = dot(ink, vec3(0.299, 0.587, 0.114));
      vec3 paper = mix(vec3(0.20, 0.14, 0.09), vec3(0.95, 0.86, 0.68), smoothstep(0.15, 0.85, l));   // old paper + ink
      float lit = 0.30 + 0.35 * uLit + uHeat * 0.42 * (0.35 + 0.65 * (1.0 - vUv.y)) * (0.9 + 0.1 * sin(uTime * 17.0 + vUv.x * 9.0));
      vec3 c = paper * lit * mix(vec3(0.75, 0.82, 0.95), vec3(1.25, 0.92, 0.65), clamp(uHeat + uLit * 0.5, 0.0, 1.0));
      float d = field - t;
      c = mix(vec3(0.05, 0.03, 0.02), c, smoothstep(0.0, 0.09, d));                    // charred band
      c += vec3(4.0, 1.4, 0.3) * (1.0 - smoothstep(0.0, 0.025, d)) * step(0.001, uBurn); // glowing burning edge
      float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
      c += vec3(1.6, 1.15, 0.5) * uSel * (1.0 - smoothstep(0.0, 0.018, e));             // gold frame on the aimed sheet
      c += vec3(0.7, 0.9, 1.3) * uSaved * (1.0 - smoothstep(0.0, 0.03, e)) * (0.8 + 0.2 * sin(uTime * 3.0));
      gl_FragColor = vec4(c, 1.0);
    }`,
});
const papers = [];
for (let i = 0; i < CFG.fires; i++) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), paperMat(null));
  m.visible = false; m.userData.scale = 1; fxScene.add(m); papers.push(m);
}
const texCache = {};
function paperTexture(card, mesh) {
  const url = TEX[card.id];
  if (!url) return;
  if (texCache[card.id]) { setTex(texCache[card.id]); return; }
  const img = new Image();
  img.onload = () => { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; texCache[card.id] = t; setTex(t); };
  img.src = url;
  function setTex(t) { mesh.material.uniforms.map.value = t; mesh.userData.aspect = t.image.width / t.image.height; }
}

// Embers: sparks drifting up out of every fire, plus ash from sheets that are lost
const EMBERS = 3200;
const emGeo = new THREE.BufferGeometry(), emPos = new Float32Array(EMBERS * 3), emCol = new Float32Array(EMBERS * 3);
emGeo.setAttribute('position', new THREE.BufferAttribute(emPos, 3)); emGeo.setAttribute('color', new THREE.BufferAttribute(emCol, 3));
const embers = Array.from({ length: EMBERS }, () => ({ life: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, ttl: 1, ash: false }));
let emNext = 0;
function spawnEmber(x, y, z, burst) {
  const e = embers[emNext]; emNext = (emNext + 1) % EMBERS;
  e.x = x; e.y = y; e.z = z; e.life = 0; e.ttl = 1.5 + Math.random() * 2.5; e.ash = false;
  e.vx = (Math.random() - .5) * (burst ? 3 : 0.6); e.vz = (Math.random() - .5) * (burst ? 3 : 0.6); e.vy = 1 + Math.random() * (burst ? 4 : 2);
}
function spawnAsh(x, y, z) {                       // grey flakes drifting down after the fire
  const e = embers[emNext]; emNext = (emNext + 1) % EMBERS;
  e.x = x; e.y = y; e.z = z; e.life = 0; e.ttl = 4 + Math.random() * 4; e.ash = true;
  e.vx = (Math.random() - .5) * 0.4; e.vz = (Math.random() - .5) * 0.4; e.vy = -0.25 - Math.random() * 0.35;
}
fxScene.add(new THREE.Points(emGeo, new THREE.PointsMaterial({ size: 0.12, map: makeGlowTexture(), vertexColors: true, transparent: true,
  depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending })));
function updateEmbers(dt, t) {
  for (let i = 0; i < CFG.fires; i++) {
    const heat = pointUniforms.uHeat.value[i], p = firePositions[i];
    if (Math.random() < heat * dt * 40) spawnEmber(p.x + (Math.random() - .5), p.y + 0.3, p.z + (Math.random() - .5), false);
  }
  for (let i = 0; i < EMBERS; i++) {
    const e = embers[i]; e.life += dt / e.ttl;
    if (e.life >= 1) { emPos[i * 3 + 1] = -9999; continue; }
    e.vx += Math.sin(t * 2 + i) * dt * 0.8; e.vz += Math.cos(t * 1.7 + i) * dt * 0.8; e.vy -= dt * (e.ash ? 0 : 0.15);
    e.x += e.vx * dt; e.y += e.vy * dt; e.z += e.vz * dt;
    if (e.ash) { const g = Math.sin(Math.PI * e.life) * 0.22; emPos.set([e.x, e.y, e.z], i * 3); emCol.set([g, g * 0.92, g * 0.85], i * 3); continue; }
    const a = (1 - e.life) * (0.6 + 0.4 * Math.sin(t * 20 + i));
    emPos.set([e.x, e.y, e.z], i * 3); emCol.set([3.0 * a, 1.1 * a, 0.25 * a], i * 3);
  }
  emGeo.attributes.position.needsUpdate = true; emGeo.attributes.color.needsUpdate = true;
}

function updatePapers(dt, t, aim) {
  papers.forEach((m, i) => {
    const f = fires[i];
    if (!f || state === 'intro' || state === 'twist') { m.visible = false; return; }
    const u = m.material.uniforms, sel = state === 'play' && i === aim;
    m.visible = !(f.status === 'lost' && u.uBurn.value >= 1);
    const waitFlare = state === 'finale' && stateTime < (f.flareAt || 0);
    if (f.status === 'lost' && u.uBurn.value < 1 && !waitFlare) {          // finish burning, throw ash
      u.uBurn.value = Math.min(1, u.uBurn.value + dt * (state === 'finale' ? 0.55 : 0.8));
      if (state === 'finale') for (let k = 0; k < 4; k++) spawnEmber(m.position.x + (Math.random() - .5) * 1.8, m.position.y + (Math.random() - .5) * CFG.paperHeight, m.position.z, true);
      if (Math.random() < 0.6) spawnEmber(m.position.x + (Math.random() - .5) * 1.5, m.position.y - CFG.paperHeight * 0.3, m.position.z, true);
    } else if (f.status !== 'lost') {
      u.uBurn.value = f.status === 'saved' ? u.uBurn.value : Math.max(u.uBurn.value, Math.min(0.95, f.heat * 0.3 + f.burn * 0.65));
    }
    u.uHeat.value = f.status === 'burning' ? f.heat : (state === 'finale' && f.status === 'lost' ? 1 : 0);
    u.uSaved.value += ((f.status === 'saved' ? (state === 'finale' ? 1.8 : 1) : 0) - u.uSaved.value) * Math.min(1, dt * 3);
    u.uSel.value += ((sel ? 1 : 0) - u.uSel.value) * Math.min(1, dt * 8);
    u.uLit.value = f.status === 'waiting' ? 0 : 0.5;
    u.uTime.value = t;
    const target = sel ? 1.3 : 1.0; m.userData.scale += (target - m.userData.scale) * Math.min(1, dt * 6);
    const hgt = CFG.paperHeight * m.userData.scale, asp = m.userData.aspect || 0.62;
    m.scale.set(hgt * asp, hgt, 1);
    const p = firePositions[i];
    const lift = f.status === 'saved' ? Math.min(1.5, (u.uSaved.value) * 1.5) : 0;
    m.position.set(p.x, p.y + 0.9 + hgt / 2 + lift + Math.sin(t * 0.9 + i * 1.7) * 0.08, p.z);
    m.quaternion.copy(camera.quaternion);                                   // always face the viewer
    m.renderOrder = sel ? 10 : 1;
  });
}

// ===================== 6. The game =====================
let state = 'intro';           // intro -> play -> result -> twist -> intro
let stateTime = 0, roundTime = 0, blowHold = 0;
let fires = [];                // one per card: { card, heat, burn, char, status, igniteAt }
const cardsEl = document.getElementById('cards');
const labelsEl = document.getElementById('labels');
const overlay = document.getElementById('overlay');
const overlayBody = document.getElementById('overlayBody');
const timerEl = document.getElementById('timer');

// Pick n cards in the same topic mix as the whole collection, so we don't hand-pick "interesting" ones
function drawCards(n) {
  const picked = [];
  const usedIds = new Set();
  while (picked.length < n) {
    // 1. Choose a topic: a topic that makes up 42% of the collection is chosen 42% of the time
    let r = Math.random();
    let topic = 'Other';
    for (const t in share) {
      r = r - share[t];
      if (r <= 0) {
        topic = t;
        break;
      }
    }
    // 2. Choose a random card from that topic, but never the same card twice
    const pool = byTopic[topic] || cards;
    const card = pool[Math.floor(Math.random() * pool.length)];
    if (!usedIds.has(card.id)) {
      usedIds.add(card.id);
      picked.push(card);
    }
  }
  return picked;
}

let roundStats = { aimSwitches: 0, lastAim: null, blowArduino: 0, blowKeyboard: 0 };
let introLeaving = -1;              // seconds since the title started dispersing (-1 = not leaving)
function startRound() {
  const picked = drawCards(CFG.fires);
  const order = [...Array(CFG.fires).keys()].sort(() => Math.random() - .5);   // random lighting order
  fires = picked.map((card, i) => ({
    card, heat: 0, burn: 0, char: 0, status: 'waiting',
    igniteAt: (order[i] / (CFG.fires - 1)) * CFG.igniteWithin, order: order[i] + 1,
  }));
  roundStats = { aimSwitches: 0, lastAim: null, blowArduino: 0, blowKeyboard: 0 };
  fires.forEach((f, i) => { const u = papers[i].material.uniforms; u.uBurn.value = 0; u.uSaved.value = 0; u.uSel.value = 0; papers[i].userData.scale = 1; paperTexture(f.card, papers[i]); });
  if (false) cardsEl.innerHTML = fires.map((f, i) => `
    <div class="card cold" id="card${i}">
      <img src="${f.card.image}" onerror="this.style.display='none'">
      <div class="num">${i + 1}</div>
      <div class="flame"></div><div class="heat"></div>
      <div class="meta"><b>${escapeHtml(f.card.title)}</b><i>${f.card.year}${f.card.date_uncertain ? '?' : ''} · ${f.card.topic}</i></div>
      <div class="stamp"></div>
    </div>`).join('');
  labelsEl.innerHTML = fires.map((f, i) => `<div class="fireLabel" id="lab${i}">${i + 1}</div>`).join('');
  roundTime = 0;
  setState('play');
}

function updateGame(dt, input) {
  roundTime += dt;
  if (roundStats.lastAim !== null && input.aim !== roundStats.lastAim) roundStats.aimSwitches++;
  roundStats.lastAim = input.aim;
  if (input.blowing) { if (BlowInput.state.source === 'arduino') roundStats.blowArduino += dt; else roundStats.blowKeyboard += dt; }
  for (let i = 0; i < fires.length; i++) {
    const f = fires[i];
    if (f.status === 'waiting' && roundTime >= f.igniteAt) {
      f.status = 'burning'; f.heat = rand(...CFG.startHeat);
    }
    if (f.status === 'burning') {
      if (i === input.aim && input.blowing) {
        f.heat -= dt * CFG.blowPerSec * (0.5 + 0.5 * input.strength);
        if (f.heat <= 0) { f.heat = 0; f.status = 'saved'; f.savedAt = roundTime; }
      } else {
        f.heat = Math.min(1, f.heat + dt * CFG.growPerSec);
      }
      if (f.heat >= 1) f.burn += dt / CFG.burnSeconds;
      if (f.burn >= 1) { f.status = 'lost'; }
      f.char = Math.min(0.6, f.char + dt * f.heat * 0.03);  // the room slowly scorches
    }
    if (f.status === 'lost') { f.heat = Math.max(0, f.heat - dt * 0.4); f.char = Math.min(1, f.char + dt * 0.7); }
  }
  const left = Math.max(0, CFG.roundSeconds - roundTime);
  timerEl.textContent = Math.ceil(left);
  timerEl.classList.toggle('low', left < 10);
  if (left <= 0) endRound();
}

function endRound() {
  for (const f of fires) {
    if (f.status !== 'saved') { f.status = 'lost'; f.flareAt = Math.random() * 0.9; }
  }
  saveLog();
  cardsEl.style.display = 'none'; labelsEl.innerHTML = '';
  if (CFG.finale) { setState('finale'); return; }
  showResults();
  setState('result');
}

// ===================== 6b. The finale: the room burns down =====================
// Fire runs out from every lost sheet across the whole reading room, leaves it black and smouldering,
// and stops short of the sheets you saved, which hang on in the dark.
const finaleEl = document.getElementById('finale');
const ease = k => k * k * (3 - 2 * k);
function startFinale() {
  const saved = fires.filter(f => f.status === 'saved').length, lost = fires.length - saved;
  finaleEl.innerHTML = `<p class="f1">${lost === 0 ? 'Not one sheet burned.' : lost === fires.length ? 'All ' + lost + ' burned.' : lost + ' burned.'}</p>
    <p class="f2">${saved === 0 ? 'Nothing survived the fire.' : saved === 1 ? 'One survived.' : saved + ' survived.'}</p>`;
  finaleEl.className = '';
  for (let i = 0; i < CFG.fires; i++) {
    const f = fires[i];
    pointUniforms.uSrc.value[i] = f && f.status !== 'saved' ? 1 : 0;
    pointUniforms.uSafe.value[i] = f && f.status === 'saved' ? 1 : 0;
  }
  if (lost > 0) playInferno(); else fadeMusic(musicOn ? CFG.musicVolume : 0, 1);
}
function updateFinale(dt) {
  const T = stateTime, anyLost = fires.some(f => f.status !== 'saved');
  const spread = anyLost ? ease(Math.min(1, T / 3.4)) : 0;
  pointUniforms.uInferno.value = spread > 0 ? Math.max(0.0001, spread) : 0;
  pointUniforms.uFront.value = anyLost ? Math.min(1, T * 4) * (1 - Math.max(0, Math.min(1, (T - 3.0) / 1.6))) : 0;
  pointUniforms.uSmoulder.value = Math.min(1, Math.max(0, (T - 1.0) / 2.5));
  finalMat.uniforms.uFlash.value = anyLost ? Math.max(0, 1 - Math.abs(T - 0.25) / 0.25) * 0.55 + Math.max(0, 1 - T / 3) * 0.12 : 0;
  finalMat.uniforms.uBloom.value = CFG.bloom * (1 + 1.3 * pointUniforms.uFront.value);
  // sparks thrown up along the fire front, then ash falling once it has passed
  const R = pointUniforms.uInferno.value * pointUniforms.uSpread.value;
  const src = fires.map((f, i) => f.status !== 'saved' ? firePositions[i] : null).filter(Boolean);
  if (src.length && pointUniforms.uFront.value > 0.05) {
    for (let k = 0; k < 26; k++) {
      const p = src[Math.floor(Math.random() * src.length)], a = Math.random() * Math.PI * 2, r = R * (0.75 + Math.random() * 0.3);
      spawnEmber(p.x + Math.cos(a) * r, p.y - 0.6 + Math.random() * 3.5, p.z + Math.sin(a) * r, true);
    }
  }
  if (src.length && T > 2.5) for (let k = 0; k < 6; k++) {
    const p = src[Math.floor(Math.random() * src.length)];
    spawnAsh(p.x + (Math.random() - .5) * 24, p.y + 4 + Math.random() * 4, p.z + (Math.random() - .5) * 24);
  }
  for (const f of fires) if (f.status !== 'saved') { f.heat = T < 2.6 ? 1 : Math.max(0, 1 - (T - 2.6) / 1.5); f.char = 1; }
  finaleEl.classList.toggle('l1', T > 3.6);
  finaleEl.classList.toggle('l2', T > 4.9);
}
function endFinale() {
  finaleEl.className = 'out';
  finalMat.uniforms.uFlash.value = 0; finalMat.uniforms.uBloom.value = CFG.bloom; pointUniforms.uFront.value = 0;
  fadeMusic(musicOn ? CFG.musicVolume : 0, 3);
  showResults();
  setState('result');
}

// A roar, a deep thud and crackling, made on the spot with Web Audio (no sound files needed)
let audioCtx = null;
function getAudio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } }
  if (audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function playInferno() {
  if (!musicOn) return;
  const ac = getAudio(); if (!ac) return;
  fadeMusic(0.08, 0.5);
  const t0 = ac.currentTime + 0.02, sr = ac.sampleRate, len = Math.floor(sr * 8);
  const out = ac.createGain(); out.gain.value = 0.9; out.connect(ac.destination);
  // roar: brown noise through a lowpass that opens up and closes again
  const roarBuf = ac.createBuffer(1, len, sr), r = roarBuf.getChannelData(0);
  let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; r[i] = last * 3.2; }
  const roar = ac.createBufferSource(); roar.buffer = roarBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
  lp.frequency.setValueAtTime(180, t0); lp.frequency.exponentialRampToValueAtTime(1600, t0 + 1.0); lp.frequency.exponentialRampToValueAtTime(260, t0 + 6.5);
  const rg = ac.createGain(); rg.gain.setValueAtTime(0.0001, t0); rg.gain.exponentialRampToValueAtTime(1.0, t0 + 0.5);
  rg.gain.setValueAtTime(1.0, t0 + 2.4); rg.gain.exponentialRampToValueAtTime(0.25, t0 + 4.5); rg.gain.exponentialRampToValueAtTime(0.0001, t0 + 7.8);
  roar.connect(lp).connect(rg).connect(out); roar.start(t0); roar.stop(t0 + 8);
  // crackle: sparse sharp clicks, busiest while the fire runs
  const crBuf = ac.createBuffer(1, len, sr), c = crBuf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const tt = i / sr, busy = tt < 3 ? 1 : Math.max(0.1, 1 - (tt - 3) / 4);
    if (Math.random() < 0.0009 * busy) { const a = (0.3 + Math.random() * 0.7) * (Math.random() < 0.5 ? -1 : 1), n = 40 + Math.floor(Math.random() * 200);
      for (let k = 0; k < n && i + k < len; k++) c[i + k] += a * Math.exp(-k / (n / 5)) * (Math.random() * 2 - 1); }
  }
  const cr = ac.createBufferSource(); cr.buffer = crBuf;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  const cg = ac.createGain(); cg.gain.value = 0.55;
  cr.connect(hp).connect(cg).connect(out); cr.start(t0); cr.stop(t0 + 8);
  // thud at the moment of the flashover
  const o = ac.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(75, t0); o.frequency.exponentialRampToValueAtTime(28, t0 + 1.4);
  const og = ac.createGain(); og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(1.1, t0 + 0.04); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
  o.connect(og).connect(out); o.start(t0); o.stop(t0 + 2);
}

// ===================== 7. Screens =====================
function showIntro() {
  cardsEl.style.display = 'none'; labelsEl.innerHTML = ''; timerEl.textContent = CFG.roundSeconds;
  overlayBody.innerHTML = `
    <h1 class="burnt" id="bigTitle">The library is on fire.</h1>
    <p>Eight broadsides from the National Library of Scotland are burning in its reading room.
       Turn the knob to choose one. Blow into the tube to put its fire out.</p>
    <p class="big">You have ${CFG.roundSeconds} seconds. You cannot save them all.</p>
    <div class="hint">BLOW TO BEGIN · OR PRESS ENTER</div>`;
  if (window.TitleFX) TitleFX.enter(document.getElementById('bigTitle'));
}

// ===================== After a round: four acts =====================
// II  The Becoming    – the player becomes a speculative broadside of 2126, which then starts to burn
// III The Revelation  – the archive you never saw (our own cleaning decided what could enter the game)
// IV  Collective memory – every round on this screen, added up: dataset vs shown vs rescued
const GROUP = {
  'Crime & execution': 'drama', 'Disaster & strange events': 'drama',
  'Songs & everyday life': 'nostalgia',
  'Politics & government': 'minister', 'War & military': 'minister',
  'Religion & morality': 'other', 'Other': 'other',
};
const GROUP_LABEL = { drama: 'Crime & disaster', nostalgia: 'Everyday life & songs', minister: 'Politics & war', other: 'Religion & other' };
const PERSONA = {
  headline: { name: 'The Headline Hunter', portrait: 'drama', l1: 'Made history impossible to ignore.', l2: 'Ordinary life failed to make the headlines.',
    legacyTitle: 'Scotland: A Nation of Drama', legacy: 'Future generations may believe that extraordinary tragedies defined Scottish life.' },
  ballad: { name: 'The Ballad Keeper', portrait: 'nostalgia', l1: 'Made ordinary lives extraordinary.', l2: 'The past has never looked so peaceful.',
    legacyTitle: 'Scotland: The Good Old Days', legacy: 'Future generations may long for a golden age of songs and sweethearts that perhaps never existed.' },
  monument: { name: 'The Monument Maker', portrait: 'minister', l1: 'Made history monumental.', l2: 'The people are awaiting documentation.',
    legacyTitle: 'Scotland: A Nation of Great Men', legacy: 'Museums fill with proclamations and battles, yet cannot say how ordinary people lived.' },
  archivist: { name: 'The Impossible Archivist', portrait: 'collector', l1: 'Tried to preserve a world.', l2: 'Was only given a fragment.',
    legacyTitle: 'Scotland: A Complete Archive?', legacy: 'The archive proudly calls its collection complete, without knowing which histories never arrived.' },
  insufficient: { name: 'Insufficient Evidence', portrait: 'empty', l1: 'Too little survived to tell.', l2: 'The archive cannot say who you were.',
    legacyTitle: 'Scotland: An Empty Shelf', legacy: 'Almost nothing from this round reached 2126. Future historians will have to guess.' },
};
const PERSONA_ORDER = ['headline', 'ballad', 'monument', 'archivist', 'insufficient'];
const GROUP_PERSONA = { drama: 'headline', nostalgia: 'ballad', minister: 'monument' };

// Decide a player's persona from which groups of topics they saved.   cards: [{ topic, saved }]
function personaOf(cards) {
  // 1. For each group, count the cards shown and the cards saved
  const shown = {};
  const kept = {};
  let savedTotal = 0;
  for (const c of cards) {
    const g = GROUP[c.topic] || 'other';
    shown[g] = (shown[g] || 0) + 1;
    kept[g] = kept[g] || 0;
    if (c.saved) {
      kept[g] = kept[g] + 1;
      savedTotal = savedTotal + 1;
    }
  }

  // 2. Fewer than 2 saves is not enough evidence for a persona
  if (savedTotal < 2) return 'insufficient';
  const overallRate = savedTotal / cards.length;

  // 3. Find the group the player saved most often compared with their overall rate.
  //    Groups that never appeared do not count; a group shown only once counts for less.
  let best = null;
  let bestLean = -1;
  for (const g of ['drama', 'nostalgia', 'minister']) {
    if (!kept[g]) continue;
    let lean = kept[g] / shown[g] - overallRate;
    if (shown[g] < 2) lean = lean * 0.6;
    if (lean > bestLean) {
      bestLean = lean;
      best = g;
    }
  }

  // 4. Saved from 3 or more groups, or no clear favourite: the even-handed archivist
  let groupsSaved = 0;
  for (const g in kept) {
    if (kept[g] > 0) groupsSaved = groupsSaved + 1;
  }
  if (groupsSaved >= 3 || best === null || bestLean < 0.15) return 'archivist';
  return GROUP_PERSONA[best];
}

let personaBurn = window.makePaperBurn ? makePaperBurn(null, [0.06, 0.2], 0.5) : null;   // made at load so the shader is ready before it is needed
function showResults(list) {
  const F = list || fires;   // list: [{ card: { topic }, status }] lets the end screen be previewed
  const cards = F.map(f => ({ topic: f.card.topic, saved: f.status === 'saved' }));
  const key = personaOf(cards), P = PERSONA[key];
  const saved = F.filter(f => f.status === 'saved');
  const shown = {}, kept = {};
  for (const f of F) { const g = GROUP[f.card.topic] || 'other'; shown[g] = (shown[g] || 0) + 1; if (f.status === 'saved') kept[g] = (kept[g] || 0) + 1; }
  const rows = ['drama', 'nostalgia', 'minister', 'other'].filter(g => shown[g]).map(g => {
    const share = saved.length ? (kept[g] || 0) / saved.length : 0;
    return `<div class="fbrow"><span>${GROUP_LABEL[g]}</span><b>${Math.round(share * 100)}%</b><i>saved ${kept[g] || 0} of ${shown[g]} shown</i></div>`;
  }).join('');
  overlayBody.innerHTML = `
    <div class="fbwrap">
      <div class="fb" id="fbSheet">
        <div class="fbtop"><span>The Future Archive · Est. 2126</span><span>Your legacy</span></div>
        <p class="fbcong">Congratulations. You are now history.</p>
        <h1 class="fbname">${P.name}</h1>
        <p class="fbsub">A remarkable account of an individual from 2026</p>
        <div class="fbrule"></div>
        <div class="fbbody">
          <figure>${window.personaPortrait ? personaPortrait(P.portrait) : ''}<figcaption>Fig. 1 — An anonymous rescuer</figcaption></figure>
          <div class="fbev">
            <p class="fbk">Surviving evidence</p>
            <p class="fbbig">${saved.length} / ${F.length}<span>broadsides rescued</span></p>
            ${rows}
            <p class="fbmeta">Recorded behaviour: ${CFG.roundSeconds} seconds<br>Original intentions: <b>Unknown</b></p>
          </div>
        </div>
        <div class="fbrule"></div>
        <p class="fbk">Your legacy in 2126</p>
        <h2 class="fblegacy">${P.legacyTitle}</h2>
        <p class="fbtext">${P.legacy}</p>
        <p class="fblines">${P.l1} <b>${P.l2}</b></p>
        <div class="fbstamp">Preservation value: unknown</div>
        <p class="fbfoot">Speculative broadside · Not an NLS record</p>
      </div>
      <p class="fbask">Would anyone save your story?</p>
    </div>`;
  // a little later, this broadside starts to burn, and nothing can be done about it
  if (window.makePaperBurn) { if (!personaBurn) personaBurn = makePaperBurn(null, [0.06, 0.2], 0.5); personaBurn.attach(document.getElementById('fbSheet')); personaBurn.set(0, 0); }
}
function updateResultBurn() {
  if (state !== 'result' || !personaBurn) return;
  const t = stateTime;
  personaBurn.set(Math.min(1.25, Math.max(0, (t - 1.6) * 0.17)), t > 1.6 && t < 9.5 ? 1 : 0);   // burns away completely by ~9 s
  const wrap = overlayBody.querySelector('.fbwrap');
  if (wrap) {
    wrap.classList.toggle('asking', t > 3.5);
    if (t > 8.6 && !wrap.classList.contains('ashed')) {      // the sheet is gone: the question drifts to the middle
      const fb = wrap.querySelector('.fb'), ask = wrap.querySelector('.fbask');
      if (fb && ask) ask.style.transform = `translateY(${-(fb.offsetHeight / 2 + 22)}px)`;
      wrap.classList.add('ashed');
    }
  }
}

// ACT III — the archive you never saw: the numbers are our own pipeline's
function showTwist() {
  if (personaBurn) personaBurn.detach();
  fires = [];                      // the room calms down behind the last message
  overlayBody.innerHTML = `
    <div class="never">
      <p class="pk">THE ARCHIVE YOU NEVER SAW</p>
      <div class="nnums"><div><b>1,726</b><span>records processed</span></div><div><b>1,687</b><span>playable records</span></div><div><b>8</b><span>your choices</span></div></div>
      <h1>Every broadside you saw had already been digitised.</h1>
      <p><b>39 records never entered our game</b> — not because they lacked value, but because they lacked the data our system required.</p>
      <h2>Who decided what you could save?</h2>
    </div>
    <div class="hint">BLOW OR PRESS ENTER</div>`;
}

// ACT IV — every round on this screen, added up, shown three ways:
// 01 scatter (exposure vs rescue rate), 02 concentric rings (dataset / shown / rescued), 03 one cameo per round
const GROUP_COLOR = { drama: '#d95926', nostalgia: '#c98500', minister: '#3987e5', other: '#199e70' };   // validated, dark surface
const RING_ORDER = ['drama', 'minister', 'nostalgia', 'other'];
const RING_LABEL = { drama: 'Crime & disaster', minister: 'Politics & war', nostalgia: 'Songs & daily life', other: 'Religion & other' };
const RING_SHORT = { drama: 'crime & disaster', minister: 'politics & war', nostalgia: 'songs & daily life', other: 'religion & other' };        // ring order keeps orange and yellow apart
const PERSONA_COLOR = { headline: '#d95926', ballad: '#c98500', monument: '#3987e5', archivist: '#e6dccf', insufficient: null };
const SHORT = { 'Songs & everyday life': 'Songs', 'Crime & execution': 'Crime', 'Politics & government': 'Politics', 'Other': 'Other',
  'War & military': 'War', 'Disaster & strange events': 'Disaster', 'Religion & morality': 'Religion' };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function wilson(k, n) {
  if (!n) return [0, 1];
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

// 01 — scatter: how often a topic was shown (x) vs how often it was rescued once shown (y)
function chartScatter(topics, seen, kept, overall) {
  const W = 380, H = 250, L = 34, R = 14, T = 14, B = 34;
  const maxN = Math.max(4, ...topics.map(t => seen[t] || 0));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(s => s * 4 >= maxN) || 1000;
  const niceMax = Math.ceil(maxN / step) * step;
  const X = n => L + (n / niceMax) * (W - L - R), Y = r => T + (1 - r) * (H - T - B);
  const maxK = Math.max(1, ...topics.map(t => kept[t] || 0));
  let g = '';
  for (const v of [0, .25, .5, .75, 1]) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${L - 6}" y="${Y(v) + 3.5}" class="tick" text-anchor="end">${v * 100}%</text>`;
  for (let v = 0; v <= niceMax + 1e-9; v += step) g += `<text x="${X(v)}" y="${H - B + 15}" class="tick" text-anchor="middle">${v}</text>`;
  g += `<text x="${(L + W - R) / 2}" y="${H - 3}" class="axis" text-anchor="middle">times shown →</text>`;
  if (overall > 0) {
  g += `<line x1="${L}" x2="${W - R}" y1="${Y(overall)}" y2="${Y(overall)}" class="avg"/>`;
  const avgUp = Y(overall) > T + 30;
  g += `<text x="${W - R}" y="${Y(overall) + (avgUp ? -6 : 13)}" class="avgl" text-anchor="end">average ${Math.round(overall * 100)}% · above = favoured</text>`;
  }
  const pts = topics.filter(t => seen[t]).map(t => {
    const n = seen[t], k = kept[t] || 0, r = k / n, [lo, hi] = wilson(k, n);
    return { t, n, k, r, lo, hi, x: X(n), y: Y(r), rad: 5 + 9 * Math.sqrt(k / maxK), c: GROUP_COLOR[GROUP[t] || 'other'] };
  }).sort((a, b) => b.rad - a.rad);
  for (const p of pts) g += `<line x1="${p.x}" x2="${p.x}" y1="${Y(p.hi)}" y2="${Y(p.lo)}" class="ci"/>`;
  if (!pts.some(p => p.k)) g += `<text x="${(L + W - R) / 2}" y="${T + (H - T - B) * .42}" class="empty" text-anchor="middle">No story has been rescued yet.</text>`;
  const boxes = [];                                    // simple label de-collision
  const free = (x0, x1, y) => boxes.every(b => x1 < b[0] || x0 > b[1] || Math.abs(y - b[2]) > 11);
  for (const p of pts) {
    g += `<g class="pt"><circle cx="${p.x}" cy="${p.y}" r="${p.rad}" fill="${p.c}"/><title>${esc(p.t)}: rescued ${p.k} of ${p.n} shown (${Math.round(p.r * 100)}%, 95% CI ${Math.round(p.lo * 100)}–${Math.round(p.hi * 100)}%)</title></g>`;
    const name = SHORT[p.t] || p.t, wd = name.length * 6.2 + 2;
    let placed = null;
    for (const dy of [0, -13, 13, -26, 26, -39, 39]) for (const right of (p.x < W - 80 ? [true, false] : [false, true])) {
      if (placed) break;
      const x0 = right ? p.x + p.rad + 4 : p.x - p.rad - 4 - wd, y = p.y + dy;
      if (y < T + 4 || y > H - B + 2) continue;
      if (free(x0, x0 + wd, y)) placed = { x0, y, right };
    }
    if (!placed) placed = { x0: p.x + p.rad + 4, y: p.y, right: true };
    boxes.push([placed.x0, placed.x0 + wd, placed.y]);
    if (placed.y !== p.y) g += `<line x1="${p.x}" y1="${p.y}" x2="${placed.right ? placed.x0 - 1 : placed.x0 + wd + 1}" y2="${placed.y}" class="leader"/>`;
    g += `<text x="${placed.right ? placed.x0 : placed.x0 + wd}" y="${placed.y + 3.5}" class="lab" text-anchor="${placed.right ? 'start' : 'end'}">${name}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" class="viz">${g}</svg>
    <p class="cread">Higher = rescued more often once shown. Bubble size = documents rescued; whiskers = 95% range, wide when a topic was rarely shown.</p>`;
}

// 02 — concentric rings: outer = whole dataset, middle = what players were shown, inner = what they rescued
function chartRings(dG, sG, rG, rescued) {
  const S = 250, cx = S / 2, cy = S / 2;
  const rings = [{ k: 'Dataset', src: dG, r: 112, w: 20 }, { k: 'Shown', src: sG, r: 86, w: 20 }, { k: 'Rescued', src: rG, r: 58, w: 24, empty: !rescued }];
  const arc = (r, a0, a1) => {
    const p = a => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
  };
  let g = '';
  for (const ring of rings) {
    if (ring.empty) { g += `<circle cx="${cx}" cy="${cy}" r="${ring.r}" class="emptyring" stroke-width="${ring.w}"/>`; continue; }
    const GAP = 0.9; let a = GAP / 2;               // an opening at the top carries the ring names
    for (const gk of RING_ORDER) {
      const v = ring.src[gk] || 0; if (v <= 0) continue;
      const a1 = a + v * (Math.PI * 2 - GAP), gap = 0.012;
      g += `<path d="${arc(ring.r, a + gap, a1 - gap)}" stroke="${GROUP_COLOR[gk]}" stroke-width="${ring.w}" fill="none"><title>${ring.k} · ${RING_LABEL[gk]}: ${(v * 100).toFixed(1)}%</title></path>`;
      a = a1;
    }
  }
  // ring names on the empty top-left gap line
  g += rings.map(r => `<text x="${cx}" y="${cy - r.r + 3.5}" class="rname" text-anchor="middle">${r.k}</text>`).join('');
  // biggest change, dataset → rescued, in the middle
  let big = null, d = 0;
  if (rescued) for (const gk of RING_ORDER) { const x = (rG[gk] || 0) - (dG[gk] || 0); if (Math.abs(x) > Math.abs(d)) { d = x; big = gk; } }
  g += big ? `<text x="${cx}" y="${cy - 2}" class="mid" text-anchor="middle">${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 100))}</text><text x="${cx}" y="${cy + 13}" class="midl" text-anchor="middle">pts ${RING_SHORT[big].split(' ')[0]}</text>`
    : `<text x="${cx}" y="${cy + 4}" class="midl" text-anchor="middle">nothing rescued yet</text>`;
  const legend = RING_ORDER.map(gk => {
    const a = dG[gk] || 0, b = rG[gk] || 0, up = b - a;
    return `<div class="lg"><i style="background:${GROUP_COLOR[gk]}"></i><span>${RING_LABEL[gk]}</span><em>${Math.round(a * 100)}% → <b>${rescued ? Math.round(b * 100) + '%' : '–'}</b></em><u class="${up > .02 ? 'up' : up < -.02 ? 'dn' : ''}">${!rescued ? '' : up > .02 ? '▲' : up < -.02 ? '▼' : '·'}</u></div>`;
  }).join('');
  return `<div class="ringwrap"><svg viewBox="0 0 ${S} ${S}" class="viz ring">${g}</svg><div class="legend">${legend}<p class="cread">Share of each kind of story, dataset → rescued. Outer ring is the archive; the inner ring is what we kept.</p></div></div>`;
}

// 03 — one cameo per round, grouped by who that player became
// 03 — a raised ring of who we became, with one little paper-cut figure per player standing on it
const RING3D_COLOR = { headline: '#d95926', ballad: '#c98500', monument: '#3987e5', archivist: '#d8c6a0', insufficient: '#6f655b' };
function shadeHex(hex, f) {             // f < 1 darker, > 1 lighter (towards parchment)
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255];
  const to = f < 1 ? [18, 12, 8] : [245, 236, 220], t = f < 1 ? 1 - f : f - 1;
  return '#' + c.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
const FIGURES = [
  // gentleman in a top hat and frock coat
  '<rect x="-3.6" y="-35" width="7.2" height="7.5" rx=".6"/><rect x="-6" y="-28.2" width="12" height="1.8" rx=".9"/><circle cx="0" cy="-23" r="4"/><path d="M-5.4 -18.5 Q0 -20.5 5.4 -18.5 L6.6 -6.5 L3.1 -6.5 L2.6 0 L.7 0 L0 -6.8 L-.7 0 L-2.6 0 L-3.1 -6.5 L-6.6 -6.5 Z"/>',
  // woman in a bonnet and long skirt
  '<path d="M-5.4 -21 Q-6 -30.5 0 -30.8 Q6 -30.5 5.4 -21 Q3 -24 0 -24 Q-3 -24 -5.4 -21 Z"/><circle cx="0" cy="-22.6" r="3.8"/><path d="M-3.4 -18.6 Q0 -19.8 3.4 -18.6 L3 -12.5 L8.6 0 L-8.6 0 L-3 -12.5 Z"/>',
  // worker in a flat cap
  '<path d="M-4.8 -25.4 Q0 -30 4.8 -25.4 L6.6 -24.6 L-4.8 -24.4 Z"/><circle cx="0" cy="-22.4" r="3.8"/><path d="M-5 -18 Q0 -19.6 5 -18 L5.6 -9 L3 -9 L2.8 0 L.6 0 L0 -9 L-.6 0 L-2.8 0 L-3 -9 L-5.6 -9 Z"/>',
];

function chartRing3D(log, pc) {
  // a stepped ring: each persona is a block whose height grows with how many players became it
  const W = 720, Ro = 196, Ri = 110, k = 0.47, hMin = 14, hMax = 104, cx = 360, cy = 62 + hMax + Ro * k, H = Math.round(cy + Ro * k + 34);
  const plays = log.length, last = plays ? personaOf(log[plays - 1].cards) : null;
  const keys = PERSONA_ORDER.filter(p => pc[p]);
  if (!plays) return `<svg viewBox="0 0 ${W} ${H}" class="viz ring3d"><ellipse cx="${cx}" cy="${cy}" rx="${Ro}" ry="${Ro * k}" fill="none" stroke="rgba(245,239,230,.15)" stroke-dasharray="4 5"/><text x="${cx}" y="${cy + 5}" class="empty" text-anchor="middle">Nobody has played yet.</text></svg>`;
  const maxN = Math.max(...keys.map(p => pc[p]));
  const P = (r, a, z = 0) => [cx + r * Math.cos(a), cy + r * k * Math.sin(a) - z];
  const poly = arr => 'M' + arr.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L') + 'Z';
  const arcPts = (r, a0, a1, z) => { const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 0.03)); const o = []; for (let i = 0; i <= n; i++) o.push(P(r, a0 + (a1 - a0) * i / n, z)); return o; };
  let a = Math.PI * 0.62;
  const segs = keys.map(p => { const span = (pc[p] / plays) * Math.PI * 2, s = { p, a0: a, a1: a + span, h: hMin + (hMax - hMin) * Math.sqrt(pc[p] / maxN) }; a += span; return s; });
  const faces = [];                       // painter's list: draw far (small sin) first
  const add = (d, svg) => faces.push({ d, svg });
  const STEP = 0.045;
  for (const s of segs) {
    const c = RING3D_COLOR[s.p], top = c, outer = shadeHex(c, 0.64), inner = shadeHex(c, 0.42);
    const n = Math.max(1, Math.ceil((s.a1 - s.a0) / STEP));
    for (let i = 0; i < n; i++) {
      const e = 0.006, b0 = s.a0 + (s.a1 - s.a0) * i / n - (i ? e : 0), b1 = s.a0 + (s.a1 - s.a0) * (i + 1) / n + (i < n - 1 ? e : 0), mid = (b0 + b1) / 2, sn = Math.sin(mid);
      let g = '';
      if (sn < 0) g += `<path d="${poly([...arcPts(Ri, b0, b1, s.h), ...arcPts(Ri, b1, b0, 0)])}" fill="${inner}"/>`;
      if (sn > 0) {
        const lit = 0.55 + 0.45 * Math.max(0, Math.cos(mid - Math.PI * 0.45));     // a soft light from the front-left
        g += `<path d="${poly([...arcPts(Ro, b0, b1, s.h), ...arcPts(Ro, b1, b0, 0)])}" fill="${shadeHex(c, 0.42 + 0.3 * lit)}"/>`;
      }
      g += `<path d="${poly([...arcPts(Ro, b0, b1, s.h), ...arcPts(Ri, b1, b0, s.h)])}" fill="${top}"/>`;
      add(sn, g);
    }
    // outline along the top edges and the front-bottom edge
    add(Math.sin((s.a0 + s.a1) / 2) + 0.002, '');
    s.topEdge = `<path d="M${arcPts(Ro, s.a0, s.a1, s.h).map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L')}" class="rim"/>`;
  }
  // end faces between neighbouring blocks: only the part of the taller block above the shorter one shows
  for (let i = 0; i < segs.length && segs.length > 1; i++) {
    const A = segs[i], B = segs[(i + 1) % segs.length], th = A.a1, cos = Math.cos(th);
    const tall = A.h > B.h ? A : B, lo = Math.min(A.h, B.h), facingPlus = tall === A;
    if (Math.abs(A.h - B.h) < 0.5) { add(Math.sin(th) + 0.001, `<path d="M${P(Ri, th, A.h).join(',')}L${P(Ro, th, A.h).join(',')}" class="seam"/>`); continue; }
    const visible = facingPlus ? cos > 0 : cos < 0;
    if (!visible) continue;
    const f = shadeHex(RING3D_COLOR[tall.p], 0.5);
    add(Math.sin(th) + 0.001, `<path d="${poly([P(Ri, th, lo), P(Ro, th, lo), P(Ro, th, tall.h), P(Ri, th, tall.h)])}" fill="${f}" stroke="rgba(20,14,10,.6)" stroke-width="1"/>`);
  }
  // figures stand on their block's top, sorted in with the faces
  const rows = plays > 34 ? 2 : 1;
  let lastFig = null;
  for (const s of segs) {
    const n = pc[s.p], per = Math.ceil(n / rows);
    for (let i = 0; i < n; i++) {
      const row = rows === 2 ? i % 2 : 0, j = rows === 2 ? Math.floor(i / 2) : i;
      const ang = s.a0 + (s.a1 - s.a0) * (0.06 + 0.88 * (j + 0.5) / per);
      const r = rows === 2 ? (row ? Ri + (Ro - Ri) * 0.3 : Ri + (Ro - Ri) * 0.72) : (Ri + Ro) / 2;
      const [x, y] = P(r, ang, s.h), sc = 1.3 + 0.32 * ((Math.sin(ang) + 1) / 2), isLast = s.p === last && i === n - 1;
      if (isLast) lastFig = { x, y, sc };
      add(Math.sin(ang) + 0.03, `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${sc.toFixed(2)})" class="fig${isLast ? ' last' : ''}"><ellipse cx="0" cy="0" rx="7" ry="2.4" class="fsh"/>${isLast ? '<ellipse cx="0" cy="-17" rx="12" ry="22" class="halo"/>' : ''}${FIGURES[(i * 7 + s.p.length) % 3]}</g>`);
    }
  }
  faces.sort((p, q) => p.d - q.d);
  // labels: from the top outer edge of each block, out to the side
  const labels = segs.map(s => { const mid = (s.a0 + s.a1) / 2, [ax, ay] = P(Ro, mid, s.h); return { s, right: Math.cos(mid) >= 0, ax, ay, y: ay }; });
  for (const side of [true, false]) {
    const L = labels.filter(l => l.right === side).sort((p, q) => p.y - q.y);
    L.forEach(l => { if (l.y < 50) l.y = 50; });
    for (let i = 1; i < L.length; i++) if (L[i].y - L[i - 1].y < 84) L[i].y = L[i - 1].y + 84;
    const over = L.length ? L[L.length - 1].y - (H - 44) : 0;
    if (over > 0) L.forEach(l => l.y -= over);
  }
  let lab = '';
  for (const l of labels) {
    const p = l.s.p, n = pc[p], pct = Math.round(n / plays * 100), c = RING3D_COLOR[p];
    const tx = l.right ? W - 4 : 4, ex = l.right ? cx + Ro + 14 : cx - Ro - 14, anc = l.right ? 'end' : 'start';
    lab += `<polyline points="${l.ax.toFixed(1)},${l.ay.toFixed(1)} ${ex},${l.y} ${tx},${l.y}" class="lead"/><circle cx="${l.ax.toFixed(1)}" cy="${l.ay.toFixed(1)}" r="2.6" class="leadDot"/>`;
    lab += `<text x="${tx}" y="${l.y - 10}" class="rpct" text-anchor="${anc}" fill="${p === 'insufficient' ? '#a89786' : shadeHex(c, 1.12)}">${pct}%</text>`;
    lab += `<text x="${tx}" y="${l.y + 17}" class="rnm" text-anchor="${anc}">${PERSONA[p].name.replace('The ', '')}</text>`;
    lab += `<text x="${tx}" y="${l.y + 33}" class="rct" text-anchor="${anc}">${n} player${n === 1 ? '' : 's'}</text>`;
  }
  const youTag = lastFig ? `<text x="${lastFig.x.toFixed(1)}" y="${(lastFig.y - 46 * lastFig.sc).toFixed(1)}" class="you" text-anchor="middle">latest</text>` : '';
  const missing = PERSONA_ORDER.filter(p => !pc[p] && p !== 'insufficient').map(p => PERSONA[p].name.replace('The ', ''));
  return `<svg viewBox="0 0 ${W} ${H}" class="viz ring3d">
    <ellipse cx="${cx}" cy="${cy + 12}" rx="${Ro + 30}" ry="${(Ro + 30) * k}" class="ground"/>
    ${faces.map(f => f.svg).join('')}${segs.map(s => s.topEdge).join('')}
    ${youTag}${lab}
  </svg>
  <p class="cread">Each figure is one player who stood here; the taller the block, the more of us became it. The haloed figure played last.${missing.length ? ` Not yet seen: ${missing.join(', ')}.` : ''}</p>`;
}

function chartCameos(log, pc) {
  const plays = log.length, last = plays ? personaOf(log[plays - 1].cards) : null;
  const cap = 24;                                   // per row; beyond that one cameo stands for several rounds
  const per = Math.max(1, Math.ceil(Math.max(0, ...PERSONA_ORDER.map(k => pc[k] || 0)) / cap));
  return PERSONA_ORDER.map(k => {
    const n = pc[k] || 0, m = Math.ceil(n / per), col = PERSONA_COLOR[k];
    let icons = '';
    for (let i = 0; i < m; i++) {
      const isLast = k === last && i === m - 1;
      icons += `<svg viewBox="0 0 10 13" class="cam${isLast ? ' last' : ''}"><ellipse cx="5" cy="6.5" rx="4.2" ry="5.6" ${col ? `fill="${col}"` : 'fill="none" stroke="#8f8478" stroke-width="1" stroke-dasharray="1.6 1.2"'}/>${col ? '<path d="M3.4 10.6c0-1.6.8-2.4 1.6-2.6-.9-.4-1.3-1.2-1.2-2.1.1-1 .9-1.7 1.8-1.6.9.1 1.4.9 1.3 1.8l.6.9-.6.2c0 .6-.3 1-.8 1.2.8.4 1.4 1.1 1.4 2.2z" fill="rgba(20,16,13,.55)"/>' : ''}</svg>`;
    }
    return `<div class="crow2"><span class="pn">${PERSONA[k].name.replace('The ', '')}</span><span class="cams">${icons || '<i class="none">—</i>'}</span><b>${n}</b><em>${plays ? Math.round(n / plays * 100) : 0}%</em></div>`;
  }).join('') + `<p class="cread">Each cameo is one round${per > 1 ? ` (≈${per} rounds)` : ''}. The ringed one is the latest player.</p>`;
}

function collectiveData() {
  const log = readLog(), seen = {}, kept = {}, pc = {};
  let shownN = 0, rescued = 0;
  for (const round of log) {
    const p = personaOf(round.cards); pc[p] = (pc[p] || 0) + 1;
    for (const c of round.cards) { shownN++; seen[c.topic] = (seen[c.topic] || 0) + 1; if (c.saved) { rescued++; kept[c.topic] = (kept[c.topic] || 0) + 1; } }
  }
  const share = window.TOPIC_SHARE || {};
  const topics = Object.keys(share).sort((a, b) => share[b] - share[a]);
  const toGroups = (src, total) => { const o = {}; if (!total) return o; for (const t in src) { const g = GROUP[t] || 'other'; o[g] = (o[g] || 0) + src[t] / total; } return o; };
  return { log, seen, kept, pc, shownN, rescued, topics, dG: toGroups(share, 1), sG: toGroups(seen, shownN), rG: toGroups(kept, rescued) };
}

// ACT IV, page 1 — the numbers: which stories survive, and how the mix changed
function showCollective() {
  const D = collectiveData();
  overlayBody.innerHTML = `
    <div class="collective cpage">
      <p class="pk">BLOW TO SAVE · LIVING ARCHIVE · 1 / 2</p>
      <h1 class="cname">The History We Chose to Keep</h1>
      <p class="csub">A collective archive shaped by every breath.</p>
      <div class="cstats"><div><b>${D.log.length}</b><span>rounds played</span></div><div><b>${D.shownN}</b><span>documents shown</span></div><div><b>${D.rescued}</b><span>documents rescued</span></div></div>
      <div class="cgrid2">
        <section class="cpanel"><p class="pk">01 / Which stories survive?</p>${chartScatter(D.topics, D.seen, D.kept, D.shownN ? D.rescued / D.shownN : 0)}</section>
        <section class="cpanel"><p class="pk">02 / How have we reshaped history?</p>${chartRings(D.dG, D.sG, D.rG, D.rescued)}</section>
      </div>
    </div>
    <div class="hint">BLOW OR PRESS ENTER</div>`;
  fitPage();
}

// on a smaller screen or projector resolution, shrink the whole page so nothing is cut off
function fitPage() {
  overlayBody.style.zoom = 1;
  const r = overlayBody.getBoundingClientRect(), h = Math.max(r.height, overlayBody.scrollHeight), w = Math.max(r.width, overlayBody.scrollWidth, ...[...overlayBody.children].map(c => c.scrollWidth));
  const z = Math.min(1, innerHeight * 0.95 / h, innerWidth * 0.96 / w);
  overlayBody.style.zoom = z < 1 ? z.toFixed(3) : '';
}
addEventListener('resize', () => { if (state === 'collective' || state === 'collective2') fitPage(); });

// ACT IV, page 2 — who we became, and the history that came out of it, filed away as a dossier
function showCollective2() {
  const D = collectiveData();
  let lead = null, ratio = 0;
  for (const g of ['drama', 'nostalgia', 'minister']) { const q = (D.rG[g] || 0) / (D.dG[g] || 1); if (q > ratio) { ratio = q; lead = g; } }
  const unfinished = D.log.length < 10 || ratio < 1.2;
  const C = unfinished ? { t: 'An Unfinished History', x: 'Too few rounds, or no clear pattern yet. The archive is still being written.', icons: ['scroll', 'bell', 'scroll'] }
    : lead === 'drama' ? { t: 'A Nation of Drama', x: 'According to the surviving archive, Scotland appears to have had a rather dramatic past. Or perhaps drama was simply what survived.', icons: ['dagger', 'gallows', 'flames'] }
    : lead === 'nostalgia' ? { t: 'The Good Old Days', x: 'According to the surviving archive, Scotland was a land of songs and sweethearts. Or perhaps that was simply what we kept.', icons: ['notes', 'heart', 'tankard'] }
    : { t: 'A Nation of Great Men', x: 'According to the surviving archive, Scotland’s past was made of kings, elections and wars. The people are awaiting documentation.', icons: ['crown', 'swords', 'scroll'] };
  const S = window.SILHOUETTES || {};
  const icon = k => `<svg viewBox="0 0 100 100" fill="currentColor">${S[k] || ''}</svg>`;
  // rescued documents per group, for the accession receipt
  const keptG = {}; for (const t in D.kept) { const g = GROUP[t] || 'other'; keptG[g] = (keptG[g] || 0) + D.kept[t]; }
  const rItems = RING_ORDER.map(g => `<div><span>${RING_LABEL[g]}</span><b>${keptG[g] || 0}</b></div>`).join('');
  const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  overlayBody.innerHTML = `
    <div class="collective cpage c2">
      <div class="c2left">
        <p class="pk">BLOW TO SAVE · LIVING ARCHIVE · 2 / 2</p>
        <h1 class="cname">Who We Became</h1>
        <p class="csub">Every player leaves a trace. Together, those traces become history.</p>
        <section class="cpanel"><p class="pk">03 / Who did we become?</p>${chartRing3D(D.log, D.pc)}</section>
        <p class="cfoot">Does history reflect what mattered, or what mattered to those who saved it?</p>
      </div>
      <div class="dossier">
        <div class="dfolder"><span class="dtab">File 2126 · Collective</span>
          <div class="dlabel"><small>The Future Archive</small><b>Box 01</b><i>Scotland, as remembered</i></div>
          <svg class="dtie" viewBox="0 0 60 130"><circle cx="30" cy="22" r="17"/><circle cx="30" cy="22" r="4" class="h"/><circle cx="30" cy="98" r="17"/><circle cx="30" cy="98" r="4" class="h"/><path d="M30 22 C 58 40, 2 80, 30 98 C 50 112, 12 124, 40 130" class="s"/></svg>
        </div>
        <div class="dsheet">
          <div class="dframe">
            <p class="dk">The Collective Broadside · 2126</p>
            <div class="dicons">${C.icons.map(icon).join('')}</div>
            <h2>${C.t}</h2>
            <div class="dorn">❦</div>
            <p class="dx">${C.x}</p>
            <p class="dimp">Compiled from ${D.log.length} round${D.log.length === 1 ? '' : 's'} · ${D.rescued} rescued documents<br><em>Printed by breath, in a burning library. Edinburgh, 2026.</em></p>
          </div>
        </div>
        <div class="dtape t1"></div><div class="dtape t2"></div>
        <svg class="dclip" viewBox="0 0 30 90"><path d="M9 70 V16 a6 6 0 0 1 12 0 V74 a9 9 0 0 1 -18 0 V22"/></svg>
        <svg class="dbinder" viewBox="0 0 70 90"><path d="M8 40 L62 40 L56 78 L14 78 Z" class="b"/><path d="M8 40 L62 40 L60 46 L10 46 Z" class="hl"/><path d="M18 42 C 14 18, 26 6, 35 6 C 44 6, 56 18, 52 42" class="w"/><path d="M24 42 C 22 24, 30 14, 35 14 C 40 14, 48 24, 46 42" class="w"/></svg>
        <div class="dreceipt">
          <p class="rt">Receipt</p>
          <p class="rs">Future Archive · Accessions Dept.</p>
          <div class="rh"><span>Item</span><span>Qty</span></div>
          ${rItems}
          <div class="rtot"><span>Total kept</span><b>${D.rescued}</b></div>
          <div class="rtot dim"><span>Lost to fire</span><b>${D.shownN - D.rescued}</b></div>
          <p class="rd">Date ${date}</p>
          <p class="rn">Please retain for your records.</p>
        </div>
        <div class="dtag"><span class="hole"></span><small>Evidence</small><b>${D.log.length}</b><span>rounds</span></div>
        <svg class="dstamp" viewBox="0 0 120 120"><defs><path id="dsc" d="M60 60 m-44 0 a44 44 0 1 1 88 0 a44 44 0 1 1 -88 0"/></defs>
          <circle cx="60" cy="60" r="56"/><circle cx="60" cy="60" r="34"/>
          <text><textPath href="#dsc">FUTURE ARCHIVE · ACCESSIONED · </textPath></text>
          <text x="60" y="57" text-anchor="middle" class="big">2126</text><text x="60" y="72" text-anchor="middle" class="sm">VALUE: UNKNOWN</text></svg>
      </div>
    </div>
    <div class="hint">BLOW OR PRESS ENTER TO PLAY AGAIN</div>`;
  fitPage();
}

window.__bts_burnPersona = (cards) => { setState('result'); showResults(cards.map(c => ({ card: { topic: c.topic }, status: c.saved ? 'saved' : 'lost' }))); return personaOf(cards); };   // test hook
window.__bts_previewPersona = (cards) => { overlay.classList.add('show'); showResults(cards.map(c => ({ card: { topic: c.topic }, status: c.saved ? 'saved' : 'lost' }))); if (personaBurn) personaBurn.detach(); return personaOf(cards); };   // test hook
window.__bts_fires = () => fires.map((f, i) => ({ i, status: f.status, topic: f.card.topic, heat: +(f.heat || 0).toFixed(2), level: +(f.level || 0).toFixed(2) }));   // test hook
window.__bts_state = () => ({ state, introLeaving, stateTime });
window.__bts_showCollective = (p) => setState(p === 2 ? 'collective2' : 'collective');   // test hook
const ABOUT = {
  'Crime & execution': 'Sold in the street on the day of a trial or hanging: the crime, the sentence and often the "last words" of the condemned. One of the best-selling kinds of broadside.',
  'Songs & everyday life': 'Printed song sheets sold for a penny by street sellers and shops like the Poet\'s Box. This is how most people learned new songs.',
  'Politics & government': 'Cheap sheets that spread speeches, meetings, election news and satire to people who could not afford a newspaper.',
  'War & military': 'Recruiting songs, battle news and soldiers\' farewells, read aloud and pasted up in public places.',
  'Disaster & strange events': 'The breaking news of the street: fires, shipwrecks, storms, accidents and strange sights, told for a penny.',
  'Religion & morality': 'Sermons, elegies, hymns and moral warnings, printed for readers who might own no other book.',
  'Other': 'Notices, elegies, lists and miscellany: everyday print that was pinned up, passed on and usually thrown away.',
};
// Top Trumps-style stats, so players have something to decide with
const THIS_YEAR = new Date().getFullYear();
function statRows(c) {
  const age = THIS_YEAR - c.year, u = c.unique || 0, kw = (c.keyword || 'NEWS');
  const row = (k, v, extra = '') => `<div class="st"><span class="k">${k}</span><span class="v">${v}</span>${extra}</div>`;
  return row('Age', `${c.date_uncertain ? '≈' : ''}${age}<small> years · ${c.year}</small>`)
    + row('Keyword', `<b class="kw">${escapeHtml(kw)}</b>`)
    + row('Uniqueness', `${u}<small> / 100</small>`, `<span class="ubar"><i style="width:${u}%"></i></span><span class="note">${c.kw_count > 1 ? '1 of ' + c.kw_count + ' sheets about ' + kw.toLowerCase() : 'the only sheet about ' + kw.toLowerCase()}${c.n_similar ? ' · ' + c.n_similar + ' tell a similar story' : ''}</span>`)
    + row('Value', `<span class="stars">${'★'.repeat(c.value || 1)}<span class="off">${'★'.repeat(5 - (c.value || 1))}</span></span>`, `<span class="note">Our estimate from age and uniqueness</span>`)
    + row('Place', escapeHtml(c.place || 'Unknown'));
}
let detailId = null;
function updateDetail(i, f) {
  const d = document.getElementById('detail'), c = f.card, inner = document.getElementById('dInner');
  d.className = f.status;
  if (detailId !== c.id) {
    const first = detailId === null; detailId = c.id;
    const fill = () => {
      document.getElementById('dNum').textContent = String(i + 1).padStart(2, '0');
      document.getElementById('dOf').textContent = '/ ' + String(fires.length).padStart(2, '0');
      document.getElementById('dImg').src = TEX[c.id] || c.image;
      document.getElementById('dTitle').textContent = c.title;
      const lines = (c.first_line || '').replace(/\s+/g, ' ').replace(/[….,;: ]+$/, '');
      document.getElementById('dLines').textContent = lines ? lines + '…' : '';
      document.getElementById('dLines').style.display = lines ? '' : 'none';
      document.getElementById('dStats').innerHTML = statRows(c);

      inner.classList.remove('swap');
    };
    if (first) fill(); else { inner.classList.add('swap'); clearTimeout(updateDetail.t); updateDetail.t = setTimeout(fill, 220); }
  }
  const burnt = f.status === 'lost' ? 100 : f.status === 'burning' ? Math.min(100, (f.heat * 0.3 + f.burn * 0.7) * 100) : 0;
  document.getElementById('dBurn').style.height = '0%';
  if (window.PaperBurn) {                          // the scorched edge never grows back; saving just puts the flames out
    if (f.status === 'burning' || f.status === 'lost') f.scorch = Math.max(f.scorch || 0, burnt / 100);
    PaperBurn.attach(document.getElementById('dPaper'));
    PaperBurn.set(f.status === 'waiting' ? 0 : (f.scorch || 0), f.status === 'burning' ? 0.35 + 0.65 * f.heat : 0);
  }
}

let hudInput = { blowing: false, strength: 0 };


function updateHud(aim) {
  const hud = document.getElementById('hud'); hud.classList.toggle('show', state === 'play');
  if (state !== 'play' || !fires[aim]) return;
  const f = fires[aim], left = Math.max(0, CFG.roundSeconds - roundTime);
  updateDetail(aim, f);
  document.getElementById('capNo').textContent = `No. ${aim + 1} of ${fires.length}`;
  document.getElementById('capTitle').textContent = 'Turn to choose. Blow to save.';
  document.getElementById('capMeta').textContent = 'The fire spreads while you decide';
  const st = document.getElementById('capState');
  const blowing = hudInput.blowing;
  st.textContent = f.status === 'burning' && blowing ? `Blowing… ${Math.round((1 - Math.min(1, f.heat)) * 100)}% out`
    : f.status === 'waiting' && blowing ? 'Not burning yet — aim at a fire'
    : f.status === 'saved' && blowing ? 'Already saved — turn to another'
    : { waiting: 'Not yet burning', burning: f.heat >= 1 ? 'Burning — blow!' : 'Burning', saved: 'Saved', lost: 'Lost' }[f.status];
  st.className = f.status + (blowing ? ' blowing' : '');
  // the fire meter: how big the aimed fire is; blow it down to zero to save the sheet
  const fm = document.getElementById('fireMeter'), bar = document.getElementById('fmBar'), hint = document.getElementById('fmHint');
  const rate = CFG.blowPerSec * (0.5 + 0.5 * (blowing ? hudInput.strength : 0.5));
  fm.className = f.status + (blowing && f.status === 'burning' ? ' blowing' : '');
  bar.style.width = (f.status === 'burning' ? Math.max(0.02, f.heat) : f.status === 'lost' ? 1 : 0) * 100 + '%';
  const B = window.BlowInput && BlowInput.state;
  const weak = B && B.breath > B.threshold * 0.45 && !blowing;
  hint.textContent = f.status === 'waiting' ? 'Not lit yet — turn to a burning one'
    : f.status === 'saved' ? 'Fire out — saved'
    : f.status === 'lost' ? 'Burned'
    : blowing ? `Keep blowing… about ${Math.max(0.1, f.heat / rate).toFixed(1)} s left`
    : weak ? 'Blow harder — it isn’t counting yet'
    : f.heat >= 1 ? `Full blaze! The sheet is burning — blow ~${(f.heat / rate).toFixed(1)} s`
    : `Blow steadily for about ${(f.heat / rate).toFixed(1)} s to put it out`;
  document.getElementById('timeLine').style.width = (left / CFG.roundSeconds * 100) + '%';
  document.getElementById('timeNum').textContent = Math.ceil(left);
  document.getElementById('timeNum').classList.toggle('low', left < 10);
  document.getElementById('tally').innerHTML = `<b>${fires.filter(x => x.status === 'saved').length}</b> saved &nbsp;·&nbsp; <b>${fires.filter(x => x.status === 'burning').length}</b> burning &nbsp;·&nbsp; <b>${fires.filter(x => x.status === 'lost').length}</b> lost`;
}

function setState(s) {
  state = s; stateTime = 0; blowHold = 0; overlayBody.style.zoom = '';
  overlay.classList.toggle('show', s !== 'play' && s !== 'finale');
  document.getElementById('controls').classList.toggle('endhide', ['result', 'twist', 'collective', 'collective2'].includes(s));
  if (s === 'play' && window.TitleFX) TitleFX.exit();
  if (s === 'finale') startFinale();
  if (s === 'intro') { fires = []; showIntro(); }
  if (s === 'collective') { if (personaBurn) personaBurn.detach(); showCollective(); }
  if (s === 'twist') showTwist();
  if (s === 'collective2') showCollective2();
}

// Move on from a screen: blow for 0.6 s, or press Enter
let enterPressed = false;
addEventListener('keydown', e => {
  if (e.code === 'Enter') enterPressed = true;
  if (e.code === 'KeyH') document.getElementById('controls').classList.toggle('hidden');
  if (e.code === 'KeyE') exportLog();
  if (e.code === 'KeyR' && e.shiftKey && confirmReset()) { try { localStorage.removeItem('bts_log'); } catch (err) {} }   // Shift+R: clear the collective archive
});
function wantsToAdvance(dt, input, minTime) {
  blowHold = input.blowing ? blowHold + dt : 0;
  const go = stateTime > minTime && (blowHold > 0.6 || enterPressed);
  enterPressed = false;
  return go;
}

// ===================== 8. Log every round (for the report) =====================
function saveLog() {
  const log = readLog();
  const cards = fires.map((f, i) => ({ id: f.card.id, topic: f.card.topic, year: f.card.year, saved: f.status === 'saved',
    slot: i + 1, order: f.order, igniteAt: +f.igniteAt.toFixed(2), savedAt: f.savedAt != null ? +f.savedAt.toFixed(2) : null,
    x: +firePositions[i].x.toFixed(2), z: +firePositions[i].z.toFixed(2), unique: f.card.unique || 0 }));
  const mode = roundStats.blowArduino > 0 ? 'arduino' : roundStats.blowKeyboard > 0 ? 'keyboard' : 'none';
  if (mode === 'none' && !fires.some(f => f.status === 'saved')) return;   // nobody played this round
  log.push({ time: new Date().toISOString(), persona: personaOf(cards), mode, aimSwitches: roundStats.aimSwitches, cards });
  try { localStorage.setItem('bts_log', JSON.stringify(log)); } catch (e) {}
}
function readLog() { try { return JSON.parse(localStorage.getItem('bts_log')) || []; } catch (e) { return []; } }
function topicSaveRates() {
  const log = readLog(), seen = {}, kept = {};
  for (const round of log) for (const c of round.cards) { seen[c.topic] = (seen[c.topic] || 0) + 1; kept[c.topic] = (kept[c.topic] || 0) + (c.saved ? 1 : 0); }
  const rows = Object.keys(seen).map(t => ({ topic: t, rate: kept[t] / seen[t] })).sort((a, b) => b.rate - a.rate);
  return { rounds: log.length, rows };
}

// The archive starts empty: only real rounds are saved. Shift+R empties it.
function confirmReset() { return window.confirm('Clear all saved rounds (the collective archive)?'); }
function exportLog() {             // press E: download every round as a CSV for Python
  const lines = ['round,time,persona,mode,aim_switches,slot,ignite_order,ignite_at,saved_at,x,z,id,topic,year,uniqueness,saved'];
  readLog().forEach((r, i) => r.cards.forEach(c => lines.push([i + 1, r.time, r.persona || personaOf(r.cards), r.mode || '', r.aimSwitches ?? '',
    c.slot ?? '', c.order ?? '', c.igniteAt ?? '', c.savedAt ?? '', c.x ?? '', c.z ?? '', c.id, `"${c.topic}"`, c.year, c.unique ?? '', c.saved ? 1 : 0].join(','))));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
  a.download = 'blow_to_save_log.csv'; a.click();
}

// ===================== 9. Camera: a low three-quarter view down the length of the room =====================
camera.fov = 38;
const span = Math.max(room.size.x, room.size.z);
const home = new THREE.Vector3(-room.size.x * 0.6, H * 0.62 + 7, room.size.z * 0.5 + 16);
const lookTarget = new THREE.Vector3(room.size.x * 0.12, H * 0.08, 0);
const centre = lookTarget.clone();
camera.position.copy(home);
function updateCamera(dt, aim, t) {
  let goal = centre.clone(), pos = home.clone();
  if (state === 'play' && firePositions[aim]) {
    const p = firePositions[aim].clone(); p.y += 2.2;
    goal.lerp(p, 0.45);
    pos.lerp(new THREE.Vector3(p.x - 16, p.y + 12, p.z + 20), 0.22);       // lean in towards the sheet you aim at
  } else if (state === 'finale' || (state === 'result' && CFG.finale)) {
    pos.add(home.clone().sub(centre).multiplyScalar(0.1));                // pull back to see the whole room go
    pos.y += 2;
  } else {
    goal.x += Math.sin(t * 0.1) * 4; pos.x += Math.sin(t * 0.1) * 3;      // slow drift on the title screens
  }
  pos.y += Math.sin(t * 0.37) * 0.3; pos.x += Math.sin(t * 0.23) * 0.4;  // breathing, hand-held feel
  lookTarget.lerp(goal, 1 - Math.exp(-dt * 2.2));
  camera.position.lerp(pos, 1 - Math.exp(-dt * (state === 'finale' ? 0.7 : 1.4)));
  camera.lookAt(lookTarget);
  if (state === 'finale') {                                               // the floor shakes at the flashover
    const k = Math.max(0, 1 - stateTime / 2.2) * (fires.some(f => f.status !== 'saved') ? 1 : 0);
    camera.position.x += (Math.random() - .5) * 0.5 * k; camera.position.y += (Math.random() - .5) * 0.35 * k;
  }
  const want = state === 'play' ? 0.15 : 0;                                  // make room for the detail panel
  viewShift += (want - viewShift) * Math.min(1, dt * 2.5);
  const W = innerWidth, Hh = innerHeight;
  if (Math.abs(viewShift) > 0.001) camera.setViewOffset(W, Hh, W * viewShift, 0, W, Hh); else camera.clearViewOffset();
}
let viewShift = 0;

// ===================== 9b. Background music =====================
// Browsers only allow sound after the first click or key press, so it fades in then.
const music = document.getElementById('music');
let musicOn = true, musicStarted = false;
function startMusic() {
  if (musicStarted || !musicOn) return;
  music.volume = 0;
  music.play().then(() => { musicStarted = true; fadeMusic(CFG.musicVolume, 4); }).catch(() => {});
}
function fadeMusic(to, seconds) {
  const from = music.volume, t0 = performance.now();
  clearInterval(fadeMusic.timer);
  fadeMusic.timer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
    music.volume = from + (to - from) * k;
    if (k >= 1) clearInterval(fadeMusic.timer);
  }, 50);
}
['keydown', 'pointerdown'].forEach(ev => addEventListener(ev, () => { startMusic(); getAudio(); }));
addEventListener('keydown', e => {
  if (e.code !== 'KeyM') return;
  musicOn = !musicOn;
  if (musicOn) { musicStarted = false; startMusic(); } else fadeMusic(0, 0.8);
});

// ===================== 10. Every frame =====================
const controlsStatus = document.getElementById('status');
BlowInput.init({ fires: CFG.fires, onStatus: t => controlsStatus.textContent = t });
document.getElementById('connectBtn').onclick = () => BlowInput.connect();
document.getElementById('calBtn').onclick = () => BlowInput.recalibrate();
const thr = document.getElementById('thr');
thr.value = BlowInput.state.threshold; document.getElementById('thrVal').textContent = thr.value;
thr.oninput = () => { BlowInput.setThreshold(Number(thr.value)); document.getElementById('thrVal').textContent = thr.value; };

setState('intro');
const SPEED = Number(new URLSearchParams(location.search).get('speed')) || 1;   // index.html?speed=3 to test quickly
let last = performance.now();
const tmp = new THREE.Vector3();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000) * (window.BTS_SPEED || SPEED); last = now;
  const t = now / 1000;
  stateTime += dt;
  const input = BlowInput.update(dt);

  if (state === 'intro' && introLeaving < 0 && wantsToAdvance(dt, input, 1)) {
    introLeaving = 0; if (window.TitleFX) TitleFX.exit(); overlay.classList.add('leaving');
  }
  if (state === 'intro' && introLeaving >= 0 && (introLeaving += dt / (window.BTS_SPEED || SPEED)) >= 2.8 &&
      (!window.TitleFX || !TitleFX.done || TitleFX.done() || introLeaving > 7)) {   // wait until the title has fully dispersed
    introLeaving = -1; overlay.classList.remove('leaving'); startRound();
  }
  else if (state === 'play') updateGame(dt, input);
  else if (state === 'finale') { updateFinale(dt); if (stateTime > CFG.finaleSeconds || wantsToAdvance(dt, input, 2)) endFinale(); }
  else if (state === 'result' && (wantsToAdvance(dt, input, 3) || stateTime > CFG.resultSeconds)) setState('twist');
  else if (state === 'twist' && (wantsToAdvance(dt, input, 3) || stateTime > CFG.twistSeconds)) setState('collective');
  else if (state === 'collective' && (wantsToAdvance(dt, input, 3) || stateTime > CFG.collectiveSeconds)) setState('collective2');
  else if (state === 'collective2' && (wantsToAdvance(dt, input, 3) || stateTime > CFG.collectiveSeconds)) setState('intro');

  // send the fire state to the point-cloud shader
  for (let i = 0; i < CFG.fires; i++) {
    const f = fires[i];
    // on the start screen, three fires burn quietly in the background
    pointUniforms.uHeat.value[i] = f ? f.heat : (i % 3 === 0 ? 0.35 + 0.08 * Math.sin(t * 2 + i) : 0);
    pointUniforms.uChar.value[i] = f ? f.char : 0;
  }
  if (state === 'twist' || state === 'intro') pointUniforms.uInferno.value = Math.max(0, pointUniforms.uInferno.value - dt * 0.12);   // the room comes back
  if (state === 'intro' && pointUniforms.uInferno.value === 0) pointUniforms.uSmoulder.value = 0;
  pointUniforms.uTime.value = t;
  updateFlames(dt);
  updateCamera(dt, input.aim, t);

  updatePapers(dt, t, input.aim);
  updateEmbers(dt, t);
  hudInput = input;
  updateHud(input.aim);
  // breath meter in the control strip
  const S = BlowInput.state;
  document.getElementById('meterFill').style.width = Math.min(100, S.breath / 400 * 100) + '%';
  document.getElementById('meterLine').style.left = (S.threshold / 400 * 100) + '%';
  if (+thr.value !== S.threshold && document.activeElement !== thr) { thr.value = S.threshold; document.getElementById('thrVal').textContent = S.threshold; }

  renderer.setRenderTarget(rt); renderer.render(scene, camera);              // 1. cloud -> colour + depth
  renderer.setRenderTarget(rtA); renderer.render(edlScene, edlCam);          // 2. depth shading
  renderer.autoClear = false; renderer.render(fxScene, camera); renderer.autoClear = true;   // 3. sheets, flames, embers
  brightMat.uniforms.t.value = rtA.texture; pass(brightMat, rtB[0]);         // 4. bloom: bright parts, blurred twice
  for (const [r, w] of [[rtB, 1], [rtC, 2]]) {
    if (r === rtC) { blurMat.uniforms.t.value = rtB[0].texture; blurMat.uniforms.d.value.set(0, 0); pass(blurMat, rtC[0]); }
    blurMat.uniforms.t.value = r[0].texture; blurMat.uniforms.d.value.set(w / r[0].width, 0); pass(blurMat, r[1]);
    blurMat.uniforms.t.value = r[1].texture; blurMat.uniforms.d.value.set(0, w / r[0].height); pass(blurMat, r[0]);
  }
  drawSmoke(dt);
  updateResultBurn();
  finalMat.uniforms.uRightCut.value += ((state === 'play' ? 1 : 0) - finalMat.uniforms.uRightCut.value) * Math.min(1, dt * 3);
  finalMat.uniforms.uCenterCut.value += ((state === 'play' ? 0 : 1) - finalMat.uniforms.uCenterCut.value) * Math.min(1, dt * 3);
  finalMat.uniforms.uTime.value = t; pass(finalMat, null);                    // 5. grade + vignette + grain + bars
  requestAnimationFrame(frame);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  const w = renderer.domElement.width, h = renderer.domElement.height;
  rt.setSize(w, h); edlMat.uniforms.uTexel.value.set(1 / w, 1 / h);
  rtA.setSize(w, h); rtB.forEach(r => r.setSize(w >> 1, h >> 1)); rtC.forEach(r => r.setSize(w >> 2, h >> 2));
  finalMat.uniforms.uRes.value.set(w, h);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  pointUniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
addEventListener('resize', resize); resize();
requestAnimationFrame(frame);

// ===================== 11. Loading helpers =====================
function loadRoom() {
  let geometry = null;
  try {
    if (window.ROOM_PACKED) geometry = unpackRoom(window.ROOM_PACKED);
    else if (window.ROOM_PLY_BASE64) geometry = parsePLY(base64ToBuffer(window.ROOM_PLY_BASE64));
  } catch (e) { console.warn('Could not read data/room.js:', e.message); }
  if (geometry) console.log('Loaded reading room:', geometry.attributes.position.count, 'points');
  else { console.warn('No data/room.js yet - drawing a stand-in room'); geometry = makeStandInRoom(); }
  if (!geometry.attributes.color) {
    const n = geometry.attributes.position.count;
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.6), 3));
  }
  geometry.rotateX(-Math.PI / 2);              // LiDAR is z-up, three.js is y-up
  geometry.computeBoundingBox();
  const b = geometry.boundingBox, shift = new THREE.Vector3(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  geometry.translate(shift.x, shift.y, shift.z); // centre the room, floor at height 0
  const size = new THREE.Vector3(); geometry.boundingBox.getSize(size);
  const toWorld = ([x, y, z]) => new THREE.Vector3(x, z, -y).add(shift);   // same move for fires.json points
  return { geometry, size, toWorld };
}

function loadFirePositions() {
  if (window.FIRES && window.FIRES.length >= CFG.fires)   // positions picked by hand in CloudCompare
    return window.FIRES.slice(0, CFG.fires).map(room.toWorld).sort((a, b) => a.x - b.x);
  // Otherwise pick 8 points automatically: low in the room (desk height), spread far apart
  const pos = room.geometry.attributes.position, cand = [];
  for (let i = 0; i < pos.count && cand.length < 4000; i += Math.ceil(pos.count / 40000)) {
    const v = new THREE.Vector3().fromBufferAttribute(pos, i);
    if (v.y > H * 0.06 && v.y < H * 0.25 && Math.abs(v.x) < room.size.x * 0.4 && Math.abs(v.z) < room.size.z * 0.35) cand.push(v);
  }
  const chosen = [cand[0] || new THREE.Vector3()];
  while (chosen.length < CFG.fires) {            // farthest-point sampling
    let best = null, bestD = -1;
    for (const c of cand) { const d = Math.min(...chosen.map(p => p.distanceTo(c))); if (d > bestD) { bestD = d; best = c; } }
    chosen.push(best || new THREE.Vector3());
  }
  return chosen.sort((a, b) => a.x - b.x);       // left to right = card 1 to card 8
}

// A simple stand-in reading room (floor, walls, bookshelves, a gallery, desks) until the real scan is ready
function makeStandInRoom() {
  const pts = [], cols = [], L = 32, W = 20, HT = 9;
  const add = (x, y, z, r, g, b) => { pts.push(x, y, z); cols.push(r, g, b); };
  const wood = () => [0.35 + Math.random() * .1, 0.22 + Math.random() * .06, 0.12];
  for (let i = 0; i < 70000; i++) { const [r, g, b] = wood(); add((Math.random() - .5) * L, (Math.random() - .5) * W, 0, r * .7, g * .7, b * .7); }
  for (let i = 0; i < 90000; i++) {                                  // walls with bookshelves on the lower 6 m
    const side = Math.floor(Math.random() * 4), z = Math.random() * HT, s = Math.random() - .5;
    let x = side < 2 ? s * L : (side === 2 ? -L / 2 : L / 2), y = side < 2 ? (side ? W / 2 : -W / 2) : s * W;
    const shelf = z < 6 && (z % 1.5) > 0.12;
    const book = [[.45, .12, .1], [.2, .25, .15], [.5, .4, .25], [.15, .15, .3]][Math.floor(Math.random() * 4)];
    const c = shelf ? book : [.55, .5, .44];
    add(x, y, z, c[0] * (0.8 + Math.random() * .4), c[1], c[2]);
  }
  for (let i = 0; i < 25000; i++) {                                  // gallery walkway at 4 m
    const t = Math.random(); let x, y;
    if (t < .5) { x = (Math.random() - .5) * L; y = (t < .25 ? 1 : -1) * (W / 2 - Math.random() * 1.6); }
    else { y = (Math.random() - .5) * W; x = (t < .75 ? 1 : -1) * (L / 2 - Math.random() * 1.6); }
    add(x, y, 4, .3, .2, .12);
  }
  for (let dx = -3; dx <= 3; dx++) for (let dy = -1; dy <= 1; dy++) {  // rows of reading desks
    for (let i = 0; i < 1800; i++) { const [r, g, b] = wood(); add(dx * 4 + (Math.random() - .5) * 3, dy * 4.5 + (Math.random() - .5) * 1.2, 0.76, r, g, b); }
    for (let i = 0; i < 300; i++) add(dx * 4 + (Math.random() - .5) * 0.4, dy * 4.5 + 0.3, 0.76 + Math.random() * 0.5, .8, .75, .5);  // lamp
  }
  for (let i = 0; i < 20000; i++) add((Math.random() - .5) * L, (Math.random() - .5) * W, HT, .45, .42, .38);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return g;
}

// Read a binary PLY file (what lidar_shrink.py and CloudCompare save): x, y, z and optional red, green, blue
function parsePLY(buffer) {
  const bytes = new Uint8Array(buffer);
  const headText = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 8192)));
  const endAt = headText.indexOf('end_header');
  if (endAt < 0) throw new Error('not a PLY file');
  const dataStart = headText.indexOf('\n', endAt) + 1;
  if (!headText.includes('binary_little_endian')) throw new Error('save the PLY as binary (little endian)');
  const SIZE = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2,
                 int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
  let count = 0, inVertex = false, stride = 0; const props = {};
  for (const line of headText.slice(0, endAt).split(/\r?\n/)) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'element') inVertex = w[1] === 'vertex', inVertex && (count = Number(w[2]));
    else if (w[0] === 'property' && inVertex) { props[w[2]] = { type: w[1], offset: stride }; stride += SIZE[w[1]]; }
  }
  const view = new DataView(buffer, dataStart);
  const get = p => {
    switch (p.type) {
      case 'float': case 'float32': return o => view.getFloat32(o + p.offset, true);
      case 'double': case 'float64': return o => view.getFloat64(o + p.offset, true);
      case 'uchar': case 'uint8': return o => view.getUint8(o + p.offset) / 255;
      case 'ushort': case 'uint16': return o => view.getUint16(o + p.offset, true) / 65535;
      default: return o => view.getInt32(o + p.offset, true);
    }
  };
  const gx = get(props.x), gy = get(props.y), gz = get(props.z);
  const hasColor = props.red && props.green && props.blue;
  const gr = hasColor && get(props.red), gg = hasColor && get(props.green), gb = hasColor && get(props.blue);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0, o = 0; i < count; i++, o += stride) {
    pos[i * 3] = gx(o); pos[i * 3 + 1] = gy(o); pos[i * 3 + 2] = gz(o);
    if (hasColor) { col[i * 3] = gr(o); col[i * 3 + 1] = gg(o); col[i * 3 + 2] = gb(o); }
    else col.fill(0.6, i * 3, i * 3 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// Compact format made by pack_room.py: positions as 16-bit integers + 8-bit colours (9 bytes per point)
function unpackRoom(R) {
  const bytes = new Uint8Array(base64ToBuffer(R.b64)), n = R.n;
  const q = new Uint16Array(bytes.buffer, 0, n * 3), c = bytes.subarray(n * 6, n * 9);
  // ?pts=0.5 keeps every 2nd point (for slow computers / recording); splats grow to fill the gaps
  const keep = Math.min(1, Math.max(0.05, Number(new URLSearchParams(location.search).get('pts')) || 1)), k = Math.round(1 / keep);
  const m = Math.floor(n / k), pos = new Float32Array(m * 3), col = new Float32Array(m * 3);
  for (let j = 0; j < m; j++) for (let a = 0; a < 3; a++) { const i = j * k * 3 + a, o = j * 3 + a; pos[o] = R.min[a] + q[i] * R.step[a]; col[o] = c[i] / 255; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (R.splat) g.userData.splat = R.splat * Math.sqrt(k);
  return g;
}
function base64ToBuffer(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function makeGlowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function rand(a, b) { return a + Math.random() * (b - a); }
function short(s) { return s.length > 40 ? s.slice(0, 38) + '…' : s; }
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
})();
