// The reward wheel. spinWheel() shows the wheel, lets Rahel spin it, shows
// whatever she lands on, and resolves once she taps Continue.
//
// Eight equal slices, so the odds she sees are the real odds: two family
// photos, two weird stories, and one each of cats, strange photos,
// affirmations and yucky stuff (1 in 8).

import { pickReward, unlock } from './rewards.js';
import { sfx, unlockAudio } from './sound.js';
import { haptic } from './haptics.js';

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
const SPIN_TIME = 4.6; // seconds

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
      <button class="primary-btn wheel-spin" type="button">Spin!</button>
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

// The slice under the pointer (at the top) for a given wheel angle.
const sliceAt = (angle) => {
  const a = (((-angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));
  return Math.floor(a / SEG) % SLICES.length;
};

// Shows the wheel. title/sub describe what the spin is for. Resolves with
// the category landed on, after she has seen the reward and tapped Continue.
export function spinWheel({ title = 'Spin the wheel', sub = '' } = {}) {
  if (!root) build();
  const panel = root.querySelector('.wheel-panel');
  const rewardPanel = root.querySelector('.reward-panel');
  const canvas = root.querySelector('.wheel-canvas');
  const spinBtn = root.querySelector('.wheel-spin');
  const result = root.querySelector('.wheel-result');
  root.querySelector('.wheel-title').textContent = title;
  root.querySelector('.wheel-sub').textContent = sub;
  result.textContent = '';
  result.className = 'wheel-result';
  panel.classList.remove('hidden', 'shake');
  rewardPanel.classList.add('hidden');
  spinBtn.disabled = false;
  root.classList.remove('hidden');
  let angle = Math.random() * Math.PI * 2;
  requestAnimationFrame(() => drawWheel(canvas, angle));

  return new Promise((resolve) => {
    spinBtn.onclick = () => {
      unlockAudio();
      haptic('light');
      spinBtn.disabled = true;
      // Choose the slice fairly first, then aim the spin at it.
      const target = Math.floor(Math.random() * SLICES.length);
      const centre = (target + 0.5) * SEG + (Math.random() - 0.5) * SEG * 0.7;
      const start = angle;
      const base = ((Math.PI * 2 - centre - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      const end = start + Math.PI * 2 * 5 + base;
      const t0 = performance.now();
      let last = sliceAt(start);
      const step = (now) => {
        const p = Math.min(1, (now - t0) / 1000 / SPIN_TIME);
        const e = 1 - Math.pow(1 - p, 4);
        angle = start + (end - start) * e;
        const at = sliceAt(angle);
        if (at !== last) {
          last = at;
          sfx.tick();
        }
        drawWheel(canvas, angle);
        if (p < 1) requestAnimationFrame(step);
        else landed(SLICES[sliceAt(angle)], sliceAt(angle));
      };
      requestAnimationFrame(step);
    };

    const landed = (slice, index) => {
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

    const render = (reward, cat) => {
      const body = rewardPanel.querySelector('.reward-body');
      const cont = rewardPanel.querySelector('.reward-continue');
      body.innerHTML = '';
      let wait = 1;
      if (reward.kind === 'image') {
        const img = document.createElement('img');
        img.className = 'reward-image';
        img.alt = reward.label;
        img.onerror = () => {
          body.innerHTML = '<p class="reward-text">This one would not load. Are you offline? It will be here next time.</p>';
        };
        img.src = reward.url;
        body.appendChild(img);
        wait = 4;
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
        wait = 2;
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
      // A short wait before Continue, counted down on the button.
      let left = wait;
      cont.disabled = true;
      cont.textContent = `Continue (${left})`;
      const timer = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(timer);
          cont.disabled = false;
          cont.textContent = 'Continue';
        } else cont.textContent = `Continue (${left})`;
      }, 1000);
      cont.onclick = () => {
        clearInterval(timer);
        root.classList.add('hidden');
        resolve(cat);
      };
    };
  });
}
