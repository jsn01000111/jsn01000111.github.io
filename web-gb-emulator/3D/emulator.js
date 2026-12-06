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
  // might miss them. A press is kept for at least ~2 frames — short enough
  // that you can't feel it, long enough that the game always sees it.
  const FRAME_MS = 17;
  const MIN_HOLD_MS = 34;
  const HAPTICS = true; // set to false to turn off the tiny vibration

  function sendJoypad() {
    if (!romLoaded || !WB) return;
    try { WB.setJoypadState({ ...joypad }); } catch (e) { /* ignore */ }
  }

  // WasmBoy has its own built-in keyboard/gamepad reader. If it is on, it
  // sends ITS state to the game every frame, overwriting our touch buttons,
  // so presses only "land" now and then — which feels like input lag.
  // WasmBoy can switch it back on when a game loads or starts, so we keep
  // switching it off.
  function takeOverJoypad() {
    if (WB && typeof WB.disableDefaultJoypad === 'function') {
      try { WB.disableDefaultJoypad(); } catch (_) {}
    }
  }

  // While a game runs: keep the built-in reader off, and re-send any held
  // buttons every frame so a press can never get lost.
  let frameCount = 0;
  function inputLoop() {
    if (romLoaded) {
      if (++frameCount % 30 === 0) takeOverJoypad();
      if (Object.values(joypad).some(Boolean)) sendJoypad();
    }
    requestAnimationFrame(inputLoop);
  }
  requestAnimationFrame(inputLoop);

  function applyButton(name, down) {
    if (joypad[name] === down) return;
    joypad[name] = down;
    sendJoypad(); // tell the game FIRST, then do the visual / haptic extras
    const el = document.querySelector(`[data-key="${name}"]`);
    if (el) el.classList.toggle('pressed', down);
    if (['UP', 'DOWN', 'LEFT', 'RIGHT'].includes(name)) updateDpadTilt();
    if (down && HAPTICS && navigator.vibrate) navigator.vibrate(6);
  }

  function press(name) {
    pressedAt[name] = performance.now();
    applyButton(name, true);
  }

  function scheduleRelease(name) {
    const wait = MIN_HOLD_MS - (performance.now() - pressedAt[name]);
    if (wait <= 0) { applyButton(name, false); return; }
    releaseTimers[name] = setTimeout(() => {
      releaseTimers[name] = null;
      if (!holders[name].size) applyButton(name, false);
    }, wait);
  }

  function hold(name, src) {
    holders[name].add(src);
    if (releaseTimers[name]) {
      // Fast double-tap: the previous tap is still being held for the game.
      // Release it now, then press again one frame later, so the game sees
      // two separate presses instead of one long one.
      clearTimeout(releaseTimers[name]);
      applyButton(name, false);
      releaseTimers[name] = setTimeout(() => {
        releaseTimers[name] = null;
        press(name);
        if (!holders[name].size) scheduleRelease(name);
      }, FRAME_MS);
      return;
    }
    if (!joypad[name]) press(name);
  }

  function unhold(name, src) {
    holders[name].delete(src);
    if (holders[name].size || releaseTimers[name] || !joypad[name]) return;
    scheduleRelease(name);
  }

  // Hold exactly the buttons in `wanted` for this source; release the rest.
  function setHeld(src, names, wanted) {
    names.forEach((n) => (wanted.includes(n) ? hold(n, src) : unhold(n, src)));
  }

  function releaseAll() {
    Object.keys(joypad).forEach((k) => {
      holders[k].clear();
      clearTimeout(releaseTimers[k]);
      releaseTimers[k] = null;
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

  // Button positions are measured once and cached (measuring on every
  // finger move forces the browser to re-layout, which adds lag).
  const geoCache = new Map();
  function centerOf(el) {
    let g = geoCache.get(el);
    if (!g) {
      const r = el.getBoundingClientRect();
      g = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
      geoCache.set(el, g);
    }
    return g;
  }
  ['resize', 'orientationchange', 'scroll'].forEach((ev) =>
    window.addEventListener(ev, () => geoCache.clear(), { passive: true }));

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
    if (!emulatorVisible()) return;
    const btn = keyMap[e.code];
    if (btn) { e.preventDefault(); hold(btn, 'k' + e.code); return; }
    if (e.repeat) return;
    if (e.code === 'Digit1') { e.preventDefault(); saveState(); }
    else if (e.code === 'Digit2') { e.preventDefault(); loadState(); }
    else if (e.code === 'KeyF') { e.preventDefault(); toggleFullscreen(); }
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
    geoCache.clear();
    introScreen.classList.add('hidden');
    gameboy.classList.remove('hidden');
    document.body.classList.add('playing');
    setTimeout(maybeShowIosHint, 0);   // runs after the rest of the setup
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

  // Small message at the bottom of the game screen
  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function toast(text, ms = 1400) {
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }
  window.webBoyToast = toast;   // shared with diorama.js (3D mode)
  // diorama.js (3D mode) reads the emulator's video memory through this
  window.webBoy = {
    get core() { return WB; },
    get running() { return romLoaded && configured; }
  };

  // Mobile browsers only allow audio after a user gesture
  function unlockAudio() {
    if (WB && configured && WB.resumeAudioContext) {
      try { WB.resumeAudioContext(); } catch (_) {}
    }
  }
  ['pointerdown', 'pointerup', 'touchend', 'keydown'].forEach((ev) =>
    document.addEventListener(ev, unlockAudio, { passive: true }));

  // ---------------- Full screen (hides address bar + phone nav buttons) ----------------
  const fsBtn = document.getElementById('fs-btn');
  const iosHint = document.getElementById('ios-hint');
  const rootEl = document.documentElement;

  const isIOS = /iphone|ipod|ipad/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const isStandalone = () =>
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches ||
    navigator.standalone === true;
  const canFullscreen = () =>
    !!(rootEl.requestFullscreen || rootEl.webkitRequestFullscreen);
  const isFullscreen = () =>
    !!(document.fullscreenElement || document.webkitFullscreenElement);

  async function enterFullscreen() {
    try {
      if (rootEl.requestFullscreen) await rootEl.requestFullscreen({ navigationUI: 'hide' });
      else if (rootEl.webkitRequestFullscreen) rootEl.webkitRequestFullscreen();
    } catch (_) { /* browser said no — nothing to do */ }
  }
  function exitFullscreen() {
    try {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch (_) {}
  }
  function toggleFullscreen() {
    if (!canFullscreen()) { showIosHint(true); return; }
    if (isFullscreen()) {
      autoFs = false;            // player chose to leave full screen: stop auto mode
      exitFullscreen();
    } else {
      autoFs = true;
      enterFullscreen();
    }
  }
  fsBtn.addEventListener('click', toggleFullscreen);
  if (isStandalone()) fsBtn.hidden = true;   // installed app is already full screen

  // Go full screen automatically on tap (browsers only allow it right after a
  // tap). Android drops out of full screen when the ROM file picker opens, so
  // we re-enter on the next tap. Turn it off with the full-screen button.
  let autoFs = isMobile() && !isStandalone();
  function autoFullscreen(e) {
    if (!autoFs || !canFullscreen() || isFullscreen()) return;
    // Not on the top bar: switching to full screen resizes the page mid-tap,
    // which made SAVE / LOAD / OFF-ON taps miss their button.
    if (e && e.target && e.target.closest && e.target.closest('.top-bar')) return;
    enterFullscreen();
  }
  gameboy.addEventListener('pointerup', autoFullscreen, true);
  gameboy.addEventListener('touchend', autoFullscreen, { capture: true, passive: true });

  // Layout changes size when entering/leaving full screen
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) =>
    document.addEventListener(ev, () => geoCache.clear()));

  // iPhone Safari can't hide its bars from a web page; "Add to Home Screen" can.
  function showIosHint(force) {
    if (!isIOS || isStandalone()) return;
    if (!force) {
      try { if (localStorage.getItem('webboy-ios-hint')) return; } catch (_) {}
    }
    iosHint.hidden = false;
  }
  function maybeShowIosHint() { if (!canFullscreen()) showIosHint(false); }
  document.getElementById('ios-hint-close').addEventListener('click', () => {
    iosHint.hidden = true;
    try { localStorage.setItem('webboy-ios-hint', '1'); } catch (_) {}
  });

  // ---------------- Save states ----------------
  const saveBtn = document.getElementById('save-btn');
  const loadBtn = document.getElementById('load-btn');
  let stateBusy = false;

  function updateStateButtons() {
    saveBtn.disabled = loadBtn.disabled = !romLoaded || stateBusy;
  }
  updateStateButtons();

  async function resumeGame() {
    try { await WB.play(); } catch (_) {}
    takeOverJoypad();
    sendJoypad();
  }

  // Web Boy keeps its OWN copy of each save (one slot per game) in the
  // browser's IndexedDB, instead of relying only on WasmBoy's storage.
  let romKey = null;            // identifies the loaded game
  const memorySlots = {};       // backup copy for this session (if storage is blocked)

  function openDB() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('no IndexedDB')); return; }
      const req = indexedDB.open('webboy', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('states');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function dbPut(key, value) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('states', 'readwrite');
      tx.objectStore('states').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function dbGet(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction('states', 'readonly').objectStore('states').get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // A fingerprint of the ROM, so each game gets its own save slot
  async function makeRomKey(bytes, file) {
    try {
      if (crypto && crypto.subtle) {
        const hash = await crypto.subtle.digest('SHA-256', bytes);
        return 'rom-' + Array.from(new Uint8Array(hash).slice(0, 12))
          .map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    return 'rom-' + file.name + '-' + file.size;
  }

  const copyOf = (obj) => (typeof structuredClone === 'function' ? structuredClone(obj) : obj);
  const shortErr = (e) => String((e && (e.message || e.name)) || e || 'unknown error').slice(0, 40);

  async function saveState() {
    if (!romLoaded) { toast('NO GAME'); return; }
    if (stateBusy) return;
    if (typeof WB.saveState !== 'function') { toast('NOT SUPPORTED'); return; }
    stateBusy = true; updateStateButtons();
    try {
      const state = await WB.saveState();          // WasmBoy pauses the game while saving
      if (!state || !state.wasmboyMemory) throw new Error('emulator returned no state');
      const entry = { date: Date.now(), state };
      memorySlots[romKey] = copyOf(entry);
      try {
        await dbPut(romKey, entry);
        toast('STATE SAVED');
      } catch (e) {
        console.warn('Could not store save permanently:', e);
        toast('SAVED (THIS SESSION ONLY)', 2500);
      }
    } catch (e) {
      console.error('Save state failed:', e);
      toast('SAVE FAILED: ' + shortErr(e), 4000);
    } finally {
      await resumeGame();
      stateBusy = false; updateStateButtons();
    }
  }

  async function findLatestState() {
    // 1) Web Boy's own saved slot
    try {
      const entry = await dbGet(romKey);
      if (entry && entry.state) return entry.state;
    } catch (e) { console.warn('Reading saved slot failed:', e); }
    // 2) copy kept in memory this session
    if (memorySlots[romKey]) return copyOf(memorySlots[romKey]).state;
    // 3) saves WasmBoy stored itself (e.g. from an older version of this page)
    if (typeof WB.getSaveStates === 'function') {
      try {
        const states = (await WB.getSaveStates()) || [];
        if (states.length) {
          const manual = states.filter((st) => !st.isAuto);
          return (manual.length ? manual : states)
            .slice().sort((a, b) => (b.date || 0) - (a.date || 0))[0];
        }
      } catch (e) { console.warn('WasmBoy getSaveStates failed:', e); }
    }
    return null;
  }

  async function loadState() {
    if (!romLoaded) { toast('NO GAME'); return; }
    if (stateBusy) return;
    if (typeof WB.loadState !== 'function') { toast('NOT SUPPORTED'); return; }
    stateBusy = true; updateStateButtons();
    try {
      const state = await findLatestState();
      if (!state) { toast('NO SAVE YET'); return; }
      releaseAll();
      await WB.loadState(state);
      toast('STATE LOADED');
    } catch (e) {
      console.error('Load state failed:', e);
      toast('LOAD FAILED: ' + shortErr(e), 4000);
    } finally {
      await resumeGame();
      stateBusy = false; updateStateButtons();
    }
  }

  saveBtn.addEventListener('click', saveState);
  loadBtn.addEventListener('click', loadState);

  // ---------------- Offline / installable app ----------------
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  // ---------------- Emulator setup + ROM loading ----------------
  async function ensureConfigured() {
    if (configured) return;
    if (!WB) throw new Error('Emulator library failed to load (check your connection).');
    await WB.config({
      headless: false,
      isAudioEnabled: true,
      useGbcWhenOptional: true
    }, canvas);
    // We drive input ourselves, so turn off WasmBoy's built-in keyboard handler
    takeOverJoypad();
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
      romKey = await makeRomKey(romData, file);
      await WB.loadROM(romData);
      takeOverJoypad();
      await WB.play();
      takeOverJoypad();

      romLoaded = true;
      updateStateButtons();
      hideMessage();
      setPower(true);
      sendJoypad();
    } catch (error) {
      console.error('Error loading ROM:', error);
      romLoaded = false;
      updateStateButtons();
      setPower(false);
      showMessage('LOAD ERROR', (error && error.message) || 'Use a valid .gb / .gbc file', true);
    }
  });
})();
