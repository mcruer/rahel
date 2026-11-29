// Arrow cube: the game screen. Draws the cube with three.js, turns it when
// Rahel drags, and handles taps, animations, sounds and menus.
//
// Arrows at rest are painted onto the six face pictures (textures). When an
// arrow moves, it is lifted off the picture and drawn as a 3D ribbon that
// slides along its path, over edges if needed, and off into the air.

import * as THREE from '../vendor/three/three.module.min.js';
import {
  makeGrid,
  generateLevel,
  createBoard,
  tap as tapArrow,
  isCleared,
  freeArrows,
  remaining,
  pathAhead,
  rayCells,
  stepDir,
  serialize,
  deserialize,
  DIRS,
  FACE_AXES,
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

const $ = (id) => document.getElementById(id);
const canvas = $('cube-canvas');
const fxCanvas = $('fx');
const fx = fxCanvas.getContext('2d');

// Face picture size in pixels. Big cubes get sharper pictures (see buildCube).
let TEX = 1024;
const WIDTH = 0.3; // arrow thickness, in cells
const HEAD_LEN = 0.44;
const HEAD_HALF = 0.36;
const LIFT = 0.04; // how far a moving arrow floats above the surface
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
  lifted: new Set(), // arrows drawn as moving ribbons instead of on the faces
  glow: new Map(), // arrow -> { kind: 'hint' | 'hit', until }
  anims: [],
  faceArrows: [], // for each face, the arrows that touch it
  pointers: new Map(),
  gesture: null,
  pinch: null,
  spin: { x: 0, y: 0 },
  zoom: 1,
  maxZoom: 3,
  turn: null, // an automatic turn of the cube, used by Hint
  radius: 1,
  won: false,
  winTimer: null,
  restartArmed: -1e9,
  tutorial: false,
  particles: new Particles(),
  width: 0,
  height: 0,
  dpr: 1,
};

