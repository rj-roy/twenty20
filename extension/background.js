/* ============================================================
   Background service worker — source of truth for timer state,
   alarms, notifications and the toolbar badge.

   The precise countdown runs in an offscreen document (a hidden
   extension page) so Chrome cannot suspend it between seconds.
   An alarm is set at each deadline as a safety net: if the
   offscreen engine is gone, the service worker finishes the phase
   itself when the alarm wakes it.
   ============================================================ */

import {
  applySettings,
  pause as pauseTimer,
  remainingOf,
  reset as resetTimer,
  skip as skipTimer,
  start as startTimer,
  tick,
} from "./lib/timer-core.js";
import {
  addRound,
  getSettings,
  getState,
  getStats,
  resetStats,
  saveState,
} from "./lib/store.js";

const ALARM_NAME = "twenty20.deadline";
const OFFSCREEN_URL = "offscreen.html";
const NOTIFICATION_PREFIX = "twenty20:";

const BADGE_COLORS = { focus: "#0284c7", break: "#059669", paused: "#475569" };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------- badge ---------- */

let lastBadge = null;

async function refreshBadge(state) {
  const now = Date.now();
  let text = "";
  let color = BADGE_COLORS.paused;
  let title = "20·20·20 — Eye break timer";

  if (state.running) {
    const remaining = remainingOf(state, now);
    if (state.phase === "break") {
      const secs = Math.max(0, Math.ceil(remaining / 1000));
      text = String(secs);
      color = BADGE_COLORS.break;
      title = `Look away — ${secs}s left`;
    } else {
      const mins = Math.max(0, Math.ceil(remaining / 60_000));
      text = String(mins);
      color = BADGE_COLORS.focus;
      title = `Focus — ${mins} min left`;
    }
  } else if (state.remaining > 0 && state.remaining < state.total) {
    text = "II";
    color = BADGE_COLORS.paused;
    title = "20·20·20 — paused";
  }

  const key = `${text}|${color}|${title}`;
  if (key === lastBadge) return;
  lastBadge = key;

  try {
    await Promise.all([
      chrome.action.setBadgeText({ text }),
      chrome.action.setBadgeBackgroundColor({ color }),
      chrome.action.setBadgeTextColor({ color: "#ffffff" }),
      chrome.action.setTitle({ title }),
    ]);
  } catch {
    /* ignore */
  }
}

/* ---------- offscreen engine ---------- */

async function hasOffscreen() {
  try {
    return await chrome.offscreen.hasDocument();
  } catch {
    return false;
  }
}

async function sendToOffscreen(message, { retries = 25, delay = 60 } = {}) {
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const response = await chrome.runtime.sendMessage({ target: "offscreen", ...message });
      if (response && response.ok) return response;
    } catch {
      /* the document may still be loading */
    }
    await sleep(delay);
  }
  return null;
}

let closeTimer = null;

