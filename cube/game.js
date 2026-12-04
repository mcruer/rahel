// Arrow cube: the game screen. Draws the cube (or shape) with three.js,
// turns it when Rahel drags, and handles taps, animations, sounds and menus.
//
// The surface is one small square per cell. Every arrow is a flat 3D ribbon
// lying just above the surface. When an arrow moves, its ribbon is rebuilt
// each frame as it slides along its path, over edges, and off into the air.

import * as THREE from '../vendor/three/three.module.min.js';
import {
  surfaceOf,
  walkAhead,
  generateLevel,
  createBoard,
  tap as tapArrow,
  isCleared,
  freeArrows,
  remaining,
  pathAhead,
  stepDir,
  serialize,
  deserialize,
  DIRS,
  ARROW_COLORS,
  LOOP_COLOR,
  PLAIN_COLOR,
  RED,
  GEN_VERSION,
} from './logic.js';
import { Particles } from '../water/render.js';
import { load, save } from '../shared/storage.js';
import { getSettings, setSetting } from '../shared/settings.js';
import { sfx, unlockAudio } from '../shared/sound.js';
import { haptic } from '../shared/haptics.js';
import { APP_VERSION } from '../shared/version.js';
import { initFeedback } from '../shared/feedback.js';
import { registerSW, reloadIfUpdatePending } from '../shared/pwa.js';
import { spinWheel } from '../shared/wheel.js';
import { scramble, folderIdFrom, checkDrive } from '../shared/rewards.js';
import { trackPlayTime, noteLevelDone } from '../shared/stats.js';
import { HEARTS, CONTINUES, START_HINTS, HINT_EVERY, HINT_REFILL_MS, readLives, loseLife, gainLife, spinsLeft, useDailySpin, msToNextLife, formatWait, refillAll } from './lives.js';

const $ = (id) => document.getElementById(id);
const canvas = $('cube-canvas');
const fxCanvas = $('fx');
const fx = fxCanvas.getContext('2d');

const WIDTH = 0.3; // arrow thickness, in cells
const HEAD_LEN = 0.44;
const HEAD_HALF = 0.36;
const LIFT = 0.03; // how far arrows float above the surface
const FACE_COLOR = '#f7f2ea';
const CHEERS = ['Lovely!', 'Brilliant!', 'All clear!', 'Well done, Rahel!', 'Splendid!', 'Wonderful!', 'Nicely done!'];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const progress = loadProgress();
const S = {
  def: null,
  board: null,
  grid: null,
  loaded: false,
  lifted: new Set(), // arrows that are moving, so their resting ribbon is hidden
  glow: new Map(), // arrow -> { kind: 'hint' | 'hit', until }
  anims: [],
  arrowMeshes: [], // for each arrow, the meshes drawing it at rest
  pointers: new Map(),
  gesture: null,
  pinch: null,
  spin: { x: 0, y: 0 },
  zoom: 1,
  maxZoom: 3,
  turn: null, // an automatic turn of the cube, used by Hint
  follow: null, // the camera following a yellow arrow
  radius: 1,
  won: false,
  winTimer: null,
  restartArmed: -1e9,
  hintArmed: -1e9,
  spinning: false,
  tutorial: false,
  particles: new Particles(),
  width: 0,
  height: 0,
  dpr: 1,
};

function loadProgress() {
  const p = load('cube', {});
  const level = Number.isInteger(p.level) && p.level >= 1 ? p.level : 1;
  const hint = p.hint && typeof p.hint === 'object' && Number.isInteger(p.hint.left) ? p.hint : null;
  return { level, current: typeof p.current === 'string' ? p.current : null, seen: p.seen && typeof p.seen === 'object' ? p.seen : {}, hint };
}

function saveProgress() {
  if (S.board && !S.loaded && !S.won) progress.current = serialize(S.board);
  save('cube', progress);
}

