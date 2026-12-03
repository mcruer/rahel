// Arrow cube: the rules and the level generator. Nothing here touches the
// screen, so it can be tested on its own (see tests/check.mjs).
//
// The cube's six faces are each an N×N grid of cells. Arrows are paths of
// neighbouring cells drawn on the surface, and a path can bend around an
// edge onto the next face. Tapping an arrow makes it slide head first along
// its own path. It flies off where its head's straight line meets the edge
// of the face, but only if no other arrow lies on that line. Otherwise it
// bumps into the first arrow in the way, slides back, and turns red.
//
// Yellow "loop" arrows (from level 21 on cubes, and level 25 on shapes) must
// travel all the way around the cube or shape before they leave, so the whole ring of cells their
// head points along, over every edge and back again, must be clear.
//
// Every fifth level is a shape built from blocks (a plus sign or stairs)
// instead of a cube. When an arrow's line reaches an inside corner, it
// climbs onto the next face and keeps going until it reaches an outside
// edge it can fly off.
//
// Removing an arrow never blocks another one, so the player can never get
// stuck: any arrow that is free now stays free.

import { makeRng } from '../shared/rng.js';

// Bump only if you deliberately want every cube level to change.
export const GEN_VERSION = 6;

// Directions and face normals: 0 +x, 1 -x, 2 +y, 3 -y, 4 +z, 5 -z.
export const DIRS = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
export const opposite = (d) => d ^ 1;

// For each face (in the same order), the directions of its grid's columns
// (u) and rows (v). These match how three.js lays textures on a box.
export const FACE_AXES = [
  { u: 5, v: 2 },
  { u: 4, v: 2 },
  { u: 0, v: 5 },
  { u: 0, v: 4 },
  { u: 0, v: 2 },
  { u: 1, v: 2 },
];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// ---------------------------------------------------------------------------
// The grid on the surface
//
// A shape is a set of unit blocks ("voxels") joined face to face. A plain
// cube is a single block. Each block face that is not covered by another
// block is split into k×k cells. Stepping from a cell in a direction does
// one of three things:
//   flat     the surface carries on, so the step stays in the same plane;
//   inside   an inside corner: the surface turns up into a wall, and the
//            step climbs onto the wall;
//   outside  an outside edge: the surface turns away, over the edge.
// A head's straight line ends (and the arrow flies off) at an outside edge.
// ---------------------------------------------------------------------------

export const FLAT = 0;
export const INSIDE = 1;
export const OUTSIDE = 2;

const gridCache = new Map();
const keyOf = (f, p) => `${f}:${Math.round(p[0] * 2)},${Math.round(p[1] * 2)},${Math.round(p[2] * 2)}`;

// Returns the surface grid for a plain N×N×N cube.
export function makeGrid(N) {
  return makeSurface([[0, 0, 0]], N);
}

// Returns the surface grid for a shape made of blocks, with k×k cells per
// block face: every cell's face direction and 3D centre (with the shape
// centred on the origin), and each cell's neighbour in every direction.
export function makeSurface(voxels, k) {
  const cacheKey = `${k}|${voxels.map((v) => v.join(',')).join(';')}`;
  if (gridCache.has(cacheKey)) return gridCache.get(cacheKey);
  const solid = new Set(voxels.map((v) => v.join(',')));
  const min = [0, 1, 2].map((a) => Math.min(...voxels.map((v) => v[a])));
  const max = [0, 1, 2].map((a) => Math.max(...voxels.map((v) => v[a])) + 1);
  const shift = [0, 1, 2].map((a) => ((min[a] + max[a]) / 2) * k);
  const size = [0, 1, 2].map((a) => (max[a] - min[a]) * k);
  const face = [];
  const center = [];
  const lookup = new Map();
  const half = (k - 1) / 2;
  // Cells are numbered face direction first, then block, then row and
  // column, so a single cube keeps the same numbering it always had.
  for (let f = 0; f < 6; f++) {
    const n = DIRS[f];
    const u = DIRS[FACE_AXES[f].u];
    const v = DIRS[FACE_AXES[f].v];
    for (const vox of voxels) {
      if (solid.has(add(vox, n).join(','))) continue;
      const mid = add(vox.map((x, a) => (x + 0.5) * k - shift[a]), n, k / 2);
      for (let j = 0; j < k; j++)
        for (let i = 0; i < k; i++) {
          const p = add(add(mid, u, i - half), v, j - half);
          lookup.set(keyOf(f, p), center.length);
          face.push(f);
          center.push(p);
        }
    }
  }
  const count = center.length;
  const find = (f, p) => {
    const c = lookup.get(keyOf(f, p));
    return c === undefined ? -1 : c;
  };
  // next[c * 6 + d]: the cell reached by stepping from c in direction d.
  // nextDir: the direction of travel on arrival (it changes at an edge).
  // nextType: FLAT, INSIDE or OUTSIDE.
  const next = new Int32Array(count * 6).fill(-1);
  const nextDir = new Int8Array(count * 6).fill(-1);
  const nextType = new Int8Array(count * 6).fill(-1);
  for (let c = 0; c < count; c++) {
    const f = face[c];
    const n = DIRS[f];
    for (let d = 0; d < 6; d++) {
      if (d === f || d === opposite(f)) continue;
      const t = DIRS[d];
      let m = find(opposite(d), add(add(center[c], t, 0.5), n, 0.5));
      if (m >= 0) {
        next[c * 6 + d] = m;
        nextDir[c * 6 + d] = f;
        nextType[c * 6 + d] = INSIDE;
        continue;
      }
      m = find(f, add(center[c], t));
      if (m >= 0) {
        next[c * 6 + d] = m;
        nextDir[c * 6 + d] = d;
        nextType[c * 6 + d] = FLAT;
        continue;
      }
      m = find(d, add(add(center[c], t, 0.5), n, -0.5));
      if (m >= 0) {
        next[c * 6 + d] = m;
        nextDir[c * 6 + d] = opposite(f);
        nextType[c * 6 + d] = OUTSIDE;
      }
    }
  }
  const grid = { N: k, k, voxels, count, face, center, next, nextDir, nextType, find, shift, size };
  gridCache.set(cacheKey, grid);
  return grid;
}

