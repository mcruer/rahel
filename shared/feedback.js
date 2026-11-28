// The feedback panel: Rahel can talk (or type) a note, and it is posted to a
// Google Form together with the game, level, board and app version.

import { FEEDBACK_FORM } from './feedback-config.js';
import { APP_VERSION } from './version.js';
import { load, save } from './storage.js';

const QUEUE_KEY = 'feedback.queue';
let getContext = () => ({ game: 'home', level: '', state: '' });
let els = null;
let recognition = null;
let listening = false;
let baseText = '';

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function isConfigured() {
  return !!FEEDBACK_FORM.formId && !FEEDBACK_FORM.formId.startsWith('PASTE');
}

export function queuedCount() {
  return load(QUEUE_KEY, []).length;
}

const MIC_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';

function build() {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop hidden';
  wrap.id = 'feedback';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-labelledby="fb-title">
      <h2 id="fb-title">Send a note</h2>
      <p class="sheet-sub">Tell Geordie what you don’t like, what’s confusing, or what you’d love to see. The note includes the level you’re on.</p>
      <button class="mic-btn" id="fb-mic" type="button">${MIC_SVG}<span id="fb-mic-label">Tap to talk</span></button>
      <textarea id="fb-text" rows="4" placeholder="Or type your note here"></textarea>
      <p class="fb-status" id="fb-status"></p>
      <div class="sheet-buttons">
        <button class="secondary-btn" id="fb-cancel" type="button">Cancel</button>
        <button class="primary-btn" id="fb-send" type="button">Send</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  els = {
    wrap,
    mic: wrap.querySelector('#fb-mic'),
    micLabel: wrap.querySelector('#fb-mic-label'),
    text: wrap.querySelector('#fb-text'),
    status: wrap.querySelector('#fb-status'),
    send: wrap.querySelector('#fb-send'),
    cancel: wrap.querySelector('#fb-cancel'),
  };
  if (!SpeechRecognition) useTypingFallback('Tip: tap the microphone key on the keyboard to talk instead of typing.');
  els.mic.addEventListener('click', toggleListening);
  els.cancel.addEventListener('click', closeFeedback);
  els.send.addEventListener('click', send);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) closeFeedback();
  });
}

function useTypingFallback(message) {
  els.mic.classList.add('hidden');
  els.text.placeholder = 'Type your note here';
  setStatus(message);
}

function setStatus(text, kind = '') {
  els.status.textContent = text;
  els.status.className = `fb-status ${kind}`;
}

export function initFeedback({ button, getContext: fn }) {
  if (fn) getContext = fn;
  if (button) button.addEventListener('click', (e) => {
    e.preventDefault();
    openFeedback();
  });
  flushQueue();
  window.addEventListener('online', flushQueue);
}

export function openFeedback() {
  if (!els) build();
  els.text.value = '';
  els.send.disabled = false;
  setStatus(SpeechRecognition && !els.mic.classList.contains('hidden') ? '' : els.status.textContent);
  els.wrap.classList.remove('hidden');
}

export function closeFeedback() {
  stopListening();
  if (els) els.wrap.classList.add('hidden');
}

function toggleListening() {
  if (listening) stopListening();
  else startListening();
}

function startListening() {
  try {
    recognition = new SpeechRecognition();
    recognition.lang = navigator.language || 'en-CA';
    recognition.interimResults = true;
    recognition.continuous = true;
    baseText = els.text.value.trim() ? `${els.text.value.trim()} ` : '';
    recognition.onresult = (e) => {
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      els.text.value = baseText + text.trim();
    };
    recognition.onerror = (e) => {
      listening = false;
      updateMic();
      if (e.error === 'no-speech') setStatus('I didn’t hear anything. Tap the microphone to try again.');
      else if (e.error === 'aborted') setStatus('');
      else useTypingFallback('Voice input isn’t available here. Tap the box, then use the microphone key on the keyboard.');
    };
    recognition.onend = () => {
      listening = false;
      updateMic();
    };
    recognition.start();
    listening = true;
    setStatus('Listening… tap the microphone again when you’re done.');
    updateMic();
  } catch (e) {
    listening = false;
    useTypingFallback('Voice input isn’t available here. Tap the box, then use the microphone key on the keyboard.');
  }
}

function stopListening() {
  if (recognition && listening) {
    try {
      recognition.stop();
    } catch (e) {
      /* ignore */
    }
  }
  listening = false;
  if (els) updateMic();
}

function updateMic() {
  els.mic.classList.toggle('listening', listening);
  els.micLabel.textContent = listening ? 'Listening… tap to stop' : 'Tap to talk';
  if (!listening && els.status.textContent.startsWith('Listening')) setStatus('Check your note, then tap Send.');
}

async function send() {
  stopListening();
  const message = els.text.value.trim();
  if (!message) {
    setStatus('Your note is empty. Say or type something first.', 'warn');
    return;
  }
  const ctx = getContext();
  const note = {
    message,
    game: ctx.game || '',
    level: String(ctx.level ?? ''),
    state: ctx.state || '',
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
  };
  els.send.disabled = true;
  const result = await submit(note);
  if (result === 'sent') setStatus('Thank you! Your note was sent.', 'ok');
  else if (result === 'not-configured') setStatus('Thank you! Your note is saved on this phone and will be sent once the feedback form is connected.', 'ok');
  else setStatus('Thank you! Your note is saved and will be sent the next time you’re online.', 'ok');
  setTimeout(closeFeedback, 1800);
}

async function post(note) {
  const body = new URLSearchParams();
  for (const [key, entry] of Object.entries(FEEDBACK_FORM.fields)) body.append(entry, note[key] ?? '');
  // "no-cors" means we cannot read Google's reply. A network error still
  // throws, which is how we know to keep the note for later.
  await fetch(`https://docs.google.com/forms/d/e/${FEEDBACK_FORM.formId}/formResponse`, {
    method: 'POST',
    mode: 'no-cors',
    body,
  });
}

async function submit(note) {
  if (!isConfigured()) {
    enqueue(note);
    return 'not-configured';
  }
  try {
    await post(note);
    return 'sent';
  } catch (e) {
    enqueue(note);
    return 'queued';
  }
}

function enqueue(note) {
  const q = load(QUEUE_KEY, []);
  q.push(note);
  save(QUEUE_KEY, q.slice(-50));
}

let flushing = false;
async function flushQueue() {
  if (flushing || !isConfigured() || !navigator.onLine) return;
  const q = load(QUEUE_KEY, []);
  if (!q.length) return;
  flushing = true;
  const left = [];
  for (const note of q) {
    try {
      await post(note);
    } catch (e) {
      left.push(note);
    }
  }
  // Keep anything that was queued while we were sending.
  const added = load(QUEUE_KEY, []).slice(q.length);
  save(QUEUE_KEY, [...left, ...added]);
  flushing = false;
}
