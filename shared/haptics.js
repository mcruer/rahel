// Haptic feedback. iOS Safari has no vibration API, but since iOS 18 a tap on
// a hidden "switch" checkbox produces a light tick. Browsers with
// navigator.vibrate (Android) use that instead. This only works while handling
// a real tap, so call it from a pointerup or click handler.
import { getSettings } from './settings.js';

export function haptic(kind = 'light') {
  if (!getSettings().haptics) return;
  try {
    if (typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'heavy' ? 25 : kind === 'double' ? [10, 60, 10] : 10);
      return;
    }
    tick();
    if (kind === 'double') setTimeout(tick, 90);
  } catch (e) {
    /* haptics are a nice-to-have */
  }
}

function tick() {
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.appendChild(input);
  document.head.appendChild(label);
  label.click();
  document.head.removeChild(label);
}
