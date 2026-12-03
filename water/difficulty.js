// Water Sort difficulty scores, shared by the game (developer tools: "Show
// difficulty") and tests/water-difficulty.mjs. See SPEC.md, under
// "Measuring difficulty".
//
// The score is trial and error: how many pours (counting undone ones) a
// tidy simulated player with unlimited undo needs to finish, the middle of
// 45 tries. Higher is harder. Careless success (how often a careless player
// with no undo finishes) is reported alongside as a cross-check.

import * as w from './logic.js';
import { makeRng } from '../shared/rng.js';

export const PLAYERS = 400;
export const TRIES = 45;

const key = (g) => g.bottles.join('|');

// One careless player. Returns the share of colours finished (1 = solved).
function playOnce(def, rng) {
  const g = w.createGame(def);
  const colours = new Set(def.bottles.join('')).size;
  const seen = new Set([key(g)]);
  for (let step = 0; step < 400; step++) {
    if (w.isSolved(g.bottles, g.cap)) return 1;
    const done = w.completions(g);
    const options = [];
    const finishing = [];
    for (let a = 0; a < g.bottles.length; a++) {
      if (!w.canSelect(g, a)) continue;
      const s = g.bottles[a];
      const uniform = w.runLength(s) === s.length;
      for (let b = 0; b < g.bottles.length; b++) {
        if (a === b || w.isLocked(g, b, done)) continue;
        const t = g.bottles[b];
        if (!t.length && uniform) continue;
        const k = w.pourAmount(g, a, b);
        if (!k) continue;
        const after = g.bottles.slice();
        after[a] = s.slice(0, -k);
        after[b] = t + w.topOf(s).repeat(k);
        if (seen.has(after.join('|'))) continue;
        const move = [a, b];
        options.push(move);
        if (w.isComplete(after[b], g.cap)) finishing.push(move);
      }
    }
    if (!options.length) return w.completions(g) / colours;
    const [a, b] = rng.pick(finishing.length ? finishing : options);
    w.pour(g, a, b);
    seen.add(key(g));
  }
  return w.completions(g) / colours;
}

// Trial and error: a tidy player with unlimited undo, who tries pours in a
// sensible order (finishing a colour first, then pouring a whole run onto
// the same colour, then any pour onto the same colour, and an empty bottle
// last; random among equals), undoes when stuck, and never tries
// the same position twice. Returns how many pours it made in all, counting
// the ones it undid, before finishing (capped at LIMIT). Unlike the success
// rates, this keeps telling hard levels apart when nobody finishes cleanly.
export const LIMIT = 100000;
function trialAndError(def, rng) {
  const g = w.createGame(def);
  const cap = g.cap;
  const n = g.bottles.length;
  const lock = g.bottles.map((_, i) => w.unlockAt(g, i));
  const seen = new Set();
  const optionsAt = (bs) => {
    let done = 0;
    for (const s of bs) if (w.isComplete(s, cap)) done++;
    const out = [];
    for (let a = 0; a < n; a++) {
      const s = bs[a];
      if (lock[a] > done || !s.length || w.isComplete(s, cap)) continue;
      const run = w.runLength(s);
      for (let b = 0; b < n; b++) {
        if (a === b || lock[b] > done) continue;
        const t = bs[b];
        if (t.length >= cap || (t.length && w.topOf(t) !== w.topOf(s))) continue;
        if (!t.length && run === s.length) continue;
        const k = Math.min(run, cap - t.length);
        const nb = bs.slice();
        nb[a] = s.slice(0, -k);
        nb[b] = t + w.topOf(s).repeat(k);
        let rank = 3;
        if (w.isComplete(nb[b], cap)) rank = 0;
        else if (t.length && k === run) rank = 1;
        else if (t.length) rank = 2;
        out.push({ nb, rank: rank + rng.next() });
      }
    }
    return out.sort((x, y) => x.rank - y.rank);
  };
  let pours = 0;
  const start = g.bottles.slice();
  seen.add(start.join('|'));
  const stack = [{ opts: optionsAt(start), i: 0 }];
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i >= f.opts.length) {
      stack.pop();
      continue;
    }
    const { nb } = f.opts[f.i++];
    const k = nb.join('|');
    if (seen.has(k)) continue;
    seen.add(k);
    if (++pours >= LIMIT) return LIMIT;
    if (w.isSolved(nb, cap)) return pours;
    stack.push({ opts: optionsAt(nb), i: 0 });
  }
  return LIMIT;
}

// Both scores for a board. The same board and seed always give the same
// answer.
export function scoreBoard(def, seed) {
  const rng = makeRng(seed);
  let wins = 0;
  for (let p = 0; p < PLAYERS; p++) if (playOnce(def, rng) === 1) wins++;
  const tries = [];
  for (let p = 0; p < TRIES; p++) tries.push(trialAndError(def, rng));
  tries.sort((a, b) => a - b);
  return { success: wins / PLAYERS, trial: tries[Math.floor(TRIES / 2)] };
}


// Trial-and-error scores of levels 12 to 160 of the ordered level list
// (water/level-list.js, December 3), sorted, for comparison. The score means
// the same amount of work whatever the number of colours, so every level is
// compared with all of these.
const REFERENCE = [
  15, 15, 18, 18, 19, 19, 20, 21, 22, 24, 24, 25, 25, 26, 26, 27, 27, 28, 28, 28,
  29, 29, 29, 29, 30, 30, 30, 30, 31, 31, 31, 31, 32, 32, 33, 33, 33, 34, 34, 34,
  34, 35, 35, 35, 35, 35, 36, 37, 37, 37, 37, 37, 37, 38, 38, 38, 38, 39, 39, 39,
  39, 39, 40, 40, 40, 40, 40, 40, 40, 41, 42, 42, 42, 42, 43, 43, 43, 43, 44, 45,
  45, 45, 45, 45, 46, 46, 47, 47, 47, 47, 47, 48, 48, 48, 48, 48, 48, 49, 49, 49,
  49, 49, 49, 50, 51, 52, 53, 53, 53, 53, 54, 55, 56, 57, 57, 60, 61, 61, 62, 62,
  62, 62, 64, 64, 64, 65, 66, 70, 71, 73, 75, 83, 84, 84, 85, 87, 89, 94, 94, 99,
  110, 111, 119, 123, 135, 138, 139, 159, 184,
];

// A sentence for the win card.
export function describeScore(def, score) {
  const pours = score.trial >= LIMIT ? `more than ${LIMIT}` : String(score.trial);
  const below = REFERENCE.filter((x) => x < score.trial).length;
  const same = REFERENCE.filter((x) => x === score.trial).length;
  const share = Math.round(((below + same / 2) / REFERENCE.length) * 100);
  return (
    `Difficulty score: ${pours} pours of trial and error. ` +
    `Harder than ${share}% of levels 12 to 160. ` +
    `Careless players finish ${Math.round(score.success * 100)}% of the time.`
  );
}
