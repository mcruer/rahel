// The reward wheel. spinWheel() shows the wheel, lets Rahel spin it with a
// swipe, shows whatever she lands on, and resolves once she taps Continue.
//
// The wheel follows her finger while she drags it, and keeps going at the
// speed she lets go with, in the direction she swiped. A harder swipe spins
// longer. Where it stops is still chosen fairly: the slice is picked first,
// and the spin is aimed at it.
//
// The slices are drawn at their real odds, so what she sees is what she
// gets: two family photos, two weird stories, and one each of cats and
// strange photos (affirmations were taken off on December 4, until Geordie
// has written some). Yucky stuff changes size (decided December 4):
// - it is not on the wheel until she has landed on every other kind at
//   least once,
// - then it is a full-size slice (1 in 7) until she has landed on it 3
//   times,
// - after that it shrinks to a sliver (about 3%).

import { noteSpin } from './stats.js';
import { load, save } from './storage.js';
import { pickReward, unlock } from './rewards.js';
import { sfx, unlockAudio } from './sound.js';
import { haptic } from './haptics.js';
import { playYucky } from './yucky.js';
import { showPhotos } from './photo-viewer.js';

const SLICES = [
  { cat: 'family', label: 'Family', icon: '\u{1F4F8}', color: '#ff9f7a' },
  { cat: 'weird', label: 'Weird', icon: '\u{1F9DF}', color: '#9b7bff' },
  { cat: 'cats', label: 'Cats', icon: '\u{1F431}', color: '#ffd166' },
  { cat: 'yucky', label: 'Yucky', icon: '\u{1F6BD}', color: '#8a8f5a' },
  { cat: 'strange', label: 'Strange', icon: '\u{1F916}', color: '#6fc3ff' },
  { cat: 'family', label: 'Family', icon: '\u{1F4F8}', color: '#ff8fb0' },
  { cat: 'weird', label: 'Weird', icon: '\u{1F9DF}', color: '#b48cff' },
];
const TAU = Math.PI * 2;
const YUCKY_FULL_TIMES = 3; // landings at full size before it shrinks
const YUCKY_SMALL_SHARE = 0.03;

// How many times she has landed on each kind (real spins only).
const landedCounts = () => load('wheel.landed', {});
function countLanding(cat) {
  const c = landedCounts();
  c[cat] = (c[cat] || 0) + 1;
  save('wheel.landed', c);
}

