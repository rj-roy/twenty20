/* ============================================================
   20·20·20 — pure timer state machine
   No Chrome APIs here: shared by the offscreen engine, the service
   worker's recovery path, and unit tests.
   ============================================================ */

export const DEFAULT_SETTINGS = Object.freeze({
  focusMin: 20,
  breakSec: 20,
  alertMode: "both", // both | notify | sound | none
  soundKind: "chime", // chime | bell | beep
  volume: 70,
  autoStart: true,
});

export const LIMITS = {
  focusMin: [1, 90],
  breakSec: [5, 120],
  volume: [0, 100],
};

export const ALERT_MODES = ["both", "notify", "sound", "none"];
export const SOUND_KINDS = ["chime", "bell", "beep"];

export const MIN = 60_000;
export const SEC = 1_000;

const isNum = (value) =>
  (typeof value === "number" && Number.isFinite(value)) ||
  (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)));

export function clampInt(value, [lo, hi], fallback) {
  if (!isNum(value)) return fallback;
  return Math.min(hi, Math.max(lo, Math.round(Number(value))));
}

export function normalizeSettings(raw = {}) {
  const s = { ...DEFAULT_SETTINGS };
  if (isNum(raw.focusMin)) s.focusMin = clampInt(raw.focusMin, LIMITS.focusMin, DEFAULT_SETTINGS.focusMin);
  if (isNum(raw.breakSec)) s.breakSec = clampInt(raw.breakSec, LIMITS.breakSec, DEFAULT_SETTINGS.breakSec);
  if (ALERT_MODES.includes(raw.alertMode)) s.alertMode = raw.alertMode;
  if (SOUND_KINDS.includes(raw.soundKind)) s.soundKind = raw.soundKind;
  if (isNum(raw.volume)) s.volume = clampInt(raw.volume, LIMITS.volume, DEFAULT_SETTINGS.volume);
  if (typeof raw.autoStart === "boolean") s.autoStart = raw.autoStart;
  return s;
}

export const focusMs = (settings) => settings.focusMin * MIN;
export const breakMs = (settings) => settings.breakSec * SEC;
export const durationFor = (phase, settings) => (phase === "focus" ? focusMs(settings) : breakMs(settings));

/** Fresh, idle timer at the start of a focus block. */
export function createState(settings) {
  const total = focusMs(settings);
  return { phase: "focus", running: false, endAt: 0, remaining: total, total };
}

export function remainingOf(state, now = Date.now()) {
  if (state.running) return Math.max(0, state.endAt - now);
  return Math.max(0, state.remaining);
}

/** Start or resume. */
export function start(state, settings, now) {
  if (state.running) return { state, event: null, countRound: false };
  const total = state.total || durationFor(state.phase, settings);
  const remaining = state.remaining > 0 ? Math.min(state.remaining, total) : total;
  return {
    state: { ...state, running: true, total, remaining, endAt: now + remaining },
    event: null,
    countRound: false,
  };
}

/** Pause, keeping the remaining time. */
export function pause(state, now) {
  if (!state.running) return { state, event: null, countRound: false };
  return {
    state: { ...state, running: false, remaining: Math.max(0, state.endAt - now), endAt: 0 },
    event: null,
    countRound: false,
  };
}

export function reset(state, settings) {
  return { state: createState(settings), event: null, countRound: false };
}

function advance(state, settings, now, manual) {
  if (state.phase === "focus") {
    const total = breakMs(settings);
    return {
      state: { phase: "break", running: true, total, remaining: total, endAt: now + total },
      event: manual ? null : "focus-complete",
      countRound: !manual,
    };
  }
  const total = focusMs(settings);
  const running = manual ? true : settings.autoStart;
  return {
    state: { phase: "focus", running, total, remaining: total, endAt: running ? now + total : 0 },
    event: manual ? null : "break-complete",
    countRound: false,
  };
}

/**
 * Called on every animation tick. Updates `remaining` and, when the phase
 * deadline passes, advances the state machine exactly once.
 */
export function tick(state, settings, now) {
  if (!state.running) return { state, event: null, countRound: false };
  const remaining = state.endAt - now;
  if (remaining <= 0) return advance(state, settings, now, false);
  return { state: { ...state, remaining }, event: null, countRound: false };
}

/** Manual “Skip”: switch phase immediately, without an alert or counting a round. */
export function skip(state, settings, now) {
  return advance(state, settings, now, true);
}

/**
 * Re-apply duration settings to an idle timer. A paused timer keeps its
 * remaining time; an untouched phase follows the new duration.
 */
export function applySettings(state, settings) {
  if (state.running) {
    return { ...state, total: durationFor(state.phase, settings) };
  }
  const untouched = state.remaining >= state.total;
  const total = durationFor(state.phase, settings);
  return { ...state, total, remaining: untouched || state.remaining <= 0 ? total : state.remaining };
}

/** Repair state loaded from storage after a crash/upgrade. */
export function normalizeState(raw, settings) {
  const base = createState(settings);
  if (!raw || typeof raw !== "object") return base;
  const phase = raw.phase === "break" ? "break" : "focus";
  const total = Number.isFinite(raw.total) && raw.total > 0 ? raw.total : durationFor(phase, settings);
  const remaining = Number.isFinite(raw.remaining) ? Math.max(0, raw.remaining) : total;
  const running = Boolean(raw.running);
  const endAt = Number.isFinite(raw.endAt) ? raw.endAt : 0;
  if (running && (!endAt || endAt <= 0)) return { ...base, phase, total, remaining };
  return { phase, running, endAt, remaining: running ? remaining : Math.min(remaining, total), total };
}
