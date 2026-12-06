// The start-screen title: old gothic letters on fire — worn, sooty, with flames licking up off them —
// which disperse all at once into a grainy mist when the round starts.
window.TitleFX = (function () {
  const cv = document.createElement('canvas');
  cv.id = 'titlefire';
  document.body.appendChild(cv);
  const gl = cv.getContext('webgl', { premultipliedAlpha: false, alpha: true, antialias: false });
  let h1 = null, tex = [], t0 = 0, ignite = 0, dissolve = 0, leaving = false, running = false, last = 0;
  const FONT = '"UnifrakturMaguntia", "Old English Text MT", serif';

  const vs = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `precision highp float;
    varying vec2 uv;
    uniform sampler2D tText, tBlur, tGlow;
    uniform float uTime, uIgnite, uDissolve;
    uniform vec2 uRes; uniform vec4 uPaper;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
    // black -> deep red -> orange -> yellow -> near white
    vec3 fire(float x){ x = clamp(x, 0.0, 1.6);
      return vec3(smoothstep(0.0, 0.42, x) * 1.05 + 0.15 * smoothstep(0.9, 1.4, x),     // orange-red: less yellow than before
                  smoothstep(0.32, 1.05, x) * 0.52 + 0.14 * smoothstep(1.05, 1.5, x),
                  smoothstep(0.95, 1.5, x) * 0.28); }
    void main(){
      float asp = uRes.x / uRes.y, t = uTime;
      vec2 q = vec2(uv.x * asp, uv.y);
      // ---- the mist: the whole line breaks into grain and drifts off together
      float L = clamp(uDissolve * 1.5 - fbm(q * 2.2 + 4.0) * 0.5, 0.0, 1.0);
      vec2 px = floor(uv * uRes);
      vec2 jit = (vec2(hash(px), hash(px + 17.3)) - 0.5) * L * 0.14 + vec2(0.04, 0.12) * L * L;
      vec2 s = uv - jit;
      vec2 sq = vec2(s.x * asp, s.y);
      // ---- the letters, burning: rough, worn, with charred patches
      float n1 = fbm(vec2(sq.x * 5.0, sq.y * 2.6 - t * 1.7));
      float m = texture2D(tText, s + vec2((n1 - 0.5) * 0.006, 0.0)).a;
      float worn = fbm(sq * 46.0);
      m *= smoothstep(0.34, 0.62, m - (worn - 0.5) * 0.6);
      float flow = fbm(vec2(sq.x * 13.0, sq.y * 6.0 - t * 1.4));
      float charS = smoothstep(0.6, 0.78, fbm(sq * vec2(15.0, 8.0) + 5.0 + t * 0.03));
      float I = m * (0.62 + 0.5 * flow) * (1.0 - charS * 0.6);
      // ---- flames licking up off the letters, and a flickering halo
      float g = smoothstep(0.0, 0.42, texture2D(tGlow, s + vec2((n1 - 0.5) * 0.04, -0.008)).a);
      float tend = fbm(vec2(sq.x * 11.0, sq.y * 4.0 - t * 3.0));
      float flame = g * smoothstep(0.5, 1.15, tend * 1.15 + g * 0.28) * 0.85 * (0.6 + 0.4 * g);
      float b = texture2D(tBlur, s).a;
      float halo = b * (1.0 - m) * smoothstep(0.55, 0.95, fbm(vec2(sq.x * 16.0, sq.y * 9.0 - t * 2.2))) * 0.55;
      float F = max(I * 1.15, max(flame, halo)) * (0.3 + 0.7 * uIgnite);
      vec3 col = fire(F);
      col = mix(col, vec3(0.16, 0.05, 0.02), m * charS * 0.55);              // soot on the letters
      float a = clamp(max(F * 1.15, m * 0.9), 0.0, 1.0) * smoothstep(0.0, 0.2, uIgnite);
      // a little smoke above
      float smoke = g * (1.0 - smoothstep(0.0, 0.25, F)) * smoothstep(0.5, 0.9, fbm(vec2(sq.x * 3.0, sq.y * 2.0 - t * 0.6))) * 0.3 * uIgnite;
      col = mix(col, vec3(0.28, 0.25, 0.24), smoke * (1.0 - a)); a = max(a, smoke * 0.5);
      // ---- dispersal: grain, then pale mist, then nothing
      float keep = step(L * 1.02, hash(px * 0.7 + floor(t * 14.0)));
      col = mix(col, vec3(0.9, 0.86, 0.8), smoothstep(0.05, 0.55, L));
      a *= mix(1.0, keep, smoothstep(0.02, 0.2, L)) * (1.0 - smoothstep(0.7, 1.0, L));
      a *= 1.0 - smoothstep(0.92, 1.0, uDissolve);
      gl_FragColor = vec4(col, a);
    }`;
  let U = {};
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['tText', 'tBlur', 'tGlow', 'uTime', 'uIgnite', 'uDissolve', 'uRes', 'uPaper']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(U.tText, 0); gl.uniform1i(U.tBlur, 1); gl.uniform1i(U.tGlow, 2);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  function upload(unit, canvas) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    if (!tex[unit]) tex[unit] = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex[unit]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  function layout() {
    if (!h1 || !gl) return;
    const r = h1.getBoundingClientRect();
    const pad = r.height * 1.0, W = Math.round(innerWidth), H = Math.round(r.height + pad * 1.5);
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    cv.style.top = Math.round(r.top - pad) + 'px'; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    gl.viewport(0, 0, cv.width, cv.height);
    const fsz = parseFloat(getComputedStyle(h1).fontSize) * dpr;
    const cx = cv.width / 2, cy = (pad + r.height * 0.55) * dpr;
    const text = h1.dataset.text;
    const mk = () => { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; const x = c.getContext('2d');
      x.font = `${fsz}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; return [c, x]; };
    const [a, ac] = mk(); ac.fillText(text, cx, cy);
    const [b, bc] = mk(); bc.filter = `blur(${fsz * 0.05}px)`; bc.fillText(text, cx, cy); bc.filter = `blur(${fsz * 0.025}px)`; bc.fillText(text, cx, cy);
    const [g, gc] = mk();
    for (let i = 0; i < 14; i++) { gc.globalAlpha = 0.14 * (1 - i / 14); gc.filter = `blur(${(2 + i * 1.4) * dpr}px)`; gc.fillText(text, cx, cy - i * fsz * 0.05); }
    upload(0, a); upload(1, b); upload(2, g);
    const tw = ac.measureText(text).width;
    gl.uniform2f(U.uRes, cv.width, cv.height);
    gl.uniform4f(U.uPaper, 0.5, 1 - cy / cv.height, (tw / 2 + fsz * 0.55) / cv.width, (fsz * 0.78) / cv.height);
  }
  addEventListener('resize', () => { if (h1) layout(); });

  function enter(el) {
    if (!gl) return;
    h1 = el; h1.dataset.text = h1.textContent; h1.classList.add('gl');
    ignite = 0; dissolve = 0; leaving = false; t0 = performance.now();
    cv.style.display = 'block';
    const go = () => { layout(); start(); };
    (document.fonts && document.fonts.load ? document.fonts.load(`100px ${FONT}`) : Promise.resolve()).then(() => requestAnimationFrame(go), go);
  }
  function exit() { if (h1 && gl) leaving = true; }

  function start() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); } }
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    ignite = Math.min(1, ignite + dt / 1.6);
    if (leaving) dissolve = Math.min(1, dissolve + dt / 2.6);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.uTime, (now - t0) / 1000);
    gl.uniform1f(U.uIgnite, ignite * ignite * (3 - 2 * ignite));
    gl.uniform1f(U.uDissolve, dissolve);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (leaving && dissolve >= 1) { running = false; h1 = null; cv.style.display = 'none'; return; }
    requestAnimationFrame(tick);
  }
  return { enter, exit, done: () => !running };
})();
