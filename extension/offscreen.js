/* ============================================================
   Offscreen timer engine.

   Lives in a hidden extension document so the countdown keeps
   running at full precision even while the service worker sleeps.
   Reports phase changes and a once-per-second heartbeat back to
   the service worker for the toolbar badge.
   ============================================================ */

import { tick } from "./lib/timer-core.js";

let state = null;
let settings = null;
let loop = null;
let lastReport = 0;
let idleCloseTimer = null;

/* ---------- sound ---------- */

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
    [2, 2.76, 5.4].forEach((mult, index) => {
      const h = ac.createOscillator();
      const hg = ac.createGain();
      h.type = "sine";
      h.frequency.setValueAtTime(freq * mult, when);
      const level = Math.max(0.0001, peak * (0.32 / (index + 1)));
      hg.gain.setValueAtTime(0.0001, when);
      hg.gain.exponentialRampToValueAtTime(level, when + 0.008);
      hg.gain.exponentialRampToValueAtTime(0.0001, when + duration * (0.55 / (index + 1)));
      h.connect(hg).connect(ac.destination);
      h.start(when);
      h.stop(when + duration);
    });
  }
}

function playSignal(kind = "chime", volume = 70) {
  const ac = ensureAudio();
  if (!ac) return;

  const master = (volume / 100) * 0.32;
  if (master <= 0.0005) return;

  const t = ac.currentTime + 0.03;

  if (kind === "bell") {
    tone(659.25, t, 1.6, master * 0.9, { harmonics: true });
    tone(659.25 * 1.5, t + 0.02, 1.0, master * 0.18);
  } else if (kind === "beep") {
    [0, 0.19, 0.38].forEach((offset) => tone(880, t + offset, 0.11, master * 0.8));
  } else {
    tone(880, t, 0.55, master * 0.75);
    tone(1318.51, t + 0.17, 0.85, master * 0.6);
  }
}

/* ---------- engine ---------- */

function cancelIdleClose() {
  if (idleCloseTimer) {
    clearTimeout(idleCloseTimer);
    idleCloseTimer = null;
  }
}

// Safety net: never leave a hidden document alive forever if the service
// worker forgets to close it (for example after being suspended).
function scheduleIdleClose() {
  cancelIdleClose();
  idleCloseTimer = setTimeout(() => {
    try {
      window.close();
    } catch {
      /* ignore */
    }
  }, 15000);
}

function stopLoop() {
  if (loop) {
    clearInterval(loop);
    loop = null;
  }
  scheduleIdleClose();
}

function startLoop() {
  stopLoop();
  cancelIdleClose();
  loop = setInterval(onTick, 250);
}

function onTick() {
  if (!state || !settings) return;

  const now = Date.now();
  const result = tick(state, settings, now);
  state = result.state;

  if (result.event) {
    if (settings.alertMode === "both" || settings.alertMode === "sound") {
      playSignal(settings.soundKind, settings.volume);
    }
    chrome.runtime
      .sendMessage({
        target: "background",
        type: "phase-complete",
        event: result.event,
        countRound: result.countRound,
        state,
      })
      .catch(() => {});
    lastReport = now;
  } else if (now - lastReport >= 1000) {
    lastReport = now;
    chrome.runtime
      .sendMessage({ target: "background", type: "tick", state })
      .catch(() => {});
  }

  if (!state.running) stopLoop();
}

function sync(nextState, nextSettings) {
  if (nextState) state = nextState;
  if (nextSettings) settings = nextSettings;
  lastReport = 0;

  if (state && state.running) startLoop();
  else stopLoop();

  // Paint the new phase immediately.
  if (state) {
    chrome.runtime
      .sendMessage({ target: "background", type: "tick", state })
      .catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "offscreen") return undefined;

  switch (message.type) {
    case "set-state":
      sync(message.state, message.settings);
      sendResponse({ ok: true });
      break;
    case "update-settings":
      settings = message.settings;
      sendResponse({ ok: true });
      break;
    case "play-sound":
      playSignal(message.soundKind, message.volume);
      sendResponse({ ok: true });
      break;
    default:
      sendResponse({ ok: false });
  }

  return undefined;
});
