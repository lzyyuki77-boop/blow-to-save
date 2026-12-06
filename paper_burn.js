// The sheet in the detail panel actually burning: ragged edges eaten in from the bottom and sides,
// a charred band, a glowing ember line, flames, sparks and smoke. Saved = the flames die, the char stays.
function makePaperBurn(id, bounds, scale) {
  const RES = scale || 1;                                    // <1 renders fewer pixels (big sheets), CSS scales it back up
  const cv = document.createElement('canvas');
  cv.className = 'burngl'; if (id) cv.id = id;
  const gl = cv.getContext('webgl', { premultipliedAlpha: false, alpha: true, antialias: false });
  let level = 0, target = 0, heat = 0, heatT = 0, running = false, last = 0, t0 = performance.now(), U = {};
  // the canvas reaches 8% past the sheet on each side and 45% above it, for the flames
  const B = bounds || [0.18, 0.45];                        // canvas reach past the sheet: sides, top (fractions of the sheet)
  const PX0 = B[0] / (1 + 2 * B[0]), PX1 = (1 + B[0]) / (1 + 2 * B[0]), PY1 = 1 / (1 + B[1]);

  const vs = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const fs = `precision highp float;
    varying vec2 uv; uniform float uTime, uLevel, uHeat; uniform vec2 uRes; uniform vec3 uPaper;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
    float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
    // amber firelight, matching the rest of the page (#f08a4b and the warm whites)
    vec3 fire(float x){ x = clamp(x, 0.0, 1.4);
      return mix(vec3(0.55, 0.22, 0.06), vec3(0.94, 0.54, 0.29), smoothstep(0.1, 0.6, x)) + vec3(0.06, 0.16, 0.2) * smoothstep(0.7, 1.3, x); }
    // how far a point of the sheet is from the burning edges (bottom and both sides), made ragged
    float field(vec2 p){
      float e = min(p.y * 1.1, min(p.x, 1.0 - p.x) * 2.8);
      return e + (fbm(p * vec2(3.5, 4.5) + 1.7) - 0.5) * 0.42 + (fbm(p * 15.0) - 0.5) * 0.09;
    }
    void main(){
      float t = uTime;
      float x0 = uPaper.x, x1 = uPaper.y, py = uPaper.z;
      vec2 p = vec2((uv.x - x0) / (x1 - x0), uv.y / py);        // 0..1 over the sheet
      float inPaper = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
      float lv = uLevel * 1.15 - 0.04;
      float on = step(0.002, uLevel);
      float e = field(p);
      float d = e - lv;                                           // <0 burnt away, ~0 the burning edge
      float gone = inPaper * on * (1.0 - smoothstep(-0.012, 0.0, d));
      float charB = inPaper * on * smoothstep(-0.005, 0.0, d) * (1.0 - smoothstep(0.0, 0.07 + 0.04 * fbm(p * 9.0), d));
      float edgeLine = on * inPaper * (1.0 - smoothstep(0.0, 0.018, abs(d)));
      float flick = 0.65 + 0.35 * noise(vec2(t * 5.0, p.x * 9.0 + p.y * 7.0));
      // flames: rise from the burning edge — look a little way down for the edge and carry it upward, torn by noise
      float fl = 0.0;
      for (int k = 1; k <= 7; k++) {
        float dy = float(k) * 0.035;
        vec2 pp = p - vec2((fbm(vec2(p.x * 6.0, p.y * 3.0 - t * 1.5)) - 0.5) * 0.08 * float(k) / 7.0, dy);
        float ee = abs(field(pp) - lv);
        float src = (1.0 - smoothstep(0.0, 0.03, ee)) * step(0.0, pp.y) * step(0.0, pp.x) * step(pp.x, 1.0);
        fl = max(fl, src * (1.0 - float(k) / 8.0));
      }
      float tend = fbm(vec2(p.x * 7.0, p.y * 3.5 - t * 3.2));
      fl *= smoothstep(0.35, 0.85, tend + 0.2) * uHeat * on * (1.0 - smoothstep(0.92, 1.06, p.y)) * step(-0.04, p.x) * step(p.x, 1.04);
      // sparks drifting up
      vec2 sp = vec2(p.x * 14.0, p.y * 9.0 - t * 2.2);
      float spark = step(0.985, hash(floor(sp))) * (1.0 - smoothstep(0.0, 0.18, length(fract(sp) - 0.5))) * uHeat * on * step(lv - 0.1, e) * (1.0 - smoothstep(0.0, 0.6, d));
      // smoke
      float sm = on * smoothstep(0.5, 0.9, fbm(vec2(p.x * 2.5, p.y * 1.8 - t * 0.6))) * (1.0 - smoothstep(-0.1, 0.5, d)) * uHeat * 0.3;
      vec3 col = vec3(0.06, 0.045, 0.035); float a = gone * 0.95;
      col = mix(col, vec3(0.12, 0.08, 0.05), charB); a = max(a, charB * 0.92);
      vec3 emb = mix(vec3(0.22, 0.09, 0.04), vec3(1.25, 0.72, 0.34) * flick, 0.25 + 0.75 * uHeat);
      col = mix(col, emb, edgeLine); a = max(a, edgeLine * (0.6 + 0.4 * uHeat));
      col = mix(col, vec3(0.38, 0.36, 0.35), sm * (1.0 - a)); a = max(a, sm);
      float F = fl * 1.25 * flick;
      col = mix(col, fire(F), clamp(F * 1.2, 0.0, 0.85)); a = max(a, clamp(F * 1.05, 0.0, 0.8));
      col += vec3(1.0, 0.7, 0.4) * spark; a = max(a, spark * 0.9);
      gl_FragColor = vec4(col, a);
    }`;
  if (gl) {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(prog);
    gl.useProgram(prog);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uTime', 'uLevel', 'uHeat', 'uRes', 'uPaper']) U[n] = gl.getUniformLocation(prog, n);
    gl.uniform3f(U.uPaper, PX0, PX1, PY1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    cv.width = cv.height = 2; gl.viewport(0, 0, 2, 2); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);   // warm up: compile now, not on the first burning frame
  }
  function attach(paperEl) {
    if (!gl || cv.parentNode === paperEl) return;
    level = 0; heat = 0;
    paperEl.appendChild(cv);
  }
  // level: 0..1 how much of the sheet has burned; h: 0..1 how fiercely it is burning now
  function set(lv, h) { target = lv; heatT = h; if (!running && gl) { running = true; last = performance.now(); requestAnimationFrame(tick); } }
  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    level += (target - level) * Math.min(1, dt * 3); heat += (heatT - heat) * Math.min(1, dt * 2);
    const w = Math.max(2, Math.round(cv.clientWidth * RES)), hh = Math.max(2, Math.round(cv.clientHeight * RES));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; gl.viewport(0, 0, w, hh); }
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1f(U.uTime, (now - t0) / 1000); gl.uniform1f(U.uLevel, level); gl.uniform1f(U.uHeat, heat);
    gl.uniform2f(U.uRes, w, hh);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (Math.abs(level - target) < 0.001 && heat < 0.01 && heatT < 0.01 && level < 0.001) { running = false; return; }
    requestAnimationFrame(tick);
  }
  function detach() { if (cv.parentNode) cv.parentNode.removeChild(cv); target = 0; heatT = 0; level = 0; heat = 0; }
  return { attach, set, detach };
}
window.makePaperBurn = makePaperBurn;
window.PaperBurn = makePaperBurn('dBurnGL');
