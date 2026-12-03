// Water sort: the rules, the solver, and the level generator.
// Nothing in this file touches the screen, so it can be tested on its own
// (see tests/check.mjs).
//
// A bottle's contents are a string of colour letters from bottom to top, so
// "aabc" holds two layers of colour a, then b, then c on top. Colour letters
// run from "a" to "l" (twelve colours).

import { makeRng } from '../shared/rng.js';

export const CAPACITY = 4;
// Bump GEN_VERSION only if you deliberately want every level to change.
// Changing anything in the generator after launch changes the boards, so a
// feedback note about "level 37" would no longer match.
export const GEN_VERSION = 1;
export const COLOR_LETTERS = 'abcdefghijkl';

// The level at which each special mechanic first appears. That level always
// has the mechanic, and an explanation card is shown the first time.
export const FEATURE_INTRO = { stone: 15, curtain: 30, hidden: 45 };

// ---------------------------------------------------------------------------
// Bottle helpers
// ---------------------------------------------------------------------------

export const topOf = (s) => (s.length ? s[s.length - 1] : '');

export function runLength(s) {
  if (!s) return 0;
  const t = s[s.length - 1];
  let n = 1;
  while (n < s.length && s[s.length - 1 - n] === t) n++;
  return n;
}

export function isComplete(s, cap = CAPACITY) {
  return s.length === cap && runLength(s) === cap;
}

export function countComplete(bottles, cap = CAPACITY) {
  let n = 0;
  for (const s of bottles) if (isComplete(s, cap)) n++;
  return n;
}

export function isSolved(bottles, cap = CAPACITY) {
  return bottles.every((s) => s.length === 0 || isComplete(s, cap));
}

// ---------------------------------------------------------------------------
// Game state
//
// A level definition ("def") and a game in progress share one shape:
//   level     the level number (or 0 for a board loaded by hand)
//   cap       layers per bottle (4)
//   bottles   contents of each bottle, as strings
//   stone     for each bottle, how many completed colours it takes to break
//             its stone (0 means no stone)
//   curtain   for each bottle, which curtain hides it (-1 means none)
//   curtains  for each curtain, { need }: completed colours to lift it
//   hidden    for each bottle, how many of its bottom layers are still "?"
// A game also has: added (whether the spare bottle was used) and history
// (snapshots for undo).
// ---------------------------------------------------------------------------

export function cloneDef(def) {
  return {
    level: def.level,
    cap: def.cap,
    bottles: [...def.bottles],
    stone: [...def.stone],
    curtain: [...def.curtain],
    curtains: def.curtains.map((c) => ({ ...c })),
    hidden: [...def.hidden],
    features: [...(def.features || [])],
  };
}

export function createGame(def) {
  const g = cloneDef(def);
  g.added = false;
  g.history = [];
  g.moves = 0;
  return g;
}

// How many completed colours it takes before bottle i can be used.
export function unlockAt(g, i) {
  const stone = g.stone[i] || 0;
  const c = g.curtain[i];
  const curtain = c >= 0 && g.curtains[c] ? g.curtains[c].need : 0;
  return Math.max(stone, curtain);
}

export function completions(g) {
  return countComplete(g.bottles, g.cap);
}

export function isLocked(g, i, done = completions(g)) {
  return unlockAt(g, i) > done;
}

export function canSelect(g, i) {
  const s = g.bottles[i];
  return s !== undefined && s.length > 0 && !isComplete(s, g.cap) && !isLocked(g, i);
}

// Returns how many layers would move from src to dst (0 if not allowed).
export function pourAmount(g, src, dst) {
  if (src === dst || !canSelect(g, src) || isLocked(g, dst)) return 0;
  const s = g.bottles[src];
  const t = g.bottles[dst];
  if (t.length >= g.cap) return 0;
  if (t.length && topOf(t) !== topOf(s)) return 0;
  return Math.min(runLength(s), g.cap - t.length);
}

// Performs a pour and records an undo snapshot. Returns details for the
// animation, or null if the pour is not allowed.
export function pour(g, src, dst) {
  const amount = pourAmount(g, src, dst);
  if (!amount) return null;
  const before = completions(g);
  g.history.push(g.bottles.slice());
  const color = topOf(g.bottles[src]);
  g.bottles[src] = g.bottles[src].slice(0, -amount);
  g.bottles[dst] = g.bottles[dst] + color.repeat(amount);
  // A hidden layer is revealed for good once it becomes the top layer.
  const len = g.bottles[src].length;
  if (g.hidden[src] > Math.max(0, len - 1)) g.hidden[src] = Math.max(0, len - 1);
  g.moves++;
  const after = completions(g);
  return {
    src,
    dst,
    color,
    amount,
    completes: isComplete(g.bottles[dst], g.cap),
    completionsBefore: before,
    completionsAfter: after,
    solved: isSolved(g.bottles, g.cap),
  };
}

