// Water sort: the game screen. This file connects the rules (logic.js) and
// the drawing code (render.js) to taps, animations, sounds and menus.

import { getLevel } from './levels.js';
import { trackPlayTime, noteLevelDone } from '../shared/stats.js';
import {
  createGame,
  cloneDef,
  pour,
  pourAmount,
  undo,
  addBottle,
  canSelect,
  isLocked,
  isComplete,
  isSolved,
  completions,
  unlockAt,
  hasUsefulMove,
  solve,
  serialize,
  deserialize,
  GEN_VERSION,
} from './logic.js';
import {
  makeGeometry,
  restPose,
  lipAngle,
  surfaceY,
  drawBottle,
  drawStream,
  drawStone,
  drawCurtain,
  makeStoneArt,
  Particles,
  PALETTE,
} from './render.js';
import { load, save } from '../shared/storage.js';
import { describeScore } from './difficulty.js';
import { spinWheel } from '../shared/wheel.js';
import { getSettings, setSetting } from '../shared/settings.js';
import { sfx, unlockAudio } from '../shared/sound.js';
import { haptic } from '../shared/haptics.js';
import { APP_VERSION } from '../shared/version.js';
import { initFeedback, openFeedback } from '../shared/feedback.js';
import { registerSW, reloadIfUpdatePending } from '../shared/pwa.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('board');
const ctx = canvas.getContext('2d');

const TIMING = { move: 0.26, pourBase: 0.16, pourPerLayer: 0.12, back: 0.26 };
const CHEERS = ['Lovely!', 'Brilliant!', 'Beautifully done!', 'Well done, Rahel!', 'Splendid!', 'Perfect pour!', 'Wonderful!', 'Nicely sorted!'];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const LEVEL_ORDER = 2; // 2 = the ordered level list (December 3)
const progress = loadProgress();
const S = {
  def: null, // the board as it started
  game: null, // the board as it is now
  loaded: false, // true for a board pasted in with the developer tool
  selected: -1,
  anims: [],
  vis: [], // per-bottle visual state
  stoneArt: [],
  curtainLift: [],
  curtainShake: [],
  shown: 0, // completed colours as currently shown on screen
  particles: new Particles(),
  layout: null,
  layoutFrom: null,
  layoutT: 1,
  won: false,
  winTimer: null,
  restartArmed: -1e9,
  undoArmed: -1e9,
  tapQueue: [], // taps waiting for a bottle that is still finishing a pour
  pendingHaptic: null,
  tutorial: false,
  stuckTimer: null,
  dpr: 1,
  width: 0,
  height: 0,
};


function loadProgress() {
  const p = load('water', {});
  const level = Number.isInteger(p.level) && p.level >= 1 ? p.level : 1;
  const undo = p.undo && typeof p.undo === 'object' && Number.isInteger(p.undo.left) ? p.undo : null;
  // A board in progress from before the level list (December 3) belongs to
  // the old order, so it is dropped and the level starts fresh.
  const current = typeof p.current === 'string' && p.order === LEVEL_ORDER ? p.current : null;
  return { level, current, seen: p.seen && typeof p.seen === 'object' ? p.seen : {}, undo, order: LEVEL_ORDER };
}

function saveProgress() {
  if (S.game && !S.loaded && !S.won) progress.current = serialize(S.game, { includeHistory: true });
  save('water', progress);
}

// ---------------------------------------------------------------------------
// Starting levels
// ---------------------------------------------------------------------------

function startLevel(level) {
  let def;
  try {
    def = getLevel(level);
  } catch (e) {
    console.error(e);
    def = getLevel(1);
  }
  let game = null;
  if (progress.current) {
    try {
      const saved = deserialize(progress.current);
      const savedGen = JSON.parse(progress.current).gen;
      if (saved.level === level && savedGen === GEN_VERSION && saved.bottles.length >= def.bottles.length) game = saved;
    } catch (e) {
      game = null;
    }
  }
  S.loaded = false;
  beginBoard(def, game || createGame(def));
}

function beginBoard(def, game) {
  clearTimeout(S.winTimer);
  S.winTimer = null;
  S.def = def;
  S.game = game;
  S.selected = -1;
  S.anims = [];
  S.tapQueue = [];
  S.won = false;
  S.particles.clear();
  S.vis = game.bottles.map((s, i) => newVis(game, i));
  S.stoneArt = game.bottles.map((_, i) => makeStoneArt(`${def.level}:${i}`));
  S.shown = completions(game);
  S.curtainLift = game.curtains.map((c) => (S.shown >= c.need ? 1 : 0));
  S.curtainShake = game.curtains.map(() => 0);
  hide($('win'));
  hideToast();
  updateLabels();
  relayout(false);
  saveProgress();
  S.tutorial = def.level <= 2 && !S.loaded && game.moves === 0;
  if (S.tutorial) showToast('Tap a bottle, then tap another bottle to pour into it.', 0);
  maybeShowIntro(def);
  // A short "Hard level" banner when a hard level starts.
  const banner = $('banner');
  banner.classList.add('hidden');
  if (def.hard && !S.loaded && game.moves === 0) {
    void banner.offsetWidth; // restart the animation
    banner.classList.remove('hidden');
    clearTimeout(S.bannerTimer);
    S.bannerTimer = setTimeout(() => banner.classList.add('hidden'), 2500);
  }
  scheduleStuckCheck();
  if (getSettings().waterScore) requestScore(def);
  kick();
}

