// Player settings shared by all games (sound, vibration, colour symbols).
import { load, save } from './storage.js';

// cubeColors: arrow cube arrows in many colours (true) or black (false).
const DEFAULTS = { sound: true, haptics: true, symbols: false, cubeColors: false };
let cache = null;
const listeners = new Set();

export function getSettings() {
  if (!cache) {
    const stored = load('settings', {});
    cache = { ...DEFAULTS, ...(typeof stored === 'object' ? stored : {}) };
  }
  return cache;
}

export function setSetting(key, value) {
  getSettings()[key] = value;
  save('settings', cache);
  listeners.forEach((fn) => fn(key, value));
}

export function onSettingChange(fn) {
  listeners.add(fn);
}
