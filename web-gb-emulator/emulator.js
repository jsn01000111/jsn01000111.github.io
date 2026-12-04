/*!
 * Web Boy — browser handheld emulator shell
 * Copyright (c) 2026 JSN01000111
 * Licensed under the GNU GPL v3.0 or later. See README.md.
 */

(() => {
  'use strict';

  // The UMD build exposes the emulator as window.WasmBoy.WasmBoy
  const WB = (window.WasmBoy && window.WasmBoy.WasmBoy) || window.WasmBoy || null;

  const canvas = document.getElementById('screen');
  const romLoader = document.getElementById('rom-loader');
  const gameboy = document.getElementById('gameboy');
  const introScreen = document.getElementById('intro-screen');
  const continueButton = document.getElementById('continue-button');
  const screenMsg = document.getElementById('screen-msg');
  const powerLed = document.getElementById('power-led');
  const dpad = document.getElementById('dpad');
  const dpadCross = dpad.querySelector('.dpad-cross');

  let configured = false;
  let romLoaded = false;

  // ---------------- Joypad state ----------------
  const joypad = {
    UP: false, DOWN: false, LEFT: false, RIGHT: false,
    A: false, B: false, START: false, SELECT: false
  };

  // A button stays down while ANY source holds it (a finger, a key...).
  // This stops one finger lifting from cancelling another finger's press.
  const holders = {};
  const pressedAt = {};
  const releaseTimers = {};
  Object.keys(joypad).forEach((k) => { holders[k] = new Set(); });

  // Quick taps can be shorter than one emulator frame (~16 ms), so the game
  // never sees them. Every press is kept down for at least this long.
  const MIN_HOLD_MS = 90;

  function sendJoypad() {
    if (!romLoaded || !WB) return;
    try { WB.setJoypadState({ ...joypad }); } catch (e) { /* ignore */ }
  }

  function applyButton(name, down) {
    if (joypad[name] === down) return;
    joypad[name] = down;
    if (down && navigator.vibrate) navigator.vibrate(10);
    const el = document.querySelector(`[data-key="${name}"]`);
    if (el) el.classList.toggle('pressed', down);
    if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(name)) updateDpadTilt();
    sendJoypad();
  }

  function hold(name, src) {
    holders[name].add(src);
    clearTimeout(releaseTimers[name]);
    if (!joypad[name]) {
      pressedAt[name] = performance.now();
      applyButton(name, true);
    }
  }

  function unhold(name, src) {
    holders[name].delete(src);
    if (holders[name].size || !joypad[name]) return;
    const wait = MIN_HOLD_MS - (performance.now() - pressedAt[name]);
    clearTimeout(releaseTimers[name]);
    if (wait > 0) {
      releaseTimers[name] = setTimeout(() => {
        if (!holders[name].size) applyButton(name, false);
      }, wait);
    } else {
      applyButton(name, false);
    }
  }

  // Hold exactly the buttons in `wanted` for this source; release the rest.
  function setHeld(src, names, wanted) {
    names.forEach((n) => (wanted.includes(n) ? hold(n, src) : unhold(n, src)));
  }

  function releaseAll() {
    Object.keys(joypad).forEach((k) => {
      holders[k].clear();
      clearTimeout(releaseTimers[k]);
      applyButton(k, false);
    });
  }

  // Tilt the cross toward the pressed direction(s)
  function updateDpadTilt() {
    const x = (joypad.RIGHT ? 1 : 0) - (joypad.LEFT ? 1 : 0);
    const y = (joypad.DOWN ? 1 : 0) - (joypad.UP ? 1 : 0);
    dpadCross.style.transform =
      `perspective(400px) rotateX(${-y * 12}deg) rotateY(${x * 12}deg)`;
  }

  // Generic touch zone: tracks each finger separately, follows it as it
  // slides, and asks `pick(x, y)` which buttons that finger is on.
  function touchZone(el, names, pick) {
    const active = new Set();
    const end = (e) => {
      if (!active.has(e.pointerId)) return;
      active.delete(e.pointerId);
      setHeld('p' + e.pointerId, names, []);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      active.add(e.pointerId);
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      setHeld('p' + e.pointerId, names, pick(e.clientX, e.clientY));
    });
    el.addEventListener('pointermove', (e) => {
      if (active.has(e.pointerId)) setHeld('p' + e.pointerId, names, pick(e.clientX, e.clientY));
    });
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function centerOf(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
  }

  // ---------------- D-pad: one surface, slide between directions, diagonals ----------------
  const DIRS = ['UP', 'DOWN', 'LEFT', 'RIGHT'];
  touchZone(dpad, DIRS, (x, y) => {
    const c = centerOf(dpad);
    const dx = x - c.x, dy = y - c.y;
    if (Math.hypot(dx, dy) < c.r * 0.12) return []; // tiny dead zone in the middle
    const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)); // -4..4, 45° each
    const out = [];
    if ([-1, 0, 1].includes(sector)) out.push('RIGHT');
    if ([1, 2, 3].includes(sector)) out.push('DOWN');
    if ([3, 4, -4, -3].includes(sector)) out.push('LEFT');
    if ([-3, -2, -1].includes(sector)) out.push('UP');
    return out;
  });

  // ---------------- A / B: the whole slanted pad is touchable ----------------
  // Touching anywhere on the pad presses the nearest button. Touching the gap
  // between them presses both (A+B), and you can roll your thumb across.
  const abPad = document.querySelector('.ab');
  const btnA = document.querySelector('[data-key="A"]');
  const btnB = document.querySelector('[data-key="B"]');
  touchZone(abPad, ['A', 'B'], (x, y) => {
    const a = centerOf(btnA), b = centerOf(btnB);
    const dA = Math.hypot(x - a.x, y - a.y);
    const dB = Math.hypot(x - b.x, y - b.y);
    if (Math.abs(dA - dB) < a.r * 0.3) return ['A', 'B'];
    return [dA < dB ? 'A' : 'B'];
  });

  // ---------------- Start / Select: label + surrounding area count too ----------------
  document.querySelectorAll('.pill-item').forEach((item) => {
    const key = item.querySelector('[data-key]').dataset.key;
    touchZone(item, [key], () => [key]);
  });

  // ---------------- Keyboard ----------------
  const keyMap = {
    ArrowUp: 'UP', ArrowDown: 'DOWN', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT',
    KeyW: 'UP', KeyS: 'DOWN', KeyA: 'LEFT', KeyD: 'RIGHT',
    KeyZ: 'A', KeyX: 'B',
    Enter: 'START',
    ShiftRight: 'SELECT', ShiftLeft: 'SELECT', Backspace: 'SELECT'
  };

  function emulatorVisible() { return !gameboy.classList.contains('hidden'); }

  document.addEventListener('keydown', (e) => {
    const btn = keyMap[e.code];
    if (btn && emulatorVisible()) { e.preventDefault(); hold(btn, 'k' + e.code); }
  });
  document.addEventListener('keyup', (e) => {
    const btn = keyMap[e.code];
    if (btn && emulatorVisible()) { e.preventDefault(); unhold(btn, 'k' + e.code); }
  });

  // Never leave a button stuck when the tab loses focus
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  });

  // ---------------- Intro screen / mobile detection ----------------
  function isMobile() {
    const ua = navigator.userAgent || '';
    return /android|iphone|ipad|ipod|blackberry|windows phone|mobi/i.test(ua) ||
      (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)); // iPadOS
  }

  function showEmulator() {
    introScreen.classList.add('hidden');
    gameboy.classList.remove('hidden');
  }

  if (isMobile() || window.innerWidth <= 768) {
    showEmulator();
  } else {
    continueButton.hidden = false;
    continueButton.addEventListener('click', showEmulator);
    // Switch automatically if the window is narrowed, but never kick the
    // user back to the intro once they're in.
    window.addEventListener('resize', () => {
      if (window.innerWidth <= 768) showEmulator();
    });
  }

  // ---------------- Screen messages / LED ----------------
  function showMessage(title, sub, isError) {
    screenMsg.innerHTML = `<strong>${title}</strong>${sub ? `<small>${sub}</small>` : ''}`;
    screenMsg.classList.toggle('error', !!isError);
    screenMsg.classList.remove('hidden');
  }
  function hideMessage() { screenMsg.classList.add('hidden'); }
  function setPower(on) { powerLed.classList.toggle('on', on); }

  // Tap the screen to load a ROM until one is running
  screenMsg.addEventListener('click', () => romLoader.click());

  // Mobile browsers only allow audio after a user gesture
  document.addEventListener('pointerdown', () => {
    if (WB && configured && WB.resumeAudioContext) {
      try { WB.resumeAudioContext(); } catch (_) {}
    }
  });

  // ---------------- Emulator setup + ROM loading ----------------
  async function ensureConfigured() {
    if (configured) return;
    if (!WB) throw new Error('Emulator library failed to load (check your connection).');
    await WB.config({
      headless: false,
      isAudioEnabled: true,
      useGbcWhenOptional: true,
      gameboyFrameRate: 60
    }, canvas);
    // We drive input ourselves, so turn off WasmBoy's built-in keyboard handler
    if (typeof WB.disableDefaultJoypad === 'function') WB.disableDefaultJoypad();
    configured = true;
  }

  romLoader.addEventListener('change', async (event) => {
    const file = event.target.files[0];
    event.target.value = ''; // allow re-selecting the same file later
    if (!file) return;

    showMessage('LOADING…', file.name);
    try {
      await ensureConfigured();
      if (romLoaded) { try { await WB.pause(); } catch (_) {} }

      const romData = new Uint8Array(await file.arrayBuffer());
      await WB.loadROM(romData);
      await WB.play();

      romLoaded = true;
      hideMessage();
      setPower(true);
      sendJoypad();
    } catch (error) {
      console.error('Error loading ROM:', error);
      romLoaded = false;
      setPower(false);
      showMessage('LOAD ERROR', (error && error.message) || 'Use a valid .gb / .gbc file', true);
    }
  });
})();