export function undo(g) {
  const snap = g.history.pop();
  if (!snap) return false;
  // The spare bottle is not part of undo: if it was added after this
  // snapshot, it simply goes back to being empty.
  g.bottles = g.bottles.map((_, i) => (i < snap.length ? snap[i] : ''));
  g.moves = Math.max(0, g.moves - 1);
  return true;
}

export function addBottle(g) {
  if (g.added) return false;
  g.added = true;
  g.bottles.push('');
  g.stone.push(0);
  g.curtain.push(-1);
  g.hidden.push(0);
  return true;
}

// True if at least one pour is possible (ignoring pointless ones, such as
// moving a single-colour bottle into an empty one).
export function hasUsefulMove(g) {
  const done = completions(g);
  for (let a = 0; a < g.bottles.length; a++) {
    if (!canSelect(g, a)) continue;
    const s = g.bottles[a];
    const uniform = runLength(s) === s.length;
    for (let b = 0; b < g.bottles.length; b++) {
      if (a === b || isLocked(g, b, done)) continue;
      const t = g.bottles[b];
      if (t.length === 0 && uniform) continue;
      if (pourAmount(g, a, b)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Solver: depth-first search with de-duplication of states that are the same
// up to the order of interchangeable bottles. It knows the true colour of
// hidden layers, so it answers "is this solvable with perfect information".
// Returns { status: 'solved', moves } or { status: 'unsolvable' } or
// { status: 'gave-up' } when it hits the node limit.
// ---------------------------------------------------------------------------

export function solve(g, { nodeLimit = 60000 } = {}) {
  const cap = g.cap;
  const lock = g.bottles.map((_, i) => unlockAt(g, i));
  const n = g.bottles.length;
  const keyOf = (bs) => {
    const parts = new Array(n);
    for (let i = 0; i < n; i++) parts[i] = lock[i] + ':' + bs[i];
    parts.sort();
    return parts.join('|');
  };

  const genMoves = (bs) => {
    let done = 0;
    for (const s of bs) if (isComplete(s, cap)) done++;
    const moves = [];
    for (let a = 0; a < n; a++) {
      if (lock[a] > done) continue;
      const s = bs[a];
      if (!s.length || isComplete(s, cap)) continue;
      const top = s[s.length - 1];
      const run = runLength(s);
      const uniform = run === s.length;
      let triedEmpty = false;
      for (let b = 0; b < n; b++) {
        if (b === a || lock[b] > done) continue;
        const t = bs[b];
        if (t.length >= cap) continue;
        if (t.length === 0) {
          // Every empty, unlocked bottle is interchangeable, so try one.
          if (uniform || triedEmpty) continue;
          triedEmpty = true;
          moves.push({ a, b, k: run, p: 3 });
        } else if (t[t.length - 1] === top) {
          const k = Math.min(run, cap - t.length);
          const tUniform = runLength(t) === t.length;
          let p;
          if (tUniform && t.length + k === cap) p = 0; // completes a bottle
          else if (k === run && tUniform) p = 1; // gathers a colour
          else if (k === run) p = 2;
          else p = 4; // splits a run, rarely useful
          moves.push({ a, b, k, p });
        }
      }
    }
    moves.sort((x, y) => x.p - y.p);
    return moves;
  };

  const start = g.bottles.slice();
  if (isSolved(start, cap)) return { status: 'solved', moves: [] };
  const visited = new Set([keyOf(start)]);
  const path = [];
  const stack = [{ bs: start, moves: genMoves(start), i: 0 }];
  let nodes = 0;
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i >= f.moves.length) {
      stack.pop();
      path.pop();
      continue;
    }
    const m = f.moves[f.i++];
    const bs = f.bs.slice();
    const color = bs[m.a][bs[m.a].length - 1];
    bs[m.a] = bs[m.a].slice(0, -m.k);
    bs[m.b] = bs[m.b] + color.repeat(m.k);
    const key = keyOf(bs);
    if (visited.has(key)) continue;
    visited.add(key);
    path.push({ src: m.a, dst: m.b });
    if (isSolved(bs, cap)) return { status: 'solved', moves: path.slice(), nodes };
    if (++nodes > nodeLimit) return { status: 'gave-up', nodes };
    stack.push({ bs, moves: genMoves(bs), i: 0 });
  }
  return { status: 'unsolvable', nodes };
}

// ---------------------------------------------------------------------------
// Level generator
// ---------------------------------------------------------------------------

// Number of colours by level: gentle at first, reaching 12 at level 141.
const COLOR_STEPS = [
  [1, 2],
  [2, 3],
  [4, 4],
  [6, 5],
  [11, 6],
  [18, 7],
  [28, 8],
  [41, 9],
  [61, 10],
  [91, 11],
  [141, 12],
];

export function baseColors(level) {
  let c = 2;
  for (const [from, n] of COLOR_STEPS) if (level >= from) c = n;
  return c;
}

// Decides what a level contains. This depends only on the level number, so
// retries with new seeds keep the same plan.
export function planLevel(level) {
  const rng = makeRng(`water-plan:${GEN_VERSION}:${level}`);
  const plan = { level, colors: baseColors(level), empties: 2, stones: 0, curtain: 0, hidden: false, features: [] };
  const intro = Object.keys(FEATURE_INTRO).find((k) => FEATURE_INTRO[k] === level);
  let feats = [];
  if (intro) {
    feats = [intro];
    plan.colors = Math.max(4, plan.colors - 1);
  } else {
    // Now and then, an easier "breather" level.
    if (level >= 12 && rng.chance(0.18)) plan.colors = Math.max(4, plan.colors - 1);
    if (level > FEATURE_INTRO.stone && rng.chance(level < 60 ? 0.3 : 0.4)) feats.push('stone');
    if (level > FEATURE_INTRO.curtain && rng.chance(level < 80 ? 0.25 : 0.33)) feats.push('curtain');
    if (level > FEATURE_INTRO.hidden && rng.chance(0.2)) feats.push('hidden');
    // Only one mechanic at a time until level 70.
    if (level < 70 && feats.length > 1) feats = [rng.pick(feats)];
  }
  if (feats.includes('stone')) plan.stones = level >= 60 && rng.chance(0.35) ? 2 : 1;
  if (feats.includes('curtain')) plan.curtain = level >= 80 && rng.chance(0.4) ? 3 : 2;
  plan.hidden = feats.includes('hidden');
  plan.features = feats;
  return plan;
}

function buildBoard(plan, rng) {
  const cap = CAPACITY;
  const n = plan.colors;
  const letters = rng.shuffle(COLOR_LETTERS.split('')).slice(0, n);
  const pool = [];
  for (const c of letters) for (let k = 0; k < cap; k++) pool.push(c);
  rng.shuffle(pool);
  let filled = [];
  for (let b = 0; b < n; b++) filled.push(pool.slice(b * cap, (b + 1) * cap).join(''));
  // Reject boards that start with a finished bottle or three of a kind on top.
  if (filled.some((s) => runLength(s) >= 3)) return null;

  const meta = filled.map(() => ({ stone: 0, curtain: -1 }));
  const curtains = [];

  if (plan.curtain) {
    // Hide a run of neighbouring bottles, choosing the run that leaves the
    // most colours entirely outside it (so the curtain can actually lift).
    const size = plan.curtain;
    let best = -1;
    let bestStarts = [];
    for (let st = 0; st + size <= n; st++) {
      const inside = new Set(filled.slice(st, st + size).join(''));
      const outside = letters.filter((c) => !inside.has(c)).length;
      if (outside > best) {
        best = outside;
        bestStarts = [st];
      } else if (outside === best) bestStarts.push(st);
    }
    if (best < 1) return null;
    const st = rng.pick(bestStarts);
    const group = filled.slice(st, st + size);
    filled = [...group, ...filled.slice(0, st), ...filled.slice(st + size)];
    for (let i = 0; i < size; i++) meta[i].curtain = 0;
    curtains.push({ need: rng.range(1, Math.min(2, best)) });
  }

  const extra = [];
  for (let k = 0; k < plan.stones; k++) {
    const candidates = meta.map((m, i) => i).filter((i) => meta[i].curtain < 0 && meta[i].stone === 0);
    if (candidates.length && rng.chance(0.55)) {
      meta[rng.pick(candidates)].stone = rng.range(1, plan.level < 40 ? 2 : 3);
    } else {
      extra.push(rng.range(1, plan.level < 40 ? 2 : 3));
    }
  }

  const bottles = [...filled];
  const stone = meta.map((m) => m.stone);
  const curtain = meta.map((m) => m.curtain);
  for (let e = 0; e < plan.empties; e++) {
    bottles.push('');
    stone.push(0);
    curtain.push(-1);
  }
  for (const need of extra) {
    bottles.push('');
    stone.push(need);
    curtain.push(-1);
  }
  const hidden = bottles.map((s) => (plan.hidden ? Math.max(0, s.length - 1) : 0));
  return { level: plan.level, cap, bottles, stone, curtain, curtains, hidden, features: plan.features };
}

// Builds a solvable board from an explicit plan (used by the level-list
// builder, tests/build-water-levels.mjs). Returns null if no solvable board
// turned up within a few tries.
export function buildFromPlan(plan, seed, { nodeLimit = 40000, tries = 60 } = {}) {
  for (let attempt = 0; attempt < tries; attempt++) {
    const def = buildBoard(plan, makeRng(`${seed}:${attempt}`));
    if (!def) continue;
    if (solve(def, { nodeLimit }).status === 'solved') return def;
  }
  return null;
}

// Returns a solvable level definition for the given level number. The same
// level number always returns the same board.
export function generateLevel(level, { nodeLimit = 40000 } = {}) {
  let plan = planLevel(level);
  for (let attempt = 0; attempt < 400; attempt++) {
    // If a mechanic keeps producing unsolvable boards, drop it.
    if (attempt === 120 && plan.features.length) {
      plan = { ...plan, stones: 0, curtain: 0, hidden: false, features: [] };
    }
    const rng = makeRng(`water:${GEN_VERSION}:${level}:${attempt}`);
    const def = buildBoard(plan, rng);
    if (!def) continue;
    const result = solve(def, { nodeLimit });
    if (result.status === 'solved') {
      def.attempt = attempt;
      def.solutionLength = result.moves.length;
      return def;
    }
  }
  throw new Error(`Could not generate level ${level}`);
}

// ---------------------------------------------------------------------------
// Saving and loading a board as text (used for feedback notes, for the
// developer "load board" tool, and for resuming a level after a restart).
// ---------------------------------------------------------------------------

export function serialize(g, { includeHistory = false } = {}) {
  const data = {
    game: 'water',
    gen: GEN_VERSION,
    level: g.level,
    cap: g.cap,
    bottles: g.bottles,
    stone: g.stone,
    curtain: g.curtain,
    curtains: g.curtains,
    hidden: g.hidden,
    features: g.features || [],
    added: !!g.added,
    moves: g.moves || 0,
  };
  if (includeHistory) data.history = g.history;
  return JSON.stringify(data);
}

// Parses text from serialize(). Throws an Error with a readable message if
// the text is not a valid board.
export function deserialize(text) {
  let d;
  try {
    d = typeof text === 'string' ? JSON.parse(text.trim()) : text;
  } catch (e) {
    throw new Error('That text is not a saved board.');
  }
  if (!d || d.game !== 'water' || !Array.isArray(d.bottles)) throw new Error('That text is not a water sort board.');
  const n = d.bottles.length;
  const cap = Number(d.cap) || CAPACITY;
  const okBottle = (s) => typeof s === 'string' && s.length <= cap && /^[a-l]*$/.test(s);
  if (!n || n > 24 || !d.bottles.every(okBottle)) throw new Error('The bottles in that board are not valid.');
  const arr = (a, fill) => (Array.isArray(a) && a.length === n ? a.map((v) => Number(v) || 0) : new Array(n).fill(fill));
  const g = {
    level: Number(d.level) || 0,
    cap,
    bottles: [...d.bottles],
    stone: arr(d.stone, 0),
    curtain: Array.isArray(d.curtain) && d.curtain.length === n ? d.curtain.map((v) => (Number.isInteger(v) ? v : -1)) : new Array(n).fill(-1),
    curtains: Array.isArray(d.curtains) ? d.curtains.map((c) => ({ need: Number(c && c.need) || 0 })) : [],
    hidden: arr(d.hidden, 0),
    features: Array.isArray(d.features) ? d.features.filter((f) => typeof f === 'string') : [],
    added: !!d.added,
    moves: Number(d.moves) || 0,
    history: Array.isArray(d.history) ? d.history.filter((h) => Array.isArray(h) && h.every(okBottle)) : [],
  };
  g.curtain = g.curtain.map((c) => (c >= 0 && c < g.curtains.length ? c : -1));
  return g;
}
