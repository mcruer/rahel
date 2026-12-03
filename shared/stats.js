// Play stats: time played, levels finished and wheel spins, by day.
// (Decided December 3: Rahel sees them on the home screen, under "Your
// stats", and the card tells her that Geordie gets a daily summary.)
//
// - Time only counts while a game is on screen and she has touched it in
//   the last minute, so an app left open on the table does not count.
// - Each finished day is sent once, as one row, to a Google Form whose
//   responses collect in Geordie's Google Sheet (stats-config.js). Days are
//   sent the first time the app is opened after they end. Until the form is
//   set up, the days are kept on the phone and sent later.

import { load, save } from './storage.js';
import { APP_VERSION } from './version.js';
import { STATS_FORM } from './stats-config.js';

const KEY = 'stats';
const TICK_MS = 5000;
const IDLE_MS = 60000;
const KEEP_DAYS = 120;

const today = (d = new Date()) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD, local time

function read() {
  const s = load(KEY, {});
  return {
    days: s.days && typeof s.days === 'object' ? s.days : {},
    sent: typeof s.sent === 'string' ? s.sent : '',
    started: typeof s.started === 'string' ? s.started : today(),
  };
}

function write(s) {
  // Forget days long past that were already sent.
  const keys = Object.keys(s.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) if (k <= s.sent) delete s.days[k];
  save(KEY, s);
}

function day(s, date = today()) {
  if (!s.days[date]) s.days[date] = { water: 0, cube: 0, waterDone: 0, cubeDone: 0, spins: 0 };
  return s.days[date];
}

// Call once on a game screen ('water' or 'cube').
export function trackPlayTime(game) {
  write(read()); // remembers the day counting started
  let lastTouch = Date.now();
  document.addEventListener('pointerdown', () => (lastTouch = Date.now()), { capture: true, passive: true });
  setInterval(() => {
    if (document.visibilityState !== 'visible' || Date.now() - lastTouch > IDLE_MS) return;
    const s = read();
    day(s)[game] += TICK_MS / 1000;
    write(s);
  }, TICK_MS);
  flushStats();
}

// A level was finished for the first time. `nextLevel` is the level she is
// now on.
export function noteLevelDone(game, nextLevel) {
  const s = read();
  const d = day(s);
  d[`${game}Done`]++;
  d[`${game}Level`] = nextLevel;
  write(s);
}

// The wheel was spun (for real, not from the developer tools).
export function noteSpin() {
  const s = read();
  day(s).spins++;
  write(s);
}

// Totals for the stats card.
export function summary() {
  const s = read();
  const t = { water: 0, cube: 0, waterDone: 0, cubeDone: 0, spins: 0 };
  for (const d of Object.values(s.days)) for (const k of Object.keys(t)) t[k] += d[k] || 0;
  const now = s.days[today()] || {};
  return { total: t, today: { time: (now.water || 0) + (now.cube || 0), spins: now.spins || 0 }, started: s.started };
}

export function formatTime(secs) {
  const m = Math.round(secs / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export const isConfigured = () => !/PASTE/.test(STATS_FORM.formId);

// Sends every finished day that has not been sent yet, oldest first.
let flushing = false;
export async function flushStats() {
  if (flushing || !isConfigured() || !navigator.onLine) return;
  flushing = true;
  try {
    const s = read();
    const levels = { water: load('water', {}).level, cube: load('cube', {}).level };
    const pending = Object.keys(s.days)
      .filter((k) => k < today() && k > s.sent)
      .sort();
    for (const date of pending) {
      const d = s.days[date];
      const row = {
        date,
        waterMinutes: Math.round(d.water / 60),
        cubeMinutes: Math.round(d.cube / 60),
        waterLevel: d.waterLevel ?? levels.water ?? '',
        cubeLevel: d.cubeLevel ?? levels.cube ?? '',
        waterDone: d.waterDone,
        cubeDone: d.cubeDone,
        spins: d.spins,
        version: APP_VERSION,
      };
      const body = new URLSearchParams();
      for (const [key, entry] of Object.entries(STATS_FORM.fields)) body.append(entry, row[key] ?? '');
      // "no-cors": Google's reply cannot be read, but a network error throws,
      // which stops here and tries again next time.
      await fetch(`https://docs.google.com/forms/d/e/${STATS_FORM.formId}/formResponse`, { method: 'POST', mode: 'no-cors', body });
      const fresh = read();
      fresh.sent = date;
      write(fresh);
    }
  } catch (e) {
    /* offline or blocked: try again next time */
  } finally {
    flushing = false;
  }
}
