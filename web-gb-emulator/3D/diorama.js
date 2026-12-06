/*!
 * Web Boy — browser handheld emulator shell
 * Copyright (c) 2026 JSN01000111
 * Licensed under the GNU GPL v3.0 or later. See README.md.
 *
 * 3D diorama mode
 * ---------------
 * Takes the live 160×144 game picture and turns every pixel into a small
 * block. Colours that cover big areas of the screen (floors, walls, sky,
 * empty space) stay flat; everything else — characters, furniture, items,
 * hearts, text — is raised. Works with any game, no per-game setup.
 *
 * Plain WebGL 2 (no libraries): one cube shape drawn 23,040 times
 * ("instancing"); the GPU reads each block's colour straight from the
 * game picture, so it stays fast on phones.
 */
(() => {
  'use strict';

  const W = 160, H = 144;
  const DEPTH = 7;          // how far objects stick out
  const BASE = 0.6;         // thickness of flat ground
  const FOV = 34 * Math.PI / 180;
  const DEFAULT_YAW = 0;
  const DEFAULT_PITCH = 30 * Math.PI / 180;
  const MAX_YAW = 55 * Math.PI / 180;
  const MAX_PITCH = 62 * Math.PI / 180;

  const container = document.getElementById('screen-container');
  const src = document.getElementById('screen');
  const btn = document.getElementById('btn-3d');
  if (!container || !src || !btn) return;

  const toast = (t, ms) => (window.webBoyToast ? window.webBoyToast(t, ms) : null);

  const view = document.createElement('canvas');
  view.id = 'screen-3d';
  view.setAttribute('aria-label', '3D view of the game screen — drag to tilt, double-tap to reset');
  container.appendChild(view);

  let gl = null, prog = null, vao = null, tex = null;
  let uMVP = null, uDepth = null, uBase = null;
  let on = false, raf = 0;

  // ---------------- camera (drag to tilt) ----------------
  let yaw = DEFAULT_YAW, pitch = DEFAULT_PITCH;
  let lastTouch = -1e9;                 // pauses the gentle sway while you drag
  let drag = null;
  let lastTapTime = 0;

  view.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { view.setPointerCapture(e.pointerId); } catch (_) {}
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, pitch };
    lastTouch = performance.now();
    const now = performance.now();
    if (now - lastTapTime < 300) { yaw = DEFAULT_YAW; pitch = DEFAULT_PITCH; } // double-tap: reset
    lastTapTime = now;
  });
  view.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const r = view.getBoundingClientRect();
    yaw = clamp(drag.yaw - (e.clientX - drag.x) / r.width * 2.2, -MAX_YAW, MAX_YAW);
    pitch = clamp(drag.pitch + (e.clientY - drag.y) / r.height * 1.8, 0, MAX_PITCH);
    lastTouch = performance.now();
  });
  const endDrag = () => { drag = null; lastTouch = performance.now(); };
  view.addEventListener('pointerup', endDrag);
  view.addEventListener('pointercancel', endDrag);

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // ---------------- WebGL setup ----------------
  const VS = `#version 300 es
  layout(location=0) in vec3 aPos;      // unit cube corner (0..1)
  layout(location=1) in vec3 aNormal;
  layout(location=2) in vec2 aCell;     // which pixel (x, y)
  uniform sampler2D uTex;
  uniform mat4 uMVP;
  uniform float uDepth;
  uniform float uBase;
  out vec3 vColor;
  out float vLight;
  void main() {
    vec4 t = texelFetch(uTex, ivec2(aCell), 0);
    vec3 c = t.rgb;
    float h = uBase + t.a * uDepth;       // height worked out per pixel (see buildHeights)
    vec3 p = vec3(aCell.x + aPos.x - 80.0,
                  72.0 - aCell.y - aPos.y,
                  aPos.z * h);
    gl_Position = uMVP * vec4(p, 1.0);
    vec3 L = normalize(vec3(-0.45, 0.55, 0.85));
    vLight = 0.5 + 0.5 * max(dot(aNormal, L), 0.0);
    vColor = c;
  }`;

  const FS = `#version 300 es
  precision mediump float;
  in vec3 vColor;
  in float vLight;
  out vec4 outColor;
  void main() { outColor = vec4(vColor * vLight, 1.0); }`;

  function compile(type, code) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  // Cube without a bottom: 5 faces × 2 triangles. Screen-up is +y
  // (cube y=0 is the pixel's top edge, so its normal is +y).
  function cubeData() {
    const f = [];
    const quad = (a, b, c, d, n) => { [a, b, c, a, c, d].forEach((v) => f.push(...v, ...n)); };
    quad([0,0,1],[1,0,1],[1,1,1],[0,1,1],[0,0,1]);   // top (facing viewer)
    quad([0,0,0],[0,1,0],[0,1,1],[0,0,1],[-1,0,0]);  // left
    quad([1,0,0],[1,0,1],[1,1,1],[1,1,0],[1,0,0]);   // right
    quad([0,0,0],[0,0,1],[1,0,1],[1,0,0],[0,1,0]);   // upper edge
    quad([0,1,0],[1,1,0],[1,1,1],[0,1,1],[0,-1,0]);  // lower edge
    return new Float32Array(f);
  }

  function initGL() {
    if (gl) return true;
    gl = view.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) return false;

    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    uMVP = gl.getUniformLocation(prog, 'uMVP');
    uDepth = gl.getUniformLocation(prog, 'uDepth');
    uBase = gl.getUniformLocation(prog, 'uBase');

    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const cube = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, cube);
    gl.bufferData(gl.ARRAY_BUFFER, cubeData(), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

    const cells = new Float32Array(W * H * 2);
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++) { cells[i++] = x; cells[i++] = y; }
    const inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(2, 1);

    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    gl.enable(gl.DEPTH_TEST);
    return true;
  }

  // ---------------- tiny matrix helpers ----------------
  function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return [f / aspect,0,0,0, 0,f,0,0, 0,0,(far + near) * nf,-1, 0,0,2 * far * near * nf,0];
  }
  function lookAt(e, t, u) {
    let zx = e[0]-t[0], zy = e[1]-t[1], zz = e[2]-t[2];
    let l = Math.hypot(zx, zy, zz); zx/=l; zy/=l; zz/=l;
    let xx = u[1]*zz - u[2]*zy, xy = u[2]*zx - u[0]*zz, xz = u[0]*zy - u[1]*zx;
    l = Math.hypot(xx, xy, xz); xx/=l; xy/=l; xz/=l;
    const yx = zy*xz - zz*xy, yy = zz*xx - zx*xz, yz = zx*xy - zy*xx;
    return [xx,yx,zx,0, xy,yy,zy,0, xz,yz,zz,0,
      -(xx*e[0]+xy*e[1]+xz*e[2]), -(yx*e[0]+yy*e[1]+yz*e[2]), -(zx*e[0]+zy*e[1]+zz*e[2]), 1];
  }
  function mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c*4+r] = a[r]*b[c*4] + a[4+r]*b[c*4+1] + a[8+r]*b[c*4+2] + a[12+r]*b[c*4+3];
    }
    return o;
  }

  // ---------------- deciding how tall each pixel is ----------------
  // A colour counts as "ground" when it covers a big part of the screen.
  // Coverage is smoothed over time (and has a little hysteresis) so the
  // scene doesn't flicker while the game scrolls.
  const off = document.createElement('canvas');
  off.width = W; off.height = H;
  const offCtx = off.getContext('2d', { willReadFrequently: true });
  const coverage = new Map();          // colour key -> smoothed share of the screen
  const ground = new Set();            // colour keys treated as flat ground
  const GROUND_ON = 0.03, GROUND_OFF = 0.02, SMOOTH = 0.15;   // 3% of the screen
  let paletteMode = true;              // true = few colours (classic games)
  const keys = new Uint32Array(W * H);
  const raised = new Uint8Array(W * H);
  const counts = new Map();

  function buildColourHeights() {
    offCtx.drawImage(src, 0, 0, W, H);
    const img = offCtx.getImageData(0, 0, W, H);
    const d = img.data;

    // 1) count how much of the screen each colour covers
    counts.clear();
    for (let i = 0, p = 0; p < W * H; p++, i += 4) {
      const k = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
      keys[p] = k;
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    for (const [k, v] of coverage) if (!counts.has(k)) {
      const nv = v * (1 - SMOOTH);
      if (nv < 0.005) { coverage.delete(k); ground.delete(k); } else coverage.set(k, nv);
    }
    for (const [k, n] of counts) {
      const share = n / (W * H);
      const v = coverage.has(k) ? coverage.get(k) * (1 - SMOOTH) + share * SMOOTH : share;
      coverage.set(k, v);
      if (v > GROUND_ON) ground.add(k);
      else if (v < GROUND_OFF) ground.delete(k);
    }

    // Classic (4-shade) games: every shade covers a lot, so the "big area"
    // rule would flatten everything. With few colours, the most common shade
    // is the background and other shades rise by how different they are.
    let significant = 0, topKey = -1, topShare = 0;
    for (const [k, v] of coverage) {
      if (v > 0.002) significant++;
      if (v > topShare) { topShare = v; topKey = k; }
    }
    if (significant <= 5) paletteMode = true;
    else if (significant >= 8) paletteMode = false;

    if (paletteMode) {
      const bgL = topKey < 0 ? 1 :
        (((topKey >> 10) & 31) * 0.299 + ((topKey >> 5) & 31) * 0.587 + (topKey & 31) * 0.114) / 31;
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        if (keys[p] === topKey) { d[i + 3] = 0; continue; }
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        const diff = Math.min(1, Math.abs(lum - bgL) / 0.6);
        d[i + 3] = Math.round((0.15 + 0.85 * diff) * 255);
      }
      return img;
    }

    // 2) colourful games: raise everything that isn't ground
    for (let p = 0; p < W * H; p++) raised[p] = ground.has(keys[p]) ? 0 : 1;

    // 3) write heights into the alpha channel (0 = flat, 255 = tallest)
    for (let y = 0, p = 0; y < H; y++) {
      for (let x = 0; x < W; x++, p++) {
        const i = p * 4;
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        let h;
        if (raised[p]) {
          h = 0.55 + 0.45 * (1 - lum);                 // objects: tall, darker a bit taller
        } else {
          // a DARK ground pixel touching an object is usually that object's
          // outline (black outlines are common), so it's raised with it
          const touches = lum < 0.3 && (
            (x > 0 && raised[p - 1]) || (x < W - 1 && raised[p + 1]) ||
            (y > 0 && raised[p - W]) || (y < H - 1 && raised[p + W]));
          h = touches ? 0.55 : 0.06 * (1 - lum);        // ground: almost flat
        }
        d[i + 3] = Math.round(h * 255);
      }
    }
    return img;
  }

  // ---------------- reading sprites & layers from the emulator ----------------
  // The Game Boy keeps a list of up to 40 sprites (characters, enemies, items)
  // plus the tile graphics they use. Reading that from WasmBoy's memory tells
  // us EXACTLY which pixels are sprites, and where the "window" layer (HUD,
  // text boxes) is. Memory layout from WasmBoy 0.7.1 (core/constants.ts and
  // core/memory/memoryMap.ts):
  //   0x8000-0x9FFF video RAM  -> VIDEO_RAM_LOCATION + offset (+0x2000 for GBC bank 1)
  //   0xE000-0xFFFF OAM, I/O   -> OTHER_GAMEBOY_INTERNAL_MEMORY_LOCATION + (addr - 0xE000)
  const mem = {
    state: 'idle',        // idle | starting | ok | failed
    vramLoc: 0x800,       // defaults for WasmBoy 0.7.1, replaced by the real values if available
    otherLoc: 0xC800,
    gbc: false,
    busy: false,
    fails: 0,
    vram: null, oam: null, io: null
  };
  const spriteMask = new Uint8Array(W * H);
  const windowMask = new Uint8Array(W * H);
  let layersReady = false;

  const core = () => (window.webBoy && window.webBoy.core) || null;
  const running = () => !!(window.webBoy && window.webBoy.running);

  async function startMemory() {
    const wb = core();
    if (!wb || typeof wb._getWasmMemorySection !== 'function') { mem.state = 'failed'; return; }
    mem.state = 'starting';
    try {
      if (typeof wb._getWasmConstant === 'function') {
        const v = Number(await wb._getWasmConstant('VIDEO_RAM_LOCATION'));
        const o = Number(await wb._getWasmConstant('OTHER_GAMEBOY_INTERNAL_MEMORY_LOCATION'));
        if (Number.isFinite(v) && v > 0) mem.vramLoc = v;
        if (Number.isFinite(o) && o > 0) mem.otherLoc = o;
      }
    } catch (_) { /* keep the 0.7.1 defaults */ }
    try { if (typeof wb.isGBC === 'function') mem.gbc = !!(await wb.isGBC()); } catch (_) {}
    mem.state = 'ok';
  }

  async function pollMemory() {
    if (mem.busy || mem.state !== 'ok' || !running()) return;
    const wb = core();
    mem.busy = true;
    try {
      const [vram, hi] = await Promise.all([
        wb._getWasmMemorySection(mem.vramLoc, mem.vramLoc + 0x4000),
        wb._getWasmMemorySection(mem.otherLoc + 0x1E00, mem.otherLoc + 0x1F50)   // 0xFE00-0xFF4F
      ]);
      if (!vram || !hi || vram.length < 0x4000 || hi.length < 0x14C) throw new Error('short read');
      mem.vram = vram;
      mem.oam = hi.subarray(0, 0xA0);         // 0xFE00: 40 sprites × 4 bytes
      mem.io = hi.subarray(0x100);            // 0xFF00: hardware registers
      mem.fails = 0;
    } catch (e) {
      if (++mem.fails >= 5) {
        mem.state = 'failed';
        console.warn('3D: could not read sprite data, using colour mode.', e);
        updateModeLabel();
      }
    } finally {
      mem.busy = false;
    }
  }

  // Work out which screen pixels are sprites / window from the memory snapshot
  // The sprite list arrives a frame or two after the picture, so a moving
  // character can be 1-3 pixels away from where the sprite list says. We
  // slide each sprite's shape around and keep the position where it fits the
  // picture best (pixels with the same colour number should look the same).
  const SNAP = 3;
  const lumBuf = new Float32Array(W * H);
  const sprPix = new Int16Array(16 * 8 * 3);   // r, c, colour number for one sprite
  const sum = new Float64Array(4), sq = new Float64Array(4), n = new Float64Array(4);

  function bestOffset(sx, sy, count) {
    let bestDx = 0, bestDy = 0, bestScore = Infinity;
    for (let dy = -SNAP; dy <= SNAP; dy++) {
      for (let dx = -SNAP; dx <= SNAP; dx++) {
        sum.fill(0); sq.fill(0); n.fill(0);
        let inside = 0;
        for (let k = 0; k < count; k++) {
          const y = sy + sprPix[k * 3] + dy, x = sx + sprPix[k * 3 + 1] + dx;
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const ci = sprPix[k * 3 + 2], l = lumBuf[y * W + x];
          sum[ci] += l; sq[ci] += l * l; n[ci]++; inside++;
        }
        if (!inside) continue;
        let score = 0;
        for (let ci = 1; ci < 4; ci++) if (n[ci]) score += sq[ci] - sum[ci] * sum[ci] / n[ci];
        // different colour numbers should look different: reward contrast
        let contrast = 0;
        for (let a = 1; a < 4; a++) for (let b = a + 1; b < 4; b++)
          if (n[a] && n[b]) contrast += Math.abs(sum[a] / n[a] - sum[b] / n[b]);
        score = score / inside - contrast * 0.05 + (Math.abs(dx) + Math.abs(dy)) * 1e-4;
        if (score < bestScore) { bestScore = score; bestDx = dx; bestDy = dy; }
      }
    }
    return [bestDx, bestDy];
  }

  function buildLayers(d) {
    layersReady = false;
    if (mem.state !== 'ok' || !mem.vram) return;
    const io = mem.io, oam = mem.oam, vram = mem.vram;
    const lcdc = io[0x40];
    if (!(lcdc & 0x80)) return;                         // screen is off

    spriteMask.fill(0);
    windowMask.fill(0);

    // Window layer (HUD / text boxes): enabled by LCDC bit 5, placed at WX-7, WY
    if (lcdc & 0x20) {
      const wy = io[0x4A], wx = io[0x4B] - 7;
      if (wy < H && wx < W) {
        for (let y = Math.max(0, wy); y < H; y++) {
          windowMask.fill(1, y * W + Math.max(0, wx), y * W + W);
        }
      }
    }

    // Sprites: LCDC bit 1 = on, bit 2 = 8×16 size
    if (lcdc & 0x02) {
      for (let p = 0, i = 0; p < W * H; p++, i += 4) {
        lumBuf[p] = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      }
      const tall = (lcdc & 0x04) !== 0;
      const sh = tall ? 16 : 8;
      for (let n = 0; n < 40; n++) {
        const sy = oam[n * 4] - 16, sx = oam[n * 4 + 1] - 8;
        if (sy <= -sh || sy >= H || sx <= -8 || sx >= W) continue;   // hidden
        let tile = oam[n * 4 + 2];
        const attr = oam[n * 4 + 3];
        if (tall) tile &= 0xFE;
        const bank = (mem.gbc && (attr & 0x08)) ? 0x2000 : 0;
        const flipX = attr & 0x20, flipY = attr & 0x40;
        // 1) the sprite's own shape (colour 0 = see-through)
        let count = 0;
        for (let r = 0; r < sh; r++) {
          const row = flipY ? sh - 1 - r : r;
          const a = bank + tile * 16 + row * 2;
          const lo = vram[a], hiB = vram[a + 1];
          for (let c = 0; c < 8; c++) {
            const bit = flipX ? c : 7 - c;
            const ci = (((hiB >> bit) & 1) << 1) | ((lo >> bit) & 1);
            if (ci) { sprPix[count * 3] = r; sprPix[count * 3 + 1] = c; sprPix[count * 3 + 2] = ci; count++; }
          }
        }
        if (!count) continue;
        // 2) line it up with the current picture, then mark its pixels
        const [dx, dy] = bestOffset(sx, sy, count);
        for (let k = 0; k < count; k++) {
          const y = sy + sprPix[k * 3] + dy, x = sx + sprPix[k * 3 + 1] + dx;
          if (x >= 0 && y >= 0 && x < W && y < H) spriteMask[y * W + x] = 1;
        }
      }
    }
    layersReady = true;
  }

  function buildHeights() {
    const img = buildColourHeights();
    if (on && mem.state === 'idle' && running()) startMemory();
    pollMemory();
    buildLayers(img.data);
    if (!layersReady) return img;

    // Layers known: sprites tallest, window a raised panel, background lower
    const d = img.data;
    for (let p = 0, i = 0; p < W * H; p++, i += 4) {
      if (spriteMask[p]) {
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        d[i + 3] = Math.round((0.8 + 0.2 * (1 - lum)) * 255);
      } else if (windowMask[p]) {
        d[i + 3] = Math.round(0.15 * 255 + d[i + 3] * 0.25);   // HUD panel, icons slightly raised
      } else {
        d[i + 3] = d[i + 3] >> 1;                         // background: half height
      }
    }
    return img;
  }

  function modeName() {
    if (mem.state === 'ok' && layersReady) return 'SPRITE MODE';
    if (mem.state === 'failed') return 'COLOUR MODE';
    return '';
  }
  let shownMode = '';
  let lastImg = null;
  function updateModeLabel() {
    const m = modeName();
    if (on && m && m !== shownMode) { shownMode = m; toast('3D · ' + m + ' · DRAG TO TILT', 2200); }
    window.webBoy3D = {
      mode: m || 'starting',
      // height (0-1) of a screen pixel in the last frame — handy for checking
      heightAt: (x, y) => (lastImg ? lastImg.data[(y * W + x) * 4 + 3] / 255 : null),
      // for checking: how well the sprite layer matches the picture
      _debug: () => ({ mask: spriteMask, img: lastImg && lastImg.data })
    };
  }

  // ---------------- drawing ----------------
  function resize() {
    const r = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    resize();

    // copy the current game picture into the texture
    gl.bindTexture(gl.TEXTURE_2D, tex);
    try {
      const img = buildHeights();
      lastImg = img;
      updateModeLabel();
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
    } catch (_) { /* picture not ready yet */ }

    // gentle sway when you're not touching it
    const idle = performance.now() - lastTouch > 4000;
    const y = yaw + (idle ? Math.sin(t / 1600) * 0.10 : 0);
    const p = pitch + (idle ? Math.sin(t / 2300) * 0.04 : 0);

    // camera orbits the board; distance chosen so the board fills the view
    const aspect = view.width / view.height;
    const fitH = 72 / Math.tan(FOV / 2);
    const fitW = 80 / Math.tan(FOV / 2) / aspect;
    // step back further when tilted/turned so the whole board stays in view
    const dist = Math.max(fitH, fitW) * (1.0 + 0.22 * Math.sin(p) + 0.25 * Math.abs(Math.sin(y))) + DEPTH;
    const cy = Math.cos(y), sy = Math.sin(y);
    const ex = 0, ey = -dist * Math.sin(p), ez = dist * Math.cos(p);
    const eye = [ex * cy - ey * sy, ex * sy + ey * cy, ez];
    const up = [-sy, cy, 0];
    const mvp = mul(perspective(FOV, aspect, 10, dist * 3), lookAt(eye, [0, 0, DEPTH * 0.3], up));

    gl.viewport(0, 0, view.width, view.height);
    gl.clearColor(0.17, 0.18, 0.21, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uMVP, false, mvp);
    gl.uniform1f(uDepth, DEPTH);
    gl.uniform1f(uBase, BASE);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 30, W * H);
  }

  // ---------------- on / off ----------------
  function setMode(want, quiet) {
    if (want) {
      let ok = false;
      try { ok = initGL(); } catch (e) { console.error('3D mode failed:', e); }
      if (!ok) { if (!quiet) toast('3D NOT SUPPORTED HERE', 2500); want = false; }
    }
    on = want;
    document.body.classList.toggle('mode-3d', on);
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    cancelAnimationFrame(raf);
    if (on) {
      yaw = DEFAULT_YAW; pitch = DEFAULT_PITCH; lastTouch = -1e9;
      raf = requestAnimationFrame(frame);
      shownMode = '';
      if (!quiet) toast('3D ON', 1200);
    } else if (!quiet) {
      toast('3D OFF');
    }
    try { localStorage.setItem('webboy-3d', on ? '1' : '0'); } catch (_) {}
  }

  btn.addEventListener('click', () => setMode(!on));
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Digit3' && !e.repeat && !document.getElementById('gameboy').classList.contains('hidden')) {
      e.preventDefault();
      setMode(!on);
    }
  });

  // Pause drawing while the tab is hidden (saves battery)
  document.addEventListener('visibilitychange', () => {
    if (!on) return;
    cancelAnimationFrame(raf);
    if (!document.hidden) raf = requestAnimationFrame(frame);
  });

  // Remember the player's choice
  try { if (localStorage.getItem('webboy-3d') === '1') setMode(true, true); } catch (_) {}
})();
