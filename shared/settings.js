// Player settings shared by all games (sound, vibration, colour symbols).
import { load, save } from './storage.js';

const DEFAULTS = { sound: true, haptics: true, symbols: false };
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
