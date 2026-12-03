// Builds water/level-list.js: the fixed, ordered list of Water Sort levels
// (decided December 3, see SPEC.md under "Difficulty cycle").
//
//   node tests/build-water-levels.mjs 3000            (build levels 1 to 3000)
//   node tests/build-water-levels.mjs 3000 --report   (also print every level)
//
// How it works:
// 1. For every level it makes several candidate boards, mixing colour
//    counts, 1 to 3 empty bottles and the special mechanics, around what
//    that level should feel like.
// 2. Every candidate gets the trial-and-error difficulty score (the same
//    score the game shows with "Show difficulty"). Mystery boards count 30%
//    harder (a fixed bump for now, decided December 3).
// 3. Each level takes the candidate closest to its target on the sawtooth,
//    with small penalties for repeating the previous level's make-up, so
//    the levels keep varying.
// Levels 1 to 7 are the original gentle ones, copied as they were.
//
// Scoring is cached in tests/.water-pool.json (not committed), so changing
// only the targets or the choosing rules is quick to re-run.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';

const MYSTERY_BUMP = 1.3;

// ---------------------------------------------------------------------------
// Worker: builds and scores candidates.
// ---------------------------------------------------------------------------
if (!isMainThread) {
  const w = await import('../water/logic.js');
  const { scoreBoard, LIMIT } = await import('../water/difficulty.js');
  for (const task of workerData.tasks) {
    const def = w.buildFromPlan(task.plan, `water-list:${task.L}:${task.k}`);
    let out = null;
    if (def) {
      const { trial } = scoreBoard({ ...def, level: task.L }, `water-difficulty:${task.L}`);
      if (trial < LIMIT) out = { def, trial };
    }
    parentPort.postMessage({ L: task.L, k: task.k, out });
  }
  parentPort.postMessage({ done: true });
} else {
  await main();
}

