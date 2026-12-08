/* Storage helpers shared by the service worker, popup and options page. */

import { createState, normalizeSettings, normalizeState } from "./timer-core.js";

const KEYS = {
  settings: "twenty20.settings",
  state: "twenty20.state",
  stats: "twenty20.stats",
};

const pad = (n) => String(n).padStart(2, "0");

export function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function getSettings() {
  const stored = await chrome.storage.local.get(KEYS.settings);
  return normalizeSettings(stored[KEYS.settings] || {});
}

export async function saveSettings(settings) {
  const clean = normalizeSettings(settings);
  await chrome.storage.local.set({ [KEYS.settings]: clean });
  return clean;
}

export async function getState(settings) {
  const stored = await chrome.storage.local.get(KEYS.state);
  return stored[KEYS.state] ? normalizeState(stored[KEYS.state], settings) : createState(settings);
}

export async function saveState(state) {
  await chrome.storage.local.set({ [KEYS.state]: state });
  return state;
}

export async function getStats() {
  const stored = await chrome.storage.local.get(KEYS.stats);
  const stats = stored[KEYS.stats];
  if (stats && stats.date === todayKey() && Number.isFinite(stats.rounds)) {
    return { date: stats.date, rounds: Math.max(0, Math.floor(stats.rounds)) };
  }
  return { date: todayKey(), rounds: 0 };
}

export async function addRound() {
  const stats = await getStats();
  const next = { date: todayKey(), rounds: stats.rounds + 1 };
  await chrome.storage.local.set({ [KEYS.stats]: next });
  return next;
}

export async function resetStats() {
  const next = { date: todayKey(), rounds: 0 };
  await chrome.storage.local.set({ [KEYS.stats]: next });
  return next;
}
