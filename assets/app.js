/* ============================================================
   20·20·20 — Eye break timer
   Plain JS, no build step. One codebase for Linux, Windows, Android.
   ============================================================ */
(() => {
  "use strict";

  /* ---------- Constants ---------- */

  const SETTINGS_KEY = "twenty20.settings.v1";
  const STATS_KEY = "twenty20.stats.v1";
  const RING_RADIUS = 140;
  const RING_C = 2 * Math.PI * RING_RADIUS;

  const DEFAULTS = Object.freeze({
    focusMin: 20,
    breakSec: 20,
    alertMode: "both", // both | notify | sound | none
    soundKind: "chime", // chime | bell | beep
    volume: 70,
    autoStart: true,
    // Screens are usually left on when a desktop app runs; on phones that
    // would just drain the battery, so default to off for touch devices.
    keepAwake: !window.matchMedia("(pointer: coarse)").matches,
  });

  const LIMITS = {
    focusMin: [1, 90],
    breakSec: [5, 120],
    volume: [0, 100],
  };

  const SOUNDS = ["chime", "bell", "beep"];
  const MODES = ["both", "notify", "sound", "none"];

  /* ---------- Helpers ---------- */

  const $ = (sel) => document.querySelector(sel);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const pad = (n) => String(n).padStart(2, "0");
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage may be unavailable (private mode) — timer still works */
    }
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /* ---------- Settings ---------- */

  function loadSettings() {
    const raw = loadJSON(SETTINGS_KEY, {}) || {};
    const s = { ...DEFAULTS };

    if (Number.isFinite(Number(raw.focusMin))) s.focusMin = clamp(Math.round(raw.focusMin), ...LIMITS.focusMin);
    if (Number.isFinite(Number(raw.breakSec))) s.breakSec = clamp(Math.round(raw.breakSec), ...LIMITS.breakSec);
    if (MODES.includes(raw.alertMode)) s.alertMode = raw.alertMode;
    if (SOUNDS.includes(raw.soundKind)) s.soundKind = raw.soundKind;
    if (Number.isFinite(Number(raw.volume))) s.volume = clamp(Math.round(raw.volume), ...LIMITS.volume);
    if (typeof raw.autoStart === "boolean") s.autoStart = raw.autoStart;
    if (typeof raw.keepAwake === "boolean") s.keepAwake = raw.keepAwake;

    return s;
  }

  const settings = loadSettings();

  function persistSettings() {
    saveJSON(SETTINGS_KEY, settings);
  }

  /* ---------- Stats ---------- */

  let stats = (() => {
    const raw = loadJSON(STATS_KEY, null);
    if (raw && raw.date === todayKey() && Number.isFinite(raw.rounds)) {
      return { date: raw.date, rounds: Math.max(0, Math.floor(raw.rounds)) };
    }
    return { date: todayKey(), rounds: 0 };
  })();

  function addRound() {
    if (stats.date !== todayKey()) stats = { date: todayKey(), rounds: 0 };
    stats.rounds += 1;
    saveJSON(STATS_KEY, stats);
    renderRounds();
  }

  /* ---------- DOM ---------- */

  const el = {
    html: document.documentElement,
    phaseLabel: $("#phaseLabel"),
    timeLabel: $("#timeLabel"),
    hintLabel: $("#hintLabel"),
    ring: $("#ringProgress"),
    breakTip: $("#breakTip"),
    startBtn: $("#startBtn"),
    resetBtn: $("#resetBtn"),
    skipBtn: $("#skipBtn"),
    rounds: $("#roundsLabel"),
    settingsBtn: $("#settingsBtn"),
    dialog: $("#settingsDialog"),
    installBtn: $("#installBtn"),
    toastHost: $("#toastHost"),
    notifyStatus: $("#notifyStatus"),
    form: {
      focusMin: $("#focusMin"),
      breakSec: $("#breakSec"),
      focusOut: $("#focusOut"),
      breakOut: $("#breakOut"),
      volume: $("#volume"),
      volumeOut: $("#volumeOut"),
      soundKind: $("#soundKind"),
      autoStart: $("#autoStart"),
      keepAwake: $("#keepAwake"),
      testAlert: $("#testAlertBtn"),
      resetStats: $("#resetStatsBtn"),
      modeRadios: Array.from(document.querySelectorAll('input[name="alertMode"]')),
    },
  };

  if (el.ring) {
    el.ring.style.strokeDasharray = String(RING_C);
    el.ring.style.strokeDashoffset = "0";
  }

  /* ---------- Timer state ---------- */

  const state = {
    phase: "focus", // focus | break
    running: false,
    endAt: 0,
    remaining: settings.focusMin * 60_000,
    total: settings.focusMin * 60_000,
  };

  const durationOf = (phase) => (phase === "focus" ? settings.focusMin * 60_000 : settings.breakSec * 1000);

  if (el.phaseLabel) el.phaseLabel.setAttribute("aria-live", "polite");

  /* ---------- Render ---------- */

  let lastSecond = -1;

  function render(force = false) {
    const total = state.total || durationOf(state.phase);
    const remaining = clamp(state.remaining, 0, total);
    const seconds = Math.max(0, Math.ceil(remaining / 1000));

    if (force || seconds !== lastSecond) {
      lastSecond = seconds;
      el.timeLabel.textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
      document.title = state.running
        ? `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)} · ${state.phase === "focus" ? "Focus" : "Look away"}`
        : `20·20·20 — Eye Break Timer`;
    }

    const fraction = total > 0 ? remaining / total : 1;
    el.ring.style.strokeDashoffset = String(RING_C * (1 - fraction));

    const isBreak = state.phase === "break";
    el.html.dataset.phase = isBreak ? "break" : "focus";
    el.phaseLabel.textContent = isBreak ? "Look away" : "Focus";

    el.breakTip.hidden = !isBreak;

    let hint;
    if (state.running) {
      hint = isBreak ? "Rest your eyes until the ring runs out." : "Eyes on screen. Relax your shoulders.";
    } else if (state.remaining < state.total) {
      hint = "Paused.";
    } else {
      hint = isBreak ? "A short break for your eyes." : "Ready when you are.";
    }
    el.hintLabel.textContent = hint;

    el.startBtn.textContent = state.running ? "Pause" : state.remaining < state.total ? "Resume" : "Start";
    el.startBtn.setAttribute("aria-label", state.running ? "Pause timer" : "Start timer");

    renderRounds();
  }

  function renderRounds() {
    const n = stats.rounds;
    el.rounds.textContent = `${n} round${n === 1 ? "" : "s"} today`;
  }

  /* ---------- Toasts ---------- */

  function toast(title, body, { timeout = 7000 } = {}) {
    const node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = `<div class="toast-text"><p class="toast-title"></p><p class="toast-body"></p></div>`;
    node.querySelector(".toast-title").textContent = title;
    node.querySelector(".toast-body").textContent = body;
    el.toastHost.appendChild(node);

    const remove = () => {
      if (!node.isConnected) return;
      node.classList.add("is-leaving");
      node.addEventListener("animationend", () => node.remove(), { once: true });
    };
    const timer = setTimeout(remove, timeout);
    node.addEventListener("click", () => {
      clearTimeout(timer);
      remove();
    });
  }

  /* ---------- Sound (Web Audio, no assets needed) ---------- */

  let audioCtx = null;

  function ensureAudio() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function tone(freq, when, duration, volume, { harmonics = false } = {}) {
    const ac = audioCtx;
    if (!ac || volume <= 0) return;

    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, when);

    const peak = Math.max(0.0002, volume);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain).connect(ac.destination);
    osc.start(when);
    osc.stop(when + duration + 0.05);

    if (harmonics) {
      [2, 2.76, 5.4].forEach((mult, i) => {
        const h = ac.createOscillator();
        const hg = ac.createGain();
        h.type = "sine";
        h.frequency.setValueAtTime(freq * mult, when);
        const level = Math.max(0.0001, peak * (0.32 / (i + 1)));
        hg.gain.setValueAtTime(0.0001, when);
        hg.gain.exponentialRampToValueAtTime(level, when + 0.008);
        hg.gain.exponentialRampToValueAtTime(0.0001, when + duration * (0.55 / (i + 1)));
        h.connect(hg).connect(ac.destination);
        h.start(when);
        h.stop(when + duration);
      });
    }
  }

  function playSignal(kind = settings.soundKind) {
    const ac = ensureAudio();
    if (!ac) return;

    const master = (settings.volume / 100) * 0.32;
    if (master <= 0.0005) return;

    const t = ac.currentTime + 0.03;

    if (kind === "bell") {
      tone(659.25, t, 1.6, master * 0.9, { harmonics: true });
      tone(659.25 * 1.5, t + 0.02, 1.0, master * 0.18);
    } else if (kind === "beep") {
      [0, 0.19, 0.38].forEach((offset) => tone(880, t + offset, 0.11, master * 0.8));
    } else {
      // chime: soft ascending two-tone
      tone(880, t, 0.55, master * 0.75);
      tone(1318.51, t + 0.17, 0.85, master * 0.6);
    }

    if (navigator.vibrate) {
      try {
        navigator.vibrate(kind === "beep" ? [90, 70, 90, 70, 90] : [130, 70, 130]);
      } catch {
        /* ignore */
      }
    }
  }

  /* ---------- Notifications ---------- */

  function notificationsUsable() {
    return "Notification" in window && window.isSecureContext;
  }

  function updateNotifyStatus() {
    if (!el.notifyStatus) return;
    let text;
    let warn = false;

    if (!("Notification" in window)) {
      text = "This browser cannot show system notifications.";
      warn = true;
    } else if (!window.isSecureContext) {
      text = "Notifications need HTTPS (or localhost). The in-app timer still works.";
      warn = true;
    } else if (Notification.permission === "granted") {
      text = "System notifications are enabled.";
    } else if (Notification.permission === "denied") {
      text = "Notifications are blocked — enable them in your browser site settings.";
      warn = true;
    } else {
      text = "You'll be asked to allow notifications when you press Start.";
    }

    el.notifyStatus.textContent = text;
    el.notifyStatus.classList.toggle("is-warn", warn);
  }

  async function requestNotifyPermission() {
    if (!notificationsUsable() || Notification.permission !== "default") return;
    try {
      await Notification.requestPermission();
    } catch {
      /* ignore */
    }
    updateNotifyStatus();
  }

  async function showNotification(title, body, tag) {
    if (!notificationsUsable() || Notification.permission !== "granted") return false;

    const options = {
      body,
      tag,
      renotify: true,
      silent: true, // the app plays its own sound
      icon: "icons/icon-192.png",
      badge: "icons/badge-72.png",
      vibrate: [130, 70, 130],
      data: { url: "./" },
    };

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
      return true;
    } catch {
      return false;
    }
  }

  /* ---------- Wake lock ---------- */

  let wakeLock = null;

  async function updateWakeLock() {
    const wanted = settings.keepAwake && state.running;

    if (!wanted) {
      if (wakeLock) {
        try {
          await wakeLock.release();
        } catch {
          /* ignore */
        }
        wakeLock = null;
      }
      return;
    }

    if (!("wakeLock" in navigator) || wakeLock) return;

    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
      });
    } catch {
      wakeLock = null;
    }
  }

  /* ---------- Alerts on phase change ---------- */

  function alertFor(kind) {
    const wantsNotify = settings.alertMode === "both" || settings.alertMode === "notify";
    const wantsSound = settings.alertMode === "both" || settings.alertMode === "sound";

    const title =
      kind === "break"
        ? "Time to look away 👀"
        : "Break over — back to focus";

    const body =
      kind === "break"
        ? `Find something 20 feet (6 m) away and rest your eyes for ${settings.breakSec} seconds.`
        : settings.autoStart
          ? "Next 20-minute focus block has started."
          : "Start your next focus block when you're ready.";

    if (wantsSound) playSignal();

    if (wantsNotify) {
      showNotification(title, body, kind).then((shown) => {
        if (!shown) toast(title, body);
      });
    }
  }

  /* ---------- Timer engine ---------- */

  let ticker = null;

  function startTicker() {
    if (ticker) return;
    ticker = setInterval(tick, 200);
  }

  function stopTicker() {
    clearInterval(ticker);
    ticker = null;
  }

  function tick() {
    if (!state.running) return;
    const left = state.endAt - Date.now();
    if (left <= 0) {
      state.remaining = 0;
      completePhase();
    } else {
      state.remaining = left;
      render();
    }
  }

  function start() {
    if (state.running) {
      pause();
      return;
    }

    ensureAudio();
    requestNotifyPermission();

    if (state.remaining <= 0) {
      state.remaining = durationOf(state.phase);
      state.total = state.remaining;
    }

    state.running = true;
    state.endAt = Date.now() + state.remaining;
    startTicker();
    updateWakeLock();
    render(true);
  }

  function pause() {
    if (!state.running) return;
    state.remaining = Math.max(0, state.endAt - Date.now());
    state.running = false;
    stopTicker();
    updateWakeLock();
    render(true);
  }

  function completePhase({ manual = false } = {}) {
    const finished = state.phase;

    if (finished === "focus") {
      if (!manual) addRound();
      state.phase = "break";
      state.total = durationOf("break");
      state.remaining = state.total;
      state.running = true; // the 20-second break always runs
      state.endAt = Date.now() + state.remaining;
      if (!manual) alertFor("break");
    } else {
      state.phase = "focus";
      state.total = durationOf("focus");
      state.remaining = state.total;
      state.running = manual ? true : settings.autoStart;
      state.endAt = state.running ? Date.now() + state.remaining : 0;
      if (!manual) alertFor("break-over");
    }

    if (state.running) startTicker();
    else stopTicker();

    updateWakeLock();
    render(true);
  }

  function reset() {
    pause();
    state.phase = "focus";
    state.total = durationOf("focus");
    state.remaining = state.total;
    stopTicker();
    updateWakeLock();
    render(true);
  }

  function skip() {
    completePhase({ manual: true });
  }

  function applyDurationChanges() {
    if (state.running) {
      render(true);
      return;
    }
    const wasUntouched = state.remaining >= state.total;
    state.total = durationOf(state.phase);
    if (wasUntouched || state.remaining <= 0) state.remaining = state.total;
    render(true);
  }

  /* ---------- Settings UI ---------- */

  function syncForm() {
    const f = el.form;
    f.focusMin.value = String(settings.focusMin);
    f.breakSec.value = String(settings.breakSec);
    f.volume.value = String(settings.volume);
    f.soundKind.value = settings.soundKind;
    f.autoStart.checked = settings.autoStart;
    f.keepAwake.checked = settings.keepAwake;
    f.modeRadios.forEach((r) => {
      r.checked = r.value === settings.alertMode;
    });
    updateOutputs();
    updateNotifyStatus();
  }

  function updateOutputs() {
    const f = el.form;
    f.focusOut.textContent = `${settings.focusMin} min`;
    f.breakOut.textContent = `${settings.breakSec} sec`;
    f.volumeOut.textContent = `${settings.volume}%`;
  }

  el.settingsBtn.addEventListener("click", () => {
    syncForm();
    el.dialog.showModal();
  });

  el.form.focusMin.addEventListener("input", (e) => {
    settings.focusMin = clamp(Math.round(num(e.target.value, DEFAULTS.focusMin)), ...LIMITS.focusMin);
    updateOutputs();
    persistSettings();
    applyDurationChanges();
  });

  el.form.breakSec.addEventListener("input", (e) => {
    settings.breakSec = clamp(Math.round(num(e.target.value, DEFAULTS.breakSec)), ...LIMITS.breakSec);
    updateOutputs();
    persistSettings();
    applyDurationChanges();
  });

  el.form.volume.addEventListener("input", (e) => {
    settings.volume = clamp(Math.round(num(e.target.value, DEFAULTS.volume)), ...LIMITS.volume);
    updateOutputs();
    persistSettings();
  });

  el.form.volume.addEventListener("change", () => {
    if (settings.alertMode !== "notify" && settings.alertMode !== "none") playSignal();
  });

  el.form.soundKind.addEventListener("change", (e) => {
    settings.soundKind = SOUNDS.includes(e.target.value) ? e.target.value : DEFAULTS.soundKind;
    persistSettings();
    if (settings.alertMode !== "notify" && settings.alertMode !== "none") playSignal();
  });

  el.form.modeRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      settings.alertMode = radio.value;
      persistSettings();
      if (settings.alertMode === "both" || settings.alertMode === "notify") {
        requestNotifyPermission();
      }
      updateNotifyStatus();
    });
  });

  el.form.autoStart.addEventListener("change", (e) => {
    settings.autoStart = e.target.checked;
    persistSettings();
  });

  el.form.keepAwake.addEventListener("change", (e) => {
    settings.keepAwake = e.target.checked;
    persistSettings();
    updateWakeLock();
  });

  el.form.testAlert.addEventListener("click", () => {
    ensureAudio();
    playSignal();
    const wantsNotify = settings.alertMode === "both" || settings.alertMode === "notify";
    if (wantsNotify) {
      requestNotifyPermission().then(() => {
        showNotification("20·20·20 test", "This is what your eye-break reminder looks like.", "test").then((shown) => {
          if (!shown) toast("Sound works", "Enable notifications to also see a system banner.");
        });
      });
    } else {
      toast("Alert played", "Sound only — change “Alert me with” for banners.");
    }
  });

  el.form.resetStats.addEventListener("click", () => {
    stats = { date: todayKey(), rounds: 0 };
    saveJSON(STATS_KEY, stats);
    renderRounds();
    toast("Rounds reset", "Today's counter is back to zero.");
  });

  /* ---------- Wire up timer controls ---------- */

  el.startBtn.addEventListener("click", start);
  el.resetBtn.addEventListener("click", reset);
  el.skipBtn.addEventListener("click", skip);

  document.addEventListener("keydown", (e) => {
    if (el.dialog.open) return;
    const target = e.target;
    if (target instanceof HTMLElement && /input|select|textarea|button/i.test(target.tagName)) return;

    if (e.code === "Space") {
      e.preventDefault();
      start();
    } else if (e.key.toLowerCase() === "r") {
      reset();
    } else if (e.key.toLowerCase() === "s") {
      skip();
    }
  });

  /* ---------- Visibility / sleep recovery ---------- */

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    tick();
    updateWakeLock();
  });

  window.addEventListener("pageshow", () => tick());

  /* ---------- Install prompt ---------- */

  let deferredPrompt = null;

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    el.installBtn.hidden = false;
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    el.installBtn.hidden = true;
    toast("Installed", "Launch 20·20·20 from your apps or home screen.");
  });

  el.installBtn.addEventListener("click", async () => {
    if (!deferredPrompt) {
      toast("Install from your browser menu", "Use “Install app” or “Add to Home screen”.");
      return;
    }
    deferredPrompt.prompt();
    try {
      await deferredPrompt.userChoice;
    } catch {
      /* ignore */
    }
    deferredPrompt = null;
    el.installBtn.hidden = true;
  });

  /* ---------- Service worker (offline + Android notifications) ---------- */

  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }

  /* ---------- Boot ---------- */

  syncForm();
  render(true);
  updateNotifyStatus();

  // If the page was opened with ?test, fire a sample alert (handy for checking).
  const params = new URLSearchParams(location.search);
  if (params.has("test")) {
    setTimeout(() => {
      playSignal();
      toast("Test alert", "Sound and banner settings look good.");
    }, 600);
  }

  // App shortcut: ?start=1 kicks off the first focus block.
  if (params.has("start")) {
    setTimeout(() => {
      if (!state.running) start();
    }, 350);
  }
})();
