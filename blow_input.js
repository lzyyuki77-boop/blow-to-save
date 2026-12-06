// blow_input.js - links the BLOW TO SAVE device (or the keyboard) to a web page.
//
// How to use in any page:
//   <script src="blow_input.js"></script>
//   BlowInput.init({ fires: 8 });                         // once
//   connectButton.onclick = () => BlowInput.connect();    // needs a click (browser rule)
//   const input = BlowInput.update(dt);                   // every frame
//   // input.aim      which fire (0..7) the knob points at
//   // input.blowing  true while the visitor keeps blowing
//   // input.strength 0..1, how hard (for visual effects)
//
// Arduino: Web Serial, Chrome or Edge only. Keyboard back-up: <- -> to aim, hold Space to blow.

(function () {
  const S = {
    fires: 8,
    threshold: 40,       // breath above this counts as blowing (KY-037 gives small numbers)
    holdTime: 0.15,      // seconds of blowing before it counts (ignores short noises)
    knob: 0,
    breath: 0,
    aim: 0,
    blowing: false,
    strength: 0,
    source: 'keyboard',  // 'arduino' or 'keyboard'
    status: 'Not connected',
    noiseFloor: null,
  };
  let port = null, writer = null, lastData = 0, loudTime = 0;
  let keyAim = 0, keyBlow = false, onStatus = () => {};

  function init(opts = {}) {
    if (opts.fires) S.fires = opts.fires;
    if (opts.onStatus) onStatus = opts.onStatus;
    try {                                    // remember the threshold between visits
      const saved = Number(localStorage.getItem('blowThreshold'));
      if (saved > 0) S.threshold = saved;
    } catch (e) {}

    addEventListener('keydown', e => {
      if (e.code === 'ArrowLeft')  keyAim = Math.max(0, keyAim - 1);
      if (e.code === 'ArrowRight') keyAim = Math.min(S.fires - 1, keyAim + 1);
      if (e.code === 'Space') { keyBlow = true; e.preventDefault(); }
    });
    addEventListener('keyup', e => { if (e.code === 'Space') keyBlow = false; });

    if ('serial' in navigator) {
      // After a page reload, reopen a port the visitor already allowed - no click needed
      navigator.serial.getPorts().then(ports => { if (ports.length) open(ports[0]); });
      navigator.serial.addEventListener('disconnect', () => {
        port = null; writer = null;
        setStatus('Arduino unplugged - keyboard mode');
      });
    }
  }

  async function connect() {
    if (!('serial' in navigator)) { setStatus('No Web Serial here - use Chrome or Edge'); return; }
    try {
      open(await navigator.serial.requestPort());
    } catch (e) {
      setStatus('No port chosen');
    }
  }

  async function open(p) {
    try {
      await p.open({ baudRate: 115200 });
    } catch (e) {
      setStatus('Cannot open port - close the Arduino IDE Serial Monitor/Plotter first');
      return;
    }
    port = p;
    writer = port.writable.getWriter();
    setStatus('Connected - stay quiet, measuring room noise...');
    readLoop();
  }

  async function readLoop() {
    const reader = port.readable.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split('\n');
        buffer = lines.pop();                // keep the unfinished last piece
        for (const line of lines) handleLine(line.trim());
      }
    } catch (e) {
      setStatus('Connection lost - keyboard mode');
    }
  }

  function handleLine(line) {
    if (line.startsWith('#')) {              // a message, e.g. "# noise floor 12"
      const m = line.match(/noise floor (\d+)/);
      if (m) {
        S.noiseFloor = Number(m[1]);
        // the Arduino already subtracts the room noise, so a threshold of ~40 is right;
        // an old saved value (e.g. 275) would make blowing impossible, so put it back
        if (S.threshold > 120) setThreshold(40);
        setStatus('Connected - room noise ' + m[1] + ' · blow threshold ' + S.threshold);
      } else if (/noisy/.test(line)) {
        setStatus('Too noisy while measuring - press Measure room noise again');
      } else if (/ready/.test(line)) {
        setStatus('Arduino found - stay quiet, measuring room noise...');
      }
      return;
    }
    const parts = line.split(',');
    if (parts.length !== 2) return;
    const knob = parseInt(parts[0], 10);
    const breath = parseInt(parts[1], 10);
    if (isNaN(knob) || isNaN(breath)) return;  // half a line or noise: skip it
    S.knob = knob;
    S.breath = breath;
    lastData = performance.now();
  }

  // Knob -> fire number. Stays on the current fire until the knob is
  // clearly past the border, so the choice does not flicker.
  function knobToAim(knob) {
    const pos = knob / (1024 / S.fires);
    if (pos > S.aim - 0.15 && pos < S.aim + 1.15) return S.aim;
    return Math.min(S.fires - 1, Math.max(0, Math.floor(pos)));
  }

  function update(dt) {
    const arduino = performance.now() - lastData < 500;   // data in the last 0.5 s?
    S.source = arduino ? 'arduino' : 'keyboard';
    S.aim = arduino ? knobToAim(S.knob) : keyAim;
    if (arduino) keyAim = S.aim;                          // keyboard continues from here

    const loud = (arduino && S.breath > S.threshold) || keyBlow;
    loudTime = loud ? loudTime + dt : 0;
    S.blowing = loudTime >= S.holdTime;
    S.strength = !S.blowing ? 0 : keyBlow ? 1 : Math.min(1, S.breath / (S.threshold * 3));
    return S;
  }

  function recalibrate() {
    if (!writer) return;
    writer.write(new TextEncoder().encode('c'));
    setStatus('Stay quiet - measuring room noise...');
  }

  function setThreshold(v) {
    S.threshold = v;
    try { localStorage.setItem('blowThreshold', v); } catch (e) {}
  }

  function setStatus(text) {
    S.status = text;
    onStatus(text);
  }

  window.BlowInput = { init, connect, update, recalibrate, setThreshold, state: S };
})();