// The wheel as it is right now: each slice with its start angle and size.
// Test spins from the developer tools always show the full wheel.
export function wheelLayout(full = false) {
  const counts = landedCounts();
  const others = [...new Set(SLICES.map((sl) => sl.cat).filter((c) => c !== 'yucky'))];
  const otherSlices = SLICES.filter((sl) => sl.cat !== 'yucky').length;
  let yucky = 1;
  if (full) yucky = 1;
  else if (others.some((c) => !counts[c])) yucky = 0;
  else if ((counts.yucky || 0) >= YUCKY_FULL_TIMES) yucky = (YUCKY_SMALL_SHARE * otherSlices) / (1 - YUCKY_SMALL_SHARE);
  const list = SLICES.filter((sl) => sl.cat !== 'yucky' || yucky > 0);
  const weights = list.map((sl) => (sl.cat === 'yucky' ? yucky : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let a0 = 0;
  return list.map((sl, i) => {
    const size = (weights[i] / total) * TAU;
    const out = { ...sl, a0, size, weight: weights[i] };
    a0 += size;
    return out;
  });
}
// Turning speeds are in radians a second (about 6.3 is one turn a second).
const MIN_SPEED = 5; // slower than this when she lets go is not a spin
const MAX_SPEED = 30; // a swipe faster than this counts as this fast
const TURNS = [2, 8]; // whole turns after letting go: gentlest and hardest swipe
const TIME = [3.5, 6]; // seconds of spinning: gentlest and hardest swipe

let root = null;

function build() {
  root = document.createElement('div');
  root.className = 'wheel-overlay hidden';
  root.innerHTML = `
    <div class="wheel-panel">
      <h2 class="wheel-title"></h2>
      <p class="wheel-sub"></p>
      <div class="wheel-wrap">
        <canvas class="wheel-canvas"></canvas>
        <div class="wheel-pointer"></div>
      </div>
      <p class="wheel-result"></p>
      <p class="wheel-hint">Swipe the wheel to spin it!</p>
    </div>
    <div class="reward-panel hidden">
      <div class="reward-label"></div>
      <div class="reward-body"></div>
      <button class="primary-btn reward-continue" type="button" disabled>Continue</button>
    </div>`;
  document.body.appendChild(root);
}

function drawWheel(canvas, angle, layout, highlight = -1) {
  const size = canvas.clientWidth;
  if (size < 20) return; // not on screen (for example when skipping the spin)
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(size * dpr) || canvas.height !== Math.round(size * dpr)) {
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  const r = size / 2;
  g.save();
  g.translate(r, r);
  g.rotate(angle);
  layout.forEach((s, i) => {
    const a0 = -Math.PI / 2 + s.a0;
    const SEG = s.size;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r - 4, a0, a0 + SEG);
    g.closePath();
    g.fillStyle = s.color;
    g.fill();
    if (i === highlight) {
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fill();
    }
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 2;
    g.stroke();
    g.save();
    g.rotate(a0 + SEG / 2);
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    if (SEG < 0.4) {
      // A sliver: just a small icon at the rim.
      g.font = `${Math.round(r * 0.08)}px -apple-system, system-ui, sans-serif`;
      g.fillText(s.icon, r - 10, 0);
    } else {
      g.font = `${Math.round(r * 0.17)}px -apple-system, system-ui, sans-serif`;
      g.fillText(s.icon, r - 14, 0);
      g.fillStyle = 'rgba(40,20,50,0.85)';
      g.font = `700 ${Math.round(r * 0.1)}px -apple-system, system-ui, sans-serif`;
      g.fillText(s.label, r - 14 - r * 0.2, 1);
    }
    g.restore();
  });
  g.restore();
  // Hub
  g.beginPath();
  g.arc(r, r, r * 0.12, 0, Math.PI * 2);
  g.fillStyle = '#2a2550';
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;
  g.stroke();
}

// How long a single photo shows before Continue unlocks, and how long each
// photo shows in the quick backwards preview of a run of photos.
const SINGLE_PHOTO_MS = 4000;
const RUN_PHOTO_MS = 600;

// The slice under the pointer (at the top) for a given wheel angle.
const sliceAt = (angle, layout) => {
  const a = ((-angle % TAU) + TAU) % TAU;
  const i = layout.findIndex((s) => a >= s.a0 && a < s.a0 + s.size);
  return i < 0 ? layout.length - 1 : i;
};

// Shows the wheel. title/sub describe what the spin is for. Resolves with
// the category landed on, after she has seen the reward and tapped Continue.
// land (for the developer tools only) makes the spin land on that category.
// skip (also for the developer tools) goes straight to the reward, without
// spinning: the land category, or a random slice if none is given.
export function spinWheel({ title = 'Spin the wheel', sub = '', land = '', skip = false, dev = false } = {}) {
  if (!root) build();
  if (!dev) noteSpin();
  const panel = root.querySelector('.wheel-panel');
  const rewardPanel = root.querySelector('.reward-panel');
  const wrap = root.querySelector('.wheel-wrap');
  const canvas = root.querySelector('.wheel-canvas');
  const hint = root.querySelector('.wheel-hint');
  const result = root.querySelector('.wheel-result');
  root.querySelector('.wheel-title').textContent = title;
  root.querySelector('.wheel-sub').textContent = sub;
  result.textContent = '';
  result.className = 'wheel-result';
  hint.textContent = 'Swipe the wheel to spin it!';
  hint.classList.remove('hidden');
  panel.classList.remove('hidden', 'shake');
  rewardPanel.classList.add('hidden');
  root.classList.remove('hidden');
  const layout = wheelLayout(dev);
  let angle = Math.random() * Math.PI * 2;
  let lastSlice = sliceAt(angle, layout);
  let state = 'ready'; // ready, dragging, spinning, done
  requestAnimationFrame(() => drawWheel(canvas, angle, layout));

  // A click as each slice passes the pointer, while dragging or spinning.
  const turnTo = (a) => {
    angle = a;
    const at = sliceAt(angle, layout);
    if (at !== lastSlice) {
      lastSlice = at;
      sfx.tick();
    }
    drawWheel(canvas, angle, layout);
  };

  return new Promise((resolve) => {
    // --- Dragging -----------------------------------------------------------
    let grab = null; // { id, finger, samples }
    const fingerAngle = (e) => {
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - (r.left + r.width / 2);
      const y = e.clientY - (r.top + r.height / 2);
      // Too close to the middle, the angle jumps about, so it is ignored.
      if (Math.hypot(x, y) < r.width * 0.08) return null;
      return Math.atan2(y, x);
    };
    // The smallest change between two angles (so crossing from just under
    // a half turn to just over it does not look like a full turn back).
    const diff = (a, b) => {
      let d = a - b;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return d;
    };

    wrap.onpointerdown = (e) => {
      if (state !== 'ready') return;
      const a = fingerAngle(e);
      if (a === null) return;
      unlockAudio();
      e.preventDefault();
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch (err) {
        /* not needed everywhere */
      }
      state = 'dragging';
      grab = { id: e.pointerId, finger: a, samples: [{ t: performance.now(), a: angle }] };
    };
    wrap.onpointermove = (e) => {
      if (state !== 'dragging' || !grab || e.pointerId !== grab.id) return;
      const a = fingerAngle(e);
      if (a === null) return;
      const d = diff(a, grab.finger);
      grab.finger = a;
      turnTo(angle + d);
      const now = performance.now();
      grab.samples.push({ t: now, a: angle });
      // Only the last tenth of a second or so decides the speed.
      while (grab.samples.length > 2 && now - grab.samples[0].t > 120) grab.samples.shift();
    };
    const letGo = (e) => {
      if (state !== 'dragging' || !grab || e.pointerId !== grab.id) return;
      const s = grab.samples;
      const now = performance.now();
      const first = s[0];
      const last = s[s.length - 1];
      // Holding still for a moment before letting go means no spin.
      const held = now - last.t > 90;
      const dt = Math.max(0.016, (last.t - first.t) / 1000);
      const speed = held ? 0 : (last.a - first.a) / dt;
      grab = null;
      if (Math.abs(speed) < MIN_SPEED) {
        state = 'ready';
        hint.textContent = 'Give it a bigger swipe!';
        return;
      }
      spin(Math.sign(speed) * Math.min(MAX_SPEED, Math.abs(speed)));
    };
    wrap.onpointerup = letGo;
    wrap.onpointercancel = letGo;

    // --- Spinning -------------------------------------------------------------
    const spin = (speed) => {
      state = 'spinning';
      haptic('light');
      hint.classList.add('hidden');
      // Choose the slice fairly first (by its size), then aim the spin at it.
      let target = 0;
      let roll = Math.random() * layout.reduce((a, s) => a + s.weight, 0);
      while (target < layout.length - 1 && roll >= layout[target].weight) roll -= layout[target++].weight;
      const wanted = layout.map((sl, i) => i).filter((i) => layout[i].cat === land);
      if (wanted.length) target = wanted[Math.floor(Math.random() * wanted.length)];
      const t = layout[target];
      const centre = t.a0 + t.size * (0.5 + (Math.random() - 0.5) * 0.7);
      const start = angle;
      const dir = Math.sign(speed);
      // How far to the target going this way, less than one turn.
      const tau = Math.PI * 2;
      const extra = dir > 0 ? (((-centre - start) % tau) + tau) % tau : (((start + centre) % tau) + tau) % tau;
      // A harder swipe means more turns and a longer spin.
      const strength = (Math.abs(speed) - MIN_SPEED) / (MAX_SPEED - MIN_SPEED);
      const turns = Math.round(TURNS[0] + strength * (TURNS[1] - TURNS[0]));
      const time = TIME[0] + strength * (TIME[1] - TIME[0]);
      const dist = turns * tau + extra;
      // The slowing-down curve 1 - (1 - p)^k starts at k × distance ÷ time,
      // so k is chosen to carry on at the speed she let go with.
      const k = Math.max(1.6, Math.min(5, (Math.abs(speed) * time) / dist));
      const end = start + dir * dist;
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 1000 / time);
        const e = 1 - Math.pow(1 - p, k);
        turnTo(start + (end - start) * e);
        if (p < 1) requestAnimationFrame(step);
        else landed(layout[sliceAt(angle, layout)], sliceAt(angle, layout));
      };
      requestAnimationFrame(step);
    };

    const landed = (slice, index) => {
      state = 'done';
      if (!dev) countLanding(slice.cat);
      drawWheel(canvas, angle, layout, index);
      if (slice.cat === 'yucky') {
        result.textContent = '\u{1F6BD} Yucky stuff! \u{1F6BD}';
        result.classList.add('yucky');
        panel.classList.add('shake');
        sfx.womp();
      } else {
        result.textContent = `${slice.icon} ${slice.label}!`;
        sfx.prize();
      }
      setTimeout(() => showReward(slice.cat), slice.cat === 'yucky' ? 2200 : 1200);
    };

    const showReward = async (cat) => {
      panel.classList.add('hidden');
      rewardPanel.classList.remove('hidden');
      const label = rewardPanel.querySelector('.reward-label');
      const body = rewardPanel.querySelector('.reward-body');
      const cont = rewardPanel.querySelector('.reward-continue');
      body.innerHTML = '<p class="reward-loading">Loading…</p>';
      cont.disabled = true;
      const reward = await pickReward(cat);
      label.textContent = reward.label;
      render(reward, cat);
    };

    let stopTimers = () => {};
    const render = async (reward, cat) => {
      const body = rewardPanel.querySelector('.reward-body');
      const cont = rewardPanel.querySelector('.reward-continue');
      stopTimers();
      root.classList.remove('photos', 'chrome-hidden');
      body.innerHTML = '';
      rewardPanel.scrollTop = 0;
      cont.disabled = true;
      cont.onclick = () => {
        stopTimers();
        root.classList.remove('photos', 'chrome-hidden');
        root.classList.add('hidden');
        resolve(cat);
      };
      let wait = 1;
      let readToEnd = false;
      if (reward.kind === 'image' || reward.kind === 'slides') {
        // A quick preview that swipes backwards through the photos, then
        // she swipes forwards through every one to get back to the game
        // (December 4). They fill the screen, with see-through buttons on
        // top (a tap hides or shows the buttons).
        root.classList.add('photos');
        const urls = reward.kind === 'image' ? [reward.url] : reward.urls;
        const ms = urls.length === 1 ? SINGLE_PHOTO_MS : RUN_PHOTO_MS;
        let stopped = false;
        const stop = showPhotos(body, urls, {
          perPhotoMs: ms,
          onTap: () => root.classList.toggle('chrome-hidden'),
          onStatus: (text, done) => {
            if (stopped) return;
            cont.textContent = text;
            cont.disabled = !done;
          },
        });
        stopTimers = () => {
          stopped = true;
          stop();
        };
        return;
      } else if (reward.kind === 'reel') {
        // The yucky round decides when Continue unlocks. The button shows
        // how many prisoners are free so far.
        cont.textContent = 'Free the prisoners';
        await playYucky(body, reward, (text) => (cont.textContent = text || 'Free the prisoners'));
        cont.disabled = false;
        cont.textContent = 'Continue';
        return;
      } else if (reward.kind === 'text') {
        if (reward.title) {
          const h = document.createElement('h3');
          h.textContent = reward.title;
          body.appendChild(h);
        }
        const p = document.createElement('p');
        p.className = 'reward-text';
        p.textContent = reward.body;
        body.appendChild(p);
        if (reward.more) {
          // Opens in Safari over the app, so the game is still there after.
          const a = document.createElement('a');
          a.className = 'secondary-btn reward-more';
          a.href = reward.more;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = '\u{1F407} Down the rabbit hole';
          body.appendChild(a);
        }
        // About a tenth of a second per word (so a 300-word story waits 30
        // seconds, about half the time it takes to read), and long stories
        // have to be scrolled to the end.
        const words = reward.body.split(/\s+/).length;
        wait = Math.max(2, Math.min(30, Math.round(words / 10)));
        readToEnd = true;
      } else if (reward.kind === 'locked') {
        body.innerHTML = `
          <p class="reward-text">This is locked. Ask Geordie for the secret word.</p>
          <input class="reward-pass" type="password" autocomplete="off" placeholder="Secret word" />
          <button class="secondary-btn reward-unlock" type="button">Unlock</button>
          <p class="reward-note"></p>`;
        body.querySelector('.reward-unlock').onclick = async () => {
          const ok = await unlock(body.querySelector('.reward-pass').value);
          if (ok) {
            if (document.activeElement) document.activeElement.blur();
            render(await pickReward(cat), cat);
          } else body.querySelector('.reward-note').textContent = 'That is not it. Try again.';
        };
      } else {
        const p = document.createElement('p');
        p.className = 'reward-text';
        p.textContent = reward.body;
        body.appendChild(p);
      }
      // A wait before Continue, counted down on the button.
      const atEnd = () => rewardPanel.scrollTop + rewardPanel.clientHeight >= rewardPanel.scrollHeight - 12;
      let left = wait;
      let reached = !readToEnd || atEnd();
      const update = () => {
        if (left > 0) cont.textContent = `Continue (${left})`;
        else if (!reached) cont.textContent = 'Read to the end';
        else {
          clearInterval(timer);
          cont.disabled = false;
          cont.textContent = 'Continue';
        }
      };
      const onScroll = () => {
        if (!reached && atEnd()) {
          reached = true;
          update();
        }
      };
      rewardPanel.addEventListener('scroll', onScroll);
      const timer = setInterval(() => {
        left--;
        update();
      }, 1000);
      update();
      stopTimers = () => {
        clearInterval(timer);
        rewardPanel.removeEventListener('scroll', onScroll);
      };
    };
    if (skip) {
      const cats = SLICES.map((sl) => sl.cat);
      showReward(cats.includes(land) ? land : cats[Math.floor(Math.random() * cats.length)]);
    }
  });
}