// ---------------------------------------------------------------------------
// three.js scene
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setClearColor(0x000000, 0);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 500);
const pivot = new THREE.Group();
scene.add(pivot);
scene.add(new THREE.AmbientLight(0xffffff, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.15);
sun.position.set(2, 3.5, 5);
scene.add(sun);

// The surface: plain cream. (Grid dots were removed because they made the
// lines too easy to read.) The polygon offset nudges the surface back, so
// arrows never flicker into it.
const surfaceMaterial = new THREE.MeshLambertMaterial({ color: FACE_COLOR, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
const edgeMaterial = new THREE.LineBasicMaterial({ color: 0xc9bca8 });
let surfaceMesh = null;
let edgeLines = null;

const materials = new Map();
function materialFor(color, opacity = 1) {
  const key = `${color}:${opacity}`;
  if (!materials.has(key)) {
    const m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
    if (opacity < 1) {
      m.transparent = true;
      m.opacity = opacity;
      m.depthWrite = false;
    }
    materials.set(key, m);
  }
  return materials.get(key);
}

// ---------------------------------------------------------------------------
// Geometry of arrows on the surface
// ---------------------------------------------------------------------------

// Turns a list of cells into points along the surface, adding a point on
// the edge wherever two neighbouring cells face different ways (an outside
// edge or an inside corner).
function cellsToPoints(cells, startPrev = -1) {
  const g = S.grid;
  const out = [];
  let prev = startPrev;
  for (const c of cells) {
    if (prev >= 0 && g.face[prev] !== g.face[c]) {
      const d = stepDir(g, prev, c);
      out.push({ p: add(g.center[prev], DIRS[d], 0.5), n: norm(add(DIRS[g.face[prev]], DIRS[g.face[c]])), edge: true });
    }
    out.push({ p: g.center[c], n: DIRS[g.face[c]] });
    prev = c;
  }
  return out;
}

// The full route an arrow travels when it leaves: its body, then the cells
// ahead (for a loop arrow, the whole ring and then its own face again),
// then off the edge and away. Also returns the body's length.
function exitRoute(k) {
  const g = S.grid;
  const a = S.board.arrows[k];
  const head = a.path[a.path.length - 1];
  const body = cellsToPoints(a.path);
  // The straight line ahead, climbing inside corners, to the outside edge
  // where it leaves, and the direction it is travelling there.
  const walk = walkAhead(g, head, a.dir) || { cells: [], dir: a.dir };
  let ahead = a.loop ? [...pathAhead(g, head, a.dir, true), head, ...walk.cells] : walk.cells;
  const pts = body.concat(cellsToPoints(ahead, head));
  const last = ahead.length ? ahead[ahead.length - 1] : head;
  const n = DIRS[g.face[last]];
  const edge = add(g.center[last], DIRS[walk.dir], 0.5);
  pts.push({ p: edge, n });
  const bodyLen = pathLength(body);
  pts.push({ p: add(edge, DIRS[walk.dir], bodyLen + 7), n });
  const cum = cumulative(pts);
  // surfaceLen: how far along the route the outside edge is.
  return { pts, bodyLen, cum, surfaceLen: cum[cum.length - 2] };
}

function pathLength(pts) {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += len(sub(pts[i].p, pts[i - 1].p));
  return s;
}

function cumulative(pts) {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + len(sub(pts[i].p, pts[i - 1].p)));
  return out;
}

function pointAt(route, s) {
  const { pts, cum } = route;
  if (s <= 0) return { p: pts[0].p, n: pts[0].n };
  for (let i = 1; i < pts.length; i++) {
    if (cum[i] >= s) {
      const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return { p: add(pts[i - 1].p, sub(pts[i].p, pts[i - 1].p), t), n: norm(add(pts[i - 1].n, sub(pts[i].n, pts[i - 1].n), t)) };
    }
  }
  const l = pts[pts.length - 1];
  return { p: l.p, n: l.n };
}

// The part of a route between distances s0 and s1.
function routeSlice(route, s0, s1) {
  const out = [pointAt(route, s0)];
  route.cum.forEach((c, i) => {
    if (c > s0 + 1e-4 && c < s1 - 1e-4) out.push(route.pts[i]);
  });
  out.push(pointAt(route, s1));
  return out;
}

// Builds a flat strip through lifted points P (with surface directions N),
// with the given half-width at each point. Corners are mitred so the strip
// keeps its width when it turns.
function addStrip(pos, nor, idx, P, N, halves) {
  const start = pos.length / 3;
  const segs = [];
  for (let i = 1; i < P.length; i++) segs.push(norm(sub(P[i], P[i - 1])));
  for (let i = 0; i < P.length; i++) {
    const n = N[i];
    const tPrev = segs[Math.max(0, i - 1)];
    const tNext = segs[Math.min(segs.length - 1, i)];
    const s1 = norm(cross(n, tPrev));
    const s2 = norm(cross(n, tNext));
    const m = norm(add(s1, s2));
    const scale = halves[i] / Math.max(0.35, dot(m, s1));
    pos.push(...add(P[i], m, scale), ...add(P[i], m, -scale));
    nor.push(...n, ...n);
    if (i > 0) {
      const a = start + (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
}

// Builds an arrow as a flat ribbon floating just above the surface. The body
// is the part of the route between distances s0 and s1. The head is a strip
// that carries on along the same route and narrows to a point, so it folds
// over edges just like the body instead of sticking out into the air.
// "grow" widens the whole arrow (used for outlines and glows).
function ribbonGeometry(route, s0, s1, grow = 0, lift = LIFT) {
  const pos = [];
  const nor = [];
  const idx = [];
  const lifted = (q) => add(q.p, q.n, lift);
  // Body (an outline also reaches a little past the tail).
  const body = routeSlice(route, Math.max(0, s0 - grow), s1 - grow * 0.5);
  if (grow > 0 && s0 - grow < 0 && body.length > 1) {
    // At the very start of a route there is nothing behind the tail, so
    // extend the first point backwards instead.
    body[0] = { p: add(body[0].p, norm(sub(body[0].p, body[1].p)), grow), n: body[0].n };
  }
  addStrip(pos, nor, idx, body.map(lifted), body.map((q) => q.n), body.map(() => WIDTH / 2 + grow));
  // Head: from a little behind the body's end to the tip. The tip of an
  // outline reaches only slightly further, so it never pokes past an edge.
  const h0 = s1 - grow;
  const h1 = s1 + HEAD_LEN + Math.min(grow * 2.2, 0.05);
  const head = routeSlice(route, h0, h1);
  const half = HEAD_HALF + grow * 1.6;
  const at = (q) => {
    // Distance of this point along the route, from the cumulative lengths.
    let best = h0;
    let bestD = Infinity;
    const pts = route.pts;
    for (let i = 1; i < pts.length; i++) {
      const a0 = route.cum[i - 1];
      const a1 = route.cum[i];
      if (a1 < h0 - 1e-6 || a0 > h1 + 1e-6) continue;
      const seg = sub(pts[i].p, pts[i - 1].p);
      const L = len(seg) || 1;
      const t = Math.max(0, Math.min(1, dot(sub(q.p, pts[i - 1].p), seg) / (L * L)));
      const d = len(sub(add(pts[i - 1].p, seg, t), q.p));
      if (d < bestD) {
        bestD = d;
        best = a0 + t * L;
      }
    }
    return best;
  };
  const halves = head.map((q) => half * Math.max(0, Math.min(1, (h1 - at(q)) / (h1 - h0))));
  addStrip(pos, nor, idx, head.map(lifted), head.map((q) => q.n), halves);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

// Black by default; each arrow's own colour if "Colourful arrows" is on.
function normalColor(a) {
  return getSettings().cubeColors ? ARROW_COLORS[a.color] : PLAIN_COLOR;
}

// A yellow arrow that bumped stays yellow, with a red outline instead.
function arrowColor(k) {
  const a = S.board.arrows[k];
  if (a.loop) return LOOP_COLOR;
  return S.board.red[k] ? RED : normalColor(a);
}

// ---------------------------------------------------------------------------
// Arrows at rest
// ---------------------------------------------------------------------------

function clearArrowMeshes(k) {
  for (const m of S.arrowMeshes[k] || []) {
    pivot.remove(m);
    m.geometry.dispose();
  }
  S.arrowMeshes[k] = [];
}

// Rebuilds the meshes that draw arrow k at rest: its glow (for a hint or a
// bump), the darker outline of a yellow arrow, and the arrow itself.
function repaintArrow(k) {
  clearArrowMeshes(k);
  if (S.board.removed[k] || S.lifted.has(k)) return;
  const a = S.board.arrows[k];
  const route = exitRoute(k);
  const len0 = route.bodyLen;
  const add3 = (geo, mat, order) => {
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    pivot.add(m);
    S.arrowMeshes[k].push(m);
  };
  const glow = S.glow.get(k);
  if (glow && glow.until > performance.now()) {
    const color = glow.kind === 'hint' ? '#ffc400' : RED;
    add3(ribbonGeometry(route, 0, len0, 0.24, LIFT * 0.5), materialFor(color, glow.kind === 'hint' ? 0.55 : 0.35), 1);
  }
  if (a.loop) {
    const red = S.board.red[k];
    add3(ribbonGeometry(route, 0, len0, red ? 0.1 : 0.045, LIFT * 0.8), materialFor(red ? RED : '#a87a00'), 2);
  }
  add3(ribbonGeometry(route, 0, len0), materialFor(arrowColor(k)), 3);
}

function repaintAll() {
  S.board.arrows.forEach((_, k) => repaintArrow(k));
}

// ---------------------------------------------------------------------------
// Building a level on screen
// ---------------------------------------------------------------------------

// Builds the surface (one square per cell, so a tap on square i is a tap on
// cell i), the fold lines along its edges, and every arrow.
function buildShape() {
  if (surfaceMesh) {
    pivot.remove(surfaceMesh);
    surfaceMesh.geometry.dispose();
    pivot.remove(edgeLines);
    edgeLines.geometry.dispose();
  }
  S.arrowMeshes.forEach((_, k) => clearArrowMeshes(k));
  S.arrowMeshes = [];
  const g = S.grid;
  const pos = new Float32Array(g.count * 12);
  const nor = new Float32Array(g.count * 12);
  const uv = new Float32Array(g.count * 8);
  const idx = new Uint32Array(g.count * 6);
  for (let c = 0; c < g.count; c++) {
    const f = g.face[c];
    const n = DIRS[f];
    // Two directions along the face, ordered so the square faces outwards.
    let u = DIRS[(f + 2) % 6 & ~1];
    let v = cross(n, u);
    const corners = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ];
    corners.forEach(([a, b], i) => {
      const p = add(add(g.center[c], u, a), v, b);
      pos.set(p, c * 12 + i * 3);
      nor.set(n, c * 12 + i * 3);
      uv.set([a + 0.5, b + 0.5], c * 8 + i * 2);
    });
    idx.set([c * 4, c * 4 + 1, c * 4 + 2, c * 4, c * 4 + 2, c * 4 + 3], c * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  surfaceMesh = new THREE.Mesh(geo, surfaceMaterial);
  pivot.add(surfaceMesh);
  edgeLines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMaterial);
  pivot.add(edgeLines);
  // Shapes never fill their bounding sphere the way a cube's corners do,
  // so they can be framed a little more tightly.
  S.radius = (Math.hypot(...g.size) / 2) * (g.voxels.length > 1 ? 0.85 : 1);
  repaintAll();
}

function fitCamera() {
  const top = $('topbar').getBoundingClientRect().bottom;
  const bottom = $('bottombar').getBoundingClientRect().top;
  const availH = Math.max(200, bottom - top);
  const aspect = S.width / S.height;
  camera.aspect = aspect;
  const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
  const hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const vAvail = Math.atan(Math.tan(vHalf) * (availH / S.height));
  const half = Math.min(hHalf, vAvail);
  // A cube seen corner-on needs a little less room than its bounding sphere.
  const dist = (S.radius * 0.97) / Math.sin(half) / S.zoom;
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);
  camera.near = Math.max(0.1, dist - S.radius * 3);
  camera.far = dist + S.radius * 40 + 50;
  const centerY = (top + bottom) / 2;
  camera.setViewOffset(S.width, S.height, 0, S.height / 2 - centerY, S.width, S.height);
  camera.updateProjectionMatrix();
}

function resize() {
  S.width = window.innerWidth;
  S.height = window.innerHeight;
  S.dpr = Math.min(2.5, window.devicePixelRatio || 1);
  renderer.setPixelRatio(S.dpr);
  renderer.setSize(S.width, S.height, false);
  canvas.style.width = `${S.width}px`;
  canvas.style.height = `${S.height}px`;
  fxCanvas.width = Math.round(S.width * S.dpr);
  fxCanvas.height = Math.round(S.height * S.dpr);
  fxCanvas.style.width = `${S.width}px`;
  fxCanvas.style.height = `${S.height}px`;
  if (S.board) fitCamera();
  kick();
}

// ---------------------------------------------------------------------------
// Building levels in the background
//
// Big levels take up to a second or so to build. A background worker
// (worker.js) builds them away from the screen, so the game never freezes,
// and it builds the next level while she plays the current one. If the
// worker cannot run, levels are built directly instead.
// ---------------------------------------------------------------------------

let worker = null;
const waiting = new Map();
let nextJob = 1;
try {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const { id, def, error } = e.data;
    const job = waiting.get(id);
    waiting.delete(id);
    if (!job) return;
    if (error) job.reject(new Error(error));
    else job.resolve(def);
  };
  worker.onerror = () => {
    worker = null;
    for (const job of waiting.values()) job.reject(new Error('worker failed'));
    waiting.clear();
  };
} catch (e) {
  worker = null;
}

const built = new Map(); // "level:easy" -> promise of the level
function levelPromise(level, easy) {
  const key = `${level}:${easy ? 1 : 0}`;
  if (!built.has(key)) {
    const direct = () => generateLevel(level, { easy });
    const promise = worker
      ? new Promise((resolve, reject) => {
          const id = nextJob++;
          waiting.set(id, { resolve, reject });
          worker.postMessage({ id, level, easy });
        }).catch(direct)
      : new Promise((resolve) => setTimeout(() => resolve(direct()), 0));
    built.set(key, promise);
    while (built.size > 4) built.delete(built.keys().next().value);
  }
  return built.get(key);
}

let startToken = 0;
async function startLevel(level) {
  // "Easy levels" is a developer switch for testing.
  const easy = !!getSettings().cubeEasy;
  const token = ++startToken;
  // Only mention building if it takes more than a moment.
  const notice = setTimeout(() => showToast('Building the level\u2026', 0), 250);
  let def;
  try {
    def = await levelPromise(level, easy);
  } catch (e) {
    def = generateLevel(level, { easy });
  }
  clearTimeout(notice);
  if (token !== startToken) return; // a newer level was asked for meanwhile
  hideToast();
  let board = null;
  if (progress.current) {
    try {
      const saved = deserialize(progress.current);
      if (saved.level === level && saved.gen === GEN_VERSION && saved.easy === easy && saved.arrows.length === def.arrows.length) board = saved;
    } catch (e) {
      board = null;
    }
  }
  S.loaded = false;
  beginBoard(def, board || createBoard(def));
  // Build the next level while she plays this one.
  setTimeout(() => levelPromise(level + 1, easy), 800);
}

function beginBoard(def, board) {
  clearTimeout(S.winTimer);
  S.winTimer = null;
  for (const a of S.anims) disposeAnim(a);
  S.anims = [];
  S.def = def;
  S.board = board;
  S.grid = surfaceOf(board);
  S.lifted.clear();
  S.glow.clear();
  S.won = false;
  // Every cube starts showing the whole cube. Bigger cubes allow a deeper
  // pinch zoom, so their small arrows can be brought up close.
  S.zoom = 1;
  S.maxZoom = Math.max(3, (1 + Math.max(0, board.N - 5) * 0.09) * 2.2);
  S.turn = null;
  S.follow = null;
  S.spin = { x: 0, y: 0 };
  S.particles.clear();
  hide($('win'));
  hideToast();
  buildShape();
  pivot.quaternion.setFromEuler(new THREE.Euler(0.52, -0.72, 0, 'XYZ'));
  fitCamera();
  updateLabels();
  saveProgress();
  S.tutorial = def.level <= 2 && !S.loaded && remaining(board) === board.arrows.length;
  if (S.tutorial) showToast('Tap an arrow to send it off the cube. Drag to turn the cube.', 0);
  maybeShowIntro();
  if (!S.loaded && readLives().lives <= 0) showOutOfLives();
  // A short "Hard level" banner when a hard level starts.
  const banner = $('banner');
  banner.classList.add('hidden');
  if (board.hard && !S.loaded) {
    void banner.offsetWidth; // restart the animation
    banner.classList.remove('hidden');
    clearTimeout(S.bannerTimer);
    S.bannerTimer = setTimeout(() => banner.classList.add('hidden'), 2500);
  }
  kick();
}

function updateLabels() {
  const hard = S.board.hard && !S.loaded;
  $('level-label').textContent = S.loaded ? 'Loaded board' : `Level ${S.def.level}${hard ? ' · Hard' : ''}${S.board.easy ? ' (easy)' : ''}`;
  $('level-label').parentElement.classList.toggle('hard', !!hard);
  const left = remaining(S.board);
  const hearts = Math.max(0, HEARTS - (S.board.lost || 0));
  $('arrows-left').innerHTML = `${left === 1 ? '1 arrow left' : `${left} arrows left`}${
    S.loaded ? '' : ` <span class="hearts">${'\u2665'.repeat(hearts)}<span class="lost">${'\u2665'.repeat(HEARTS - hearts)}</span></span>`
  }`;
  const hints = hintsLeft();
  $('hint-label').textContent = S.loaded ? 'Hint' : hints ? `Hint (${hints})` : 'Hint \u{1F3A1}';
  $('restart-label').textContent = S.loaded ? 'Restart' : 'Restart \u{1F3A1}';
}

// Hints left: one supply that carries over from level to level, with any
// free hints that have come back since `at` (one every 2 hours while she
// has fewer than 5; the clock does not run at 5 or more).
function hintState() {
  const h = progress.hint;
  let left = h && Number.isInteger(h.left) ? h.left : START_HINTS;
  let at = h && Number.isFinite(h.at) ? h.at : Date.now();
  const now = Date.now();
  if (left >= START_HINTS) at = now;
  else {
    const back = Math.floor((now - at) / HINT_REFILL_MS);
    if (back > 0) {
      left = Math.min(START_HINTS, left + back);
      at = left >= START_HINTS ? now : at + back * HINT_REFILL_MS;
    }
  }
  return { left, at };
}

function hintsLeft() {
  return hintState().left;
}

// How long until the next free hint, as "1 h 20 min" or "35 min".
function nextHintWait() {
  const { left, at } = hintState();
  if (left >= START_HINTS) return '';
  const m = Math.max(1, Math.ceil((at + HINT_REFILL_MS - Date.now()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

function setHintsLeft(n) {
  const { left, at } = hintState();
  // Dropping below 5 starts the clock for the next free one.
  progress.hint = { left: Math.max(0, n), at: left >= START_HINTS ? Date.now() : at };
  save('cube', progress);
}

// One-time explanation cards for new things.
const INTROS = {
  shape: {
    title: 'A new shape!',
    text: 'When an arrow reaches an inside corner, it climbs onto the next face and keeps going until it reaches an outside edge, where it flies off.',
    icon: '<path d="M8 40V24h16V8h16" /><path d="M14 34h10V20" /><path d="M20 24l4-4 4 4" />',
  },
  loop: {
    title: 'Yellow arrows',
    text: 'A yellow arrow travels all the way around the cube or shape before it leaves, and the view follows it. Its whole path around must be clear, so save these for last.',
    icon: '<path d="M10 30a14 14 0 1 1 6 8" /><path d="M16 30v8h-8" />',
  },
};
let introShowing = null;

function maybeShowIntro() {
  if (S.loaded) return;
  let kind = null;
  if (S.board.voxels && !progress.seen.shape) kind = 'shape';
  else if (S.board.arrows.some((a) => a.loop) && !progress.seen.loop) kind = 'loop';
  if (!kind) return;
  introShowing = kind;
  $('intro-title').textContent = INTROS[kind].title;
  $('intro-text').textContent = INTROS[kind].text;
  $('intro-icon').innerHTML = INTROS[kind].icon;
  show($('intro'));
}

function closeIntro() {
  if (introShowing) progress.seen[introShowing] = true;
  introShowing = null;
  save('cube', progress);
  hide($('intro'));
  maybeShowIntro();
}

// ---------------------------------------------------------------------------
// Input: drag to turn, pinch to zoom, tap an arrow
// ---------------------------------------------------------------------------

function onPointerDown(e) {
  unlockAudio();
  if (anyOverlayOpen()) return;
  e.preventDefault();
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch (err) {
    /* not important */
  }
  S.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  // Touching the screen hands control straight back to her.
  S.turn = null;
  S.follow = null;
  if (S.pointers.size === 1) {
    const now = performance.now();
    S.gesture = { moved: 0, multi: false, t0: now, lastT: now };
    S.spin = { x: 0, y: 0 };
  } else if (S.pointers.size === 2) {
    const [a, b] = [...S.pointers.values()];
    if (S.gesture) S.gesture.multi = true;
    S.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: S.zoom };
  }
  kick();
}

function rotateBy(dx, dy) {
  // Turn more slowly when zoomed in, so the surface keeps up with her finger.
  const k = 0.0085 / Math.pow(S.zoom, 0.8);
  const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dx * k);
  const qx = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), dy * k);
  pivot.quaternion.premultiply(qy).premultiply(qx);
}

function onPointerMove(e) {
  const p = S.pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (S.pointers.size === 1 && S.gesture) {
    S.gesture.moved += Math.abs(dx) + Math.abs(dy);
    if (S.gesture.moved > 8 || S.gesture.multi) {
      rotateBy(dx, dy);
      const now = performance.now();
      const dt = Math.max(1, now - S.gesture.lastT);
      S.gesture.lastT = now;
      S.spin = { x: (dx / dt) * 16, y: (dy / dt) * 16 };
    }
  } else if (S.pointers.size === 2 && S.pinch) {
    const [a, b] = [...S.pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    S.zoom = Math.min(S.maxZoom, Math.max(0.6, (S.pinch.zoom * dist) / S.pinch.dist));
    fitCamera();
  }
  kick();
}

function onPointerUp(e) {
  if (!S.pointers.has(e.pointerId)) return;
  S.pointers.delete(e.pointerId);
  const g = S.gesture;
  if (S.pointers.size === 0 && g) {
    if (!g.multi && g.moved <= 8 && performance.now() - g.t0 < 600) {
      S.spin = { x: 0, y: 0 };
      onTap(e.clientX, e.clientY);
    } else if (performance.now() - g.lastT > 80) {
      S.spin = { x: 0, y: 0 }; // the finger stopped before lifting
    }
    S.gesture = null;
  }
  if (S.pointers.size < 2) S.pinch = null;
  kick();
}

const raycaster = new THREE.Raycaster();

// Finds the arrow under a tap: the arrow on the cell that was hit, or
// failing that the nearest arrow cell around it.
function pickArrow(x, y) {
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(surfaceMesh, false)[0];
  if (!hit) return -1;
  const g = S.grid;
  const p = pivot.worldToLocal(hit.point.clone()).toArray();
  const start = Math.floor(hit.faceIndex / 2);
  // The hit cell, its neighbours, and their neighbours.
  const near = new Set([start]);
  for (let round = 0; round < 2; round++)
    for (const c of [...near])
      for (let d = 0; d < 6; d++) {
        const n = g.next[c * 6 + d];
        if (n >= 0) near.add(n);
      }
  let best = -1;
  let bestD = 0.85;
  for (const c of near) {
    const k = S.board.owner[c];
    if (k < 0) continue;
    const d = len(sub(p, g.center[c]));
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

function onTap(x, y) {
  if (S.won || !S.board || !surfaceMesh) return;
  if (!S.loaded && S.board.lost >= HEARTS) return; // out of hearts: the card decides
  const k = pickArrow(x, y);
  if (k < 0 || S.lifted.has(k)) return;
  const res = tapArrow(S.board, k);
  if (!res) return;
  const route = exitRoute(k);
  if (res.ok) {
    sfx.whoosh(1 - remaining(S.board) / S.board.arrows.length);
    haptic('light');
    const loop = S.board.arrows[k].loop;
    const anim = { type: 'fly', k, route, t: 0, loop, offset: 0 };
    if (loop) anim.stops = faceStops(route, 0, route.surfaceLen - route.bodyLen);
    startAnim(anim);
    if (loop) startFollow(anim);
    if (S.tutorial) {
      S.tutorial = false;
      hideToast();
    }
    updateLabels();
    if (isCleared(S.board)) onCleared();
  } else {
    haptic('double');
    // Every blocked tap costs a heart.
    if (!S.loaded) {
      S.board.lost = (S.board.lost || 0) + 1;
      updateLabels();
    }
    // Slide forward until the head touches the arrow in the way.
    const ahead = cellsToPoints(res.ray.slice(0, res.distance), S.board.arrows[k].path.at(-1));
    let reach = 0;
    const headPt = S.grid.center[S.board.arrows[k].path.at(-1)];
    let prev = headPt;
    for (const q of ahead) {
      reach += len(sub(q.p, prev));
      prev = q.p;
    }
    reach = Math.max(0.08, reach - 0.5 - HEAD_LEN + 0.12);
    const loop = S.board.arrows[k].loop;
    const forward = 0.05 + 0.035 * reach;
    const anim = { type: 'bump', k, route, t: 0, reach, forward, pause: 0, dur: forward + 0.24, blocker: res.blocker, knocked: false, loop, offset: 0 };
    if (loop) {
      anim.phase = 'forward';
      anim.stops = faceStops(route, 0, reach);
      // The cell of the arrow it will bump into, so the camera can show it.
      anim.blockCell = res.ray[res.distance - 1];
    }
    startAnim(anim);
    if (loop) startFollow(anim);
  }
  saveProgress();
  kick();
}

function onCleared() {
  S.won = true;
  S.earnedHint = false;
  if (!S.loaded && S.def.level === progress.level) {
    progress.level = S.def.level + 1;
    noteLevelDone('cube', progress.level);
    if (S.def.level % HINT_EVERY === 0) {
      setHintsLeft(hintsLeft() + 1);
      S.earnedHint = true;
    }
  }
  progress.current = null;
  save('cube', progress);
}

// ---------------------------------------------------------------------------
// Animations
// ---------------------------------------------------------------------------

function startAnim(a) {
  S.lifted.add(a.k);
  a.material = new THREE.MeshLambertMaterial({ color: arrowColor(a.k), side: THREE.DoubleSide, transparent: true });
  if (a.type === 'bump') a.material.color.set(S.board.arrows[a.k].loop ? LOOP_COLOR : normalColor(S.board.arrows[a.k]));
  a.mesh = new THREE.Mesh(ribbonGeometry(a.route, 0, a.route.bodyLen), a.material);
  pivot.add(a.mesh);
  S.anims.push(a);
  repaintArrow(a.k);
}

function disposeAnim(a) {
  if (a.mesh) {
    pivot.remove(a.mesh);
    a.mesh.geometry.dispose();
    a.material.dispose();
    a.mesh = null;
  }
}

// The bump: a sound, and the arrow that was hit glows briefly.
function knock(a) {
  a.knocked = true;
  sfx.knock();
  if (!a.loop) a.material.color.set(RED);
  // A yellow arrow's bump may need a turn to show the blocker, so its glow
  // lasts long enough to be seen.
  const glowFor = a.loop ? 1700 : 450;
  S.glow.set(a.blocker, { kind: 'hit', until: performance.now() + glowFor });
  repaintArrow(a.blocker);
  setTimeout(() => {
    if (S.board && !S.board.removed[a.blocker] && !S.lifted.has(a.blocker)) repaintArrow(a.blocker);
    kick();
  }, glowFor + 20);
}

function stepAnim(a, dt) {
  a.t += dt;
  const { route } = a;
  let offset;
  let done = false;
  const end = route.cum[route.cum.length - 1] - route.bodyLen;
  if (a.loop) {
    stepLoop(a, dt);
    offset = a.offset;
    done = !!a.done;
    if (a.type === 'fly') a.material.opacity = offset > end - 6 ? Math.max(0, 1 - (offset - (end - 6)) / 6) : 1;
  } else if (a.type === 'fly') {
    // Bigger cubes have longer journeys, so arrows speed up a little more.
    offset = 7 * a.t + 0.5 * 45 * Math.max(1, S.grid.N / 10) * a.t * a.t;
    const fadeFrom = end - 6;
    a.material.opacity = offset > fadeFrom ? Math.max(0, 1 - (offset - fadeFrom) / 6) : 1;
    if (offset >= end) done = true;
  } else {
    if (a.t < a.forward) {
      const p = a.t / a.forward;
      offset = a.reach * p * p;
    } else {
      if (!a.knocked) knock(a);
      const p = Math.max(0, Math.min(1, (a.t - a.forward) / (a.dur - a.forward)));
      offset = a.reach * Math.pow(1 - p, 3);
    }
    if (a.t >= a.dur) done = true;
  }
  a.offset = offset || 0;
  if (done) return true;
  a.mesh.geometry.dispose();
  a.mesh.geometry = ribbonGeometry(route, offset, offset + route.bodyLen);
  return false;
}

// ---------------------------------------------------------------------------
// Yellow arrows: the camera follows them face by face. The arrow slides
// steadily along a face, stops when its head reaches an edge, waits while
// the shape turns to show the next face, then carries on. A blocked yellow
// arrow is followed to whatever stopped it, and back again face by face.
// If she touches the screen, the camera stops following and the arrow
// finishes quickly.
// ---------------------------------------------------------------------------

const LOOP_TURN = 0.8; // seconds for each turn at an edge
const loopSpeed = () => 6 + S.grid.N * 0.35; // cells per second

// The places along a route where the head moves onto a new face, as
// offsets (how far the arrow has slid), with the face directions before
// and after the edge.
function faceStops(route, from, to) {
  const out = [];
  route.pts.forEach((q, i) => {
    if (!q.edge || i === 0 || i + 1 >= route.pts.length) return;
    const off = route.cum[i] - route.bodyLen;
    if (off > from + 1e-6 && off < to - 1e-6) out.push({ off, before: route.pts[i - 1].n, after: route.pts[i + 1].n });
  });
  return out;
}

// Where to aim when the arrow moves onto a face with direction n: between
// that face and the one after it, so that the next edge needs no stop.
function aimPast(n, nextStop, side) {
  if (!nextStop) return n;
  const m = nextStop[side];
  return norm(add(n, m));
}

// A turn that brings the face with direction n (in the shape's own terms)
// round to face her, or null if she can still see that face well enough, so
// the camera stays where it is. "seen" is how directly the face must point
// at her to count as visible (1 is straight at her, 0 is edge-on).
const SEEN_AT_EDGE = 0.3; // about 72 degrees from straight on
const SEEN_AT_START = 0.15; // she just tapped it, so it only needs to be visible
const LOOK = new THREE.Vector3(0, 0, 1);
function turnTowards(n, seen = SEEN_AT_EDGE) {
  const w = new THREE.Vector3(...n).applyQuaternion(pivot.quaternion).normalize();
  if (w.dot(LOOK) > seen) return null;
  const to = new THREE.Quaternion().setFromUnitVectors(w, FOLLOW_VIEW).multiply(pivot.quaternion.clone());
  return { from: pivot.quaternion.clone(), to, t: 0 };
}

function stepLoop(a, dt) {
  const following = S.follow && S.follow.anim === a;
  if (a.turn) {
    if (!following) a.turn = null;
    else {
      a.turn.t += dt;
      const p = Math.min(1, a.turn.t / LOOP_TURN);
      pivot.quaternion.slerpQuaternions(a.turn.from, a.turn.to, easeInOut(p));
      if (p >= 1) a.turn = null;
      return;
    }
  }
  const v = following ? loopSpeed() : 30;
  const route = a.route;
  if (a.type === 'fly') {
    const exit = route.surfaceLen - route.bodyLen;
    const end = route.cum[route.cum.length - 1] - route.bodyLen;
    if (a.offset < exit) {
      let next = a.offset + v * dt;
      const stop = following && a.stops[0];
      if (stop && next >= stop.off) {
        next = stop.off;
        a.stops.shift();
        a.turn = turnTowards(aimPast(stop.after, a.stops[0], 'after'));
      }
      a.offset = next;
    } else {
      // Off the edge: speed away into the air.
      a.away = (a.away || 0) + dt;
      a.offset += (v + 60 * a.away) * dt;
    }
    if (a.offset >= end) a.done = true;
    return;
  }
  // A blocked yellow arrow: forward, a short hold, then back.
  if (a.phase === 'forward') {
    let next = a.offset + v * dt;
    const stop = following && a.stops[0];
    if (stop && next >= stop.off) {
      next = stop.off;
      a.stops.shift();
      a.turn = turnTowards(aimPast(stop.after, a.stops[0], 'after'));
    }
    if (next >= a.reach) {
      next = a.reach;
      a.phase = 'hold';
      a.hold = 0;
      a.holdFor = 0.35;
      knock(a);
      // If the arrow it bumped into is on a face she cannot see (for
      // example just over the next edge), turn to show both faces, the
      // yellow arrow's head and the blocker, and hold a little longer.
      if (following && a.blockCell !== undefined) {
        const blockN = DIRS[S.grid.face[a.blockCell]];
        const w = new THREE.Vector3(...blockN).applyQuaternion(pivot.quaternion).normalize();
        if (w.dot(LOOK) < SEEN_AT_EDGE) {
          const headN = pointAt(route, a.reach + route.bodyLen).n;
          a.turn = turnTowards(norm(add(headN, blockN)), 0.999);
          a.holdFor = 0.7;
        }
      }
    }
    a.offset = next;
  } else if (a.phase === 'hold') {
    a.hold += dt;
    if (a.hold > a.holdFor) {
      a.phase = 'back';
      a.backStops = faceStops(route, 0, a.reach).reverse();
    }
  } else {
    let next = a.offset - v * dt;
    const stop = following && a.backStops[0];
    if (stop && next <= stop.off) {
      next = stop.off;
      a.backStops.shift();
      a.turn = turnTowards(aimPast(stop.before, a.backStops[0], 'before'));
    }
    if (next <= 0) {
      next = 0;
      a.done = true;
    }
    a.offset = next;
  }
}

function easeInOut(p) {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

// ---------------------------------------------------------------------------
// The camera following a yellow arrow
// ---------------------------------------------------------------------------

// The view direction the followed arrow's head is turned towards: almost
// straight at her, tipped a little so the shape still looks 3D.
const FOLLOW_VIEW = new THREE.Vector3(0.15, 0.3, 1).normalize();

function startFollow(anim) {
  S.follow = { anim, home: S.follow ? S.follow.home : pivot.quaternion.clone(), phase: 'follow', ret: null };
  S.turn = null;
  S.spin = { x: 0, y: 0 };
  // The camera stays put to begin with: she just tapped the arrow, so she can
  // see it. Only if its face is almost edge-on does the shape turn first.
  const head = S.board.arrows[anim.k].path.at(-1);
  anim.turn = turnTowards(DIRS[S.grid.face[head]], SEEN_AT_START);
}

// While following, the arrow's own animation does the turning (stepLoop).
// Once the arrow has flown off (or slid back), turn back to where she was.
function updateFollow(dt) {
  const f = S.follow;
  if (!f) return false;
  const a = f.anim;
  if (f.phase === 'follow') {
    const flownOff = a.type === 'fly' && a.offset + a.route.bodyLen > a.route.surfaceLen;
    if (S.anims.includes(a) && !flownOff) return true;
    f.phase = 'return';
  }
  if (!f.ret) f.ret = { from: pivot.quaternion.clone(), t: 0 };
  f.ret.t += dt;
  const p = Math.min(1, f.ret.t / 1.2);
  pivot.quaternion.slerpQuaternions(f.ret.from, f.home, easeInOut(p));
  if (p >= 1) S.follow = null;
  return true;
}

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
    renderer.render(scene, camera);
    drawFx();
  } catch (e) {
    console.error(e);
  }
  if (busy) requestAnimationFrame(frame);
  else running = false;
}

function update(dt) {
  let busy = S.pointers.size > 0;
  if (S.turn) {
    S.turn.t += dt;
    const p = Math.min(1, S.turn.t / S.turn.dur);
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    pivot.quaternion.slerpQuaternions(S.turn.from, S.turn.to, e);
    if (p >= 1) S.turn = null;
    busy = true;
  }
  if (!S.pointers.size && (Math.abs(S.spin.x) > 0.05 || Math.abs(S.spin.y) > 0.05)) {
    rotateBy(S.spin.x * dt * 60, S.spin.y * dt * 60);
    const decay = Math.pow(0.04, dt);
    S.spin.x *= decay;
    S.spin.y *= decay;
    busy = true;
  }
  const finished = [];
  for (const a of S.anims) if (stepAnim(a, dt)) finished.push(a);
  for (const a of finished) {
    disposeAnim(a);
    S.anims = S.anims.filter((b) => b !== a);
    S.lifted.delete(a.k);
    if (a.type === 'bump') repaintArrow(a.k);
  }
  if (S.anims.length) busy = true;
  if (updateFollow(dt)) busy = true;
  if (S.particles.active) {
    S.particles.update(dt);
    busy = true;
  }
  if (S.won && !S.anims.length && !S.winTimer && $('win').classList.contains('hidden')) {
    S.winTimer = setTimeout(showWin, 200);
  }
  if (S.board && !S.loaded && !S.won && S.board.lost >= HEARTS && !S.anims.length && !S.follow && !anyOverlayOpen() && !S.heartsPending) {
    S.heartsPending = true;
    setTimeout(() => {
      S.heartsPending = false;
      showOutOfHearts();
    }, 350);
  }
  return busy;
}

function drawFx() {
  fx.setTransform(1, 0, 0, 1, 0, 0);
  fx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  if (S.particles.active) S.particles.draw(fx, S.dpr);
}

// ---------------------------------------------------------------------------
// Tools: restart and hint
// ---------------------------------------------------------------------------

// Restart costs a wheel spin (December 3, the same as Water Sort). It never
// costs a life: a life is only used by "Start again" when out of hearts.
async function doRestart() {
  if (S.won || !S.board || S.spinning || anyOverlayOpen()) return;
  if (remaining(S.board) === S.board.arrows.length && !S.board.mistakes) return;
  const now = performance.now();
  if (now - S.restartArmed > 2500) {
    S.restartArmed = now;
    showToast(S.loaded ? 'Tap Restart again to start this level over.' : 'Starting over costs a wheel spin. Tap Restart again to spin.', 2500);
    return;
  }
  S.restartArmed = -1e9;
  hideToast();
  if (!S.loaded) {
    S.spinning = true;
    try {
      await spinWheel({ title: 'Spin to start over', sub: 'Whatever you land on, the level starts over afterwards.' });
    } finally {
      S.spinning = false;
    }
    if (S.won) return;
  }
  beginBoard(S.def, createBoard(S.def));
}

// ---------------------------------------------------------------------------
// Hearts and lives
// ---------------------------------------------------------------------------

// Out of hearts: spin the wheel to keep going (up to CONTINUES times per
// level), or start the level again, which uses a life.
function showOutOfHearts() {
  if (!S.board || S.board.lost < HEARTS || anyOverlayOpen() || S.anims.length) return;
  const lives = readLives().lives;
  const spins = CONTINUES - (S.board.continued || 0);
  const canSpin = spins > 0;
  $('nohearts-text').textContent = canSpin
    ? `Spin the wheel to keep going with this board (${spins} ${spins === 1 ? 'spin' : 'spins'} left on this level), or start the level again, which uses one of your ${lives} ${lives === 1 ? 'life' : 'lives'}.`
    : `You have used all ${CONTINUES} spins on this level. Starting again uses one of your ${lives} ${lives === 1 ? 'life' : 'lives'}.`;
  $('nohearts-spin').classList.toggle('hidden', !canSpin);
  sfx.bump();
  show($('nohearts'));
}

async function continueWithWheel() {
  hide($('nohearts'));
  await spinWheel({ title: 'Spin to keep going', sub: 'Whatever you land on, you get your hearts back afterwards.' });
  S.board.continued = (S.board.continued || 0) + 1;
  S.board.lost = 0;
  updateLabels();
  saveProgress();
  kick();
}

// The level is lost: it uses a life, and starts again if there is one left.
function failLevel() {
  hide($('nohearts'));
  const p = loseLife();
  progress.current = null;
  save('cube', progress);
  if (p.lives <= 0) {
    beginBoard(S.def, createBoard(S.def));
    showOutOfLives();
  } else {
    beginBoard(S.def, createBoard(S.def));
    showToast(`Starting again. ${p.lives} ${p.lives === 1 ? 'life' : 'lives'} left.`, 2500);
  }
}

// Out of lives: wait for one to come back, or spin for one (3 a day).
let livesTimer = null;
function showOutOfLives() {
  const update = () => {
    const p = readLives();
    if (p.lives > 0) {
      clearInterval(livesTimer);
      hide($('nolives'));
      return;
    }
    $('nolives-timer').textContent = formatWait(msToNextLife(p));
    const spins = spinsLeft(p);
    $('nolives-spin').textContent = spins ? `Spin the wheel for a life (${spins} left today)` : 'No more spins today';
    $('nolives-spin').disabled = !spins;
  };
  clearInterval(livesTimer);
  livesTimer = setInterval(update, 1000);
  update();
  if (readLives().lives <= 0) show($('nolives'));
}

async function spinForLife() {
  if (!spinsLeft()) return;
  useDailySpin();
  hide($('nolives'));
  await spinWheel({ title: 'Spin for a life', sub: 'Whatever you land on, you get a life afterwards.' });
  gainLife();
  clearInterval(livesTimer);
  showToast('You got a life back!', 2000);
}

// Highlights an arrow that can leave right now. It prefers one that is
// already on screen, near the middle. If none is in view (for example when
// zoomed in on a big cube), it turns the cube to bring one into view.
async function doHint() {
  if (S.won || !S.board || S.spinning || anyOverlayOpen()) return;
  const free = freeArrows(S.board).filter((k) => !S.lifted.has(k));
  if (!free.length) return;
  if (!S.loaded) {
    if (hintsLeft() > 0) setHintsLeft(hintsLeft() - 1);
    else {
      // Out of hints: the first tap says when a free one comes back, and a
      // second tap spins the wheel for one.
      const now = performance.now();
      if (now - S.hintArmed > 2500) {
        S.hintArmed = now;
        showToast(`Out of hints. A free one comes back in ${nextHintWait()}. Tap Hint again to spin for one now.`, 2500);
        return;
      }
      S.hintArmed = -1e9;
      hideToast();
      S.spinning = true;
      try {
        await spinWheel({ title: 'Spin for a hint', sub: 'Whatever you land on, you get a hint afterwards.' });
      } finally {
        S.spinning = false;
      }
      if (S.won) return updateLabels();
    }
    updateLabels();
    saveProgress();
  }
  showHint(free);
}

function showHint(free) {
  pivot.updateMatrixWorld();
  camera.updateMatrixWorld();
  const q = pivot.quaternion;
  let best = -1;
  let bestScore = -Infinity;
  let fallback = free[0];
  let fallbackScore = -Infinity;
  for (const k of free) {
    const head = S.board.arrows[k].path.at(-1);
    const n = new THREE.Vector3(...DIRS[S.grid.face[head]]).applyQuaternion(q);
    const p = pivot.localToWorld(new THREE.Vector3(...S.grid.center[head]));
    const loose = n.z * 10 + p.z;
    if (loose > fallbackScore) {
      fallbackScore = loose;
      fallback = k;
    }
    if (n.z < 0.3) continue;
    const ndc = p.clone().project(camera);
    if (Math.abs(ndc.x) > 0.85 || Math.abs(ndc.y) > 0.75) continue;
    const score = n.z - Math.hypot(ndc.x, ndc.y);
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  if (best < 0) {
    best = fallback;
    const head = S.board.arrows[best].path.at(-1);
    const dir = new THREE.Vector3(...S.grid.center[head]).normalize().applyQuaternion(q);
    const delta = new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3(0, 0, 1));
    S.turn = { from: q.clone(), to: delta.multiply(q.clone()), t: 0, dur: 0.6 };
    S.spin = { x: 0, y: 0 };
  }
  S.glow.set(best, { kind: 'hint', until: performance.now() + 2200 });
  repaintArrow(best);
  setTimeout(() => {
    if (S.board && !S.board.removed[best] && !S.lifted.has(best)) repaintArrow(best);
    kick();
  }, 2250);
  sfx.select();
  kick();
}

// ---------------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------------

let toastTimer = null;
function showToast(text, ms = 3000) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(hideToast, ms);
}
function hideToast() {
  $('toast').classList.remove('show');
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
  $('win-sub').textContent =
    S.loaded ? 'Loaded board complete'
    : S.board.hard ? `Hard level ${S.def.level} complete!${S.earnedHint ? ' You earned a hint!' : ''}`
    : `Level ${S.def.level} complete${S.earnedHint ? '. You earned a hint!' : ''}`;
  $('next-btn').textContent = S.loaded ? `Back to level ${progress.level}` : `Level ${progress.level}`;
  show($('win'));
  S.particles.confetti(S.width, S.height, 1, [...ARROW_COLORS, LOOP_COLOR]);
  sfx.win();
  kick();
}

function nextLevel() {
  hide($('win'));
  if (reloadIfUpdatePending()) return;
  startLevel(progress.level);
}

function openSettings() {
  const st = getSettings();
  $('set-sound').checked = st.sound;
  $('set-haptics').checked = st.haptics;
  $('set-colors').checked = st.cubeColors;
  $('dev-easy').checked = !!st.cubeEasy;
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
  try {
    const board = deserialize($('dev-input').value);
    const def = {
      level: board.level,
      N: board.N,
      ...(board.voxels ? { shape: board.shape, voxels: board.voxels, k: board.k } : {}),
      arrows: board.arrows.map((a) => ({ path: [...a.path], color: a.color, loop: a.loop })),
    };
    S.loaded = true;
    hide($('settings'));
    beginBoard(def, board);
    $('dev-status').textContent = '';
  } catch (e) {
    $('dev-status').textContent = e.message;
  }
}

async function devCopyBoard() {
  const text = serialize(S.board);
  $('dev-input').value = text;
  try {
    await navigator.clipboard.writeText(text);
    $('dev-status').textContent = 'Copied the board to the clipboard.';
  } catch (e) {
    $('dev-status').textContent = 'The board is in the box above. Select it and copy.';
  }
}

// Developer: switch the easy (untangled) levels on or off, and restart.
function devToggleEasy(on) {
  setSetting('cubeEasy', on);
  progress.current = null;
  save('cube', progress);
  hide($('settings'));
  startLevel(progress.level);
}

// Developer: refill lives, spins and hearts.
function devRefill() {
  refillAll();
  if (S.board) {
    S.board.lost = 0;
    S.board.continued = 0;
    updateLabels();
    saveProgress();
  }
  hide($('nolives'));
  hide($('nohearts'));
  $('dev-status').textContent = 'Lives, spins and hearts refilled.';
}

// Developer: scramble the Drive folder link with the passphrase, for
// rewards-config.js. The result is shown in the board box above to copy.
async function devScramble() {
  const link = $('dev-link').value.trim();
  const pass = $('dev-pass').value;
  if (!link || !pass) {
    $('dev-status').textContent = 'Fill in the folder link and the passphrase first.';
    return;
  }
  const text = await scramble(folderIdFrom(link), pass);
  $('dev-input').value = text;
  $('dev-status').textContent = 'Scrambled. Copy the text in the box above and send it to Claude.';
}

// Developer: clear every arrow except the yellow ones (or every arrow,
// with all = true), instantly, so testing does not take all day.
function devClearToYellow(all = false) {
  if (document.activeElement) document.activeElement.blur();
  for (;;) {
    const free = freeArrows(S.board).filter((k) => (all || !S.board.arrows[k].loop) && !S.lifted.has(k));
    if (!free.length) break;
    for (const k of free) tapArrow(S.board, k);
  }
  repaintAll();
  updateLabels();
  if (isCleared(S.board)) onCleared();
  saveProgress();
  hide($('settings'));
  kick();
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
  save('cube', progress);
  hide($('settings'));
  startLevel(n);
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

function onClick(el, fn) {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    unlockAudio();
    fn(e);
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
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveProgress();
  });

  onClick($('restart-btn'), doRestart);
  onClick($('hint-btn'), doHint);
  onClick($('next-btn'), nextLevel);
  onClick($('intro-ok'), closeIntro);
  onClick($('settings-btn'), openSettings);
  onClick($('settings-done'), () => hide($('settings')));
  $('settings').addEventListener('click', (e) => {
    if (e.target === $('settings')) hide($('settings'));
  });
  $('set-sound').addEventListener('change', (e) => setSetting('sound', e.target.checked));
  $('set-haptics').addEventListener('change', (e) => {
    setSetting('haptics', e.target.checked);
    if (e.target.checked) haptic('light');
  });
  $('set-colors').addEventListener('change', (e) => {
    setSetting('cubeColors', e.target.checked);
    repaintAll();
    kick();
  });
  $('version').addEventListener('click', onVersionTap);
  onClick($('dev-load'), devLoadBoard);
  onClick($('dev-copy'), devCopyBoard);
  onClick($('dev-go'), devGoToLevel);
  onClick($('dev-clear'), () => devClearToYellow(false));
  onClick($('dev-refill'), devRefill);
  onClick($('dev-wheel'), () => {
    hide($('settings'));
    spinWheel({ title: 'Test spin', sub: 'For testing: nothing is used up.', land: $('dev-slice').value, dev: true });
  });
  onClick($('dev-reward'), () => {
    hide($('settings'));
    spinWheel({ title: 'Test spin', sub: '', land: $('dev-slice').value, skip: true, dev: true });
  });
  onClick($('dev-scramble'), devScramble);
  onClick($('dev-drive'), async () => {
    $('dev-status').textContent = 'Checking\u2026';
    $('dev-status').textContent = await checkDrive();
  });
  onClick($('nohearts-spin'), continueWithWheel);
  onClick($('nohearts-retry'), failLevel);
  onClick($('nolives-spin'), spinForLife);
  onClick($('dev-finish'), () => devClearToYellow(true));
  $('dev-easy').addEventListener('change', (e) => devToggleEasy(e.target.checked));

  initFeedback({
    button: $('feedback-btn'),
    getContext: () => ({
      game: 'cube',
      level: S.loaded ? `loaded (progress ${progress.level})` : S.def ? String(S.def.level) : String(progress.level),
      state: S.board ? serialize(S.board) : '',
    }),
  });
  registerSW();
  trackPlayTime('cube');
  // Free hints come back over time, so the Hint label is refreshed now and
  // then, and whenever the app comes back to the front.
  setInterval(() => S.board && updateLabels(), 30000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && S.board && updateLabels());
  startLevel(progress.level);

  // A small hook for automated testing in a desktop browser.
  window.__cube = { S, progress, camera, pivot, renderer, onTap, startLevel, doHint, doRestart, freeArrows, exitRoute, kick, fitCamera, pickArrow };
}

init();
