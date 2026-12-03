// Difficulty measurements for Water Sort levels. From the repo folder:
//   node tests/water-difficulty.mjs              (levels 20 to 150)
//   node tests/water-difficulty.mjs 40 90        (levels 40 to 90)
//   node tests/water-difficulty.mjs 40 90 --empties
//       (also re-scores each board with 1 and 3 empty bottles)
//
// For each level it reports:
//   careless  the share of simulated careless players who finish. Each one
//             pours at random among sensible pours (it always finishes a
//             colour when it can, never pours a one-colour bottle into an
//             empty one, and never goes back to a position it has already
//             been in), with no undo and no spare bottle. Lower is harder:
//             it means the board is full of traps.
//   trial and error
//             how many pours (counting undone ones) a tidy player with
//             unlimited undo needs to finish, middle of 45 tries. Higher is
//             harder. This is THE difficulty score (decided December 1):
//             it works at every board size and gives nearly the same
//             ranking when re-run with new random players.
//   moves     the fewest pours that finish the level (or "≤N" when the
//             search ran out of room, giving the best solution found).
import * as w from '../water/logic.js';
import { getLevel } from '../water/levels.js';
import { makeRng } from '../shared/rng.js';

const args = process.argv.slice(2);
const nums = args.filter((a) => /^\d+$/.test(a)).map(Number);
const from = nums[0] || 20;
const to = nums[1] || 150;
const withEmpties = args.includes('--empties');
import { scoreBoard as careless, LIMIT } from '../water/difficulty.js';

// Fewest pours, by breadth-first search over positions (bottles that are
// the same up to order count as one position). Locks from stone and
// curtains are respected.
function fewestMoves(def, limit = 400000) {
  const g = w.createGame(def);
  const lock = g.bottles.map((_, i) => w.unlockAt(g, i));
  const cap = g.cap;
  const n = g.bottles.length;
  const canon = (bs) => bs.map((s, i) => lock[i] + ':' + s).sort().join('|');
  let frontier = [g.bottles.slice()];
  const seen = new Set([canon(frontier[0])]);
  for (let depth = 0; frontier.length; depth++) {
    const next = [];
    for (const bs of frontier) {
      if (w.isSolved(bs, cap)) return { moves: depth, exact: true };
      let done = 0;
      for (const s of bs) if (w.isComplete(s, cap)) done++;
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
          const c = canon(nb);
          if (seen.has(c)) continue;
          seen.add(c);
          next.push(nb);
        }
      }
      if (seen.size > limit) {
        const r = w.solve(w.createGame(def), { nodeLimit: 200000 });
        return { moves: r.moves ? r.moves.length : null, exact: false };
      }
    }
    frontier = next;
  }
  return { moves: null, exact: true };
}

function withEmptyCount(def, count) {
  const d = w.cloneDef(def);
  const plain = def.bottles.map((s, i) => (!s.length && !def.stone[i] && def.curtain[i] < 0 ? i : -1)).filter((i) => i >= 0);
  const drop = new Set(plain.slice(count));
  const keep = (_, i) => !drop.has(i);
  d.bottles = d.bottles.filter(keep);
  d.stone = d.stone.filter(keep);
  d.curtain = d.curtain.filter(keep);
  d.hidden = d.hidden.filter(keep);
  for (let e = plain.length; e < count; e++) {
    d.bottles.push('');
    d.stone.push(0);
    d.curtain.push(-1);
    d.hidden.push(0);
  }
  return d;
}

const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
const rows = [];
for (let L = from; L <= to; L++) {
  const def = getLevel(L);
  const colours = new Set(def.bottles.join('')).size;
  const c = careless(def, `water-difficulty:${L}`);
  const f = fewestMoves(def);
  const row = { L, colours, features: def.features.join('+') || '-', ...c, moves: f.moves, exact: f.exact };
  let line = `level ${String(L).padEnd(4)} colours ${String(colours).padStart(2)}  ${row.features.padEnd(14)} careless ${pct(c.success)}  trial and error ${String(c.trial >= LIMIT ? '100000+' : c.trial).padStart(7)}  moves ${(f.exact ? '' : '≤') + f.moves}`;
  if (withEmpties) {
    for (const e of [1, 3]) {
      const d = withEmptyCount(def, e);
      const ok = solveable(d);
      const ce = ok ? careless(d, `water-difficulty:${L}:${e}`) : null;
      line += `   | ${e} empty: ${ok ? `careless ${pct(ce.success)}, trial ${ce.trial >= LIMIT ? '100000+' : ce.trial}` : 'no solution'}`;
    }
  }
  console.log(line);
  rows.push(row);
}

function solveable(def) {
  return w.solve(w.createGame(def), { nodeLimit: 100000 }).status === 'solved';
}

// Summary: how widely boards with the same number of colours vary.
console.log('\nBy number of colours:');
const byColours = new Map();
for (const r of rows) {
  if (!byColours.has(r.colours)) byColours.set(r.colours, []);
  byColours.get(r.colours).push(r);
}
for (const [colours, list] of [...byColours].sort((a, b) => a[0] - b[0])) {
  const spread = (f) => {
    const s = list.map(f).sort((a, b) => a - b);
    return `${pct(s[0])} to ${pct(s.at(-1))} (middle ${pct(s[Math.floor(s.length / 2)])})`;
  };
  // Hardest first: most trial and error, then fewest careless finishes,
  // then the most pours.
  const score = (r) => -r.trial * 1000 + r.success * 100 - (r.moves || 0) / 100;
  const sorted = [...list].sort((x, y) => score(x) - score(y));
  console.log(
    `${String(colours).padStart(2)} colours: ${String(list.length).padStart(3)} levels, careless ${spread((r) => r.success)}, trial and error ${(() => { const t = list.map((r) => r.trial).sort((a, b) => a - b); return `${t[0]} to ${t.at(-1)} (middle ${t[Math.floor(t.length / 2)]})`; })()}; hardest ${sorted.slice(0, 3).map((r) => r.L).join(', ')}; easiest ${sorted.slice(-3).reverse().map((r) => r.L).join(', ')}`,
  );
}
