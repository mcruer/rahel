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
// Yellow "loop" arrows (from level 20) must travel all the way around the
// cube before they leave, so the whole ring of cells their head points
// along, over every edge and back again, must be clear.
//
// Removing an arrow never blocks another one, so the player can never get
// stuck: any arrow that is free now stays free.

import { makeRng } from '../shared/rng.js';

// Bump only if you deliberately want every cube level to change.
export const GEN_VERSION = 3;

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
// The grid on the cube's surface
// ---------------------------------------------------------------------------

const gridCache = new Map();

// Returns the surface grid for an N×N×N cube: every cell's face, column,
// row and 3D centre, and each cell's neighbour in every direction.
export function makeGrid(N) {
  if (gridCache.has(N)) return gridCache.get(N);
  const count = 6 * N * N;
  const face = new Int8Array(count);
  const col = new Int16Array(count);
  const row = new Int16Array(count);
  const center = new Array(count);
  const half = (N - 1) / 2;
  const id = (f, i, j) => f * N * N + j * N + i;
  for (let f = 0; f < 6; f++) {
    const n = DIRS[f];
    const u = DIRS[FACE_AXES[f].u];
    const v = DIRS[FACE_AXES[f].v];
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const c = id(f, i, j);
        face[c] = f;
        col[c] = i;
        row[c] = j;
        center[c] = add(add(add([0, 0, 0], n, N / 2), u, i - half), v, j - half);
      }
  }
  const cellAt = (f, p) => {
    const u = DIRS[FACE_AXES[f].u];
    const v = DIRS[FACE_AXES[f].v];
    return id(f, Math.round(dot(p, u) + half), Math.round(dot(p, v) + half));
  };
  // next[c * 6 + d] = the cell reached by stepping from c in direction d,
  // and nextDir the direction of travel on arrival (it changes at an edge).
  const next = new Int32Array(count * 6).fill(-1);
  const nextDir = new Int8Array(count * 6).fill(-1);
  for (let c = 0; c < count; c++) {
    const f = face[c];
    for (let d = 0; d < 6; d++) {
      if (d === f || d === opposite(f)) continue;
      const p = add(center[c], DIRS[d]);
      if (Math.abs(dot(p, DIRS[d])) <= half + 1e-6) {
        next[c * 6 + d] = cellAt(f, p);
        nextDir[c * 6 + d] = d;
      } else {
        // Over the edge: continue onto the neighbouring face, heading
        // "down" that face, away from the edge.
        const q = add(add(center[c], DIRS[d], 0.5), DIRS[f], -0.5);
        next[c * 6 + d] = cellAt(d, q);
        nextDir[c * 6 + d] = opposite(f);
      }
    }
  }
  const grid = { N, count, face, col, row, center, next, nextDir, id };
  gridCache.set(N, grid);
  return grid;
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

// The whole ring of cells straight ahead of a head, around the cube and
// back to the cell just behind it.
export function ringCells(grid, head, d) {
  const out = [];
  let c = head;
  let dir = d;
  for (let guard = 0; guard < grid.N * 4 + 2; guard++) {
    const n = grid.next[c * 6 + dir];
    const nd = grid.nextDir[c * 6 + dir];
    if (n < 0 || n === head) break;
    out.push(n);
    c = n;
    dir = nd;
  }
  return out;
}

// The cells an arrow's head must cross to leave: up to the edge of its face
// for a normal arrow, or the whole ring around the cube for a loop arrow.
export function pathAhead(grid, head, d, loop) {
  return loop ? ringCells(grid, head, d) : rayCells(grid, head, d);
}

