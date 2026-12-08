/* 20·20·20 — popup UI */

import { durationFor } from "./lib/timer-core.js";
import { getSettings, getState, getStats } from "./lib/store.js";

const RING_C = 2 * Math.PI * 104;

const el = {
  html: document.documentElement,
  ring: document.getElementById("ringProgress"),
  phase: document.getElementById("phaseLabel"),
  time: document.getElementById("timeLabel"),
  hint: document.getElementById("hintLabel"),
  tip: document.getElementById("breakTip"),
  start: document.getElementById("startBtn"),
  reset: document.getElementById("resetBtn"),
  skip: document.getElementById("skipBtn"),
  rounds: document.getElementById("roundsLabel"),
  alertSummary: document.getElementById("alertSummary"),
  optionsBtn: document.getElementById("optionsBtn"),
  optionsLink: document.getElementById("optionsLink"),
};

const MODE_LABEL = {
  both: "notify + sound",
  notify: "notification",
  sound: "sound",
  none: "silent",
};

let settings = null;
let state = null;
let stats = null;
let loaded = false;

if (new URLSearchParams(location.search).has("window")) {
  document.body.classList.add("windowed");
}

el.ring.style.strokeDasharray = String(RING_C);

const pad = (n) => String(n).padStart(2, "0");
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

function remaining() {
  if (!state) return 0;
  return state.running ? Math.max(0, state.endAt - Date.now()) : Math.max(0, state.remaining);
}

function render() {
  if (!loaded) return;

  const total = state.total || durationFor(state.phase, settings);
  const left = clamp(remaining(), 0, total);
  const seconds = Math.max(0, Math.ceil(left / 1000));

  el.time.textContent = `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
  el.ring.style.strokeDashoffset = String(RING_C * (1 - (total > 0 ? left / total : 1)));

  const isBreak = state.phase === "break";
  el.html.dataset.phase = isBreak ? "break" : "focus";
  el.phase.textContent = isBreak ? "Look away" : "Focus";
  el.tip.hidden = !isBreak;

  if (state.running) {
    el.hint.textContent = isBreak ? "Rest your eyes until the ring empties." : "Eyes on screen. Relax your shoulders.";
  } else if (state.remaining > 0 && state.remaining < state.total) {
    el.hint.textContent = "Paused.";
  } else {
    el.hint.textContent = isBreak ? "A short break for your eyes." : "Ready when you are.";
  }

  el.start.textContent = state.running ? "Pause" : state.remaining < state.total ? "Resume" : "Start";

  const n = stats ? stats.rounds : 0;
  el.rounds.textContent = `${n} round${n === 1 ? "" : "s"} today`;
  el.alertSummary.textContent = `Alerts: ${MODE_LABEL[settings.alertMode] || "notify + sound"}`;
}

async function load() {
  settings = await getSettings();
  state = await getState(settings);
  stats = await getStats();
  loaded = true;
  render();
}

async function action(type) {
  try {
    const response = await chrome.runtime.sendMessage({ target: "background", type });
    if (response && response.state) state = response.state;
    if (response && response.stats) stats = response.stats;
    if (response && response.settings) settings = response.settings;
    render();
  } catch {
    /* service worker restarting — storage listener will refresh us */
  }
}

el.start.addEventListener("click", () => action(state && state.running ? "pause" : "start"));
el.reset.addEventListener("click", () => action("reset"));
el.skip.addEventListener("click", () => action("skip"));

const openOptions = () => chrome.runtime.openOptionsPage();
el.optionsBtn.addEventListener("click", openOptions);
el.optionsLink.addEventListener("click", openOptions);

document.addEventListener("keydown", (event) => {
  if (event.code === "Space" && !/input|select|textarea|button/i.test(event.target.tagName)) {
    event.preventDefault();
    action(state && state.running ? "pause" : "start");
  }
});

let refreshQueued = false;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (!("twenty20.state" in changes || "twenty20.stats" in changes || "twenty20.settings" in changes)) return;
  if (refreshQueued) return;
  refreshQueued = true;
  queueMicrotask(async () => {
    refreshQueued = false;
    await load();
  });
});

setInterval(render, 250);
load();