function newVis(game, i) {
  return {
    lift: 0,
    shake: 0,
    cork: isComplete(game.bottles[i], game.cap) ? 1 : 0,
    glow: 0,
    flash: 0,
    hiddenShown: game.hidden[i],
    stoneShake: 0,
  };
}

function updateLabels() {
  const hard = S.def.hard && !S.loaded;
  $('level-label').textContent = S.loaded ? `Loaded board` : `Level ${S.def.level}${hard ? ' · Hard' : ''}`;
  $('level-label').classList.toggle('hard', !!hard);
  $('add-btn').classList.toggle('used', !!S.game.added);
  $('undo-btn').classList.toggle('used', S.game.history.length === 0);
  const left = undosLeft();
  $('undo-label').textContent = S.loaded ? 'Undo' : left ? `Undo (${left})` : 'Undo \u{1F3A1}';
  $('add-label').textContent = S.loaded || S.game.added ? 'Spare bottle' : 'Spare \u{1F3A1}';
  $('restart-label').textContent = S.loaded ? 'Restart' : 'Restart \u{1F3A1}';
}

// ---------------------------------------------------------------------------
// The reward wheel in Water Sort (added December 3, a first try to be tuned):
// - Undo: one supply that carries over from level to level (changed
//   December 3: refilling it every level was far too easy). She starts with
//   5, and earns one more each time she finishes a level that is a multiple
//   of 5. While she has fewer than 5, a free one comes back every 2 hours
//   (December 4), even with the app closed. Once it is empty, each undo
//   costs a wheel spin (after a second tap, so she can choose to wait).
// - The spare bottle (once per level) costs a wheel spin.
// - Restart costs a wheel spin.
// Whatever she lands on, she gets what she spun for afterwards. Loaded
// boards (developer tools) have no limits.
// ---------------------------------------------------------------------------

const UNDOS = 5; // to start with, and the most that come back by waiting
const UNDOS_PER_SPIN = 1;
const UNDO_EVERY = 5; // finishing every 5th level earns an undo
const UNDO_REFILL_MS = 2 * 60 * 60 * 1000; // a free undo every 2 hours

// The supply, with any free undos that have come back since `at`. While
// the supply is 5 or more, the clock does not run.
function undoState() {
  const u = progress.undo;
  let left = u && Number.isInteger(u.left) ? u.left : UNDOS;
  let at = u && Number.isFinite(u.at) ? u.at : Date.now();
  const now = Date.now();
  if (left >= UNDOS) at = now;
  else {
    const back = Math.floor((now - at) / UNDO_REFILL_MS);
    if (back > 0) {
      left = Math.min(UNDOS, left + back);
      at = left >= UNDOS ? now : at + back * UNDO_REFILL_MS;
    }
  }
  return { left, at };
}

function undosLeft() {
  if (S.loaded) return Infinity;
  return undoState().left;
}

function setUndosLeft(n) {
  const { left, at } = undoState();
  // Dropping below 5 starts the clock for the next free one.
  progress.undo = { left: Math.max(0, n), at: left >= UNDOS ? Date.now() : at };
  save('water', progress);
}

