/* 20·20·20 — options page logic */

import { clampInt, LIMITS, normalizeSettings } from "./lib/timer-core.js";
import { getSettings, getStats, resetStats, saveSettings } from "./lib/store.js";

const $ = (selector) => document.querySelector(selector);

const el = {
  focus: $("#focusMin"),
  break: $("#breakSec"),
  focusOut: $("#focusOut"),
  breakOut: $("#breakOut"),
  volume: $("#volume"),
  volumeOut: $("#volumeOut"),
  sound: $("#soundKind"),
  autoStart: $("#autoStart"),
  radios: Array.from(document.querySelectorAll('input[name="alertMode"]')),
  test: $("#testBtn"),
  resetStats: $("#resetStatsBtn"),
  rounds: $("#roundsToday"),
  saved: $("#savedState"),
  shortcuts: $("#shortcuts"),
};

let settings = normalizeSettings({});
let savedTimer = null;

function render() {
  el.focus.value = String(settings.focusMin);
  el.break.value = String(settings.breakSec);
  el.volume.value = String(settings.volume);
  el.sound.value = settings.soundKind;
  el.autoStart.checked = settings.autoStart;
  el.radios.forEach((radio) => {
    radio.checked = radio.value === settings.alertMode;
  });
  updateOutputs();
}

function updateOutputs() {
  el.focusOut.textContent = `${settings.focusMin} min`;
  el.breakOut.textContent = `${settings.breakSec} sec`;
  el.volumeOut.textContent = `${settings.volume}%`;
}

function flashSaved() {
  el.saved.classList.add("is-visible");
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => el.saved.classList.remove("is-visible"), 1400);
  el.saved.textContent = "Saved";
}

let saveTimer = null;

function scheduleSave() {
  updateOutputs();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    settings = await saveSettings(settings);
    flashSaved();
    try {
      await chrome.runtime.sendMessage({ target: "background", type: "settings-changed" });
    } catch {
      /* worker may be starting */
    }
  }, 220);
}

/* ---------- inputs ---------- */

el.focus.addEventListener("input", (event) => {
  settings.focusMin = clampInt(event.target.value, LIMITS.focusMin, settings.focusMin);
  scheduleSave();
});

el.break.addEventListener("input", (event) => {
  settings.breakSec = clampInt(event.target.value, LIMITS.breakSec, settings.breakSec);
  scheduleSave();
});

el.volume.addEventListener("input", (event) => {
  settings.volume = clampInt(event.target.value, LIMITS.volume, settings.volume);
  scheduleSave();
});

el.sound.addEventListener("change", (event) => {
  settings.soundKind = event.target.value;
  scheduleSave();
});

el.autoStart.addEventListener("change", (event) => {
  settings.autoStart = event.target.checked;
  scheduleSave();
});

el.radios.forEach((radio) => {
  radio.addEventListener("change", () => {
    if (!radio.checked) return;
    settings.alertMode = radio.value;
    scheduleSave();
  });
});

el.test.addEventListener("click", async () => {
  clearTimeout(saveTimer);
  settings = await saveSettings(settings);
  flashSaved();
  try {
    await chrome.runtime.sendMessage({ target: "background", type: "test-alert" });
  } catch {
    /* ignore */
  }
});

el.resetStats.addEventListener("click", async () => {
  if (!confirm("Reset today's round counter to zero?")) return;
  const stats = await resetStats();
  el.rounds.textContent = String(stats.rounds);
});

/* ---------- boot ---------- */

async function boot() {
  settings = await getSettings();
  render();

  const stats = await getStats();
  el.rounds.textContent = String(stats.rounds);

  try {
    const commands = await chrome.commands.getAll();
    const labels = {
      "toggle-timer": "Start / pause",
      "skip-phase": "Skip phase",
    };
    const items = commands
      .filter((command) => labels[command.name])
      .map((command) => {
        const keys = (command.shortcut || "not set").split("+");
        return `<li><span>${labels[command.name]}</span>${keys
          .map((key) => `<kbd>${key}</kbd>`)
          .join("")}</li>`;
      });
    if (items.length) el.shortcuts.innerHTML = items.join("");
  } catch {
    /* keep defaults */
  }
}

boot();