// The surface grid a level or board is played on.
export function surfaceOf(def) {
  return def.voxels ? makeSurface(def.voxels, def.k) : makeGrid(def.N);
}

// The direction to step from cell a to reach its neighbour b.
export function stepDir(grid, a, b) {
  for (let d = 0; d < 6; d++) if (grid.next[a * 6 + d] === b) return d;
  return -1;
}

// The direction an arrow's head points: the direction of travel on arriving
// at the head from the cell before it.
export function headDir(grid, path) {
  const a = path[path.length - 2];
  const d = stepDir(grid, a, path[path.length - 1]);
  return grid.nextDir[a * 6 + d];
}

// The whole ring of cells straight ahead of a head, around the cube or
// shape (rolling over outside edges and climbing inside corners) until it
// comes back to the head, heading the same way.
export function ringCells(grid, head, d) {
  const out = [];
  let c = head;
  let dir = d;
  for (let guard = 0; guard < grid.count * 4; guard++) {
    const n = grid.next[c * 6 + dir];
    const nd = grid.nextDir[c * 6 + dir];
    if (n < 0 || (n === head && nd === d)) break;
    out.push(n);
    c = n;
    dir = nd;
  }
  return out;
}

// Follows a head's straight line, climbing inside corners, until it reaches
// an outside edge. Returns { cells, dir } (the cells crossed, and the
// direction of travel at the last one), or null if the line never reaches
// an outside edge (only possible on shapes with tunnels, which we avoid).
export function walkAhead(grid, head, d) {
  const cells = [];
  let c = head;
  let dir = d;
  for (let guard = 0; guard <= grid.count; guard++) {
    const i = c * 6 + dir;
    if (grid.next[i] < 0 || grid.nextType[i] === OUTSIDE) return { cells, dir };
    c = grid.next[i];
    dir = grid.nextDir[i];
    cells.push(c);
  }
  return null;
}

// The cells straight ahead of an arrow's head, up to the outside edge where
// it flies off.
export function rayCells(grid, head, d) {
  const w = walkAhead(grid, head, d);
  return w ? w.cells : null;
}

