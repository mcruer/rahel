// Rewards for the wheel: picking something to show from each category.
//
// Built-in stories live in stories.js. Everything else comes from Geordie's
// Google Drive folder (see rewards-config.js). The folder's address is kept
// scrambled with a passphrase, which is typed in once on Rahel's phone.
//
// Nothing repeats until everything in a category has been seen.

import { REWARDS } from './rewards-config.js';
import { STORIES } from './stories.js';
import { load, save } from './storage.js';

export const CATEGORIES = {
  family: { label: 'Family photo', folder: 'family', kind: 'image' },
  cats: { label: 'Cute photo', folder: 'cats', kind: 'image' },
  strange: { label: 'Weird photo', folder: 'strange', kind: 'image' },
  yucky: { label: 'Yucky stuff', folder: 'yucky', kind: 'image' },
  affirmation: { label: 'Affirmation', sheet: 'affirmations', kind: 'text' },
  weird: { label: 'Rabbit Hole', sheet: 'stories', kind: 'text' },
};

const EMPTY = {
  family: 'No family photos have been added yet. Geordie owes you one.',
  cats: 'No cat photos yet. Picture the fluffiest cat you can. That one.',
  strange: 'No strange photos yet. The strangeness is still loading.',
  yucky: 'No yucky photos yet. You got lucky this time.',
  affirmation: 'Geordie hasn’t written these yet. In the meantime: you are doing great.',
};

// ---------------------------------------------------------------------------
// Scrambling the folder address with a passphrase (AES-GCM, with the key
// made from the passphrase by PBKDF2). Uses the encryption built into Safari.
// ---------------------------------------------------------------------------

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keyFrom(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

// Passphrases ignore capitals and surrounding spaces, so typing on a phone
// is forgiving.
export async function scramble(text, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(passphrase, salt);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)));
  return b64(new Uint8Array([...salt, ...iv, ...data]));
}

export async function unscramble(blob, passphrase) {
  const bytes = unb64(blob);
  const key = await keyFrom(passphrase, bytes.slice(0, 16));
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  return new TextDecoder().decode(data);
}

// The folder id from a share link (or the id itself).
export function folderIdFrom(link) {
  const m = String(link).match(/folders\/([\w-]{10,})/) || String(link).match(/[?&]id=([\w-]{10,})/);
  return m ? m[1] : String(link).trim();
}

export function isConfigured() {
  return !!REWARDS.root && !!REWARDS.apiKey && !REWARDS.apiKey.startsWith('PASTE');
}

export function isUnlocked() {
  return !!load('rewards.root', '');
}