function cancelEngineClose() {
  if (closeTimer) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function closeEngineSoon(ms = 3500) {
  cancelEngineClose();
  closeTimer = setTimeout(() => {
    closeTimer = null;
    closeEngine();
  }, ms);
}

async function closeEngine() {
  try {
    if (await hasOffscreen()) await chrome.offscreen.closeDocument();
  } catch {
    /* ignore */
  }
}

async function ensureEngine(state, settings, extra = {}) {
  cancelEngineClose();
  if (!(await hasOffscreen())) {
    try {
      await chrome.offscreen.createDocument({
        url: OFFSCREEN_URL,
        reasons: ["AUDIO_PLAYBACK"],
        justification:
          "Runs the eye-break countdown precisely and plays the break chime.",
      });
    } catch {
      /* document already exists */
    }
  }
  return sendToOffscreen({ type: "set-state", state, settings, ...extra });
}

/* ---------- alarms ---------- */

async function scheduleAlarm(state) {
  try {
    await chrome.alarms.clear(ALARM_NAME);
    if (state.running) {
      await chrome.alarms.create(ALARM_NAME, {
        when: Math.max(Date.now() + 2000, state.endAt + 2000),
      });
    }
  } catch {
    /* ignore */
  }
}

/* ---------- notifications ---------- */

function notificationId(kind) {
  return `${NOTIFICATION_PREFIX}${kind}:${Date.now()}`;
}

async function clearTimerNotifications() {
  try {
    const all = await chrome.notifications.getAll();
    await Promise.all(
      Object.keys(all)
        .filter((id) => id.startsWith(NOTIFICATION_PREFIX))
        .map((id) => chrome.notifications.clear(id))
    );
  } catch {
    /* ignore */
  }
}

async function notifyPhase(event, settings, state) {
  if (settings.alertMode !== "both" && settings.alertMode !== "notify") return;

  await clearTimerNotifications();

  const isBreak = event === "focus-complete";
  const options = {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
    title: isBreak ? "Time to look away 👀" : "Break over — back to focus",
    message: isBreak
      ? `Look at something 20 feet (6 m) away and rest your eyes for ${settings.breakSec} seconds.`
      : settings.autoStart
        ? "The next 20-minute focus block has started."
        : "Press Start when you're ready for the next block.",
    silent: true, // the offscreen engine plays the chosen chime
    requireInteraction: isBreak,
    priority: 2,
    buttons: isBreak
      ? [{ title: "Pause timer" }, { title: "Skip break" }]
      : [{ title: "Pause timer" }, { title: "Start focus" }],
  };

  try {
    await chrome.notifications.create(notificationId(isBreak ? "break" : "focus"), options);
  } catch {
    /* ignore */
  }
}

async function notifyTest(settings) {
  await clearTimerNotifications();
  try {
    await chrome.notifications.create(notificationId("test"), {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
      title: "20·20·20 test",
      message: `This is what your eye-break reminder looks like. Alerts: ${settings.alertMode}.`,
      silent: true,
      priority: 1,
    });
  } catch {
    /* ignore */
  }
}

/* ---------- window / actions ---------- */

async function openTimerWindow() {
  const url = chrome.runtime.getURL("popup.html?window=1");
  try {
    const { windowId } = await chrome.storage.session.get("twenty20.window");
    if (windowId) {
      await chrome.windows.update(windowId, { focused: true });
      return;
    }
  } catch {
    /* no stored window */
  }
  try {
    const win = await chrome.windows.create({ url, type: "popup", width: 400, height: 680 });
    if (win.id) await chrome.storage.session.set({ "twenty20.window": win.id });
  } catch {
    /* ignore */
  }
}

chrome.windows.onRemoved.addListener(async (windowId) => {
  try {
    const stored = await chrome.storage.session.get("twenty20.window");
    if (stored["twenty20.window"] === windowId) {
      await chrome.storage.session.remove("twenty20.window");
    }
  } catch {
    /* ignore */
  }
});

/* ---------- action handlers ---------- */

async function getContext() {
  const settings = await getSettings();
  const state = await getState(settings);
  return { settings, state };
}

async function handleStart() {
  const { settings, state: current } = await getContext();
  if (current.running) return { state: current };

  const { state } = startTimer(current, settings, Date.now());
  await saveState(state);
  await ensureEngine(state, settings);
  await scheduleAlarm(state);
  await refreshBadge(state);
  return { state };
}

async function handlePause() {
  const { settings, state: current } = await getContext();
  const { state } = pauseTimer(current, Date.now());
  await saveState(state);
  await sendToOffscreen({ type: "set-state", state, settings });
  await scheduleAlarm(state);
  await refreshBadge(state);
  cancelEngineClose();
  await closeEngine();
  return { state };
}

async function handleReset() {
  const { settings, state: current } = await getContext();
  const { state } = resetTimer(current, settings);
  await saveState(state);
  cancelEngineClose();
  await closeEngine();
  await scheduleAlarm(state);
  await refreshBadge(state);
  const stats = await getStats();
  return { state, stats };
}

async function handleSkip() {
  const { settings, state: current } = await getContext();
  const { state } = skipTimer(current, settings, Date.now());
  await saveState(state);

  if (state.running) {
    await ensureEngine(state, settings);
    await scheduleAlarm(state);
  } else {
    cancelEngineClose();
    await closeEngine();
    await scheduleAlarm(state);
  }

  await refreshBadge(state);
  const stats = await getStats();
  return { state, stats };
}

/** Called by the offscreen engine when a phase finishes. */
async function handlePhaseComplete(message) {
  const settings = await getSettings();
  const state = message.state;
  if (!state || !state.phase) return { ok: false };

  await saveState(state);

  let stats = null;
  if (message.countRound) stats = await addRound();

  await refreshBadge(state);

  if (message.event) await notifyPhase(message.event, settings, state);

  if (state.running) {
    cancelEngineClose();
    await scheduleAlarm(state);
  } else {
    await scheduleAlarm(state);
    closeEngineSoon(3500);
  }

  return { ok: true, state, stats };
}

async function handleTick(message) {
  if (message.state) await refreshBadge(message.state);
  return { ok: true };
}

async function handleSettingsChanged() {
  const settings = await getSettings();
  const current = await getState(settings);
  let state = current;

  if (!current.running) {
    state = applySettings(current, settings);
    await saveState(state);
  }

  if (await hasOffscreen()) {
    if (state.running) {
      // Don't reset the countdown: only hand over the new settings.
      await sendToOffscreen({ type: "update-settings", settings });
    } else {
      await sendToOffscreen({ type: "set-state", state, settings });
      closeEngineSoon(1500);
    }
  } else if (state.running) {
    await ensureEngine(state, settings);
  }

  await refreshBadge(state);
  return { state, settings };
}

async function handleTestAlert() {
  const { settings, state } = await getContext();
  const wantsSound = settings.alertMode === "both" || settings.alertMode === "sound";
  const wantsNotify = settings.alertMode === "both" || settings.alertMode === "notify";

  if (wantsSound) {
    if (!(await hasOffscreen())) await ensureEngine(state, settings);
    await sendToOffscreen({
      type: "play-sound",
      soundKind: settings.soundKind,
      volume: settings.volume,
    });
    if (!state.running) closeEngineSoon(3000);
  }

  if (wantsNotify) await notifyTest(settings);
  return { ok: true };
}

async function handleResetStats() {
  const stats = await resetStats();
  return { stats };
}

/* ---------- message router ---------- */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "background") return undefined;

  const run = async () => {
    switch (message.type) {
      case "start":
        return handleStart();
      case "pause":
        return handlePause();
      case "toggle":
        return (await getContext()).state.running ? handlePause() : handleStart();
      case "reset":
        return handleReset();
      case "skip":
        return handleSkip();
      case "phase-complete":
        return handlePhaseComplete(message);
      case "tick":
        return handleTick(message);
      case "settings-changed":
        return handleSettingsChanged();
      case "test-alert":
        return handleTestAlert();
      case "reset-stats":
        return handleResetStats();
      case "open-window":
        await openTimerWindow();
        return { ok: true };
      default:
        return { ok: false, error: "unknown message" };
    }
  };

  run()
    .then((result) => sendResponse(result))
    .catch((error) => sendResponse({ ok: false, error: String(error) }));

  return true; // keep the channel open for the async response
});

