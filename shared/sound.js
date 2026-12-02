// Sound effects, synthesised on the fly with the Web Audio API, so there are
// no audio files to download or copy. iOS only allows audio after the first
// tap, so the game calls unlockAudio() from its touch handler.
import { getSettings } from './settings.js';

let ctx = null;
let master = null;
let noiseBuffer = null;

export function unlockAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
      // A short buffer of white noise, reused for splashes and cracks.
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') ctx.resume();
  } catch (e) {
    ctx = null;
  }
}

function ready() {
  return ctx && getSettings().sound && ctx.state === 'running';
}

function tone({ freq, to = null, type = 'sine', dur = 0.15, vol = 0.25, at = 0, attack = 0.006 }) {
  const t0 = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise({ dur = 0.2, vol = 0.2, freq = 1200, to = null, q = 1, at = 0, type = 'bandpass' }) {
  const t0 = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t0);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.05);
}

function play(fn) {
  try {
    if (ready()) fn();
  } catch (e) {
    /* sound is a nice-to-have */
  }
}

export const sfx = {
  select: () => play(() => tone({ freq: 660, to: 880, dur: 0.07, vol: 0.12, type: 'triangle' })),
  deselect: () => play(() => tone({ freq: 700, to: 520, dur: 0.07, vol: 0.09, type: 'triangle' })),
  bump: () => play(() => tone({ freq: 190, to: 140, dur: 0.12, vol: 0.18, type: 'sine' })),
  // A run of little bubbles whose pitch rises as the target bottle fills.
  pour(seconds, fillFrom, fillTo) {
    play(() => {
      const count = Math.max(3, Math.round(seconds / 0.075));
      for (let i = 0; i < count; i++) {
        const p = i / count;
        const fill = fillFrom + (fillTo - fillFrom) * p;
        const f = 260 + fill * 520 + Math.random() * 90;
        tone({ freq: f, to: f * 1.7, dur: 0.06, vol: 0.07 + Math.random() * 0.04, at: i * (seconds / count) });
      }
      noise({ dur: seconds, vol: 0.035, freq: 900, to: 1600, q: 0.8 });
    });
  },
  complete: () =>
    play(() => {
      [784, 988, 1319].forEach((f, i) => tone({ freq: f, dur: 0.35, vol: 0.13, type: 'triangle', at: i * 0.07 }));
      tone({ freq: 2637, dur: 0.5, vol: 0.04, at: 0.21 });
    }),
  win: () =>
    play(() => {
      [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone({ freq: f, dur: 0.45, vol: 0.12, type: 'triangle', at: i * 0.09 }));
      [1047, 1319, 1568].forEach((f) => tone({ freq: f, dur: 1.1, vol: 0.06, at: 0.6 }));
    }),
  crack: () =>
    play(() => {
      noise({ dur: 0.12, vol: 0.3, freq: 2500, q: 3 });
      tone({ freq: 120, to: 80, dur: 0.1, vol: 0.12 });
    }),
  shatter: () =>
    play(() => {
      noise({ dur: 0.45, vol: 0.35, freq: 3000, to: 600, q: 1.5 });
      noise({ dur: 0.2, vol: 0.3, freq: 300, q: 1, type: 'lowpass' });
      tone({ freq: 90, to: 50, dur: 0.25, vol: 0.2 });
    }),
  curtain: () => play(() => noise({ dur: 0.6, vol: 0.18, freq: 400, to: 2400, q: 0.7 })),
  reveal: () => play(() => tone({ freq: 1200, to: 1600, dur: 0.12, vol: 0.06, type: 'sine' })),
  undo: () => play(() => tone({ freq: 520, to: 390, dur: 0.09, vol: 0.1, type: 'triangle' })),
  // Arrow cube: a block flies away. The pitch climbs as the cube empties.
  whoosh(progress = 0) {
    play(() => {
      noise({ dur: 0.32, vol: 0.16, freq: 500, to: 3200, q: 0.9 });
      const f = 420 + progress * 500;
      tone({ freq: f, to: f * 1.9, dur: 0.16, vol: 0.09, type: 'triangle' });
    });
  },
  // Reward wheel: a click as the pointer passes each slice.
  tick: () => play(() => tone({ freq: 1800, to: 1200, dur: 0.03, vol: 0.08, type: 'square' })),
  // Reward wheel: landing on something nice.
  prize: () =>
    play(() => {
      [659, 880, 1109, 1319].forEach((f, i) => tone({ freq: f, dur: 0.4, vol: 0.12, type: 'triangle', at: i * 0.08 }));
    }),
  // Reward wheel: landing on "yucky stuff". A sad trombone-ish slide down,
  // then a deflating whistle. (Our own sound, made from scratch.)
  womp: () =>
    play(() => {
      const notes = [392, 370, 349];
      notes.forEach((f, i) => tone({ freq: f, to: f * 0.97, dur: 0.38, vol: 0.16, type: 'sawtooth', at: i * 0.42, attack: 0.03 }));
      tone({ freq: 330, to: 196, dur: 1.1, vol: 0.16, type: 'sawtooth', at: 1.26, attack: 0.03 });
      noise({ dur: 0.9, vol: 0.08, freq: 2400, to: 300, q: 4, at: 1.4 });
    }),
  // Yucky round: a prisoner is freed.
  free: () =>
    play(() => {
      tone({ freq: 784, to: 1046, dur: 0.12, vol: 0.13, type: 'triangle' });
      tone({ freq: 1318, dur: 0.22, vol: 0.1, type: 'triangle', at: 0.09 });
    }),
  // Yucky round: tapped when no prisoner was showing.
  buzz: () => play(() => tone({ freq: 140, to: 110, dur: 0.22, vol: 0.14, type: 'square', attack: 0.004 })),
  // Arrow cube: a block knocks into another one.
  knock: () =>
    play(() => {
      tone({ freq: 160, to: 110, dur: 0.12, vol: 0.22, type: 'sine' });
      noise({ dur: 0.06, vol: 0.12, freq: 900, q: 2, at: 0.0 });
    }),
  add: () =>
    play(() => {
      tone({ freq: 440, to: 660, dur: 0.15, vol: 0.12, type: 'triangle' });
      tone({ freq: 880, dur: 0.2, vol: 0.06, at: 0.08 });
    }),
};