// Tries a passphrase. Returns true and remembers the folder if it works.
export async function unlock(passphrase) {
  try {
    const id = await unscramble(REWARDS.root, passphrase);
    save('rewards.root', id);
    save('rewards.lists', {});
    return true;
  } catch (e) {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Reading the Drive folder
// ---------------------------------------------------------------------------

const API = 'https://www.googleapis.com/drive/v3/files';
const LIST_TTL = 6 * 60 * 60 * 1000; // refresh the lists every six hours

// Drive gives at most 1,000 files per request, so this follows Drive's
// "next page" token until it has them all (up to 20,000 per folder).
async function listFolder(id) {
  const q = encodeURIComponent(`'${id}' in parents and trashed = false`);
  const files = [];
  let token = '';
  for (let page = 0; page < 20; page++) {
    const url = `${API}?q=${q}&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&key=${REWARDS.apiKey}${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`;
    const res = await fetchWithin(url, 12000);
    if (!res.ok) throw new Error(`Drive said ${res.status}`);
    const data = await res.json();
    files.push(...(data.files || []));
    token = data.nextPageToken || '';
    if (!token) break;
  }
  return files;
}

// Reads a Google Sheet as rows. Tries Drive's export first, then the
// Sheets plain-text address, each with a time limit.
async function readSheet(id) {
  const attempts = [
    `${API}/${id}/export?mimeType=text%2Fcsv&key=${REWARDS.apiKey}`,
    `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv`,
  ];
  let last = null;
  for (const url of attempts) {
    try {
      const res = await fetchWithin(url, 12000);
      if (res.ok) return parseCsv(await res.text());
      last = new Error(`Google said ${res.status}`);
    } catch (e) {
      last = e;
    }
  }
  throw last || new Error('Could not read the sheet');
}

async function fetchWithin(url, ms) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    return await fetch(url, ctrl ? { signal: ctrl.signal } : {});
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// ---------------------------------------------------------------------------
// The birthday letter (December 4): a Google Doc named "Birthday letter" in
// the main folder. It is read after the password, kept on the phone so it
// still opens offline, and refreshed whenever the lists are.
// ---------------------------------------------------------------------------

const isLetter = (f) => f.name.trim().toLowerCase().startsWith('birthday letter');

async function readLetter(file) {
  const url =
    file.mimeType === 'application/vnd.google-apps.document'
      ? `${API}/${file.id}/export?mimeType=text%2Fplain&key=${REWARDS.apiKey}`
      : `${API}/${file.id}?alt=media&key=${REWARDS.apiKey}`;
  const res = await fetchWithin(url, 12000);
  if (!res.ok) throw new Error(`Drive said ${res.status}`);
  const text = (await res.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); // Google's export doubles the blank lines
  if (text) save('rewards.letter', { text, at: Date.now() });
  return text;
}

// The letter as last read, or '' if it has never been read.
export const savedLetter = () => load('rewards.letter', {}).text || '';

// Reads the letter from Drive (falling back to the saved copy).
export async function fetchLetter() {
  const root = load('rewards.root', '');
  if (!root || !isConfigured()) return savedLetter();
  try {
    const file = (await listFolder(root)).find(isLetter);
    return file ? await readLetter(file) : savedLetter();
  } catch (e) {
    return savedLetter();
  }
}

// Everything available in Drive, by category, kept for six hours (and used
// as is when offline).
async function driveLists(force = false) {
  const root = load('rewards.root', '');
  if (!root || !isConfigured()) return null;
  const cached = load('rewards.lists', {});
  if (!force && cached.at && Date.now() - cached.at < LIST_TTL) return cached.lists;
  let top;
  try {
    top = await listFolder(root);
  } catch (e) {
    lastProblems = { all: e.message };
    return cached.lists || null;
  }
  const byName = new Map(top.map((f) => [f.name.trim().toLowerCase(), f]));
  const old = cached.lists || {};
  const lists = {};
  // The prisoner in the yucky round: any photo in the main folder whose name
  // starts with "prisoner" (for example "Prisoner.jpg").
  const prisoner = top.find((f) => f.mimeType.startsWith('image/') && f.name.trim().toLowerCase().startsWith('prisoner'));
  lists.prisoner = prisoner ? prisoner.id : '';
  const letter = top.find(isLetter);
  if (letter) readLetter(letter).catch(() => {});
  lastProblems = {};
  // Each folder and sheet is read on its own, so one problem cannot stop
  // the others (a category that fails keeps what it had before).
  for (const [key, cat] of Object.entries(CATEGORIES)) {
    try {
      if (cat.folder) {
        const f = byName.get(cat.folder);
        if (!f) lastProblems[key] = `no folder named "${cat.folder}"`;
        lists[key] = f ? (await listFolder(f.id)).filter((x) => x.mimeType.startsWith('image/')).map((x) => ({ id: x.id, name: x.name })) : [];
      } else {
        const f = byName.get(cat.sheet);
        if (!f) lastProblems[key] = `no sheet named "${cat.sheet}"`;
        const rows = f ? await readSheet(f.id) : [];
        lists[key] =
          cat.sheet === 'stories'
            ? rows
                .filter((r) => r[0] && r[1])
                .map((r) => ({ title: r[0].trim(), body: r[1].trim(), link: (r[2] || '').trim() }))
            : rows.filter((r) => r[0]).map((r) => ({ body: r[0].trim() }));
      }
    } catch (e) {
      lastProblems[key] = e.message;
      lists[key] = old[key] || [];
    }
  }
  save('rewards.lists', { at: Date.now(), lists });
  return lists;
}

// Problems from the last time the lists were read, for "Check Drive".
let lastProblems = {};

// For the developer tools: what Drive has in each category, or the error.
export async function checkDrive() {
  if (!isConfigured()) return 'Not set up yet: rewards-config.js needs the API key and the scrambled folder link.';
  if (!isUnlocked()) return 'Locked: enter the passphrase first.';
  try {
    const lists = await driveLists(true);
    if (!lists) return `Could not read the folder (${lastProblems.all || 'unknown problem'}).`;
    return Object.entries(lists)
      .filter(([k]) => CATEGORIES[k])
      .map(([k, v]) => `${CATEGORIES[k].label}: ${v.length}${lastProblems[k] ? ` (problem: ${lastProblems[k]})` : ''}`)
      .join(', ');
  } catch (e) {
    return `Problem: ${e.message}`;
  }
}

// ---------------------------------------------------------------------------
// Picking a reward
// ---------------------------------------------------------------------------

// A shuffled pile per category: nothing repeats until all have been seen.
function draw(category, items, keyOf) {
  if (!items.length) return null;
  const seen = load('rewards.seen', {});
  const done = new Set(seen[category] || []);
  let fresh = items.filter((x) => !done.has(keyOf(x)));
  if (!fresh.length) {
    done.clear();
    fresh = items;
  }
  const pick = fresh[Math.floor(Math.random() * fresh.length)];
  done.add(keyOf(pick));
  seen[category] = [...done];
  save('rewards.seen', seen);
  return pick;
}

// Where "Down the rabbit hole" goes for a weird story: its own link (column
// C of the Stories sheet), its Wikipedia article, or else a web search for
// its title. Wikipedia's "go" search lands straight on the article when the
// title matches, and shows search results if it does not.
export function rabbitHole(story) {
  if (story.link && /^https?:\/\//i.test(story.link)) return story.link;
  if (story.wiki) return `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(story.wiki)}&go=Go`;
  return `https://www.google.com/search?q=${encodeURIComponent(story.search || story.title)}`;
}

// Drive's thumbnail address works in an image tag for shared files, without
// the API key.
const thumb = (id, size) => `https://drive.google.com/thumbnail?id=${id}&sz=w${size}`;

// Photos per spin: family, cat and strange photos come as a quick run of up to
// 15 different photos (see photo-viewer.js).
const SLIDES = { family: 15, cats: 15, strange: 15 };
// Photos in a yucky reel. A round uses about 20 to 30; the reel repeats if
// it runs out.
const REEL_LENGTH = 40;

// Several picks in a row from the shuffled pile. With distinct, no photo
// appears twice in the set (n must not be more than the number of photos).
// Otherwise it only avoids the same photo twice in a row.
function drawMany(category, items, n, distinct = false) {
  const out = [];
  for (let i = 0; i < n; i++) {
    let pick = draw(category, items, (x) => x.id);
    const clash = (x) => (distinct ? out.includes(x) : out.length && out[out.length - 1] === x && items.length > 1);
    for (let tries = 0; tries < 50 && clash(pick); tries++) pick = draw(category, items, (x) => x.id);
    out.push(pick);
  }
  return out;
}

// Returns one of:
//   { kind: 'image', url, label }
//   { kind: 'slides', urls, label }  (family and strange photos)
//   { kind: 'reel', urls, prisoner, label }  (the yucky round)
//   { kind: 'text', title, body, more, label }  (more: a link to read further,
//     for weird stories only)
//   { kind: 'empty', body, label }
//   { kind: 'locked', label }
export async function pickReward(category) {
  const cat = CATEGORIES[category];
  // Until the passphrase has been entered, Geordie's content is locked
  // (built-in weird stories still work).
  if (category !== 'weird' && isConfigured() && !isUnlocked()) return { kind: 'locked', label: cat.label };
  const lists = await driveLists();
  if (cat.kind === 'image') {
    const items = (lists && lists[category]) || [];
    if (!items.length) return { kind: 'empty', body: EMPTY[category], label: cat.label };
    if (category === 'yucky') {
      // The yucky round: a reel of photos that flick by, with prisoners to
      // free in between (see yucky.js). Smaller pictures, so they load fast.
      return {
        kind: 'reel',
        urls: drawMany(category, items, REEL_LENGTH).map((x) => thumb(x.id, 800)),
        prisoner: lists.prisoner ? thumb(lists.prisoner, 800) : '',
        label: cat.label,
      };
    }
    const count = SLIDES[category] || 1;
    const urls = drawMany(category, items, Math.min(count, items.length), true).map((x) => thumb(x.id, 1200));
    if (urls.length === 1) return { kind: 'image', url: urls[0], label: cat.label };
    return { kind: 'slides', urls, label: cat.label };
  }
  if (category === 'weird') {
    const all = [...STORIES, ...((lists && lists.weird) || [])];
    const pick = draw(category, all, (x) => x.title);
    return { kind: 'text', title: pick.title, body: pick.body, more: rabbitHole(pick), label: cat.label };
  }
  const pick = draw(category, (lists && lists[category]) || [], (x) => x.body);
  if (!pick) return { kind: 'empty', body: EMPTY[category], label: cat.label };
  return { kind: 'text', title: '', body: pick.body, label: cat.label };
}
