// Works out a board's difficulty score in the background, so the game never
// pauses for it (developer tools: "Show difficulty").
import { scoreBoard } from './difficulty.js';

self.onmessage = (e) => {
  const { id, def, seed } = e.data;
  let score = null;
  try {
    score = scoreBoard(def, seed);
  } catch (err) {
    score = null;
  }
  self.postMessage({ id, score });
};
