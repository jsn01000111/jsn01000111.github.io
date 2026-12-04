/*!
 * Web Boy — browser handheld emulator shell
 * Copyright (c) 2026 JSN01000111
 * Licensed under the GNU GPL v3.0 or later. See README.md.
 */
/*!
 * Web Boy
 * Copyright (c) 2026 Your Name
 * Emulation powered by WasmBoy (GPL-3.0) — see README.md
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

  function sendJoypad() {
    if (!romLoaded || !WB) return;
    try { WB.setJoypadState({ ...joypad }); } catch (e) { /* ignore */ }
  }

  function setButton(name, down) {
    if (joypad[name] === down) return;
    joypad[name] = down;
    if (down && navigator.vibrate) navigator.vibrate(8);
    const el = document.querySelector(`[data-key="${name}"]`);
    if (el) el.classList.toggle('pressed', down);
    if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(name)) updateDpadTilt();
    sendJoypad();
  }

  function releaseAll() {
    Object.keys(joypad).forEach((k) => setButton(k, false));
  }

  // Tilt the cross toward the pressed direction(s)
  function updateDpadTilt() {
    const x = (joypad.RIGHT ? 1 : 0) - (joypad.LEFT ? 1 : 0);
    const y = (joypad.DOWN ? 1 : 0) - (joypad.UP ? 1 : 0);
    dpadCross.style.transform =
      `perspective(400px) rotateX(${-y * 12}deg) rotateY(${x * 12}deg)`;
  }

  // ---------------- A / B / Start / Select ----------------
  // Pointer events + pointer capture: multitouch-safe, no stuck buttons.
  document.querySelectorAll('[data-key]').forEach((btn) => {
    const key = btn.dataset.key;
    const up = () => setButton(key, false);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
      setButton(key, true);
    });
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // ---------------- D-pad (one surface, slide between directions, diagonals) ----------------
  let dpadPointer = null;

  function dpadFromPoint(clientX, clientY) {
    const r = dpad.getBoundingClientRect();
    const dx = clientX - (r.left + r.width / 2);
    const dy = clientY - (r.top + r.height / 2);
    const dead = r.width * 0.08;
    let up = false, down = false, left = false, right = false;
    if (Math.hypot(dx, dy) > dead) {
      // 8 sectors of 45°
      const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)); // -4..4
      right = [-1, 0, 1].includes(sector);
      down = [1, 2, 3].includes(sector);
      left = [3, 4, -4, -3].includes(sector);
      up = [-3, -2, -1].includes(sector);
    }
    setButton('UP', up);
    setButton('DOWN', down);
    setButton('LEFT', left);
    setButton('RIGHT', right);
  }

  function dpadRelease() {
    dpadPointer = null;
    ['UP', 'DOWN', 'LEFT', 'RIGHT'].forEach((k) => setButton(k, false));
  }

  dpad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dpadPointer = e.pointerId;
    try { dpad.setPointerCapture(e.pointerId); } catch (_) {}
    dpadFromPoint(e.clientX, e.clientY);
  });
  dpad.addEventListener('pointermove', (e) => {
    if (e.pointerId === dpadPointer) dpadFromPoint(e.clientX, e.clientY);
  });
  dpad.addEventListener('pointerup', dpadRelease);
  dpad.addEventListener('pointercancel', dpadRelease);
  dpad.addEventListener('lostpointercapture', dpadRelease);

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
    if (btn && emulatorVisible()) { e.preventDefault(); setButton(btn, true); }
  });
  document.addEventListener('keyup', (e) => {
    const btn = keyMap[e.code];
    if (btn && emulatorVisible()) { e.preventDefault(); setButton(btn, false); }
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