/* ---------- deadline alarm (safety net) ---------- */

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;

  let settings = await getSettings();
  let state = await getState(settings);
  if (!state.running) {
    await chrome.alarms.clear(ALARM_NAME);
    return;
  }
  if (Date.now() < state.endAt) {
    await scheduleAlarm(state);
    return;
  }

  // A live engine should finish first; give it a moment to do so.
  if (await hasOffscreen()) {
    await sleep(1200);
    settings = await getSettings();
    state = await getState(settings);
    if (!state.running) {
      await chrome.alarms.clear(ALARM_NAME);
      return;
    }
    if (Date.now() < state.endAt) {
      await scheduleAlarm(state);
      await refreshBadge(state);
      return;
    }
  }

  // The engine is gone (or stuck): finish the phase from stored state.
  const result = tick(state, settings, Date.now());
  state = result.state;
  await saveState(state);

  if (result.countRound) await addRound();
  await refreshBadge(state);
  if (result.event) await notifyPhase(result.event, settings, state);

  if (state.running) {
    await ensureEngine(state, settings);
    await scheduleAlarm(state);
  } else {
    await scheduleAlarm(state);
    await closeEngine();
  }
});

/* ---------- notification interaction ---------- */

chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith(NOTIFICATION_PREFIX)) return;
  await chrome.notifications.clear(id);
  await openTimerWindow();
});

chrome.notifications.onButtonClicked.addListener(async (id, buttonIndex) => {
  if (!id.startsWith(NOTIFICATION_PREFIX)) return;
  await chrome.notifications.clear(id);

  const isBreakNotice = id.includes(":break:");
  if (buttonIndex === 0) {
    await handlePause();
  } else if (buttonIndex === 1) {
    if (isBreakNotice) await handleSkip();
    else await handleStart();
  }
});

/* ---------- keyboard commands ---------- */

chrome.commands.onCommand.addListener(async (command) => {
  if (command === "toggle-timer") {
    const { state } = await getContext();
    if (state.running) await handlePause();
    else await handleStart();
  } else if (command === "skip-phase") {
    await handleSkip();
  }
});

/* ---------- lifecycle ---------- */

async function recover() {
  const settings = await getSettings();
  let state = await getState(settings);

  if (state.running) {
    const result = tick(state, settings, Date.now());
    if (result.event) {
      state = result.state;
      await saveState(state);
      if (result.countRound) await addRound();
      await notifyPhase(result.event, settings, state);
    }
  }

  await refreshBadge(state);

  if (state.running) {
    if (!(await hasOffscreen())) await ensureEngine(state, settings);
    await scheduleAlarm(state);
  } else {
    await scheduleAlarm(state);
  }
}

chrome.runtime.onStartup.addListener(recover);
chrome.runtime.onInstalled.addListener(recover);