function loadProgress() {
  const p = load('cube', {});
  const level = Number.isInteger(p.level) && p.level >= 1 ? p.level : 1;
  return { level, current: typeof p.current === 'string' ? p.current : null, seen: p.seen && typeof p.seen === 'object' ? p.seen : {} };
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

const faceCanvases = [];
const faceTextures = [];
const faceMaterials = [];
for (let f = 0; f < 6; f++) {
  const c = document.createElement('canvas');
  c.width = TEX;
  c.height = TEX;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  faceCanvases.push(c);
  faceTextures.push(t);
  faceMaterials.push(new THREE.MeshLambertMaterial({ map: t }));
}
let cubeMesh = null;

// ---------------------------------------------------------------------------
// Geometry of arrows on the surface
// ---------------------------------------------------------------------------

function faceOf(p) {
  const N = S.grid.N;
  for (let f = 0; f < 6; f++) if (Math.abs(dot(p, DIRS[f]) - N / 2) < 1e-6) return f;
  return -1;
}
function onFace(p, f) {
  return Math.abs(dot(p, DIRS[f]) - S.grid.N / 2) < 1e-6;
}

// Turns a list of cells into points along the surface, adding a point on
// the edge wherever two neighbouring cells are on different faces.
function cellsToPoints(cells, startPrev = -1) {
  const g = S.grid;
  const out = [];
  let prev = startPrev;
  for (const c of cells) {
    if (prev >= 0 && g.face[prev] !== g.face[c]) {
      const d = stepDir(g, prev, c);
      out.push({ p: add(g.center[prev], DIRS[d], 0.5), n: norm(add(DIRS[g.face[prev]], DIRS[g.face[c]])) });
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
  let ahead = pathAhead(g, head, a.dir, a.loop);
  if (a.loop) ahead = [...ahead, head, ...rayCells(g, head, a.dir)];
  const pts = body.concat(cellsToPoints(ahead, head));
  const last = ahead.length ? ahead[ahead.length - 1] : head;
  const n = DIRS[g.face[head]];
  const edge = add(g.center[last], DIRS[a.dir], 0.5);
  pts.push({ p: edge, n });
  const bodyLen = pathLength(body);
  pts.push({ p: add(edge, DIRS[a.dir], bodyLen + 7), n });
  return { pts, bodyLen, cum: cumulative(pts) };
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

// Builds a flat ribbon with an arrow head, floating just above the surface.
function ribbonGeometry(pts) {
  const pos = [];
  const nor = [];
  const idx = [];
  const P = pts.map((q) => add(q.p, q.n, LIFT));
  const segs = [];
  for (let i = 1; i < P.length; i++) segs.push(norm(sub(P[i], P[i - 1])));
  for (let i = 0; i < P.length; i++) {
    const n = pts[i].n;
    const tPrev = segs[Math.max(0, i - 1)];
    const tNext = segs[Math.min(segs.length - 1, i)];
    const s1 = norm(cross(n, tPrev));
    const s2 = norm(cross(n, tNext));
    const m = norm(add(s1, s2));
    const scale = (WIDTH / 2) / Math.max(0.35, dot(m, s1));
    pos.push(...add(P[i], m, scale), ...add(P[i], m, -scale));
    nor.push(...n, ...n);
    if (i > 0) {
      const a = (i - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  // Arrow head
  const end = P[P.length - 1];
  const t = segs[segs.length - 1];
  const n = pts[pts.length - 1].n;
  const side = norm(cross(n, t));
  const base = pos.length / 3;
  pos.push(...add(end, side, HEAD_HALF), ...add(end, side, -HEAD_HALF), ...add(end, t, HEAD_LEN));
  nor.push(...n, ...n, ...n);
  idx.push(base, base + 1, base + 2);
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

function arrowColor(k) {
  const a = S.board.arrows[k];
  if (S.board.red[k]) return RED;
  return a.loop ? LOOP_COLOR : normalColor(a);
}

// ---------------------------------------------------------------------------
// Face pictures
// ---------------------------------------------------------------------------

function to2D(f, p) {
  const N = S.grid.N;
  const u = DIRS[FACE_AXES[f].u];
  const v = DIRS[FACE_AXES[f].v];
  const cell = TEX / N;
  return [(dot(p, u) + N / 2) * cell, (N / 2 - dot(p, v)) * cell];
}

function paintFace(f) {
  const g = faceCanvases[f].getContext('2d');
  const N = S.grid.N;
  const cell = TEX / N;
  g.fillStyle = FACE_COLOR;
  g.fillRect(0, 0, TEX, TEX);
  // Soft dots where arrows could be, and a faint frame so edges read well.
  g.fillStyle = 'rgba(120,100,80,0.13)';
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      g.beginPath();
      g.arc((i + 0.5) * cell, (j + 0.5) * cell, Math.max(2, cell * 0.06), 0, Math.PI * 2);
      g.fill();
    }
  g.strokeStyle = 'rgba(120,100,80,0.25)';
  g.lineWidth = 6;
  g.strokeRect(0, 0, TEX, TEX);

  const now = performance.now();
  for (const k of S.faceArrows[f]) {
    if (S.board.removed[k] || S.lifted.has(k)) continue;
    const a = S.board.arrows[k];
    const pts = cellsToPoints(a.path);
    // Split into runs of points that lie on this face.
    const runs = [];
    let run = [];
    for (const q of pts) {
      if (onFace(q.p, f)) run.push(to2D(f, q.p));
      else {
        if (run.length > 1) runs.push(run);
        run = [];
      }
    }
    if (run.length > 1) runs.push(run);
    const head = a.path[a.path.length - 1];
    const headHere = S.grid.face[head] === f;
    const glow = S.glow.get(k);
    const color = arrowColor(k);
    const drawShape = (width, style) => {
      g.strokeStyle = style;
      g.fillStyle = style;
      g.lineWidth = width;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const r of runs) {
        g.beginPath();
        r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
      }
      if (headHere) {
        const [hx, hy] = to2D(f, S.grid.center[head]);
        const d = DIRS[a.dir];
        const u = DIRS[FACE_AXES[f].u];
        const v = DIRS[FACE_AXES[f].v];
        const tx = dot(d, u);
        const ty = -dot(d, v);
        const grow = (width - WIDTH * cell) / 2;
        const half = HEAD_HALF * cell + grow;
        const tip = HEAD_LEN * cell + grow;
        g.beginPath();
        g.moveTo(hx + tx * tip, hy + ty * tip);
        g.lineTo(hx - ty * half - tx * grow, hy + tx * half - ty * grow);
        g.lineTo(hx + ty * half - tx * grow, hy - tx * half - ty * grow);
        g.closePath();
        g.fill();
        if (grow > 0) g.stroke();
      }
    };
    if (glow && glow.until > now) {
      drawShape(WIDTH * cell * 2.6, glow.kind === 'hint' ? 'rgba(255,196,0,0.55)' : 'rgba(255,45,75,0.35)');
    }
    if (a.loop && !S.board.red[k]) drawShape(WIDTH * cell + 8, '#a87a00');
    drawShape(WIDTH * cell, color);
  }
  faceTextures[f].needsUpdate = true;
}

function facesOfArrow(k) {
  const fs = new Set();
  for (const c of S.board.arrows[k].path) fs.add(S.grid.face[c]);
  return fs;
}

function repaintArrow(k) {
  for (const f of facesOfArrow(k)) paintFace(f);
}

// ---------------------------------------------------------------------------
// Building a level on screen
// ---------------------------------------------------------------------------

function buildCube() {
  if (cubeMesh) {
    pivot.remove(cubeMesh);
    cubeMesh.geometry.dispose();
  }
  const N = S.grid.N;
  // 1536 pixels keeps 20×20 faces crisp without using too much memory.
  const size = N <= 12 ? 1024 : 1536;
  if (size !== TEX) {
    TEX = size;
    for (let f = 0; f < 6; f++) {
      faceCanvases[f].width = TEX;
      faceCanvases[f].height = TEX;
      faceTextures[f].dispose();
    }
  }
  cubeMesh = new THREE.Mesh(new THREE.BoxGeometry(N, N, N), faceMaterials);
  pivot.add(cubeMesh);
  S.radius = (N * Math.sqrt(3)) / 2;
  S.faceArrows = [[], [], [], [], [], []];
  S.board.arrows.forEach((_, k) => {
    for (const f of facesOfArrow(k)) S.faceArrows[f].push(k);
  });
  for (let f = 0; f < 6; f++) paintFace(f);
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

function startLevel(level) {
  const def = generateLevel(level);
  let board = null;
  if (progress.current) {
    try {
      const saved = deserialize(progress.current);
      if (saved.level === level && saved.gen === GEN_VERSION && saved.arrows.length === def.arrows.length) board = saved;
    } catch (e) {
      board = null;
    }
  }
  S.loaded = false;
  beginBoard(def, board || createBoard(def));
}

function beginBoard(def, board) {
  clearTimeout(S.winTimer);
  S.winTimer = null;
  for (const a of S.anims) disposeAnim(a);
  S.anims = [];
  S.def = def;
  S.board = board;
  S.grid = makeGrid(board.N);
  S.lifted.clear();
  S.glow.clear();
  S.won = false;
  // Every cube starts showing the whole cube. Bigger cubes allow a deeper
  // pinch zoom, so their small arrows can be brought up close.
  S.zoom = 1;
  S.maxZoom = Math.max(3, (1 + Math.max(0, board.N - 5) * 0.09) * 2.2);
  S.turn = null;
  S.spin = { x: 0, y: 0 };
  S.particles.clear();
  hide($('win'));
  hideToast();
  buildCube();
  pivot.quaternion.setFromEuler(new THREE.Euler(0.52, -0.72, 0, 'XYZ'));
  fitCamera();
  updateLabels();
  saveProgress();
  S.tutorial = def.level <= 2 && !S.loaded && remaining(board) === board.arrows.length;
  if (S.tutorial) showToast('Tap an arrow to send it off the cube. Drag to turn the cube.', 0);
  maybeShowIntro();
  kick();
}

function updateLabels() {
  $('level-label').textContent = S.loaded ? 'Loaded board' : `Level ${S.def.level}`;
  const left = remaining(S.board);
  $('arrows-left').textContent = left === 1 ? '1 arrow left' : `${left} arrows left`;
}

function maybeShowIntro() {
  if (S.loaded || progress.seen.loop) return;
  if (!S.board.arrows.some((a) => a.loop)) return;
  show($('intro'));
}

function closeIntro() {
  progress.seen.loop = true;
  save('cube', progress);
  hide($('intro'));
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
  S.turn = null;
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

// Finds the arrow under a tap: the cell that was hit, or failing that the
// nearest arrow cell around it on the same face.
function pickArrow(x, y) {
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(cubeMesh, false)[0];
  if (!hit || !hit.uv || !hit.face) return -1;
  const f = hit.face.materialIndex;
  const N = S.grid.N;
  const ux = hit.uv.x * N;
  const vy = hit.uv.y * N;
  let best = -1;
  let bestD = 0.85;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const i = Math.floor(ux) + di;
      const j = Math.floor(vy) + dj;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const k = S.board.owner[S.grid.id(f, i, j)];
      if (k < 0) continue;
      const d = Math.hypot(ux - (i + 0.5), vy - (j + 0.5));
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
  return best;
}

function onTap(x, y) {
  if (S.won) return;
  const k = pickArrow(x, y);
  if (k < 0 || S.lifted.has(k)) return;
  const res = tapArrow(S.board, k);
  if (!res) return;
  const route = exitRoute(k);
  if (res.ok) {
    sfx.whoosh(1 - remaining(S.board) / S.board.arrows.length);
    haptic('light');
    startAnim({ type: 'fly', k, route, t: 0 });
    if (S.tutorial) {
      S.tutorial = false;
      hideToast();
    }
    updateLabels();
    if (isCleared(S.board)) onCleared();
  } else {
    haptic('double');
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
    const forward = 0.05 + 0.035 * reach;
    startAnim({ type: 'bump', k, route, t: 0, reach, forward, dur: forward + 0.24, blocker: res.blocker, knocked: false });
  }
  saveProgress();
  kick();
}

function onCleared() {
  S.won = true;
  if (!S.loaded && S.def.level === progress.level) progress.level = S.def.level + 1;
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
  a.mesh = new THREE.Mesh(ribbonGeometry(routeSlice(a.route, 0, a.route.bodyLen)), a.material);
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

function stepAnim(a, dt) {
  a.t += dt;
  const { route } = a;
  let offset;
  let done = false;
  if (a.type === 'fly') {
    const end = route.cum[route.cum.length - 1] - route.bodyLen;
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
      if (!a.knocked) {
        a.knocked = true;
        sfx.knock();
        a.material.color.set(RED);
        S.glow.set(a.blocker, { kind: 'hit', until: performance.now() + 450 });
        repaintArrow(a.blocker);
        setTimeout(() => {
          if (S.board && !S.board.removed[a.blocker] && !S.lifted.has(a.blocker)) repaintArrow(a.blocker);
          kick();
        }, 470);
      }
      const p = Math.min(1, (a.t - a.forward) / (a.dur - a.forward));
      offset = a.reach * Math.pow(1 - p, 3);
    }
    if (a.t >= a.dur) done = true;
  }
  if (done) return true;
  a.mesh.geometry.dispose();
  a.mesh.geometry = ribbonGeometry(routeSlice(route, offset, offset + route.bodyLen));
  return false;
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
  if (S.particles.active) {
    S.particles.update(dt);
    busy = true;
  }
  if (S.won && !S.anims.length && !S.winTimer && $('win').classList.contains('hidden')) {
    S.winTimer = setTimeout(showWin, 200);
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

function doRestart() {
  if (S.won) return;
  if (remaining(S.board) === S.board.arrows.length && !S.board.mistakes) return;
  const now = performance.now();
  if (now - S.restartArmed > 2500) {
    S.restartArmed = now;
    showToast('Tap Restart again to start this level over.', 2500);
    return;
  }
  S.restartArmed = -1e9;
  hideToast();
  beginBoard(S.def, createBoard(S.def));
}

// Highlights an arrow that can leave right now. It prefers one that is
// already on screen, near the middle. If none is in view (for example when
// zoomed in on a big cube), it turns the cube to bring one into view.
function doHint() {
  if (S.won) return;
  const free = freeArrows(S.board).filter((k) => !S.lifted.has(k));
  if (!free.length) return;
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
  return document.querySelector('.overlay:not(.hidden), .sheet-backdrop:not(.hidden)') !== null;
}

function showWin() {
  S.winTimer = null;
  if (!S.won) return;
  hideToast();
  $('win-title').textContent = CHEERS[Math.floor(Math.random() * CHEERS.length)];
  $('win-sub').textContent = S.loaded ? 'Loaded board complete' : `Level ${S.def.level} complete`;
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
  try {
    const board = deserialize($('dev-input').value);
    const def = { level: board.level, N: board.N, arrows: board.arrows.map((a) => ({ path: [...a.path], color: a.color, loop: a.loop })) };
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

function devGoToLevel() {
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
    for (let f = 0; f < 6; f++) paintFace(f);
    kick();
  });
  $('version').addEventListener('click', onVersionTap);
  onClick($('dev-load'), devLoadBoard);
  onClick($('dev-copy'), devCopyBoard);
  onClick($('dev-go'), devGoToLevel);

  initFeedback({
    button: $('feedback-btn'),
    getContext: () => ({
      game: 'cube',
      level: S.loaded ? `loaded (progress ${progress.level})` : String(S.def.level),
      state: S.board ? serialize(S.board) : '',
    }),
  });
  registerSW();
  startLevel(progress.level);

  // A small hook for automated testing in a desktop browser.
  window.__cube = { S, progress, camera, pivot, renderer, onTap, startLevel, doHint, doRestart, freeArrows, exitRoute, kick, fitCamera, pickArrow };
}

init();