async function main() {
  const w = await import('../water/logic.js');
  const { makeRng } = await import('../shared/rng.js');
  const args = process.argv.slice(2);
  const COUNT = Number(args.find((a) => /^\d+$/.test(a))) || 3000;
  const report = args.includes('--report');
  const ORIGINAL = 7; // levels 1 to 7 stay as they were
  const INTRO = { stone: 15, curtain: 32, hidden: 45 };

  // Typical scores of plain boards by colours and empty bottles (measured
  // December 3, 12 boards each). Used only to aim the candidates.
  const TYPICAL = {
    4: [14, 13, 12], 5: [21, 18, 17], 6: [27, 21, 23], 7: [39, 28, 26],
    8: [null, 34, 32], 9: [null, 43, 37], 10: [null, 70, 41], 11: [null, 86, 44], 12: [null, 131, 52],
  };

  // ---- The sawtooth -------------------------------------------------------
  const cyclePos = (L) => ((L - 1) % 10) + 1;
  const isHard = (L) => cyclePos(L) === 10;
  const introAt = (L) => Object.keys(INTRO).find((k) => INTRO[k] === L);
  function target(L) {
    const trend = 22 * Math.pow(L / 12, 0.45);
    const p = cyclePos(L);
    let mult;
    if (introAt(L)) mult = 0.75;
    else if (p === 10) mult = 1.6 + 0.9 * Math.min(1, L / 100);
    else mult = 0.6 * Math.pow(1.25 / 0.6, (p - 1) / 8);
    return trend * mult;
  }

  // ---- Candidate plans ----------------------------------------------------
  function plansFor(L) {
    const t = target(L);
    const cb = w.baseColors(L);
    const combos = [];
    for (let c = 4; c <= 12; c++) {
      for (let e = 1; e <= 3; e++) {
        const typ = TYPICAL[c][e - 1];
        if (typ == null) continue;
        // Small boards with one empty bottle ("small and nasty") stay in the
        // mix all game. Otherwise the colours stay near the level's usual size.
        const small = e === 1 && c >= 5 && L >= 12;
        if (!small && (c < Math.max(4, cb - 3) || c > Math.min(12, cb + (e === 3 ? 2 : 1)))) continue;
        combos.push({ c, e, typ });
      }
    }
    let ok = combos.filter((x) => x.typ >= t / 2.2 && x.typ <= t * 1.4);
    if (!ok.length) ok = [...combos].sort((a, b) => Math.abs(Math.log(a.typ / t)) - Math.abs(Math.log(b.typ / t))).slice(0, 3);
    if (isHard(L)) {
      // Hard levels need the hard tail: favour the hardest make-ups.
      const top = [...combos].sort((a, b) => b.typ - a.typ).slice(0, 3);
      for (const x of top) if (!ok.includes(x)) ok.push(x);
    }
    const n = isHard(L) ? 40 : cyclePos(L) >= 7 ? 12 : 8;
    const plans = [];
    for (let k = 0; k < n; k++) {
      const rng = makeRng(`water-list-plan:${L}:${k}`);
      const { c, e } = rng.pick(ok);
      const plan = { level: L, colors: c, empties: e, stones: 0, curtain: 0, hidden: false, features: [] };
      let feats = [];
      const intro = introAt(L);
      if (intro) feats = [intro];
      else {
        if (L > INTRO.stone && rng.chance(L < 60 ? 0.3 : 0.4)) feats.push('stone');
        if (L > INTRO.curtain && rng.chance(L < 80 ? 0.25 : 0.33)) feats.push('curtain');
        if (L > INTRO.hidden && rng.chance(0.2)) feats.push('hidden');
        if (L < 70 && feats.length > 1) feats = [rng.pick(feats)];
      }
      if (feats.includes('stone')) plan.stones = L >= 60 && rng.chance(0.35) ? 2 : 1;
      if (feats.includes('curtain')) plan.curtain = L >= 80 && rng.chance(0.4) ? 3 : 2;
      plan.hidden = feats.includes('hidden');
      plan.features = feats;
      plans.push(plan);
    }
    return plans;
  }

  // ---- Score everything (cached) -------------------------------------------
  const cachePath = new URL('./.water-pool.json', import.meta.url);
  const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, 'utf8')) : {};
  const tasks = [];
  for (let L = ORIGINAL + 1; L <= COUNT; L++) {
    plansFor(L).forEach((plan, k) => {
      const key = `${L}:${k}:${JSON.stringify(plan)}`;
      if (!(key in cache)) tasks.push({ L, k, plan, key });
    });
  }
  if (tasks.length) {
    const threads = Math.max(1, availableParallelism());
    console.log(`Scoring ${tasks.length} candidate boards on ${threads} threads…`);
    const t0 = Date.now();
    let done = 0;
    const byKey = new Map(tasks.map((t) => [`${t.L}:${t.k}`, t.key]));
    await Promise.all(
      Array.from({ length: threads }, (_, i) => {
        const mine = tasks.filter((_, j) => j % threads === i).map(({ L, k, plan }) => ({ L, k, plan }));
        return new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { tasks: mine } });
          worker.on('message', (m) => {
            if (m.done) return resolve();
            cache[byKey.get(`${m.L}:${m.k}`)] = m.out;
            done++;
            if (done % 2000 === 0) {
              writeFileSync(cachePath, JSON.stringify(cache));
              console.log(`  ${done} of ${tasks.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
            }
          });
          worker.on('error', reject);
        });
      }),
    );
    writeFileSync(cachePath, JSON.stringify(cache));
    console.log(`Scored in ${Math.round((Date.now() - t0) / 1000)}s.`);
  }

  // ---- Choose one board per level -------------------------------------------
  const { scoreBoard } = await import('../water/difficulty.js');
  const chosen = [];
  for (let L = 1; L <= ORIGINAL; L++) {
    const def = w.generateLevel(L);
    chosen.push({ L, def, trial: scoreBoard(def, `water-difficulty:${L}`).trial, adjusted: null });
  }
  const makeup = (d) => `${new Set(d.bottles.join('')).size}/${d.bottles.filter((s, i) => !s.length && !d.stone[i]).length}`;
  const featKey = (d) => d.features.join('+');
  for (let L = ORIGINAL + 1; L <= COUNT; L++) {
    const t = target(L);
    const prev = chosen.at(-1);
    const cycleMax = Math.max(...chosen.slice(-9).map((c) => c.adjusted ?? c.trial));
    let best = null;
    plansFor(L).forEach((plan, k) => {
      const got = cache[`${L}:${k}:${JSON.stringify(plan)}`];
      if (!got) return;
      const adjusted = got.trial * (got.def.features.includes('hidden') ? MYSTERY_BUMP : 1);
      let cost = Math.abs(Math.log(adjusted / t));
      if (makeup(got.def) === makeup(prev.def)) cost += 0.25;
      if (featKey(got.def) && featKey(got.def) === featKey(prev.def)) cost += 0.15;
      if (isHard(L) && adjusted < cycleMax * 1.1) cost += 1; // the peak must stand out
      if (!best || cost < best.cost) best = { L, def: got.def, trial: got.trial, adjusted, cost };
    });
    if (!best) throw new Error(`No board for level ${L}`);
    chosen.push(best);
  }

  // ---- Write the list ---------------------------------------------------------
  // One string per level: bottles | stone | curtain | curtain needs |
  // mystery (1 or 0) | features | score.
  const encode = ({ def, trial }) =>
    [
      def.bottles.join(','),
      def.stone.join(''),
      def.curtain.map((c) => (c < 0 ? '-' : c)).join(''),
      def.curtains.map((c) => c.need).join(','),
      def.hidden.some((h) => h > 0) ? 1 : 0,
      def.features.join('+'),
      trial,
    ].join('|');
  const lines = chosen.map(encode);
  const out =
    `// Generated by tests/build-water-levels.mjs. Do not edit by hand.\n` +
    `// Water Sort levels 1 to ${COUNT}, in order (see water/levels.js).\n` +
    `export const LIST = [\n${lines.map((l) => `  '${l}',`).join('\n')}\n];\n`;
  writeFileSync(new URL('../water/level-list.js', import.meta.url), out);
  console.log(`Wrote water/level-list.js: ${COUNT} levels, ${Math.round(out.length / 1024)} KB.`);

  // ---- Report -------------------------------------------------------------------
  const off = chosen.slice(ORIGINAL).map((c) => Math.abs(Math.log((c.adjusted ?? c.trial) / target(c.L))));
  off.sort((a, b) => a - b);
  console.log(`Distance from target: middle ${Math.round((Math.exp(off[off.length >> 1]) - 1) * 100)}%, 90th percentile ${Math.round((Math.exp(off[Math.floor(off.length * 0.9)]) - 1) * 100)}%.`);
  const peaksOk = chosen.filter((c) => isHard(c.L) && c.L > ORIGINAL).filter((c) => (c.adjusted ?? c.trial) >= Math.max(...chosen.slice(c.L - 10, c.L - 1).map((x) => x.adjusted ?? x.trial))).length;
  console.log(`Hard levels harder than every other level in their cycle: ${peaksOk} of ${Math.floor(COUNT / 10)}.`);
  if (report) {
    for (const c of chosen) {
      const d = c.def;
      console.log(
        `level ${String(c.L).padEnd(5)}${isHard(c.L) ? 'HARD' : '    '} target ${c.L > ORIGINAL ? Math.round(target(c.L)) : '-'}`.padEnd(30) +
          ` score ${String(Math.round(c.adjusted ?? c.trial)).padStart(5)}  colours ${makeup(d).padEnd(5)} ${featKey(d) || '-'}`,
      );
    }
  }
}
