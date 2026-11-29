// Builds Arrow Cube levels in the background, away from the screen, so the
// game never freezes while a big level is being made. game.js sends
// { id, level, easy } and gets back { id, def } (or { id, error }).
import { generateLevel } from './logic.js';

self.onmessage = (e) => {
  const { id, level, easy } = e.data;
  try {
    self.postMessage({ id, def: generateLevel(level, { easy }) });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message ? err.message : err) });
  }
};
