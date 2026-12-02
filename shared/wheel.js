// The reward wheel. spinWheel() shows the wheel, lets Rahel spin it with a
// swipe, shows whatever she lands on, and resolves once she taps Continue.
//
// The wheel follows her finger while she drags it, and keeps going at the
// speed she lets go with, in the direction she swiped. A harder swipe spins
// longer. Where it stops is still chosen fairly: the slice is picked first,
// and the spin is aimed at it.
//
// Eight equal slices, so the odds she sees are the real odds: two family
// photos, two weird stories, and one each of cats, strange photos,
// affirmations and yucky stuff (1 in 8).

import { pickReward, unlock } from './rewards.js';
import { sfx, unlockAudio } from './sound.js';
import { haptic } from './haptics.js';
import { playYucky } from './yucky.js';

const SLICES = [
  { cat: 'family', label: 'Family', icon: '\u{1F4F8}', color: '#ff9f7a' },
  { cat: 'weird', label: 'Weird', icon: '\u{1F9DF}', color: '#9b7bff' },
  { cat: 'cats', label: 'Cats', icon: '\u{1F431}', color: '#ffd166' },
  { cat: 'affirmation', label: 'Love', icon: '\u{1F49B}', color: '#7ed6a5' },
  { cat: 'yucky', label: 'Yucky', icon: '\u{1F6BD}', color: '#8a8f5a' },
  { cat: 'strange', label: 'Strange', icon: '\u{1F916}', color: '#6fc3ff' },
  { cat: 'family', label: 'Family', icon: '\u{1F4F8}', color: '#ff8fb0' },
  { cat: 'weird', label: 'Weird', icon: '\u{1F9DF}', color: '#b48cff' },
];
const SEG = (Math.PI * 2) / SLICES.length;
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

function drawWheel(canvas, angle, highlight = -1) {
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
  SLICES.forEach((s, i) => {
    const a0 = -Math.PI / 2 + i * SEG;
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
    g.font = `${Math.round(r * 0.17)}px -apple-system, system-ui, sans-serif`;
    g.fillText(s.icon, r - 14, 0);
    g.fillStyle = 'rgba(40,20,50,0.85)';
    g.font = `700 ${Math.round(r * 0.1)}px -apple-system, system-ui, sans-serif`;
    g.fillText(s.label, r - 14 - r * 0.2, 1);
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

// How long each photo shows before Continue unlocks (and before a
// slideshow moves on).
const PHOTO_SECONDS = 4;

function photo(url, label, body) {
  const img = document.createElement('img');
  img.className = 'reward-image';
  img.alt = label;
  img.onerror = () => {
    const p = document.createElement('p');
    p.className = 'reward-text';
    p.textContent = 'This one would not load. Are you offline? It will be here next time.';
    if (img.parentNode) img.replaceWith(p);
  };
  img.src = url;
  return img;
}

// A few photos in a row, each for PHOTO_SECONDS, with dots showing how many.
// Returns the total wait in seconds.
function slideshow(body, { urls, label }) {
  urls.forEach((u) => (new Image().src = u)); // start loading them all
  const frame = document.createElement('div');
  frame.className = 'reward-slide';
  const dots = document.createElement('div');
  dots.className = 'reward-dots';
  urls.forEach(() => dots.appendChild(document.createElement('span')));
  body.append(frame, dots);
  let i = 0;
  const show = () => {
    frame.replaceChildren(photo(urls[i], label, frame));
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k <= i));
  };
  show();
  const timer = setInterval(() => {
    if (i >= urls.length - 1) return clearInterval(timer);
    i++;
    show();
  }, PHOTO_SECONDS * 1000);
  body.stopSlides = () => clearInterval(timer);
  return urls.length * PHOTO_SECONDS;
}

// The slice under the pointer (at the top) for a given wheel angle.
const sliceAt = (angle) => {
  const a = (((-angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
  return Math.floor(a / SEG) % SLICES.length;
};

// Shows the wheel. title/sub describe what the spin is for. Resolves with
// the category landed on, after she has seen the reward and tapped Continue.
// land (for the developer tools only) makes the spin land on that category.
// skip (also for the developer tools) goes straight to the reward, without
// spinning: the land category, or a random slice if none is given.
export function spinWheel({ title = 'Spin the wheel', sub = '', land = '', skip = false } = {}) {
  if (!root) build();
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
  let angle = Math.random() * Math.PI * 2;
  let lastSlice = sliceAt(angle);
  let state = 'ready'; // ready, dragging, spinning, done
  requestAnimationFrame(() => drawWheel(canvas, angle));

  // A click as each slice passes the pointer, while dragging or spinning.
  const turnTo = (a) => {
    angle = a;
    const at = sliceAt(angle);
    if (at !== lastSlice) {
      lastSlice = at;
      sfx.tick();
    }
    drawWheel(canvas, angle);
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
      // Choose the slice fairly first, then aim the spin at it.
      let target = Math.floor(Math.random() * SLICES.length);
      const wanted = SLICES.map((sl, i) => i).filter((i) => SLICES[i].cat === land);
      if (wanted.length) target = wanted[Math.floor(Math.random() * wanted.length)];
      const centre = (target + 0.5) * SEG + (Math.random() - 0.5) * SEG * 0.7;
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
        else landed(SLICES[sliceAt(angle)], sliceAt(angle));
      };
      requestAnimationFrame(step);
    };

    const landed = (slice, index) => {
      state = 'done';
      drawWheel(canvas, angle, index);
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
      body.innerHTML = '';
      rewardPanel.scrollTop = 0;
      cont.disabled = true;
      cont.onclick = () => {
        stopTimers();
        root.classList.add('hidden');
        resolve(cat);
      };
      let wait = 1;
      let readToEnd = false;
      if (reward.kind === 'image') {
        body.appendChild(photo(reward.url, reward.label, body));
        wait = PHOTO_SECONDS;
      } else if (reward.kind === 'slides') {
        wait = slideshow(body, reward);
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
      const stopSlides = body.stopSlides || (() => {});
      stopTimers = () => {
        clearInterval(timer);
        stopSlides();
        rewardPanel.removeEventListener('scroll', onScroll);
      };
    };
    if (skip) {
      const cats = SLICES.map((sl) => sl.cat);
      showReward(cats.includes(land) ? land : cats[Math.floor(Math.random() * cats.length)]);
    }
  });
}
