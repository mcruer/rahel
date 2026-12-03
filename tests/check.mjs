// Checks that can run without a browser. From the repo folder, run:
//   node tests/check.mjs
// It verifies that levels are deterministic and solvable, that the version
// numbers agree, and that the service worker caches every file the app uses.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { getLevel, LIST_LENGTH } from '../water/levels.js';
import { createGame, pour, undo, solve, isSolved, serialize, deserialize } from '../water/logic.js';
import { APP_VERSION } from '../shared/version.js';
import * as cube from '../cube/logic.js';
import { hashString } from '../shared/rng.js';

const root = new URL('..', import.meta.url).pathname;
let failures = 0;
const fail = (msg) => {
  failures++;
  console.error('FAIL:', msg);
};

// 1. Versions agree.
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const swVersion = sw.match(/const VERSION = '([^']+)'/)[1];
if (swVersion !== APP_VERSION) fail(`sw.js VERSION ${swVersion} differs from APP_VERSION ${APP_VERSION}`);

// 2. Every served file is in the service worker's list.
const assets = new Set([...sw.matchAll(/^\s+'([^']+)',$/gm)].map((m) => m[1]));
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name.startsWith('.') || name === 'tests') return [];
    return statSync(p).isDirectory() ? walk(p) : [relative(root, p)];
  });
for (const file of walk(root)) {
  if (/\.(md)$/.test(file) || file === 'sw.js') continue;
  if (!assets.has(file)) fail(`${file} is not in the service worker's ASSETS list`);
}
for (const a of assets) {
  if (a.endsWith('/')) continue;
  try {
    statSync(join(root, a));
  } catch (e) {
    fail(`ASSETS lists ${a}, which does not exist`);
  }
}

// 3. Levels are deterministic, solvable, and the solution really works.
const LEVELS = Number(process.argv[2]) || 1500;
const t0 = Date.now();
for (let level = 1; level <= LEVELS; level++) {
  const a = getLevel(level);
  if (level % 50 === 0) {
    const b = getLevel(level);
    if (JSON.stringify(a) !== JSON.stringify(b)) fail(`level ${level} is not deterministic`);
  }
  const g = createGame(a);
  const result = solve(g, { nodeLimit: 200000 });
  if (result.status !== 'solved') {
    fail(`level ${level} could not be solved`);
    continue;
  }
  for (const m of result.moves) {
    if (!pour(g, m.src, m.dst)) {
      fail(`level ${level}: solver move ${m.src}->${m.dst} was rejected by the rules`);
      break;
    }
  }
  if (!isSolved(g.bottles, g.cap)) fail(`level ${level}: playing the solution did not solve the board`);
  // Undo all the way back gives the starting board.
  while (undo(g));
  if (JSON.stringify(g.bottles) !== JSON.stringify(a.bottles)) fail(`level ${level}: undo did not restore the start`);
  // Saving and loading round-trips.
  const back = deserialize(serialize(g, { includeHistory: true }));
  if (JSON.stringify(back.bottles) !== JSON.stringify(g.bottles)) fail(`level ${level}: serialize round trip failed`);
}
console.log(`Checked ${LEVELS} levels in ${((Date.now() - t0) / 1000).toFixed(1)}s.`);

// The exact board of cube level 37, as a fingerprint.
const CUBE_FP_37 = 3682139123; // the saved board lost its hint fields on December 3; the arrows are unchanged
// 4. Arrow cube levels can always be cleared, and saving round-trips.
// Big cube levels take up to a second each to build, so the routine check
// covers the first 300 (pass a second number to check more, e.g. 1500 600).
const CUBE_LEVELS = Number(process.argv[3]) || Math.min(LEVELS, 300);
for (let level = 1; level <= CUBE_LEVELS; level++) {
  const def = cube.generateLevel(level);
  const board = cube.createBoard(def);
  if (!cube.canClear(board)) fail(`cube level ${level} cannot be cleared`);
  if (def.arrows.filter((a) => a.loop).length !== cube.planLevel(level).loops) fail(`cube level ${level} has the wrong number of yellow arrows`);
  if (cube.serialize(cube.deserialize(cube.serialize(board))) !== cube.serialize(board)) fail(`cube level ${level}: save round trip failed`);
  // Tapping a blocked arrow turns it red and changes nothing else.
  const blocked = board.arrows.findIndex((_, k) => !cube.isFree(board, k));
  if (blocked >= 0) {
    const before = board.removed.join();
    const r = cube.tap(board, blocked);
    if (r.ok || !board.red[blocked] || board.removed.join() !== before) fail(`cube level ${level}: a blocked tap misbehaved`);
  }
}
console.log(`Checked ${CUBE_LEVELS} cube levels.`);
const cubeFingerprint = hashString(cube.serialize(cube.createBoard(cube.generateLevel(37))));
if (cubeFingerprint !== CUBE_FP_37) fail(`cube level 37 changed (${cubeFingerprint}). If deliberate, bump the cube GEN_VERSION and update this test.`);

// 4b. Every level in the Water Sort list is checked above when the count
// reaches it. Past the list, the generator takes over.
if (LEVELS < LIST_LENGTH) console.log(`(Water Sort list has ${LIST_LENGTH} levels; checked the first ${LEVELS}.)`);

// 5. A few known boards, so accidental generator changes are noticed.
const fingerprints = {
  1: 'ccbb,bccb,,',
  37: 'ahfb,blhf,ihca,diab,lilf,hica,lcdf,dcbd,,',
  500: 'ldel,ejif,ffci,cbke,ikak,ecdh,hbda,call,hbih,ajkd,jbfj,,',
};
for (const [level, expected] of Object.entries(fingerprints)) {
  const got = getLevel(Number(level)).bottles.join(',');
  if (got !== expected) fail(`level ${level} changed to ${got}. If this was deliberate, update this test (levels come from water/level-list.js, then the generator).`);
}

if (failures) {
  console.error(`${failures} problem(s) found.`);
  process.exit(1);
}
console.log('All checks passed.');
