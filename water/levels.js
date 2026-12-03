// Which board each Water Sort level uses.
//
// Since December 3, levels come from a fixed, ordered list
// (water/level-list.js, made by tests/build-water-levels.mjs). Every board
// in it was scored for difficulty and placed on a sawtooth: difficulty
// climbs through each run of ten levels to a labelled Hard level on every
// tenth level, then drops back. Past the end of the list, levels are made on
// the spot by the generator in logic.js.

import { generateLevel, CAPACITY } from './logic.js';
import { LIST } from './level-list.js';

export const LIST_LENGTH = LIST.length;

// Hard levels are every tenth level of the list.
export const isHardLevel = (level) => level % 10 === 0 && level <= LIST.length;

// The board for a level. `score` is its difficulty score (trial and error),
// when the level comes from the list.
export function getLevel(level) {
  const line = LIST[level - 1];
  if (!line) return generateLevel(level);
  const [b, s, c, n, h, f, score] = line.split('|');
  const bottles = b.split(',');
  return {
    level,
    cap: CAPACITY,
    bottles,
    stone: [...s].map(Number),
    curtain: [...c].map((x) => (x === '-' ? -1 : Number(x))),
    curtains: n ? n.split(',').map((x) => ({ need: Number(x) })) : [],
    hidden: bottles.map((x) => (h === '1' ? Math.max(0, x.length - 1) : 0)),
    features: f ? f.split('+') : [],
    score: Number(score),
    hard: isHardLevel(level),
  };
}