// How long until the next free undo, as "1 h 20 min" or "35 min".
function nextUndoWait() {
  const { left, at } = undoState();
  if (left >= UNDOS) return '';
  const m = Math.max(1, Math.ceil((at + UNDO_REFILL_MS - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

async function spinFor(title, sub) {
  if (S.spinning) return false;
  S.spinning = true;
  try {
    await spinWheel({ title, sub });
  } finally {
    S.spinning = false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Layout: where each bottle sits, and how big the bottles are
// ---------------------------------------------------------------------------

function computeLayout(n) {
  const W = S.width;
  const top = $('topbar').getBoundingClientRect().bottom + 6;
  const bottom = $('bottombar').getBoundingClientRect().top - 10;
  const g1 = makeGeometry(1, S.game.cap);
  const slotW = g1.outerW + 14;
  const slotH = g1.outerH + g1.liftPx + 30;
  const reserve = g1.outerH * 0.45; // room above the top row for pouring
  const availW = W - 24;
  const availH = Math.max(200, bottom - top);
  let best = null;
  for (let rows = 1; rows <= 4; rows++) {
    const cols = Math.ceil(n / rows);
    if (rows > 1 && Math.ceil(n / (rows - 1)) === cols) continue;
    const s = Math.min(availW / (cols * slotW), availH / (rows * slotH + reserve), 1.3);
    if (!best || s > best.s + 0.02) best = { rows, cols, s };
  }
  const { rows, s } = best;
  const counts = [];
  let left = n;
  for (let r = 0; r < rows; r++) {
    const c = Math.ceil(left / (rows - r));
    counts.push(c);
    left -= c;
  }
  const blockH = (rows * slotH + reserve) * s;
  const y0 = top + (availH - blockH) / 2 + reserve * s + g1.liftPx * s + 6 * s;
  const pos = [];
  counts.forEach((c, r) => {
    const rowW = c * slotW * s;
    const x0 = (W - rowW) / 2 + (slotW * s) / 2;
    for (let k = 0; k < c; k++) pos.push([x0 + k * slotW * s, y0 + r * slotH * s]);
  });
  return { s, geo: makeGeometry(s, S.game.cap), pos, slotW: slotW * s, slotH: slotH * s };
}

function relayout(animate) {
  const next = computeLayout(S.game.bottles.length);
  if (animate && S.layout) {
    S.layoutFrom = currentLayout();
    S.layoutT = 0;
  } else {
    S.layoutT = 1;
  }
  S.layout = next;
}

function currentLayout() {
  if (S.layoutT >= 1 || !S.layoutFrom) return S.layout;
  const e = easeInOut(S.layoutT);
  const a = S.layoutFrom;
  const b = S.layout;
  const s = a.s + (b.s - a.s) * e;
  const pos = b.pos.map((p, i) => {
    const q = a.pos[i] || [p[0], p[1] + 200];
    return [q[0] + (p[0] - q[0]) * e, q[1] + (p[1] - q[1]) * e];
  });
  return { s, geo: makeGeometry(s, S.game.cap), pos, slotW: b.slotW, slotH: b.slotH };
}

function resize() {
  S.dpr = Math.min(3, window.devicePixelRatio || 1);
  S.width = window.innerWidth;
  S.height = window.innerHeight;
  canvas.width = Math.round(S.width * S.dpr);
  canvas.height = Math.round(S.height * S.dpr);
  canvas.style.width = `${S.width}px`;
  canvas.style.height = `${S.height}px`;
  if (S.game) relayout(false);
  kick();
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

function hitTest(x, y) {
  const L = currentLayout();
  const { geo } = L;
  let best = -1;
  let bestDist = Infinity;
  L.pos.forEach(([bx, by], i) => {
    const halfW = Math.max(L.slotW / 2, geo.outerW / 2 + 6);
    if (x < bx - halfW || x > bx + halfW) return;
    if (y < by - geo.liftPx - 26 * geo.s || y > by + geo.outerH + 14 * geo.s) return;
    const dist = Math.abs(x - bx);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  });
  return best;
}

function isBusy(i) {
  return S.anims.some((a) => a.src === i || (a.dst === i && a.t < a.tMove + a.tPour));
}

function shownLocked(i) {
  return unlockAt(S.game, i) > S.shown;
}

function onPointerDown(e) {
  unlockAudio();
  if (!S.game || anyOverlayOpen()) return;
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  S.tapQueue.push(hitTest(e.clientX - rect.left, e.clientY - rect.top));
  if (S.tapQueue.length > 3) S.tapQueue.shift();
  processTaps();
  kick();
}

// Taps are handled in order. If a tapped bottle is still finishing a pour,
// that tap (and any after it) waits until the bottle is free, so quick
// players never lose a tap.
function processTaps() {
  while (S.tapQueue.length) {
    const i = S.tapQueue[0];
    // Also wait for a stone or curtain that is about to open on screen.
    if (i >= 0 && (isBusy(i) || (!isLocked(S.game, i) && shownLocked(i)))) return;
    S.tapQueue.shift();
    handleTap(i);
  }
}

function onPointerUp() {
  if (S.pendingHaptic) {
    haptic(S.pendingHaptic);
    S.pendingHaptic = null;
  }
}

function handleTap(i) {
  if (S.won) return;
  const g = S.game;
  if (i < 0) {
    if (S.selected >= 0) deselect();
    return;
  }
  if (isLocked(g, i) || shownLocked(i)) {
    bumpLocked(i);
    return;
  }
  if (isBusy(i)) return;
  if (S.selected < 0) {
    if (canSelect(g, i)) select(i);
    else {
      S.vis[i].shake = 1;
      sfx.bump();
    }
    return;
  }
  if (i === S.selected) {
    deselect();
    return;
  }
  if (pourAmount(g, S.selected, i)) {
    startPour(S.selected, i);
    return;
  }
  if (canSelect(g, i)) {
    select(i);
    return;
  }
  S.vis[S.selected].shake = 1;
  S.vis[i].shake = 1;
  sfx.bump();
  S.pendingHaptic = 'double';
  S.selected = -1;
}

function select(i) {
  S.selected = i;
  sfx.select();
  S.pendingHaptic = 'light';
}

function deselect() {
  S.selected = -1;
  sfx.deselect();
}

function bumpLocked(i) {
  const c = S.game.curtain[i];
  if (c >= 0 && S.shown < S.game.curtains[c].need) S.curtainShake[c] = 1;
  else S.vis[i].stoneShake = 1;
  sfx.bump();
  S.pendingHaptic = 'double';
  if (S.selected >= 0) S.selected = -1;
}

// ---------------------------------------------------------------------------
// Pouring
// ---------------------------------------------------------------------------

function startPour(src, dst) {
  const g = S.game;
  const srcBefore = g.bottles[src];
  const dstBefore = g.bottles[dst];
  const hiddenSrc = g.hidden[src];
  const res = pour(g, src, dst);
  if (!res) return;
  const L = currentLayout();
  const tx = L.pos[dst][0];
  const d = tx < S.width / 2 ? -1 : 1; // tip toward the target, body toward the middle
  S.anims.push({
    ...res,
    srcBefore,
    dstBefore,
    hiddenSrc,
    d,
    t: 0,
    tMove: TIMING.move,
    tPour: TIMING.pourBase + TIMING.pourPerLayer * res.amount,
    tBack: TIMING.back,
    startLift: S.vis[src].lift,
    pourStarted: false,
    fired: false,
  });
  S.vis[src].lift = 0;
  S.selected = -1;
  S.pendingHaptic = 'light';
  if (S.tutorial) {
    S.tutorial = false;
    hideToast();
  }
  hideStuckToast();
  if (res.solved) onSolved();
  updateLabels();
  saveProgress();
  scheduleStuckCheck();
}

function onSolved() {
  S.won = true;
  S.earnedUndo = false;
  if (!S.loaded && S.def.level === progress.level) {
    progress.level = S.def.level + 1;
    noteLevelDone('water', progress.level);
    if (S.def.level % UNDO_EVERY === 0) {
      setUndosLeft(undosLeft() + 1);
      S.earnedUndo = true;
    }
  }
  progress.current = null;
  save('water', progress);
}

function finishAnims() {
  S.anims = [];
  S.tapQueue = [];
  S.shown = completions(S.game);
  S.game.curtains.forEach((c, k) => {
    if (S.shown < c.need) S.curtainLift[k] = 0;
  });
  S.vis.forEach((v, i) => {
    v.hiddenShown = S.game.hidden[i];
    if (!isComplete(S.game.bottles[i], S.game.cap)) v.cork = 0;
  });
}

function animTotal(a) {
  return a.tMove + a.tPour + a.tBack;
}

function easeInOut(t) {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function pourProgress(a) {
  return Math.min(1, Math.max(0, (a.t - a.tMove) / a.tPour));
}

function srcPose(a, L) {
  const { geo } = L;
  const [sx, sy] = L.pos[a.src];
  const [tx, ty] = L.pos[a.dst];
  const d = a.d;
  const px = d * geo.hw;
  const restStart = { x: sx + px, y: sy - a.startLift * geo.liftPx };
  const restEnd = { x: sx + px, y: sy };
  const lip = { x: tx - d * geo.hw * 0.3, y: ty - geo.layerH * 1.0 };
  const before = a.srcBefore.length;
  const after = before - a.amount;
  const thStart = lipAngle(geo, before, d);
  const thEnd = lipAngle(geo, after, d);
  let x;
  let y;
  let angle;
  if (a.t < a.tMove) {
    const e = easeInOut(a.t / a.tMove);
    x = restStart.x + (lip.x - restStart.x) * e;
    y = restStart.y + (lip.y - restStart.y) * e - Math.sin(e * Math.PI) * 18 * geo.s;
    angle = thStart * e;
  } else if (a.t < a.tMove + a.tPour) {
    const p = pourProgress(a);
    x = lip.x;
    y = lip.y;
    angle = lipAngle(geo, before - a.amount * p, d);
  } else {
    const e = easeInOut((a.t - a.tMove - a.tPour) / a.tBack);
    x = lip.x + (restEnd.x - lip.x) * e;
    y = lip.y + (restEnd.y - lip.y) * e - Math.sin(e * Math.PI) * 10 * geo.s;
    angle = thEnd * (1 - e);
  }
  return { pose: { x, y, angle, px, py: 0 }, lip };
}

// ---------------------------------------------------------------------------
// Animation loop
// ---------------------------------------------------------------------------

let running = false;
let lastTime = 0;

function kick() {
  if (running) return;
  running = true;
  lastTime = performance.now();
  requestAnimationFrame(frame);
}

function frame(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  let busy = false;
  try {
    busy = update(dt);
    render();
  } catch (e) {
    console.error(e);
  }
  if (busy) requestAnimationFrame(frame);
  else running = false;
}

function update(dt) {
  const g = S.game;
  if (!g) return false;
  let busy = false;

  if (S.layoutT < 1) {
    S.layoutT = Math.min(1, S.layoutT + dt / 0.35);
    busy = true;
  }

  // Pours
  for (const a of S.anims) {
    a.t += dt;
    if (!a.pourStarted && a.t >= a.tMove) {
      a.pourStarted = true;
      sfx.pour(a.tPour, a.dstBefore.length / g.cap, (a.dstBefore.length + a.amount) / g.cap);
    }
    if (!a.fired && a.t >= a.tMove + a.tPour) {
      a.fired = true;
      if (a.completes) celebrate(a.dst, a.color);
    }
  }
  S.anims = S.anims.filter((a) => a.t < animTotal(a));
  if (S.anims.length) busy = true;
  if (S.tapQueue.length) {
    processTaps();
    busy = true;
  }

  // Completed colours as shown on screen lag behind the rules until the
  // pour animation finishes. React to the change: crack stones, lift curtains.
  const shown = completions(g) - S.anims.filter((a) => a.completes && !a.fired).length;
  if (shown > S.shown) {
    let broke = false;
    let cracked = false;
    g.bottles.forEach((_, i) => {
      const need = g.stone[i];
      if (!need) return;
      if (S.shown < need && shown >= need) {
        broke = true;
        const L = currentLayout();
        const [x, y] = L.pos[i];
        S.particles.chips(x, y, L.geo.outerW, L.geo.outerH, L.geo.s);
      } else if (shown < need) {
        cracked = true;
        S.vis[i].stoneShake = 0.6;
      }
    });
    g.curtains.forEach((c) => {
      if (S.shown < c.need && shown >= c.need) setTimeout(() => sfx.curtain(), 150);
    });
    if (broke) setTimeout(() => sfx.shatter(), 120);
    else if (cracked) setTimeout(() => sfx.crack(), 160);
  }
  S.shown = shown;
  g.curtains.forEach((c, k) => {
    if (S.shown >= c.need) {
      if (S.curtainLift[k] < 1) {
        S.curtainLift[k] = Math.min(1, S.curtainLift[k] + dt / 0.9);
        busy = true;
      }
    } else S.curtainLift[k] = 0;
    if (S.curtainShake[k] > 0) {
      S.curtainShake[k] = Math.max(0, S.curtainShake[k] - dt * 2.5);
      busy = true;
    }
  });

  // Per-bottle effects
  g.bottles.forEach((s, i) => {
    const v = S.vis[i];
    const target = S.selected === i ? 1 : 0;
    if (Math.abs(v.lift - target) > 0.002) {
      v.lift += (target - v.lift) * Math.min(1, dt * 20);
      busy = true;
    } else v.lift = target;
    for (const k of ['shake', 'glow', 'flash', 'stoneShake']) {
      if (v[k] > 0) {
        v[k] = Math.max(0, v[k] - dt * (k === 'glow' ? 1.2 : 2.4));
        busy = true;
      }
    }
    const receiving = S.anims.some((a) => a.dst === i && !a.fired);
    if (isComplete(s, g.cap) && !receiving) {
      if (v.cork < 1) {
        v.cork = Math.min(1, v.cork + dt * 3.2);
        busy = true;
      }
    } else v.cork = 0;
    const pouring = S.anims.find((a) => a.src === i);
    const hidden = pouring ? pouring.hiddenSrc : g.hidden[i];
    if (hidden < v.hiddenShown) {
      v.flash = 1;
      sfx.reveal();
      busy = true;
    }
    v.hiddenShown = hidden;
  });

  if (S.particles.active) {
    S.particles.update(dt);
    busy = true;
  }

  if (S.won && !S.anims.length && !S.winTimer && $('win').classList.contains('hidden')) {
    S.winTimer = setTimeout(showWin, 450);
  }
  return busy;
}

function celebrate(i, color) {
  const L = currentLayout();
  const [x, y] = L.pos[i];
  S.particles.sparkle(x, y - 6 * L.geo.s, PALETTE[color].fill, L.geo.s);
  S.vis[i].glow = 1;
  sfx.complete();
}

// ---------------------------------------------------------------------------
// Drawing a frame
// ---------------------------------------------------------------------------

function bandsFor(str, hiddenCount, removeTop = 0, addColor = null, addAmt = 0) {
  const bands = [];
  for (let k = 0; k < str.length; k++) {
    const hid = k < hiddenCount;
    const c = hid ? '?' : str[k];
    const last = bands[bands.length - 1];
    if (last && !hid && last.c === c) last.amt += 1;
    else bands.push({ c, amt: 1 });
  }
  let r = removeTop;
  while (r > 1e-6 && bands.length) {
    const t = bands[bands.length - 1];
    const take = Math.min(t.amt, r);
    t.amt -= take;
    r -= take;
    if (t.amt <= 1e-6) bands.pop();
  }
  if (addAmt > 1e-6) {
    const t = bands[bands.length - 1];
    if (t && t.c === addColor) t.amt += addAmt;
    else bands.push({ c: addColor, amt: addAmt });
  }
  return bands;
}

function render() {
  const { dpr } = S;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const g = S.game;
  if (!g) return;
  const L = currentLayout();
  const { geo } = L;
  const symbols = getSettings().symbols;

  const srcOf = new Map();
  const dstOf = new Map();
  for (const a of S.anims) {
    srcOf.set(a.src, a);
    if (!a.fired) dstOf.set(a.dst, a);
  }

  // Bottles at rest (including ones being poured into).
  g.bottles.forEach((s, i) => {
    if (srcOf.has(i)) return;
    const v = S.vis[i];
    const [x, y] = L.pos[i];
    const shakeX = v.shake > 0 ? Math.sin(v.shake * 34) * v.shake * 6 * geo.s : 0;
    const pose = restPose(x + shakeX, y - v.lift * geo.liftPx);
    let bands;
    const a = dstOf.get(i);
    if (a) bands = bandsFor(a.dstBefore, g.hidden[i], 0, a.color, a.amount * pourProgress(a));
    else bands = bandsFor(s, g.hidden[i]);
    drawBottle(ctx, dpr, geo, pose, bands, {
      selected: S.selected === i,
      symbols,
      cork: v.cork,
      glow: v.glow,
      flash: v.flash,
    });
    const need = g.stone[i];
    if (need && S.shown < need) {
      drawStone(ctx, dpr, geo, x, y, S.stoneArt[i], S.shown / need, need - S.shown, v.stoneShake);
    }
  });

  // Curtains
  g.curtains.forEach((c, k) => {
    const members = g.curtain.map((cc, i) => (cc === k ? i : -1)).filter((i) => i >= 0);
    if (!members.length) return;
    const xs = members.map((i) => L.pos[i][0]);
    const ys = members.map((i) => L.pos[i][1]);
    const pad = 12 * geo.s;
    const box = {
      x: Math.min(...xs) - geo.outerW / 2 - pad,
      y: Math.min(...ys) - geo.rimH - pad,
      w: Math.max(...xs) - Math.min(...xs) + geo.outerW + 2 * pad,
      h: geo.outerH + geo.rimH + pad * 1.4,
    };
    drawCurtain(ctx, dpr, box, Math.max(0, c.need - S.shown), S.curtainLift[k], geo.s, S.curtainShake[k]);
  });

  // Bottles in the air, with their streams.
  for (const a of S.anims) {
    const { pose, lip } = srcPose(a, L);
    const p = pourProgress(a);
    if (a.t >= a.tMove && a.t < a.tMove + a.tPour) {
      const [tx, ty] = L.pos[a.dst];
      const level = surfaceY(geo, tx, ty, a.dstBefore.length + a.amount * p);
      const tp = a.t - a.tMove;
      const reach = Math.min(1, tp / 0.07);
      const tail = Math.max(0, (tp - (a.tPour - 0.07)) / 0.07);
      const y0 = lip.y + (level - lip.y) * tail;
      const y1 = lip.y + (level - lip.y) * reach;
      drawStream(ctx, dpr, lip.x + a.d * 1.5 * geo.s, y0, y1, 6.5 * geo.s, a.color, a.t * 30);
    }
    const bands = bandsFor(a.srcBefore, a.hiddenSrc, a.amount * p);
    drawBottle(ctx, dpr, geo, pose, bands, { symbols });
  }

  S.particles.draw(ctx, dpr);
}

// ---------------------------------------------------------------------------
// Tools: undo, restart, add bottle
// ---------------------------------------------------------------------------

async function doUndo() {
  if (S.won || S.spinning) return;
  if (!S.game.history.length) {
    sfx.bump();
    return;
  }
  if (!S.loaded) {
    if (undosLeft() <= 0) {
      // Out of undos: the first tap says when a free one comes back, and a
      // second tap spins the wheel for one.
      const now = performance.now();
      if (now - S.undoArmed > 2500) {
        S.undoArmed = now;
        showToast(`Out of undos. A free one comes back in ${nextUndoWait()}. Tap Undo again to spin for one now.`, 2500);
        return;
      }
      S.undoArmed = -1e9;
      hideToast();
      if (!(await spinFor('Spin for an undo', 'Whatever you land on, you get an undo afterwards.'))) return;
      setUndosLeft(UNDOS_PER_SPIN);
      if (S.won || !S.game.history.length) return updateLabels();
    }
    setUndosLeft(undosLeft() - 1);
  }
  finishAnims();
  undo(S.game);
  S.selected = -1;
  S.vis.forEach((v, i) => {
    v.cork = isComplete(S.game.bottles[i], S.game.cap) ? 1 : 0;
  });
  sfx.undo();
  hideStuckToast();
  updateLabels();
  saveProgress();
  scheduleStuckCheck();
  kick();
}

async function doRestart() {
  if (S.won || S.spinning) return;
  const now = performance.now();
  if (S.game.moves === 0 && !S.game.added) return;
  if (now - S.restartArmed > 2500) {
    S.restartArmed = now;
    showToast(S.loaded ? 'Tap Restart again to start this level over.' : 'Starting over costs a wheel spin. Tap Restart again to spin.', 2500);
    return;
  }
  S.restartArmed = -1e9;
  hideToast();
  if (!S.loaded) {
    if (!(await spinFor('Spin to start over', 'Whatever you land on, the level starts over afterwards.'))) return;
    if (S.won) return;
  }
  const game = createGame(S.def);
  beginBoard(S.def, game);
  sfx.undo();
}

async function doAdd() {
  if (S.won || S.spinning) return;
  if (S.game.added) {
    showToast('The spare bottle has already been used on this level.', 2500);
    sfx.bump();
    return;
  }
  if (!S.loaded) {
    if (!(await spinFor('Spin for a spare bottle', 'Whatever you land on, you get the spare bottle afterwards.'))) return;
    if (S.won || S.game.added) return;
  }
  addBottle(S.game);
  const i = S.game.bottles.length - 1;
  S.vis.push(newVis(S.game, i));
  S.stoneArt.push(makeStoneArt(`${S.def.level}:${i}`));
  relayout(true);
  sfx.add();
  hideStuckToast();
  updateLabels();
  saveProgress();
  scheduleStuckCheck();
  kick();
}

// ---------------------------------------------------------------------------
// "Stuck" hint: if no useful pour is possible, or the solver proves the board
// can no longer be finished, say so gently.
// ---------------------------------------------------------------------------

function scheduleStuckCheck() {
  clearTimeout(S.stuckTimer);
  S.stuckTimer = setTimeout(checkStuck, 1400);
}

function checkStuck() {
  const g = S.game;
  if (!g || S.won || isSolved(g.bottles, g.cap)) return;
  if (S.anims.length) {
    scheduleStuckCheck();
    return;
  }
  const extra = g.added ? '' : ', or add a spare bottle';
  if (!hasUsefulMove(g)) {
    showToast(`No moves left. Tap Undo${extra}.`, 6000, true);
    return;
  }
  const result = solve(g, { nodeLimit: 12000 });
  if (result.status === 'unsolvable') {
    showToast(`This board can't be finished from here. Try Undo${extra}.`, 6000, true);
  }
}

// ---------------------------------------------------------------------------
// Overlays: toast, win card, mechanic intro cards, settings
// ---------------------------------------------------------------------------

let toastTimer = null;
let toastIsStuck = false;
function showToast(text, ms = 3000, stuck = false) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  toastIsStuck = stuck;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(hideToast, ms);
}
function hideToast() {
  $('toast').classList.remove('show');
  toastIsStuck = false;
}
function hideStuckToast() {
  if (toastIsStuck) hideToast();
}

function show(el) {
  el.classList.remove('hidden');
}
function hide(el) {
  el.classList.add('hidden');
}
function anyOverlayOpen() {
  return document.querySelector('.overlay:not(.hidden), .sheet-backdrop:not(.hidden), .wheel-overlay:not(.hidden)') !== null;
}

function showWin() {
  S.winTimer = null;
  if (!S.won) return;
  hideToast();
  $('win-title').textContent = CHEERS[Math.floor(Math.random() * CHEERS.length)];
  $('win-sub').textContent = S.loaded
    ? 'Loaded board complete'
    : S.def.hard
      ? `Hard level ${S.def.level} complete!${S.earnedUndo ? ' You earned an undo!' : ''}`
      : `Level ${S.def.level} complete${S.earnedUndo ? '. You earned an undo!' : ''}`;
  $('next-btn').textContent = S.loaded ? `Back to level ${progress.level}` : `Level ${progress.level}`;
  showScore();
  show($('win'));
  S.particles.confetti(S.width, S.height, Math.min(1.2, S.layout.s + 0.2), Object.values(PALETTE).map((p) => p.fill));
  sfx.win();
  kick();
}

// ---------------------------------------------------------------------------
// Difficulty score (developer tools: "Show difficulty"). Worked out in a
// background worker when the level starts, and shown on the win card.
// ---------------------------------------------------------------------------

const scores = new Map(); // board key -> score, or 'working'
let scoreWorker = null;
const scoreKey = (def) => def.bottles.join('|') + '#' + def.stone.join('') + def.curtain.join('');

function requestScore(def) {
  const id = scoreKey(def);
  if (scores.has(id)) return;
  try {
    if (!scoreWorker) {
      scoreWorker = new Worker(new URL('./difficulty-worker.js', import.meta.url), { type: 'module' });
      scoreWorker.onmessage = (e) => {
        scores.set(e.data.id, e.data.score);
        if (S.def && scoreKey(S.def) === e.data.id) showScore();
      };
    }
    scores.set(id, 'working');
    const seed = S.loaded ? 'loaded' : `water-difficulty:${def.level}`;
    scoreWorker.postMessage({ id, def: cloneDef(def), seed });
  } catch (err) {
    scores.set(id, null);
  }
}

function showScore() {
  const el = $('win-score');
  if (!getSettings().waterScore || !S.def) {
    el.classList.add('hidden');
    return;
  }
  const score = scores.get(scoreKey(S.def));
  el.classList.remove('hidden');
  if (score === 'working' || score === undefined) {
    if (score === undefined) requestScore(S.def);
    el.textContent = 'Difficulty: still working it out…';
    return;
  }
  if (!score) {
    el.textContent = 'Difficulty: could not be worked out.';
    return;
  }
  el.textContent = describeScore(S.def, score);
}

function nextLevel() {
  hide($('win'));
  if (reloadIfUpdatePending()) return;
  startLevel(progress.level);
}

const INTROS = {
  stone: {
    title: 'Stone bottles',
    text: 'A stone bottle can’t be used yet. Each colour you finish cracks the stone, and the number shows how many more it needs before it breaks open.',
  },
  curtain: {
    title: 'Curtains',
    text: 'A curtain hides some bottles. Finish the number of colours shown on the curtain, and it will lift.',
  },
  hidden: {
    title: 'Mystery layers',
    text: 'Layers marked “?” are hidden. Each one shows its colour once it reaches the top of its bottle.',
  },
};

function maybeShowIntro(def) {
  if (S.loaded) return;
  const f = (def.features || []).find((k) => INTROS[k] && !progress.seen[k]);
  if (!f) return;
  $('intro-title').textContent = INTROS[f].title;
  $('intro-text').textContent = INTROS[f].text;
  drawIntroArt(f);
  show($('intro'));
}

function drawIntroArt(kind) {
  const c = $('intro-art');
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = 150;
  const H = 150;
  c.width = W * dpr;
  c.height = H * dpr;
  c.style.width = `${W}px`;
  c.style.height = `${H}px`;
  const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  const geo = makeGeometry(0.62, 4);
  const xs = [W / 2 - 32, W / 2 + 32];
  const y = 22;
  const sample = [
    [{ c: 'g', amt: 2 }, { c: 'a', amt: 1 }, { c: 'c', amt: 1 }],
    [{ c: 'e', amt: 1 }, { c: 'i', amt: 3 }],
  ];
  if (kind === 'hidden') {
    sample[0] = [{ c: '?', amt: 1 }, { c: '?', amt: 1 }, { c: '?', amt: 1 }, { c: 'c', amt: 1 }];
    sample[1] = [{ c: '?', amt: 1 }, { c: '?', amt: 1 }, { c: 'h', amt: 1 }];
  }
  xs.forEach((bx, k) => drawBottle(x, dpr, geo, restPose(bx, y), sample[k], {}));
  if (kind === 'stone') drawStone(x, dpr, geo, xs[1], y, makeStoneArt('intro'), 0.5, 2);
  if (kind === 'curtain') drawCurtain(x, dpr, { x: 12, y: 14, w: W - 24, h: 124 }, 2, 0, 0.62);
}

function closeIntro() {
  const f = (S.def.features || []).find((k) => INTROS[k] && !progress.seen[k]);
  if (f) progress.seen[f] = true;
  save('water', progress);
  hide($('intro'));
  maybeShowIntro(S.def);
}

// Settings sheet
function openSettings() {
  const st = getSettings();
  $('set-sound').checked = st.sound;
  $('set-haptics').checked = st.haptics;
  $('set-symbols').checked = st.symbols;
  $('dev-score').checked = !!st.waterScore;
  $('version').textContent = `Version ${APP_VERSION}`;
  show($('settings'));
}

let versionTaps = 0;
let versionTapTimer = null;
function onVersionTap() {
  versionTaps++;
  clearTimeout(versionTapTimer);
  versionTapTimer = setTimeout(() => (versionTaps = 0), 1500);
  if (versionTaps >= 5) {
    versionTaps = 0;
    $('dev').classList.toggle('hidden');
  }
}

function devLoadBoard() {
  // Close the keyboard before the level changes.
  if (document.activeElement) document.activeElement.blur();
  const text = $('dev-input').value;
  try {
    const g = deserialize(text);
    g.history = g.history || [];
    const def = cloneDef(g);
    def.bottles = g.bottles.slice();
    S.loaded = true;
    hide($('settings'));
    beginBoard(def, g);
    $('dev-status').textContent = '';
  } catch (e) {
    $('dev-status').textContent = e.message;
  }
}

async function devCopyBoard() {
  const text = serialize(S.game);
  $('dev-input').value = text;
  try {
    await navigator.clipboard.writeText(text);
    $('dev-status').textContent = 'Copied the board to the clipboard.';
  } catch (e) {
    $('dev-status').textContent = 'The board is in the box above. Select it and copy.';
  }
}

function devGoToLevel() {
  // Close the keyboard before the level changes.
  if (document.activeElement) document.activeElement.blur();
  const n = parseInt($('dev-level').value, 10);
  if (!Number.isInteger(n) || n < 1 || n > 100000) {
    $('dev-status').textContent = 'Type a level number first.';
    return;
  }
  progress.level = n;
  progress.current = null;
  save('water', progress);
  hide($('settings'));
  startLevel(n);
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

function tap(el, fn) {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    unlockAudio();
    fn(e);
    onPointerUp();
  });
}

function init() {
  resize();
  window.addEventListener('resize', resize);
  // iOS does not always report the screen size again after the keyboard
  // closes (for example after typing in "Go to level"), so measure again
  // shortly after any text box loses focus.
  document.addEventListener('focusout', () => setTimeout(resize, 350));
  window.addEventListener('orientationchange', () => setTimeout(resize, 350));
  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointerup', onPointerUp);
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveProgress();
  });

  tap($('undo-btn'), doUndo);
  tap($('restart-btn'), doRestart);
  tap($('add-btn'), doAdd);
  tap($('next-btn'), nextLevel);
  tap($('intro-ok'), closeIntro);
  tap($('settings-btn'), openSettings);
  tap($('settings-done'), () => hide($('settings')));
  $('settings').addEventListener('click', (e) => {
    if (e.target === $('settings')) hide($('settings'));
  });
  $('set-sound').addEventListener('change', (e) => setSetting('sound', e.target.checked));
  $('set-haptics').addEventListener('change', (e) => {
    setSetting('haptics', e.target.checked);
    if (e.target.checked) haptic('light');
  });
  $('set-symbols').addEventListener('change', (e) => {
    setSetting('symbols', e.target.checked);
    kick();
  });
  $('dev-score').addEventListener('change', (e) => {
    setSetting('waterScore', e.target.checked);
    if (e.target.checked && S.def) requestScore(S.def);
  });
  $('version').addEventListener('click', onVersionTap);
  tap($('dev-load'), devLoadBoard);
  tap($('dev-copy'), devCopyBoard);
  tap($('dev-go'), devGoToLevel);

  initFeedback({
    button: $('feedback-btn'),
    getContext: () => ({
      game: 'water',
      level: S.loaded ? `loaded (progress ${progress.level})` : String(S.def.level),
      state: S.game ? serialize(S.game) : '',
    }),
  });
  registerSW();
  trackPlayTime('water');
  // Free undos come back over time, so the Undo label is refreshed now and
  // then, and whenever the app comes back to the front.
  setInterval(() => S.game && updateLabels(), 30000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && S.game && updateLabels());
  startLevel(progress.level);

  // A small hook for automated testing in a desktop browser.
  window.__water = { S, progress, startLevel, handleTap, doUndo, doAdd, doRestart, currentLayout, solve, openFeedback };
}

init();
