// Lives for Arrow Cube, in the style of games like it.
//
// - 2 hearts per level (3 until December 3). Every blocked tap costs a
//   heart.
// - Out of hearts: spin the wheel to keep going (hearts refill and the board
//   is kept), up to 3 times per level, or start the level again, which costs
//   a life.
// - Restart (the button) costs a wheel spin, never a life. Geordie wants her to land on the wheel often: it is the fun part.
// - 5 lives. A life comes back every 30 minutes, even while the app is
//   closed (worked out from timestamps).
// - Out of lives: wait, or spin the wheel for a life, up to 3 times a day.

import { load, save } from '../shared/storage.js';

export const HEARTS = 2;
export const CONTINUES = 3; // wheel spins to keep going, per level
// Hints (the same rules as Water Sort's undos, December 3): one supply that
// carries over from level to level. She starts with 5 and earns one more
// each time she first finishes a level that is a multiple of 5. While she
// has fewer than 5, a free one comes back every 2 hours (December 4), even
// with the app closed. Once it is empty, each hint costs a wheel spin. A
// free, unlimited hint would make hearts pointless.
export const START_HINTS = 5;
export const HINT_REFILL_MS = 2 * 60 * 60 * 1000;
export const HINT_EVERY = 5;
export const MAX_LIVES = 5;
export const REFILL_MS = 30 * 60 * 1000;
export const DAILY_SPINS = 3;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

function settle(p) {
  const now = Date.now();
  if (!Number.isFinite(p.lives) || p.lives < 0) p.lives = MAX_LIVES;
  if (!Number.isFinite(p.at)) p.at = now;
  if (p.lives >= MAX_LIVES) {
    p.lives = MAX_LIVES;
    p.at = now;
  } else {
    const gained = Math.floor((now - p.at) / REFILL_MS);
    if (gained > 0) {
      p.lives = Math.min(MAX_LIVES, p.lives + gained);
      p.at = p.lives >= MAX_LIVES ? now : p.at + gained * REFILL_MS;
    }
  }
  if (p.spinDay !== today()) {
    p.spinDay = today();
    p.spins = 0;
  }
  return p;
}

export function readLives() {
  const stored = load('cubeLives', null);
  const p = stored && typeof stored === 'object' ? stored : { lives: MAX_LIVES, at: Date.now(), spinDay: today(), spins: 0 };
  return settle(p);
}

function write(p) {
  save('cubeLives', p);
  return p;
}

export function loseLife() {
  const p = readLives();
  if (p.lives >= MAX_LIVES) p.at = Date.now();
  p.lives = Math.max(0, p.lives - 1);
  return write(p);
}

export function gainLife() {
  const p = readLives();
  p.lives = Math.min(MAX_LIVES, p.lives + 1);
  if (p.lives >= MAX_LIVES) p.at = Date.now();
  return write(p);
}

export function spinsLeft(p = readLives()) {
  return Math.max(0, DAILY_SPINS - p.spins);
}

export function useDailySpin() {
  const p = readLives();
  p.spins++;
  return write(p);
}

// Milliseconds until the next life comes back (0 if lives are full).
export function msToNextLife(p = readLives()) {
  return p.lives >= MAX_LIVES ? 0 : Math.max(0, p.at + REFILL_MS - Date.now());
}

export function formatWait(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Developer tool: full lives and spins.
export function refillAll() {
  return write({ lives: MAX_LIVES, at: Date.now(), spinDay: today(), spins: 0 });
}
