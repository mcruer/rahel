// The photo viewer for the wheel's photo rewards.
//
// First the photos play by themselves, one after another (each one waits
// until it has loaded, so every photo really is shown). A thin progress bar
// shows how far along it is. Once every photo has been shown, the viewer
// lets her browse freely: swipe left and right (or use the arrows), pinch to
// zoom, drag to look around a zoomed photo, and double-tap to zoom in or
// back out. A single tap calls onTap (the wheel uses it to hide or show the
// buttons over the photo, like the Photos app). The game takes care of the
// Continue button.
//
// All the gestures are handled here (the app turns off the browser's own
// zooming), so they work the same on every phone.

const MAX_ZOOM = 4;
const LOAD_LIMIT_MS = 6000;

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

const within = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

// Shows the photos in `body`. Calls onPlayed() once every photo has been
// shown. Returns a function that stops everything.
export function showPhotos(body, urls, { perPhotoMs, onPlayed, onProgress, onTap }) {
  let stopped = false;
  const loads = urls.map(load); // start loading them all at once
  body.innerHTML = `
    <div class="viewer">
      <div class="viewer-frame"><p class="viewer-msg">Loading…</p></div>
      <div class="viewer-bar"></div>
    </div>`;
  const frame = body.querySelector('.viewer-frame');
  const bar = body.querySelector('.viewer-bar');
  if (urls.length > 1) urls.forEach(() => bar.appendChild(document.createElement('span')));
  else bar.remove();

  // ---- Playing through them once -------------------------------------------
  const shown = [];
  const play = async () => {
    for (let i = 0; i < urls.length; i++) {
      const img = await within(loads[i], LOAD_LIMIT_MS);
      if (stopped) return;
      if (img) {
        img.className = 'viewer-img';
        frame.replaceChildren(img);
        shown.push(img);
      }
      if (bar.children[i]) bar.children[i].classList.add('on');
      if (onProgress) onProgress(urls.length - i);
      await new Promise((r) => setTimeout(r, img ? perPhotoMs : 0));
      if (stopped) return;
    }
    if (!shown.length) {
      frame.innerHTML = '<p class="viewer-msg">These would not load. Are you offline? They will be here next time.</p>';
      onPlayed();
      return;
    }
    browse(shown);
    onPlayed();
  };
  play();

  // ---- Browsing freely -------------------------------------------------------
  let cleanup = () => {};
  const browse = (imgs) => {
    const viewer = body.querySelector('.viewer');
    viewer.classList.add('browsing');
    viewer.innerHTML = `
      <div class="viewer-frame viewer-track-wrap"><div class="viewer-track"></div></div>
      <div class="viewer-nav">
        <button class="viewer-arrow" type="button" aria-label="Previous photo">‹</button>
        <span class="viewer-count"></span>
        <button class="viewer-arrow" type="button" aria-label="Next photo">›</button>
      </div>
      <p class="viewer-hint">Swipe to look again. Pinch or double-tap to zoom.</p>`;
    const wrap = viewer.querySelector('.viewer-track-wrap');
    const track = viewer.querySelector('.viewer-track');
    const [prevBtn, nextBtn] = viewer.querySelectorAll('.viewer-arrow');
    const count = viewer.querySelector('.viewer-count');
    const slides = imgs.map((img) => {
      const slide = document.createElement('div');
      slide.className = 'viewer-slide';
      slide.appendChild(img);
      track.appendChild(slide);
      return { img, scale: 1, x: 0, y: 0 };
    });
    let index = slides.length - 1; // start on the photo she just saw
    let offset = 0; // extra sideways drag while swiping, in pixels
    const width = () => wrap.clientWidth;

    const place = (animate) => {
      track.style.transition = animate ? 'transform 0.25s ease' : 'none';
      track.style.transform = `translateX(${-index * width() + offset}px)`;
      count.textContent = `${index + 1} / ${slides.length}`;
      prevBtn.disabled = index === 0;
      nextBtn.disabled = index === slides.length - 1;
    };
    const applyZoom = (s, animate = false) => {
      s.img.style.transition = animate ? 'transform 0.2s ease' : 'none';
      s.img.style.transform = `translate(${s.x}px, ${s.y}px) scale(${s.scale})`;
    };
    // Keeps a zoomed photo from being dragged out of view.
    const clampPan = (s) => {
      const w = width();
      const h = wrap.clientHeight;
      const maxX = ((s.scale - 1) * w) / 2;
      const maxY = ((s.scale - 1) * h) / 2;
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
      const next = Math.max(0, Math.min(slides.length - 1, to));
      if (next !== index) resetZoom(slides[index], false);
      index = next;
      offset = 0;
      place(true);
    };
    prevBtn.onclick = () => go(index - 1);
    nextBtn.onclick = () => go(index + 1);
    place(false);

    // Gestures: one finger swipes (or pans a zoomed photo), two fingers
    // pinch, and a double tap zooms in or out.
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
      const list = [...pts.values()];
      if (list.length >= 2) {
        const [a, b] = list;
        gesture = {
          kind: 'pinch',
          dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          scale: s.scale,
          x: s.x,
          y: s.y,
        };
      } else if (list.length === 1) {
        gesture = { kind: s.scale > 1.01 ? 'pan' : 'swipe', start: { ...list[0] }, x: s.x, y: s.y, t: performance.now() };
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
      const list = [...pts.values()];
      if (gesture.kind === 'pinch' && list.length >= 2) {
        const [a, b] = list;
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
        s.x = gesture.x + (list[0].x - gesture.start.x);
        s.y = gesture.y + (list[0].y - gesture.start.y);
        clampPan(s);
        applyZoom(s);
      } else if (gesture.kind === 'swipe') {
        offset = list[0].x - gesture.start.x;
        // Resist past the first and last photo.
        if ((index === 0 && offset > 0) || (index === slides.length - 1 && offset < 0)) offset /= 3;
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
          // A tap. Two quick taps zoom in where tapped, or back out.
          const now = performance.now();
          clearTimeout(tapTimer);
          if (now - lastTap < 320) {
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
    cleanup();
  };
}