// The cells an arrow's head must cross to leave: up to an outside edge for
// a normal arrow, or the whole ring around the cube for a loop arrow.
export function pathAhead(grid, head, d, loop) {
  return loop ? ringCells(grid, head, d) : rayCells(grid, head, d);
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

// A board: { level, N, arrows: [{ path: [cells tail → head], color, loop }],
// removed: [bool], red: [bool] (arrows that bumped), mistakes (count),
// owner: Int32Array (cell → arrow index or -1) }.
export function createBoard(def) {
  const grid = surfaceOf(def);
  const board = {
    level: def.level,
    N: def.N,
    shape: def.shape || 'cube',
    easy: !!def.easy,
    hard: !!def.hard,
    voxels: def.voxels,
    k: def.k,
    arrows: def.arrows.map((a) => ({ path: [...a.path], color: a.color, loop: !!a.loop, dir: headDir(grid, a.path) })),
    removed: def.arrows.map(() => false),
    red: def.arrows.map(() => false),
    mistakes: 0,
    lost: 0, // hearts lost on this level (every blocked tap)
    hints: 0, // hints left beyond the free ones (from wheel spins)
    hintsUsed: 0, // hints used on this level
    continued: 0, // how many times the wheel has been used to keep going
    owner: new Int32Array(grid.count).fill(-1),
    taps: 0,
  };
  board.arrows.forEach((a, k) => a.path.forEach((c) => (board.owner[c] = k)));
  return board;
}

// What lies ahead of arrow k: { blocker (arrow index or -1), distance in
// cells to it, ray (the cells ahead, up to the face edge) }.
export function lookAhead(board, k) {
  const grid = surfaceOf(board);
  const a = board.arrows[k];
  const ray = pathAhead(grid, a.path[a.path.length - 1], a.dir, a.loop) || [];
  for (let s = 0; s < ray.length; s++) {
    const o = board.owner[ray[s]];
    // A loop arrow's ring passes back over its own body, which moves along
    // with it, so only other arrows count.
    if (o >= 0 && (o !== k || !a.loop)) return { blocker: o, distance: s + 1, ray };
  }
  return { blocker: -1, distance: Infinity, ray };
}

export function isFree(board, k) {
  return !board.removed[k] && lookAhead(board, k).blocker < 0;
}

// Taps arrow k. Returns { ok: true, ray } if it flew away, or
// { ok: false, blocker, distance, ray } if something is in the way.
export function tap(board, k) {
  if (board.removed[k]) return null;
  board.taps++;
  const look = lookAhead(board, k);
  if (look.blocker >= 0) {
    if (!board.red[k]) board.mistakes++;
    board.red[k] = true;
    return { ok: false, ...look };
  }
  board.removed[k] = true;
  for (const c of board.arrows[k].path) board.owner[c] = -1;
  return { ok: true, ray: look.ray };
}

export function remaining(board) {
  let n = 0;
  for (const r of board.removed) if (!r) n++;
  return n;
}

export function isCleared(board) {
  return board.removed.every(Boolean);
}

export function freeArrows(board) {
  const out = [];
  board.arrows.forEach((_, k) => {
    if (isFree(board, k)) out.push(k);
  });
  return out;
}

// True if tapping free arrows can clear the whole board.
export function canClear(board) {
  const b = { ...board, removed: [...board.removed], red: [...board.red], owner: Int32Array.from(board.owner) };
  for (;;) {
    const free = freeArrows(b);
    if (!free.length) return isCleared(b);
    for (const k of free) tap(b, k);
  }
}

// ---------------------------------------------------------------------------
// Level generator
// ---------------------------------------------------------------------------

// Cells per face edge, by level.
const SIZE_STEPS = [
  [1, 3],
  [3, 4],
  [6, 5],
  [10, 6],
  [16, 7],
  [24, 8],
  [34, 9],
  [48, 10],
  [70, 11],
  [100, 12],
  [125, 14],
  [150, 16],
  [175, 18],
  [200, 20],
];

// Red and yellow are left out on purpose: red marks an arrow that bumped,
// and yellow is reserved for loop arrows.
export const ARROW_COLORS = ['#2d2f6b', '#3b7cec', '#1d9a57', '#8c4fe2', '#f08a24', '#d63f8c', '#0f8f8f', '#5a4bd6'];
// Normal arrows are this near-black unless "Colourful arrows" is on.
export const PLAIN_COLOR = '#1f1d2b';
export const LOOP_COLOR = '#f2b705';
export const RED = '#ff2d4b';
export const LOOP_INTRO = 21;

// The shapes used on every fifth level, as lists of blocks.
export const SHAPES = {
  // A centre block with an arm on each of its six sides.
  plus: () => [
    [0, 0, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ],
  // A staircase two blocks deep.
  stairs: (steps) => {
    const v = [];
    for (let x = 0; x < steps; x++) for (let y = 0; y <= x; y++) for (let z = 0; z < 2; z++) v.push([x, y, z]);
    return v;
  },
};

// Levels come in cycles of ten. Difficulty climbs through each cycle to a
// "Hard level" on every tenth level, then drops back for the next cycle.
// Shapes appear on levels ending in 5 (alternating plus sign and stairs),
// and on every other hard level (20 stairs, 40 plus sign, 60 stairs, ...),
// so hard levels alternate between a cube and a shape.
export function shapeFor(level) {
  if (level < 5) return 'cube';
  if (level % 10 === 5) return Math.floor(level / 10) % 2 === 0 ? 'plus' : 'stairs';
  if (level % 10 === 0) {
    const decade = level / 10;
    if (decade % 2 === 1) return 'cube';
    return (decade / 2) % 2 === 1 ? 'stairs' : 'plus';
  }
  return 'cube';
}

export function isHard(level) {
  return level >= 10 && level % 10 === 0;
}

// On the hardest levels, how many arrows can be tapped at once (at most),
// once the game is well under way. Earlier hard levels are gentler.
export const HARD_PEAK = 2;

// The cap on how many arrows nothing blocks, for a level. While building,
// every new arrow must block enough others to stay within it, so at any
// point of play only about that many arrows can be tapped. Within each
// cycle of ten levels the cap tightens towards the hard level, and over the
// whole game the hard levels tighten towards HARD_PEAK.
// Tightened on December 3 (Geordie wants her to run out of hearts and spin
// the wheel more often): caps start at level 5 instead of 10, the start of
// each cycle is 2.5 times the hard level's cap instead of 4, and the peak is
// 2 free arrows instead of 3, reached about twice as fast.
export function freeCap(level) {
  if (level < CAP_FROM) return Infinity;
  const p = ((level - 1) % 10) + 1; // 1 to 10 within the cycle
  const peak = HARD_PEAK + (8 - HARD_PEAK) * Math.exp(-level / 20);
  if (p === 10) return Math.round(peak);
  const loose = 1 + 1.5 * (1 - (p - 1) / 9); // 2.5 at the start of a cycle, 1.2 near the end
  return Math.round(peak * loose);
}
const CAP_FROM = 5;

function exposedFaces(voxels) {
  const solid = new Set(voxels.map((v) => v.join(',')));
  let n = 0;
  for (const v of voxels) for (const d of DIRS) if (!solid.has(add(v, d).join(','))) n++;
  return n;
}

// easy: for testing only. Builds the level with no effort to tangle the
// arrows (much easier, and a different board from the normal one).
export function planLevel(level, { easy = false } = {}) {
  let N = 3;
  for (const [from, n] of SIZE_STEPS) if (level >= from) N = n;
  const plan = {
    level,
    N,
    shape: shapeFor(level),
    maxLen: Math.min(12, 2 + Math.ceil(N * 0.6)),
    wrap: level >= 3 ? Math.min(0.9, 0.25 + level * 0.012) : 0,
    turn: Math.min(0.45, 0.2 + level * 0.006),
    // How hard the generator works at tangling arrows together: how many
    // candidate arrows it compares for each placement, and how strongly it
    // prefers tangled ones. Early levels stay close to random, so easy.
    samples: Math.min(10, 1 + Math.floor(level / 6)),
    tangle: Math.min(1, level / 60),
    // How often an arrow may sit with its head right at an edge, pointing
    // straight off. Nothing can ever block those, so they are giveaways.
    edgeAllow: Math.max(0.15, 1 - level / 40),
    // From level 20, a hard limit on arrows with at most one clear cell
    // ahead of them (per cell of surface). The space they would have used
    // is covered by growing other arrows instead.
    shortShare: level < 20 ? Infinity : 0.012,
    loops: level < LOOP_INTRO ? 0 : level === LOOP_INTRO ? 2 : loopCount(level),
    hard: isHard(level),
    freeCap: freeCap(level),
  };
  // Hard levels compare more candidates, to meet their tighter cap.
  if (plan.hard) plan.samples = Math.max(plan.samples, 16);
  if (easy) {
    plan.samples = 1;
    plan.tangle = 0;
    plan.edgeAllow = 1;
    plan.shortShare = Infinity;
    plan.freeCap = Infinity;
    plan.easy = true;
  }
  if (plan.shape !== 'cube') {
    plan.voxels = plan.shape === 'plus' ? SHAPES.plus() : SHAPES.stairs(level >= 60 ? 4 : 3);
    // Pick the cells per block face so the shape has about as many cells
    // as the cube would have had at this level.
    plan.k = Math.max(2, Math.round(N * Math.sqrt(6 / exposedFaces(plan.voxels))));
    // Shapes get yellow arrows a little later than cubes, so she can
    // learn the inside-corner rule first.
    // Level 25 always has one, so they first appear on a shape there.
    plan.loops = level === 25 ? Math.max(1, plan.loops) : level >= 25 ? plan.loops : 0;
  }
  return plan;
}

function loopCount(level) {
  const rng = makeRng(`cube-loops:${GEN_VERSION}:${level}`);
  if (!rng.chance(level < 40 ? 0.4 : 0.6)) return 0;
  return rng.range(1, level < 60 ? 2 : 4);
}

// Builds the level backwards: the arrow placed first is the last to leave,
// so each new arrow only needs a clear line ahead of it among the arrows
// already placed. Arrows placed later may sit in earlier arrows' way, and
// they leave first. Played forward, the board can always be cleared.
export function generateLevel(level, { easy = false } = {}) {
  const plan = planLevel(level, { easy });
  const grid = plan.voxels ? makeSurface(plan.voxels, plan.k) : makeGrid(plan.N);
  // First build strictly within the cap on free arrows. If that leaves too
  // much of the surface empty (big boards with tight caps), build again,
  // letting the cap loosen whenever building gets stuck.
  // (Big boards never fit a tight cap, so they skip the strict attempt.)
  const strict = plan.freeCap === Infinity || grid.count <= 1200;
  let def = strict ? buildLevel(plan, grid, makeRng(`cube:${GEN_VERSION}:${level}`), Infinity) : null;
  if (!def || (plan.freeCap !== Infinity && coverage(def, grid) < 0.82)) {
    def = buildLevel(plan, grid, makeRng(`cube:${GEN_VERSION}:${level}:relaxed`), grid.count * 0.4);
  }
  if (plan.freeCap !== Infinity) tighten(def, grid, plan.freeCap, makeRng(`cube-tighten:${GEN_VERSION}:${level}`));
  return def;
}

// ---------------------------------------------------------------------------
// Tightening a finished board
//
// A level can be cleared exactly when no group of arrows waits on each other
// in a circle (each arrow waits for the arrows on its line ahead). Playing
// it, the arrows come free in waves: first the ones nothing blocks, then the
// ones freed once those have gone, and so on. Any wave bigger than the cap
// means more arrows can be tapped at once than the level intends.
//
// This pass reverses arrows (the tail becomes the head) in oversized waves.
// A reversed arrow covers exactly the same cells, so the cube stays just as
// covered, but it points somewhere else and is usually blocked. A reversal
// is kept only if the level can still be cleared and the waves get closer
// to the cap.
// ---------------------------------------------------------------------------

function tighten(def, grid, cap, rng) {
  const arrows = def.arrows;
  const owner = new Int32Array(grid.count).fill(-1);
  arrows.forEach((a, k) => a.path.forEach((c) => (owner[c] = k)));
  // waitsFor[k]: the arrows on arrow k's line ahead.
  const waitsFor = arrows.map((a, k) => blockersOf(grid, owner, a, k));
  if (waitsFor.some((w) => w === null)) return;

  // Splits the board into waves. Returns null if some arrows never come
  // free (the level could not be cleared).
  // Arrows taken out by the last-resort move (see tryRemove).
  const removed = new Set();
  const waves = () => {
    const n = arrows.length;
    const left = waitsFor.map((w) => w.size);
    const freedBy = Array.from({ length: n }, () => []);
    waitsFor.forEach((w, k) => w.forEach((j) => freedBy[j].push(k)));
    let wave = [];
    for (let k = 0; k < n; k++) if (left[k] === 0 && !removed.has(k)) wave.push(k);
    const sizes = [];
    let done = 0;
    while (wave.length) {
      sizes.push(wave.length);
      done += wave.length;
      const next = [];
      for (const k of wave) for (const d of freedBy[k]) if (--left[d] === 0) next.push(d);
      wave = next;
    }
    return done === n - removed.size ? sizes : null;
  };
  // How far the waves are over the cap. Each wave's excess is squared, so
  // one huge wave counts for more than several slightly big ones, and
  // moving an arrow out of the biggest wave counts as progress.
  const excess = (sizes) => sizes.reduce((sum, x) => sum + Math.max(0, x - cap) ** 2, 0);
  // Which wave each arrow is in, to pick arrows from oversized waves.
  const waveOf = () => {
    const n = arrows.length;
    const left = waitsFor.map((w) => w.size);
    const freedBy = Array.from({ length: n }, () => []);
    waitsFor.forEach((w, k) => w.forEach((j) => freedBy[j].push(k)));
    const out = new Int32Array(n).fill(-1);
    let wave = [];
    for (let k = 0; k < n; k++) if (left[k] === 0 && !removed.has(k)) wave.push(k);
    for (let i = 0; wave.length; i++) {
      const next = [];
      for (const k of wave) {
        out[k] = i;
        for (const d of freedBy[k]) if (--left[d] === 0) next.push(d);
      }
      wave = next;
    }
    return out;
  };

  // For each cell, the arrows whose line ahead crosses it.
  const lineIndex = Array.from({ length: grid.count }, () => new Set());
  const aheadOf = (a) => pathAhead(grid, a.path[a.path.length - 1], headDir(grid, a.path), a.loop) || [];
  arrows.forEach((a, k) => aheadOf(a).forEach((c) => lineIndex[c].add(k)));

  let sizes = waves();
  if (!sizes) return;
  let score = excess(sizes);
  const accept = () => {
    const next = waves();
    if (next && excess(next) < score) {
      sizes = next;
      score = excess(next);
      return true;
    }
    return false;
  };

  // Move 1: reverse arrow k.
  const tryReverse = (k) => {
    const a = arrows[k];
    const reversed = a.path.slice().reverse();
    const trial = blockersOf(grid, owner, { path: reversed, loop: false }, k);
    if (!trial || trial.size === 0) return false;
    const old = waitsFor[k];
    waitsFor[k] = trial;
    if (!accept()) {
      waitsFor[k] = old;
      return false;
    }
    aheadOf(a).forEach((c) => lineIndex[c].delete(k));
    a.path = reversed;
    aheadOf(a).forEach((c) => lineIndex[c].add(k));
    return true;
  };

  // Move 2: grow a neighbouring arrow's tail into an empty cell on arrow
  // k's line ahead, so that arrow blocks k.
  const tryBlock = (k) => {
    for (const c of rng.shuffle(aheadOf(arrows[k]).filter((x) => owner[x] < 0))) {
      for (let d = 0; d < 6; d++) {
        const m = grid.next[c * 6 + d];
        if (m < 0) continue;
        const j = owner[m];
        if (j < 0 || j === k || arrows[j].loop || arrows[j].path[0] !== m) continue;
        // Tentatively grow j's tail into c.
        arrows[j].path.unshift(c);
        owner[c] = j;
        const selfOk = blockersOf(grid, owner, arrows[j], j) !== null;
        const touched = [...lineIndex[c]];
        const saved = touched.map((i) => waitsFor[i]);
        if (selfOk) for (const i of touched) if (i !== j) waitsFor[i] = new Set([...waitsFor[i], j]);
        if (selfOk && accept()) return true;
        touched.forEach((i, x) => (waitsFor[i] = saved[x]));
        arrows[j].path.shift();
        owner[c] = -1;
      }
    }
    return false;
  };

  // Move 3: put a new short arrow into the empty cells on arrow k's line
  // ahead. It blocks k, and its own line must be blocked by something, so
  // it is not free itself.
  const tryInsert = (k) => {
    for (const head of rng.shuffle(aheadOf(arrows[k]).filter((x) => owner[x] < 0))) {
      const f = grid.face[head];
      for (const d of rng.shuffle([0, 1, 2, 3, 4, 5].filter((e) => e !== f && e !== opposite(f)))) {
        const back = grid.next[head * 6 + opposite(d)];
        if (back < 0 || owner[back] >= 0) continue;
        const path = [back, head];
        if (headDir(grid, path) !== d) continue;
        // Its line ahead must hold some other arrow, and not its own body.
        const ahead = rayCells(grid, head, d);
        if (!ahead || ahead.includes(back) || !ahead.some((c) => owner[c] >= 0)) continue;
        const x = arrows.length;
        arrows.push({ path, color: rng.int(ARROW_COLORS.length), loop: false });
        for (const c of path) owner[c] = x;
        const mine = blockersOf(grid, owner, arrows[x], x);
        waitsFor.push(mine || new Set());
        const touched = [...new Set([...lineIndex[back], ...lineIndex[head]])];
        const saved = touched.map((i) => waitsFor[i]);
        for (const i of touched) if (i !== x) waitsFor[i] = new Set([...waitsFor[i], x]);
        if (mine && mine.size && accept()) {
          ahead.forEach((c) => lineIndex[c].add(x));
          return true;
        }
        touched.forEach((i, y) => (waitsFor[i] = saved[y]));
        waitsFor.pop();
        arrows.pop();
        for (const c of path) owner[c] = -1;
      }
    }
    return false;
  };

  // Move 4 (last resort): remove a short arrow altogether. It costs a few
  // cells of coverage, so only up to about 2% of the surface in total.
  let removedCells = 0;
  const tryRemove = (k) => {
    const a = arrows[k];
    if (a.path.length > 3 || removedCells + a.path.length > grid.count * 0.02) return false;
    const touched = [...new Set(a.path.flatMap((c) => [...lineIndex[c]]))].filter((i) => i !== k && waitsFor[i].has(k));
    const saved = touched.map((i) => waitsFor[i]);
    for (const i of touched) waitsFor[i] = new Set([...waitsFor[i]].filter((j) => j !== k));
    removed.add(k);
    if (accept()) {
      for (const c of a.path) owner[c] = -1;
      removedCells += a.path.length;
      aheadOf(a).forEach((c) => lineIndex[c].delete(k));
      return true;
    }
    removed.delete(k);
    touched.forEach((i, y) => (waitsFor[i] = saved[y]));
    return false;
  };

  for (let pass = 0; pass < 12 && score > 0; pass++) {
    const which = waveOf();
    const candidates = rng.shuffle(arrows.map((_, k) => k).filter((k) => !arrows[k].loop && sizes[which[k]] > cap));
    let improved = false;
    for (const k of candidates) {
      if (sizes[which[k]] <= cap) continue;
      if (removed.has(k)) continue;
      if (tryReverse(k) || tryBlock(k) || tryInsert(k) || tryRemove(k)) improved = true;
      if (score === 0) break;
    }
    if (!improved) break;
  }
  if (removed.size) def.arrows = arrows.filter((_, k) => !removed.has(k));
}

// The arrows on an arrow's line ahead, or null if the arrow would block
// itself (its own body on its line), which can never be cleared.
function blockersOf(grid, owner, a, k) {
  const head = a.path[a.path.length - 1];
  const dir = headDir(grid, a.path);
  const ahead = pathAhead(grid, head, dir, a.loop);
  if (!ahead) return null;
  const out = new Set();
  for (const c of ahead) {
    const o = owner[c];
    if (o < 0) continue;
    if (o === k) {
      if (a.loop) continue;
      return null;
    }
    out.add(o);
  }
  return out;
}

function coverage(def, grid) {
  let used = 0;
  for (const a of def.arrows) used += a.path.length;
  return used / grid.count;
}

function buildLevel(plan, grid, rng, slackAfter) {
  const { level, N } = plan;
  const owner = new Int32Array(grid.count).fill(-1);
  // For each cell, the latest-placed arrow whose path ahead crosses it.
  // An arrow placed after that one leaves before it, so it may sit there.
  const crossedBy = new Int32Array(grid.count).fill(-1);
  const arrows = [];
  let fails = 0;
  const failLimit = grid.count * 3;
  const empties = () => {
    const out = [];
    for (let c = 0; c < grid.count; c++) if (owner[c] < 0) out.push(c);
    return out;
  };
  let pool = empties();
  // Loop arrows are placed first, while the cube is nearly empty, because
  // their whole ring must be clear. That also makes them among the last to
  // leave, which suits their being the hardest.
  let loopsLeft = plan.loops;
  let loopTries = 0;
  let shortLeft = Math.max(4, Math.round(grid.count * plan.shortShare));
  // With a cap on free arrows, edge giveaways (nothing can ever block
  // them) would use up the cap by themselves, so allow only a few.
  if (plan.freeCap !== Infinity) shortLeft = Math.min(shortLeft, Math.max(1, Math.floor(plan.freeCap / 2)));
  // On shapes, every start and direction whose straight line climbs an
  // inside corner. Trying these often makes the shape's special rule matter.
  const climbers = [];
  if (plan.voxels) {
    for (let c = 0; c < grid.count; c++)
      for (let d = 0; d < 6; d++) {
        if (grid.next[c * 6 + d] < 0) continue;
        let x = c;
        let dir = d;
        for (let i = 0; i < grid.count; i++) {
          const j = x * 6 + dir;
          if (grid.next[j] < 0 || grid.nextType[j] === OUTSIDE) break;
          if (grid.nextType[j] === INSIDE) {
            climbers.push([c, d]);
            break;
          }
          x = grid.next[j];
          dir = grid.nextDir[j];
        }
      }
  }
  // The head direction of the arrow whose head is on each cell (or -1).
  const headDirAt = new Int8Array(grid.count).fill(-1);
  // For each cell, the arrows whose path ahead crosses it, and for each
  // arrow, whether a later arrow already sits in its path. An arrow that
  // nothing blocks will be free at the start, which makes a level easier.
  const rayArrows = Array.from({ length: grid.count }, () => []);
  const blocked = [];
  // Scores a candidate arrow: higher means more tangled, so harder.
  //  - body cells lying in earlier arrows' paths (each one is a dependency),
  //  - a long clear line ahead (later arrows will likely land in it),
  //  - bending over an edge (harder to follow by eye),
  //  - and a penalty for pointing the same way as heads close by.
  // How many arrows that nothing blocks yet a candidate would block.
  let unblocked = 0;
  // If no arrow can be placed within the cap for a while, the cap is
  // loosened by one, so the surface still gets covered (big boards need
  // this). It tightens again as soon as arrows can be placed.
  let capSlack = 0;
  let stuck = 0;
  const countNewlyBlocked = (path) => {
    const seen = new Set();
    for (const c of path) for (const j of rayArrows[c]) if (!blocked[j]) seen.add(j);
    return seen.size;
  };
  const score = (path, ray, d) => {
    let inPaths = 0;
    let edges = 0;
    const newlyBlocked = new Set();
    for (let i = 0; i < path.length; i++) {
      if (crossedBy[path[i]] >= 0) inPaths++;
      for (const j of rayArrows[path[i]]) if (!blocked[j]) newlyBlocked.add(j);
      if (i > 0 && grid.face[path[i]] !== grid.face[path[i - 1]]) edges++;
    }
    const head = path[path.length - 1];
    let same = 0;
    const near = new Set([head]);
    for (let r = 0; r < 3; r++)
      for (const c of [...near])
        for (let e = 0; e < 6; e++) {
          const n = grid.next[c * 6 + e];
          if (n >= 0) near.add(n);
        }
    for (const c of near) if (c !== head && headDirAt[c] === d && grid.face[c] === grid.face[head]) same++;
    if (same) same += 1; // any same-direction neighbour counts extra
    // Long clear lines are good early on, when later arrows will fill
    // them. Near the end, nothing will fill them, so they become empty
    // corridors: then short lines are better (the cap above stops lines so
    // short that the arrow is an obvious giveaway).
    const rayWeight = pool.length > grid.count * 0.45 ? 0.12 : -0.35;
    return plan.tangle * (3 * newlyBlocked.size + 0.4 * inPaths + rayWeight * ray.length + 1.2 * edges - 1.5 * same) + rng.next();
  };
  while (fails < failLimit && pool.length > 1) {
    const loop = loopsLeft > 0 && loopTries++ < 200;
    let best = null;
    // Empty cells in the path of an arrow that nothing blocks yet. Starting
    // a new arrow there blocks it.
    let targets = [];
    if (plan.samples > 1 && !loop) {
      for (const c of pool) if (rayArrows[c].some((j) => !blocked[j])) targets.push(c);
    }
    for (let sample = 0; sample < (loop ? 1 : plan.samples); sample++) {
      let head = targets.length && sample % 2 === 1 ? rng.pick(targets) : rng.pick(pool);
      const f0 = grid.face[head];
      let dirs = rng.shuffle([0, 1, 2, 3, 4, 5].filter((d) => d !== f0 && d !== opposite(f0)));
      if (climbers.length && !loop && rng.chance(0.5)) {
        const [c, d] = rng.pick(climbers);
        if (owner[c] < 0) {
          head = c;
          dirs = [d];
        }
      }
      for (const d of dirs) {
        const ray = pathAhead(grid, head, d, loop);
        if (!ray || ray.some((c) => owner[c] >= 0)) continue;
        if (!loop && ray.length === 0 && !rng.chance(plan.edgeAllow)) continue;
        if (!loop && ray.length <= 1 && shortLeft <= 0) continue;
        const path = growBody(grid, owner, head, d, loop ? [] : ray, plan, rng);
        if (!path) continue;
        // Keep the number of arrows that nothing blocks within the cap
        // (loosened a little whenever building gets stuck; see below).
        if (plan.freeCap !== Infinity && unblocked + 1 - countNewlyBlocked(path) > plan.freeCap + capSlack) continue;
        const value = plan.samples > 1 ? score(path, ray, d) : 0;
        if (!best || value > best.value) best = { path, ray, d, value };
        if (plan.samples === 1) break;
      }
      if (best && plan.samples === 1) break;
    }
    if (best) {
      const k = arrows.length;
      arrows.push({ path: best.path, color: 0, loop });
      unblocked += 1 - countNewlyBlocked(best.path);
      for (const c of best.path) for (const j of rayArrows[c]) blocked[j] = true;
      blocked.push(false);
      for (const c of best.ray) {
        crossedBy[c] = Math.max(crossedBy[c], k);
        rayArrows[c].push(k);
      }
      if (loop) loopsLeft--;
      for (const c of best.path) owner[c] = k;
      headDirAt[best.path[best.path.length - 1]] = best.d;
      if (!loop && best.ray.length <= 1) shortLeft--;
      fails = 0;
      stuck = 0;
      if (capSlack > 0 && unblocked < plan.freeCap + capSlack - 1) capSlack--;
      pool = empties();
    } else {
      fails++;
      // Loosening never resets the give-up counter, and has a ceiling, so
      // building always ends.
      if (plan.freeCap !== Infinity && ++stuck >= slackAfter && pool.length > grid.count * 0.12 && capSlack < plan.freeCap * 4 + 8) {
        capSlack++;
        stuck = 0;
      }
    }
  }
  fillGaps(grid, arrows, owner, crossedBy, plan, rng);
  const early = plan.samples > 1 ? fillLast(grid, arrows, owner, plan, rng) : [];
  // Arrows from fillLast leave last of all, so they go first in the list
  // (the list runs from last-to-leave to first-to-leave).
  if (early.length) {
    const shift = early.length;
    arrows.unshift(...early);
    for (let c = 0; c < grid.count; c++) if (owner[c] >= 0) owner[c] += shift;
    early.forEach((a, k) => a.path.forEach((c) => (owner[c] = k)));
  }
  // Colour arrows so that touching arrows rarely share a colour.
  arrows.forEach((a, k) => {
    if (a.loop) return;
    const near = new Set();
    for (const c of a.path)
      for (let d = 0; d < 6; d++) {
        const n = grid.next[c * 6 + d];
        if (n >= 0 && owner[n] >= 0 && owner[n] < k) near.add(arrows[owner[n]].color);
      }
    const choices = ARROW_COLORS.map((_, i) => i).filter((i) => !near.has(i));
    a.color = choices.length ? rng.pick(choices) : rng.int(ARROW_COLORS.length);
  });
  const def = { level, N, shape: plan.shape, arrows, easy: !!plan.easy, hard: !!plan.hard && !plan.easy };
  if (plan.voxels) {
    def.voxels = plan.voxels;
    def.k = plan.k;
  }
  return def;
}

// Late in building, the middle of each face is hard to reach, because
// every straight line out of it is already crossed by an earlier arrow's
// path. This pass grows existing arrows at their tails into the gaps.
// Growing a tail never changes the line a head needs, and an arrow may only
// grow into a cell if it leaves before every arrow whose path crosses that
// cell, so the board stays solvable.
function fillGaps(grid, arrows, owner, crossedBy, plan, rng) {
  // Long, winding arrows are fine (Rahel's game has plenty), so tails may
  // grow well past the usual length to cover the surface.
  const cap = plan.maxLen + plan.N;
  for (let pass = 0; pass < 40; pass++) {
    let grew = false;
    const empty = [];
    for (let c = 0; c < grid.count; c++) if (owner[c] < 0) empty.push(c);
    for (const c of rng.shuffle(empty)) {
      const options = [];
      for (let d = 0; d < 6; d++) {
        const n = grid.next[c * 6 + d];
        if (n < 0) continue;
        const k = owner[n];
        if (k < 0 || k <= crossedBy[c]) continue;
        const a = arrows[k];
        if (a.path[0] !== n || a.path.length >= cap) continue;
        options.push(k);
      }
      if (!options.length) continue;
      const k = rng.pick(options);
      arrows[k].path.unshift(c);
      owner[c] = k;
      grew = true;
    }
    if (!grew) break;
  }
}

// The last pass. Empty cells that lie in no arrow's path can take an arrow
// that leaves after every other arrow: nothing waits for it, and whatever
// is in its own way will have left by then. Its line ahead may be full, so
// these arrows start blocked, which makes the level harder (lines that are
// already blocked are preferred). Returns the new arrows, the one to leave
// last first.
function fillLast(grid, arrows, owner, plan, rng) {
  const inPath = new Uint8Array(grid.count);
  for (const a of arrows) {
    const head = a.path[a.path.length - 1];
    for (const c of pathAhead(grid, head, headDir(grid, a.path), a.loop) || []) inPath[c] = 1;
  }
  const mask = new Int32Array(grid.count);
  const added = [];
  const cells = [];
  for (let c = 0; c < grid.count; c++) if (owner[c] < 0 && !inPath[c]) cells.push(c);
  for (const head of rng.shuffle(cells)) {
    if (owner[head] >= 0 || inPath[head]) continue;
    for (let c = 0; c < grid.count; c++) mask[c] = owner[c] >= 0 || inPath[c] ? 0 : -1;
    const f = grid.face[head];
    const dirs = rng.shuffle([0, 1, 2, 3, 4, 5].filter((d) => d !== f && d !== opposite(f)));
    let best = null;
    for (const d of dirs) {
      const ray = rayCells(grid, head, d);
      if (!ray) continue;
      const blockedAhead = ray.some((c) => owner[c] >= 0);
      if (!blockedAhead && ray.length < 2) continue;
      // With a cap on free arrows, these last arrows must start blocked.
      if (!blockedAhead && plan.freeCap !== Infinity) continue;
      const path = growBody(grid, mask, head, d, ray, plan, rng);
      if (!path) continue;
      const value = (blockedAhead ? 10 : 0) + path.length + rng.next();
      if (!best || value > best.value) best = { path, ray, value };
    }
    if (!best) continue;
    const k = arrows.length + added.length;
    for (const c of best.path) owner[c] = k;
    for (const c of best.ray) inPath[c] = 1;
    added.push({ path: best.path, color: 0, loop: false });
  }
  // Grow these arrows at their tails into neighbouring cells that are in
  // nobody's path (the same reasoning keeps the level solvable).
  const cap = plan.maxLen + plan.N;
  const base = arrows.length;
  for (let pass = 0; pass < 40; pass++) {
    let grew = false;
    for (let c = 0; c < grid.count; c++) {
      if (owner[c] >= 0 || inPath[c]) continue;
      const options = [];
      for (let e = 0; e < 6; e++) {
        const n = grid.next[c * 6 + e];
        if (n < 0 || owner[n] < base) continue;
        const a = added[owner[n] - base];
        if (a.path[0] === n && a.path.length < cap) options.push(owner[n]);
      }
      if (!options.length) continue;
      const k = rng.pick(options);
      added[k - base].path.unshift(c);
      owner[c] = k;
      grew = true;
    }
    if (!grew) break;
  }
  // Each new arrow was placed in front of the ones before it.
  added.reverse();
  for (let c = 0; c < grid.count; c++) if (owner[c] >= arrows.length) owner[c] = -2; // fixed up by the caller
  return added;
}

// Grows an arrow backwards from its head: the first step goes straight
// back, then the body wanders, turning now and then, possibly around edges.
function growBody(grid, owner, head, d, ray, plan, rng) {
  const target = rng.range(2, plan.maxLen);
  const banned = new Set(ray);
  const cells = [head];
  let cur = head;
  let back = opposite(d);
  for (let step = 1; step < target; step++) {
    const f = grid.face[cur];
    let options;
    if (step === 1) options = [back];
    else {
      const turns = [0, 1, 2, 3, 4, 5].filter((t) => t !== f && t !== opposite(f) && t !== back && t !== opposite(back));
      options = rng.chance(plan.turn) ? [...rng.shuffle(turns), back] : [back, ...rng.shuffle(turns)];
    }
    let moved = false;
    for (const t of options) {
      const n = grid.next[cur * 6 + t];
      if (n < 0 || owner[n] >= 0 || banned.has(n) || cells.includes(n)) continue;
      if (grid.face[n] !== f && !rng.chance(plan.wrap)) continue;
      cells.push(n);
      back = grid.nextDir[cur * 6 + t];
      cur = n;
      moved = true;
      break;
    }
    if (!moved) break;
  }
  if (cells.length < 2) return null;
  return cells.reverse();
}

// ---------------------------------------------------------------------------
// Saving and loading
// ---------------------------------------------------------------------------

export function serialize(board) {
  return JSON.stringify({
    game: 'cube',
    gen: GEN_VERSION,
    level: board.level,
    N: board.N,
    ...(board.easy ? { easy: 1 } : {}),
    ...(board.hard ? { hard: 1 } : {}),
    ...(board.voxels ? { shape: board.shape, voxels: board.voxels, k: board.k } : {}),
    arrows: board.arrows.map((a) => [a.color, a.loop ? 1 : 0, ...a.path]),
    removed: board.removed.map((r) => (r ? 1 : 0)).join(''),
    red: board.red.map((r) => (r ? 1 : 0)).join(''),
    mistakes: board.mistakes,
    lost: board.lost || 0,
    hints: board.hints || 0,
    hintsUsed: board.hintsUsed || 0,
    continued: board.continued || 0,
  });
}

export function deserialize(text) {
  let d;
  try {
    d = typeof text === 'string' ? JSON.parse(text.trim()) : text;
  } catch (e) {
    throw new Error('That text is not a saved board.');
  }
  if (!d || d.game !== 'cube' || !Number.isInteger(d.N) || d.N < 2 || d.N > 20 || !Array.isArray(d.arrows) || !d.arrows.length) {
    throw new Error('That text is not an arrow cube board.');
  }
  let shape = null;
  if (d.voxels !== undefined) {
    const ok =
      Array.isArray(d.voxels) &&
      d.voxels.length >= 1 &&
      d.voxels.length <= 64 &&
      d.voxels.every((v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isInteger(x) && Math.abs(x) <= 10)) &&
      Number.isInteger(d.k) &&
      d.k >= 2 &&
      d.k <= 20;
    if (!ok) throw new Error('The shape in that board is not valid.');
    shape = { shape: typeof d.shape === 'string' ? d.shape : 'shape', voxels: d.voxels, k: d.k };
  }
  const grid = shape ? makeSurface(shape.voxels, shape.k) : makeGrid(d.N);
  const used = new Set();
  const arrows = d.arrows.map((a) => {
    if (!Array.isArray(a) || a.length < 4 || !a.every(Number.isInteger)) throw new Error('An arrow in that board is not valid.');
    const [color, loop, ...path] = a;
    for (let i = 0; i < path.length; i++) {
      const c = path[i];
      if (c < 0 || c >= grid.count || used.has(c)) throw new Error('An arrow in that board is not valid.');
      if (i > 0 && stepDir(grid, path[i - 1], c) < 0) throw new Error('An arrow in that board is not valid.');
      used.add(c);
    }
    return { path, color: Math.abs(color) % ARROW_COLORS.length, loop: loop === 1 };
  });
  const board = createBoard({ level: Number(d.level) || 0, N: d.N, arrows, easy: d.easy === 1, hard: d.hard === 1, ...(shape || {}) });
  board.gen = d.gen;
  const removedText = typeof d.removed === 'string' && d.removed.length === arrows.length ? d.removed : '';
  const redText = typeof d.red === 'string' && d.red.length === arrows.length ? d.red : '';
  board.mistakes = Number.isInteger(d.mistakes) ? d.mistakes : 0;
  board.lost = Number.isInteger(d.lost) ? d.lost : 0;
  board.hints = Number.isInteger(d.hints) ? d.hints : 0;
  board.hintsUsed = Number.isInteger(d.hintsUsed) ? d.hintsUsed : 0;
  board.continued = Number.isInteger(d.continued) ? d.continued : 0;
  board.arrows.forEach((a, k) => {
    board.red[k] = redText[k] === '1';
    if (removedText[k] === '1') {
      board.removed[k] = true;
      for (const c of a.path) board.owner[c] = -1;
    }
  });
  return board;
}