// The cells straight ahead of an arrow's head, up to the edge of its face.
export function rayCells(grid, head, d) {
  const out = [];
  let c = head;
  for (;;) {
    const n = grid.next[c * 6 + d];
    if (n < 0 || grid.face[n] !== grid.face[head]) break;
    out.push(n);
    c = n;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

// A board: { level, N, arrows: [{ path: [cells tail → head], color, loop }],
// removed: [bool], red: [bool] (arrows that bumped), mistakes (count),
// owner: Int32Array (cell → arrow index or -1) }.
export function createBoard(def) {
  const grid = makeGrid(def.N);
  const board = {
    level: def.level,
    N: def.N,
    arrows: def.arrows.map((a) => ({ path: [...a.path], color: a.color, loop: !!a.loop, dir: headDir(grid, a.path) })),
    removed: def.arrows.map(() => false),
    red: def.arrows.map(() => false),
    mistakes: 0,
    owner: new Int32Array(grid.count).fill(-1),
    taps: 0,
  };
  board.arrows.forEach((a, k) => a.path.forEach((c) => (board.owner[c] = k)));
  return board;
}

// What lies ahead of arrow k: { blocker (arrow index or -1), distance in
// cells to it, ray (the cells ahead, up to the face edge) }.
export function lookAhead(board, k) {
  const grid = makeGrid(board.N);
  const a = board.arrows[k];
  const ray = pathAhead(grid, a.path[a.path.length - 1], a.dir, a.loop);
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
export const LOOP_INTRO = 20;

export function planLevel(level) {
  let N = 3;
  for (const [from, n] of SIZE_STEPS) if (level >= from) N = n;
  return {
    level,
    N,
    maxLen: Math.min(12, 2 + Math.ceil(N * 0.6)),
    wrap: level >= 3 ? Math.min(0.7, 0.25 + level * 0.01) : 0,
    turn: Math.min(0.45, 0.2 + level * 0.006),
    loops: level < LOOP_INTRO ? 0 : level === LOOP_INTRO ? 2 : loopCount(level),
  };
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
export function generateLevel(level) {
  const plan = planLevel(level);
  const { N } = plan;
  const grid = makeGrid(N);
  const rng = makeRng(`cube:${GEN_VERSION}:${level}`);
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
  while (fails < failLimit && pool.length > 1) {
    const loop = loopsLeft > 0 && loopTries++ < 200;
    const head = rng.pick(pool);
    const f = grid.face[head];
    const dirs = rng.shuffle([0, 1, 2, 3, 4, 5].filter((d) => d !== f && d !== opposite(f)));
    let placed = false;
    for (const d of dirs) {
      const ray = pathAhead(grid, head, d, loop);
      if (ray.some((c) => owner[c] >= 0)) continue;
      const path = growBody(grid, owner, head, d, loop ? [] : ray, plan, rng);
      if (!path) continue;
      const k = arrows.length;
      arrows.push({ path, color: 0, loop });
      for (const c of ray) crossedBy[c] = Math.max(crossedBy[c], k);
      if (loop) loopsLeft--;
      for (const c of path) owner[c] = k;
      placed = true;
      break;
    }
    if (placed) {
      fails = 0;
      pool = empties();
    } else fails++;
  }
  fillGaps(grid, arrows, owner, crossedBy, plan, rng);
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
  return { level, N, arrows };
}

// Late in building, the middle of each face is hard to reach, because
// every straight line out of it is already crossed by an earlier arrow's
// path. This pass grows existing arrows at their tails into the gaps.
// Growing a tail never changes the line a head needs, and an arrow may only
// grow into a cell if it leaves before every arrow whose path crosses that
// cell, so the board stays solvable.
function fillGaps(grid, arrows, owner, crossedBy, plan, rng) {
  const cap = plan.maxLen + Math.ceil(grid.N / 2);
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
    arrows: board.arrows.map((a) => [a.color, a.loop ? 1 : 0, ...a.path]),
    removed: board.removed.map((r) => (r ? 1 : 0)).join(''),
    red: board.red.map((r) => (r ? 1 : 0)).join(''),
    mistakes: board.mistakes,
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
  const grid = makeGrid(d.N);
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
  const board = createBoard({ level: Number(d.level) || 0, N: d.N, arrows });
  board.gen = d.gen;
  const removedText = typeof d.removed === 'string' && d.removed.length === arrows.length ? d.removed : '';
  const redText = typeof d.red === 'string' && d.red.length === arrows.length ? d.red : '';
  board.mistakes = Number.isInteger(d.mistakes) ? d.mistakes : 0;
  board.arrows.forEach((a, k) => {
    board.red[k] = redText[k] === '1';
    if (removedText[k] === '1') {
      board.removed[k] = true;
      for (const c of a.path) board.owner[c] = -1;
    }
  });
  return board;
}
