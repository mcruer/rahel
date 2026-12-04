// The photo viewer for the wheel's photo rewards (reworked December 4).
//
// 1. Preview: once the photos have loaded, the viewer starts on the last
//    photo and swipes backwards by itself, quickly, to the first one.
// 2. Swipe through: she then has to swipe forwards through every photo, to
//    the last one, before she can go back to the game. A bar at the top
//    fills as she goes.
// 3. After that she can keep browsing freely and leave whenever she likes.
// Throughout steps 2 and 3 she can pinch to zoom, drag to look around a
// zoomed photo, and double-tap to zoom in or back out. A single tap calls
// onTap (the wheel uses it to hide or show the buttons over the photo, like
// the Photos app). A single photo just shows for a while, then can be
// zoomed.
//
// The game owns the Continue button: onStatus(text, done) tells it what to
// say, and done = true means she may go back to the game.
//
// All the gestures are handled here (the app turns off the browser's own
// zooming), so they work the same on every phone.

const MAX_ZOOM = 4;
const LOAD_LIMIT_MS = 10000; // photos not loaded by then are left out
const SLIDE_MS = 300; // how long one swipe takes to animate

function load(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Shows the photos in `body`. Returns a function that stops everything.
export function showPhotos(body, urls, { perPhotoMs, onStatus, onTap }) {
  let stopped = false;
  const timers = new Set();
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!stopped) fn();
    }, ms);
    timers.add(t);
  };
  let cleanup = () => {};

  body.innerHTML = `
    <div class="viewer">
      <div class="viewer-frame"><p class="viewer-msg">Loading the photos…</p></div>
    </div>`;
  const viewer = body.querySelector('.viewer');
  const msg = body.querySelector('.viewer-msg');
  onStatus('Loading…', false);

  // Load them all at once, and start when every one has loaded or failed,
  // or when time runs out (whatever has loaded by then is used).
  const imgs = urls.map(() => null);
  let settled = 0;
  let started = false;
  const start = () => {
    if (started || stopped) return;
    started = true;
    const ready = imgs.filter(Boolean);
    if (!ready.length) {
      msg.textContent = 'These would not load. Are you offline? They will be here next time.';
      onStatus('Back to the game', true);
      return;
    }
    run(ready);
  };
  urls.forEach((url, i) =>
    load(url).then((img) => {
      imgs[i] = img;
      settled++;
      if (!started) msg.textContent = `Loading the photos… ${settled} of ${urls.length}`;
      if (settled === urls.length) start();
    }),
  );
  later(start, LOAD_LIMIT_MS);

  // ---- The viewer ------------------------------------------------------------
  const run = (list) => {
    const n = list.length;
    viewer.classList.add('browsing');
    viewer.innerHTML = `
      <div class="viewer-frame viewer-track-wrap"><div class="viewer-track"></div></div>
      ${n > 1 ? '<div class="viewer-bar"></div>' : ''}
      <div class="viewer-nav">
        <button class="viewer-arrow" type="button" aria-label="Previous photo">‹</button>
        <span class="viewer-count"></span>
        <button class="viewer-arrow" type="button" aria-label="Next photo">›</button>
      </div>
      <p class="viewer-hint hidden"></p>`;
    const wrap = viewer.querySelector('.viewer-track-wrap');
    const track = viewer.querySelector('.viewer-track');
    const bar = viewer.querySelector('.viewer-bar');
    const nav = viewer.querySelector('.viewer-nav');
    const hint = viewer.querySelector('.viewer-hint');
    const [prevBtn, nextBtn] = viewer.querySelectorAll('.viewer-arrow');
    const count = viewer.querySelector('.viewer-count');
    if (bar) list.forEach(() => bar.appendChild(document.createElement('span')));
    if (n === 1) nav.classList.add('hidden');
    const slides = list.map((img) => {
      img.className = '';
      const slide = document.createElement('div');
      slide.className = 'viewer-slide';
      slide.appendChild(img);
      track.appendChild(slide);
      return { img, scale: 1, x: 0, y: 0 };
    });

    let phase = n > 1 ? 'preview' : 'single'; // then 'swipe', then 'free'
    let index = n - 1; // the preview starts on the last photo
    let furthest = 0; // the furthest photo reached while swiping through
    let offset = 0; // extra sideways drag while swiping, in pixels
    const width = () => wrap.clientWidth;

    const showHint = (text) => {
      hint.textContent = text;
      hint.classList.remove('hidden');
      // Restart the fade-out.
      hint.style.animation = 'none';
      void hint.offsetWidth;
      hint.style.animation = '';
    };
    const status = () => {
      if (phase === 'preview') onStatus('Preview…', false);
      else if (phase === 'swipe') onStatus(`Swipe through ${n - 1 - furthest} more`, false);
    };
    const place = (animate) => {
      track.style.transition = animate ? `transform ${SLIDE_MS}ms ease` : 'none';
      track.style.transform = `translateX(${-index * width() + offset}px)`;
      count.textContent = `${index + 1} / ${n}`;
      const locked = phase === 'preview';
      prevBtn.disabled = locked || index === 0;
      nextBtn.disabled = locked || index === n - 1;
      if (bar) [...bar.children].forEach((s, i) => s.classList.toggle('on', phase !== 'preview' && i <= furthest));
    };
    const applyZoom = (s, animate = false) => {
      s.img.style.transition = animate ? 'transform 0.2s ease' : 'none';
      s.img.style.transform = `translate(${s.x}px, ${s.y}px) scale(${s.scale})`;
    };
    // Keeps a zoomed photo from being dragged out of view.
    const clampPan = (s) => {
      const maxX = ((s.scale - 1) * width()) / 2;
      const maxY = ((s.scale - 1) * wrap.clientHeight) / 2;
      s.x = Math.max(-maxX, Math.min(maxX, s.x));
      s.y = Math.max(-maxY, Math.min(maxY, s.y));
    };
    const resetZoom = (s, animate = true) => {
      s.scale = 1;
      s.x = 0;
      s.y = 0;
      applyZoom(s, animate);
    };
    const go = (to) => {
      const next = Math.max(0, Math.min(n - 1, to));
      if (next !== index) resetZoom(slides[index], false);
      index = next;
      offset = 0;
      if (phase === 'swipe' && index > furthest) {
        furthest = index;
        if (furthest === n - 1) finish();
      }
      place(true);
      status();
    };
    const finish = () => {
      phase = 'free';
      showHint('Swipe to look again. Pinch or double-tap to zoom.');
      onStatus('Back to the game', true);
    };
    prevBtn.onclick = () => phase !== 'preview' && go(index - 1);
    nextBtn.onclick = () => phase !== 'preview' && go(index + 1);
    place(false);

    // The preview, then the swipe-through.
    if (phase === 'single') {
      let left = Math.ceil(perPhotoMs / 1000);
      const tick = () => {
        if (left <= 0) {
          phase = 'free';
          showHint('Pinch or double-tap to zoom.');
          onStatus('Back to the game', true);
          return;
        }
        onStatus(`Continue (${left})`, false);
        left--;
        later(tick, 1000);
      };
      tick();
    } else {
      status();
      const back = () => {
        if (index > 0) {
          go(index - 1);
          later(back, perPhotoMs);
        } else {
          phase = 'swipe';
          furthest = 0;
          place(false);
          status();
          showHint('Now swipe through them all to go back to the game.');
        }
      };
      later(back, perPhotoMs);
    }

    // Gestures: one finger swipes (or pans a zoomed photo), two fingers
    // pinch, and a double tap zooms in or out. Nothing moves during the
    // preview.
    const pts = new Map();
    let gesture = null;
    let lastTap = 0;
    let tapTimer = null;
    const rel = (e) => {
      const r = wrap.getBoundingClientRect();
      return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
    };
    const startGesture = () => {
      const s = slides[index];
      const list2 = [...pts.values()];
      if (phase === 'preview') gesture = list2.length === 1 ? { kind: 'tap-only', start: { ...list2[0] }, t: performance.now() } : null;
      else if (list2.length >= 2) {
        const [a, b] = list2;
        gesture = {
          kind: 'pinch',
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          scale: s.scale,
          x: s.x,
          y: s.y,
        };
      } else if (list2.length === 1) {
        gesture = { kind: s.scale > 1.01 ? 'pan' : 'swipe', start: { ...list2[0] }, x: s.x, y: s.y, t: performance.now() };
      } else gesture = null;
    };
    const onDown = (e) => {
      e.preventDefault();
      try {
        wrap.setPointerCapture(e.pointerId);
      } catch (err) {
        /* not needed everywhere */
      }
      pts.set(e.pointerId, rel(e));
      startGesture();
    };
    const onMove = (e) => {
      if (!pts.has(e.pointerId) || !gesture) return;
      pts.set(e.pointerId, rel(e));
      const s = slides[index];
      const list2 = [...pts.values()];
      if (gesture.kind === 'pinch' && list2.length >= 2) {
        const [a, b] = list2;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scale = Math.max(1, Math.min(MAX_ZOOM, (gesture.scale * dist) / gesture.dist));
        // Keep the point between the fingers under the fingers.
        const k = scale / gesture.scale;
        s.scale = scale;
        s.x = mid.x - (gesture.mid.x - gesture.x) * k;
        s.y = mid.y - (gesture.mid.y - gesture.y) * k;
        clampPan(s);
        applyZoom(s);
      } else if (gesture.kind === 'pan') {
        s.x = gesture.x + (list2[0].x - gesture.start.x);
        s.y = gesture.y + (list2[0].y - gesture.start.y);
        clampPan(s);
        applyZoom(s);
      } else if (gesture.kind === 'swipe') {
        offset = list2[0].x - gesture.start.x;
        // Resist past the first and last photo.
        if ((index === 0 && offset > 0) || (index === n - 1 && offset < 0)) offset /= 3;
        place(false);
      }
    };
    const onUp = (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = rel(e);
      pts.delete(e.pointerId);
      const s = slides[index];
      if (gesture && gesture.kind !== 'pinch' && pts.size === 0) {
        const dx = p.x - gesture.start.x;
        const dt = performance.now() - gesture.t;
        const moved = Math.abs(dx) + Math.abs(p.y - gesture.start.y);
        if (moved < 10 && dt < 300) {
          // A tap. Two quick taps zoom in where tapped, or back out (not
          // during the preview).
          const now = performance.now();
          clearTimeout(tapTimer);
          if (now - lastTap < 320 && gesture.kind !== 'tap-only') {
            lastTap = 0;
            if (s.scale > 1.01) resetZoom(s);
            else {
              s.scale = 2.5;
              s.x = -p.x * 1.5;
              s.y = -p.y * 1.5;
              clampPan(s);
              applyZoom(s, true);
            }
          } else {
            lastTap = now;
            // A single tap, once it is clear no second tap is coming.
            if (onTap) tapTimer = setTimeout(onTap, 330);
          }
          if (gesture.kind === 'swipe') {
            offset = 0;
            place(true);
          }
        } else if (gesture.kind === 'swipe') {
          const fast = Math.abs(dx) / Math.max(1, dt) > 0.4;
          if (dx < -width() / 4 || (fast && dx < -30)) go(index + 1);
          else if (dx > width() / 4 || (fast && dx > 30)) go(index - 1);
          else go(index);
        }
      }
      if (s.scale < 1.02 && gesture && gesture.kind === 'pinch') resetZoom(s);
      startGesture();
    };
    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerup', onUp);
    wrap.addEventListener('pointercancel', onUp);
    const onResize = () => place(false);
    window.addEventListener('resize', onResize);
    cleanup = () => {
      clearTimeout(tapTimer);
      window.removeEventListener('resize', onResize);
    };
  };

  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
    cleanup();
  };
}
