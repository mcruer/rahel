// The yucky round. Landing on "yucky stuff" plays a reel of yucky photos
// that flick by about twice a second. Now and then a prisoner appears
// behind bars ("FREE ME!"), and Rahel has to tap while it is showing to
// free it. Freeing enough prisoners ends the round.
//
// - Each photo shows for a random 0.35 to 0.7 seconds.
// - A prisoner appears after every 4 to 8 photos.
// - The first prisoner shows for 0.45 seconds. Every time one appears
//   (freed or not), the next one stays 0.2 seconds longer, up to 1.5.
// - A tap that comes a moment too late (within 0.15 seconds) still counts.
// - Tapping when no prisoner is showing adds one more prisoner to free, up
//   to 6 in all.
//
// The prisoner's picture is any photo named "Prisoner..." in the main Drive
// folder. Until there is one, a drawn placeholder stands in.

import { sfx } from './sound.js';
import { haptic } from './haptics.js';

const START_NEED = 3;
const MAX_NEED = 6;
const PHOTO_MS = [350, 700];
const GAP = [4, 8];
const PRISONER_MS = { first: 450, step: 200, max: 1500 };
const GRACE_MS = 150;
const READY_COUNT = 10; // photos loaded before the round starts
const LOAD_LIMIT_MS = 8000;

const MESSAGES = ['FREE ME!', 'LET ME OUT!', 'I didn’t do it!', 'Not the bathrooms again!', 'Get me out of here!', 'Tap me, quick!'];

const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.className = 'yucky-photo';
    img.alt = '';
    img.draggable = false;
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

// Plays the round inside `body`. `setStatus(text)` updates the line under
// the picture. Resolves once the round is over.
export function playYucky(body, { urls, prisoner }, setStatus) {
  return new Promise((resolve) => {
    body.innerHTML = `
      <div class="yucky-stage">
        <p class="yucky-msg">Loading the yucky stuff…</p>
      </div>`;
    const stage = body.querySelector('.yucky-stage');
    setStatus('');

    // Load the photos. Start once enough are ready (or after a while with
    // whatever has loaded), and keep loading the rest in the background.
    const photos = [];
    let started = false;
    let pending = urls.length;
    const begin = () => {
      if (started) return;
      started = true;
      clearTimeout(limit);
      if (!photos.length) {
        stage.innerHTML = '<p class="yucky-msg">The yucky stuff would not load. Are you offline? You escape this time.</p>';
        resolve();
        return;
      }
      intro();
    };
    const limit = setTimeout(begin, LOAD_LIMIT_MS);
    urls.forEach((url) => {
      loadImage(url).then((img) => {
        pending--;
        if (img) photos.push(img);
        if (photos.length >= Math.min(READY_COUNT, urls.length) || pending === 0) begin();
      });
    });
    let prisonerImg = null;
    if (prisoner) loadImage(prisoner).then((img) => (prisonerImg = img));

    // ---- The round --------------------------------------------------------
    let need = START_NEED;
    let freed = 0;
    let shown = 0; // prisoners shown so far
    let until = randInt(GAP[0], GAP[1]); // photos until the next prisoner
    let current = null; // 'photo', 'prisoner', 'freed', or null
    let prisonerEnded = 0;
    let lastPhoto = null;
    let timer = null;
    let done = false;

    const status = () => setStatus(`Freed ${freed} of ${need}`);

    const intro = () => {
      stage.innerHTML = `<p class="yucky-msg">Prisoners are hiding in the yucky stuff.<br>Tap the picture when you see one to free it!</p>`;
      status();
      timer = setTimeout(next, 2600);
    };

    const showPhoto = () => {
      let img = photos[Math.floor(Math.random() * photos.length)];
      if (photos.length > 1) while (img === lastPhoto) img = photos[Math.floor(Math.random() * photos.length)];
      lastPhoto = img;
      stage.replaceChildren(img);
      current = 'photo';
      timer = setTimeout(next, rand(PHOTO_MS[0], PHOTO_MS[1]));
    };

    // The prisoner behind bars, with a message. Freed prisoners lose the bars.
    const prisonerCell = (text, isFree = false) => {
      const cell = document.createElement('div');
      cell.className = isFree ? 'prisoner freed' : 'prisoner';
      let who;
      if (prisonerImg) {
        who = prisonerImg.cloneNode();
        who.className = 'prisoner-photo';
      } else {
        who = document.createElement('div');
        who.className = 'prisoner-placeholder';
        who.textContent = isFree ? '\u{1F973}' : '\u{1F97A}';
      }
      const bars = document.createElement('div');
      bars.className = 'prisoner-bars';
      const msg = document.createElement('div');
      msg.className = 'prisoner-msg';
      msg.textContent = text;
      cell.append(who, bars, msg);
      return cell;
    };

    const showPrisoner = () => {
      const ms = Math.min(PRISONER_MS.max, PRISONER_MS.first + PRISONER_MS.step * shown);
      shown++;
      until = randInt(GAP[0], GAP[1]);
      stage.replaceChildren(prisonerCell(MESSAGES[Math.floor(Math.random() * MESSAGES.length)]));
      current = 'prisoner';
      timer = setTimeout(() => {
        prisonerEnded = performance.now();
        next();
      }, ms);
    };

    const next = () => {
      if (done) return;
      if (until <= 0) showPrisoner();
      else {
        until--;
        showPhoto();
      }
    };

    const free = () => {
      clearTimeout(timer);
      freed++;
      current = 'freed';
      sfx.free();
      haptic('double');
      stage.replaceChildren(prisonerCell(freed >= need ? 'All free!' : 'Freed!', true));
      status();
      if (freed >= need) {
        done = true;
        timer = setTimeout(() => {
          stage.innerHTML = '<p class="yucky-msg">\u{1F389} Everyone is free! \u{1F389}<br>You survived the yucky stuff.</p>';
          setStatus('');
          resolve();
        }, 1100);
      } else timer = setTimeout(next, 800);
    };

    const tooSoon = () => {
      need = Math.min(MAX_NEED, need + 1);
      sfx.buzz();
      haptic('heavy');
      stage.classList.remove('wrong');
      void stage.offsetWidth; // restart the flash
      stage.classList.add('wrong');
      status();
    };

    stage.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!started || done || current === null || current === 'freed') return;
      if (current === 'prisoner') free();
      else if (current === 'photo' && performance.now() - prisonerEnded < GRACE_MS) free();
      else if (current === 'photo') tooSoon();
    });
  });
}
