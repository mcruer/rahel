// Difficulty measurements for Arrow Cube levels. From the repo folder:
//   node tests/difficulty.mjs            (a default set of levels)
//   node tests/difficulty.mjs 30 226     (chosen levels)
// For each level it reports, for the normal board and the easy (testing)
// board:
//   free at start   share of arrows that can be tapped straight away
//   giveaways       arrows sitting at an edge pointing straight off it
//   rounds          clearing rounds, where each round removes every free
//                   arrow (more rounds means longer chains of waiting)
//   tappable        playing with a random free arrow each time, the average
//                   share of the remaining arrows that could be tapped
//   edges           share of arrows that bend over an edge
// Counting distinct solutions is not useful here: any order of free taps
// clears the board, so every level has an astronomical number of them.
import * as m from '../cube/logic.js';
import { makeRng } from '../shared/rng.js';

const levels = process.argv.slice(2).map(Number).filter(Boolean);
for (const L of levels.length ? levels : [30, 60, 100, 150, 226]) {
  for (const easy of [false, true]) {
    const d = m.generateLevel(L, { easy });
    const g = m.surfaceOf(d);
    const b = m.createBoard(d);
    const n = b.arrows.length;
    const free = m.freeArrows(b);
    const giveaways = free.filter((k) => !b.arrows[k].loop && (m.rayCells(g, b.arrows[k].path.at(-1), b.arrows[k].dir) || []).length <= 1).length;
    const edges = b.arrows.filter((a) => a.path.some((x, i) => i > 0 && g.face[x] !== g.face[a.path[i - 1]])).length;
    const c = m.createBoard(d);
    let rounds = 0;
    for (;;) {
      const f = m.freeArrows(c);
      if (!f.length) break;
      f.forEach((k) => m.tap(c, k));
      rounds++;
    }
    const p = m.createBoard(d);
    const rng = makeRng(`difficulty:${L}`);
    let sum = 0;
    let steps = 0;
    while (!m.isCleared(p)) {
      const f = m.freeArrows(p);
      sum += f.length / m.remaining(p);
      steps++;
      m.tap(p, rng.pick(f));
    }
    const pct = (x) => `${Math.round(x * 100)}%`.padStart(4);
    console.log(
      `level ${String(L).padEnd(4)} ${d.shape.padEnd(7)} ${easy ? 'easy  ' : 'normal'} arrows ${String(n).padStart(4)}  free at start ${pct(free.length / n)}  giveaways ${pct(giveaways / n)}  rounds ${String(rounds).padStart(3)}  tappable ${pct(sum / steps)}  edges ${pct(edges / n)}`,
    );
  }
}
